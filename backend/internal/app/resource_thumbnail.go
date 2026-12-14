package app

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	_ "image/png"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
	"gorm.io/gorm"
	"yingce/backend/internal/assets"
	"yingce/backend/internal/model"
	"yingce/backend/internal/storage"
)

const (
	maxBrowserThumbnailBytes      = 1 << 20
	resourceThumbnailConcurrency  = 2
	resourceThumbnailQueueSize    = 100
	resourceThumbnailTimeout      = 20 * time.Second
	resourceThumbnailRefreshDelay = 2 * time.Second
	resourceThumbnailSourceBytes  = 32 << 20
	resourceThumbnailSourcePixels = 20 << 20
	resourceThumbnailEdge         = 512
	resourceThumbnailSmallBytes   = 64 << 10
	resourceThumbnailMimeType     = "image/jpeg"
)

func (s *Service) SaveBrowserResourceThumbnail(userID, id string, data []byte) (*model.Resource, error) {
	if strings.TrimSpace(userID) == "" {
		return nil, Unauthorized("请先登录")
	}
	resource, err := s.repo.ResourceForUser(userID, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, NotFound("原图不存在或不可访问")
	}
	if err != nil {
		return nil, err
	}
	if resource.Status != model.ResourceStatusReady || resource.TransferPending || resource.Kind != "image" {
		return nil, BadAuthRequest("原图尚未就绪")
	}
	if resource.ThumbnailStatus == model.ThumbnailStatusReady {
		return resource, nil
	}
	if len(data) == 0 || len(data) > maxBrowserThumbnailBytes {
		return nil, BadAuthRequest("缩略图必须小于 1MB")
	}
	mimeType, err := detectUploadedMimeType(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if mimeType != "image/png" && mimeType != "image/jpeg" {
		return nil, BadAuthRequest("缩略图只支持 PNG 或 JPEG")
	}
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width <= 0 || config.Height <= 0 || config.Width > 512 || config.Height > 512 {
		return nil, BadAuthRequest("缩略图尺寸须在 512 × 512 以内")
	}
	// A failed direct attempt may already have reserved these exact thumbnail bytes.
	reservationID := thumbnailUploadID(id, BrowserResourceUploadInput{Size: int64(len(data)), MimeType: mimeType, Width: config.Width, Height: config.Height})
	if err := s.ReleaseChunkUploadSession(userID, reservationID); err != nil {
		return nil, err
	}
	day, err := s.reserveUserUploadQuota(userID, int64(len(data)))
	if err != nil {
		return nil, err
	}
	saved := false
	defer func() {
		if saved {
			s.commitUserUploadQuota(userID, int64(len(data)))
		} else {
			s.releaseUserUploadQuota(userID, day, int64(len(data)))
		}
	}()
	thumbnail := *resource
	if updated, err := s.repo.BeginResourceThumbnailUpload(userID, id); err != nil {
		return nil, err
	} else if !updated {
		return nil, NotFound("原图已清理，无法保存缩略图")
	}
	thumbnail.ObjectKey, thumbnail.MimeType, thumbnail.Size = assets.ThumbnailObjectKey(resource.ObjectKey), mimeType, int64(len(data))
	if _, err := s.storeResourceObject(&thumbnail, "thumbnail", bytes.NewReader(data)); err != nil {
		return nil, err
	}
	updated, err := s.repo.UpdateResourceThumbnail(resource, map[string]any{
		"thumbnail_status": model.ThumbnailStatusReady, "thumbnail_mime_type": mimeType, "thumbnail_size": len(data),
		"thumbnail_width": config.Width, "thumbnail_height": config.Height, "updated_at": time.Now(),
	})
	if err != nil || !updated {
		if cleanupErr := s.deleteResourceObjectAtKey(userID, &thumbnail); cleanupErr != nil {
			return nil, cleanupErr
		}
		if err != nil {
			return nil, err
		}
		return nil, NotFound("原图已删除，未保存缩略图")
	}
	saved = true
	resource.ThumbnailStatus, resource.ThumbnailMimeType, resource.ThumbnailSize = model.ThumbnailStatusReady, mimeType, int64(len(data))
	resource.ThumbnailWidth, resource.ThumbnailHeight = config.Width, config.Height
	return resource, nil
}

type resourceThumbnailWorker struct {
	mu      sync.Mutex
	queue   chan string
	pending map[string]struct{}
}

func resourceThumbnailEligible(resource *model.Resource) bool {
	if resource.Kind != "image" || resource.ObjectKey == "" || resource.Size > resourceThumbnailSourceBytes {
		return false
	}
	switch resource.MimeType {
	case "image/jpeg", "image/png", "image/webp":
		return true
	default:
		return false
	}
}

func (s *Service) startResourceThumbnailWorker() {
	worker := &s.resourceThumbnails
	worker.mu.Lock()
	defer worker.mu.Unlock()
	queue := make(chan string, resourceThumbnailQueueSize)
	pending := make(map[string]struct{})
	worker.queue, worker.pending = queue, pending
	for range resourceThumbnailConcurrency {
		s.runWorkerLoop(func(ctx context.Context) {
			for ctx.Err() == nil {
				select {
				case <-ctx.Done():
					return
				case id := <-queue:
					s.prepareResourceThumbnail(ctx, id)
					worker.mu.Lock()
					delete(pending, id)
					worker.mu.Unlock()
				}
			}
		})
	}
}

func (s *Service) describePendingResourceThumbnail(resource *model.Resource, access *ResourceAccess) {
	if access.RequestedVariant != assets.VariantThumbnail || resource.ThumbnailStatus != "" || !resourceThumbnailEligible(resource) {
		return
	}
	worker := &s.resourceThumbnails
	worker.mu.Lock()
	defer worker.mu.Unlock()
	if worker.queue == nil {
		return
	}
	access.FallbackReason = "thumbnail_processing"
	if _, pending := worker.pending[resource.ID]; !pending {
		select {
		case worker.queue <- resource.ID:
			worker.pending[resource.ID] = struct{}{}
		default:
			access.FallbackReason = "thumbnail_queue_full"
		}
	}
	if refresh := access.IssuedAt.Add(resourceThumbnailRefreshDelay); refresh.Before(access.RefreshAt) {
		access.RefreshAt = refresh
	}
}

type resourceThumbnail struct {
	bytes  []byte
	width  int
	height int
}

func (s *Service) prepareResourceThumbnail(ctx context.Context, id string) {
	resource, err := s.repo.Resource(id)
	if err != nil {
		if !errors.Is(err, gorm.ErrRecordNotFound) {
			slog.Warn("resource thumbnail lookup failed", "resourceId", id, "error", err)
		}
		return
	}
	if resource.Status != model.ResourceStatusReady || resource.ThumbnailStatus != "" || !resourceThumbnailEligible(resource) {
		return
	}
	buildCtx, cancel := context.WithTimeout(ctx, resourceThumbnailTimeout)
	defer cancel()
	thumbnail, stage, err := s.buildResourceThumbnail(buildCtx, resource)
	values := map[string]any{"thumbnail_status": model.ThumbnailStatusNone}
	if err != nil {
		if ctx.Err() != nil {
			if stage == "write" {
				s.cleanupUnreferencedResourceThumbnail(resource)
			}
			return
		}
		slog.Warn("resource thumbnail generation failed", "resourceId", id, "stage", stage)
		values["thumbnail_status"] = model.ThumbnailStatusFailed
	} else if len(thumbnail.bytes) > 0 {
		values = map[string]any{
			"thumbnail_status": model.ThumbnailStatusReady, "thumbnail_mime_type": resourceThumbnailMimeType,
			"thumbnail_size": len(thumbnail.bytes), "thumbnail_width": thumbnail.width, "thumbnail_height": thumbnail.height,
		}
	}
	updated, err := s.repo.UpdateResourceThumbnail(resource, values)
	if err != nil {
		slog.Warn("resource thumbnail metadata update failed", "resourceId", id, "error", err)
	}
	if !updated && (len(thumbnail.bytes) > 0 || stage == "write") {
		s.cleanupUnreferencedResourceThumbnail(resource)
	}
}

func (s *Service) buildResourceThumbnail(ctx context.Context, resource *model.Resource) (resourceThumbnail, string, error) {
	var source io.ReadCloser
	var setting ossSettingValue
	if resource.Provider == "local" {
		file, err := os.Open(s.resourceObjectPath(resource.ObjectKey))
		if err != nil {
			return resourceThumbnail{}, "open", err
		}
		source = file
	} else {
		var err error
		setting, err = s.ossSettingForResource(resource.UserID, resource)
		if err != nil {
			return resourceThumbnail{}, "storage_settings", err
		}
		setting = s.storageSettingWithRuntimePolicy(setting)
		stream, err := storage.GetOriginObjectRangeContext(ctx, setting, resource.ObjectKey, "")
		if err != nil {
			return resourceThumbnail{}, "read_origin", err
		}
		source = stream.Body
	}
	data, err := io.ReadAll(io.LimitReader(source, resourceThumbnailSourceBytes+1))
	_ = source.Close()
	if err != nil {
		return resourceThumbnail{}, "read", err
	}
	thumbnail, err := resizeResourceThumbnail(data)
	if err != nil || len(thumbnail.bytes) == 0 {
		return thumbnail, "resize", err
	}
	if err := ctx.Err(); err != nil {
		return resourceThumbnail{}, "resize", err
	}
	key := assets.ThumbnailObjectKey(resource.ObjectKey)
	if resource.Provider == "local" {
		err = writeLocalResourceThumbnail(s.resourceObjectPath(key), thumbnail.bytes)
	} else {
		_, err = putOSSObjectContext(ctx, setting, key, resourceThumbnailMimeType, int64(len(thumbnail.bytes)), bytes.NewReader(thumbnail.bytes))
	}
	if err != nil {
		return resourceThumbnail{}, "write", err
	}
	return thumbnail, "", nil
}

func resizeResourceThumbnail(data []byte) (resourceThumbnail, error) {
	if len(data) > resourceThumbnailSourceBytes {
		return resourceThumbnail{}, nil
	}
	rotated := exifOrientation(data) > 1
	metadata, _, err := decodeImageConfigWithEXIF(data)
	if err != nil {
		return resourceThumbnail{}, err
	}
	longest := max(metadata.Width, metadata.Height)
	if metadata.Width <= 0 || metadata.Height <= 0 || metadata.Width > resourceThumbnailSourcePixels/metadata.Height || (!rotated && longest <= resourceThumbnailEdge && len(data) <= resourceThumbnailSmallBytes) {
		return resourceThumbnail{}, nil
	}
	source, _, err := decodeImageWithEXIF(data)
	if err != nil {
		return resourceThumbnail{}, err
	}
	width := max(1, metadata.Width*min(longest, resourceThumbnailEdge)/longest)
	height := max(1, metadata.Height*min(longest, resourceThumbnailEdge)/longest)
	target := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(target, target.Bounds(), image.White, image.Point{}, draw.Src)
	draw.ApproxBiLinear.Scale(target, target.Bounds(), source, source.Bounds(), draw.Over, nil)
	var output bytes.Buffer
	if err := jpeg.Encode(&output, target, &jpeg.Options{Quality: 80}); err != nil {
		return resourceThumbnail{}, err
	}
	return resourceThumbnail{bytes: output.Bytes(), width: width, height: height}, nil
}

func (s *Service) resourceObjectPath(key string) string {
	return filepath.Join(s.dataDir, "resources", filepath.FromSlash(key))
}

func writeLocalResourceThumbnail(destination string, data []byte) error {
	file, err := os.CreateTemp(filepath.Dir(destination), ".thumb-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	_, writeErr := file.Write(data)
	if err := errors.Join(writeErr, file.Close()); err != nil {
		return err
	}
	return os.Rename(file.Name(), destination)
}

func (s *Service) cleanupUnreferencedResourceThumbnail(resource *model.Resource) {
	references, err := s.repo.ResourceStorageReferenceCount(resource, nil)
	if err != nil {
		slog.Warn("resource thumbnail cleanup reference check failed", "resourceId", resource.ID, "error", err)
		return
	}
	if references == 0 {
		job := resourceObjectDeletionJob(resource.UserID, resource, assets.ThumbnailObjectKey(resource.ObjectKey), time.Now())
		if err := s.repo.EnqueueResourceDeletionJob(&job); err != nil {
			slog.Warn("resource thumbnail cleanup enqueue failed", "resourceId", resource.ID, "error", err)
		}
	}
}
