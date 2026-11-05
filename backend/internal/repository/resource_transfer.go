package repository

import "encoding/json"

import (
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"yingce/backend/internal/model"
)

func (r *Repository) CreateResourceTransfer(resource *model.Resource, transfer *model.ResourceTransfer) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(resource).Error; err != nil {
			return err
		}
		return tx.Create(transfer).Error
	})
}

func (r *Repository) ResourceTransfer(userID, id string) (*model.ResourceTransfer, error) {
	var transfer model.ResourceTransfer
	err := r.db.Where("resource_id = ? AND user_id = ?", id, userID).First(&transfer).Error
	return &transfer, err
}

// ClaimResourceTransfer serializes browser and server saves without holding a DB lock during network I/O.
func (r *Repository) ClaimResourceTransfer(userID, id, owner string, until time.Time, uploadJSON string) (bool, error) {
	now := time.Now()
	result := r.db.Model(&model.ResourceTransfer{}).
		Where("resource_id = ? AND user_id = ? AND (lease_expires_at IS NULL OR lease_expires_at < ?)", id, userID, now).
		Updates(map[string]any{"lease_owner": owner, "lease_expires_at": until, "upload_json": uploadJSON, "updated_at": now})
	return result.RowsAffected == 1, result.Error
}

func (r *Repository) DueResourceTransfers(limit int) ([]model.ResourceTransfer, error) {
	var transfers []model.ResourceTransfer
	now := time.Now()
	err := r.db.Where("next_attempt_at <= ? AND (lease_expires_at IS NULL OR lease_expires_at < ?)", now, now).
		Order("next_attempt_at asc").Limit(limit).Find(&transfers).Error
	return transfers, err
}

func (r *Repository) RetryResourceTransfer(id, owner, message string, next time.Time) error {
	query := r.db.Model(&model.ResourceTransfer{}).Where("resource_id = ?", id)
	query = query.Where("lease_owner = ?", owner)
	return query.Updates(map[string]any{"lease_owner": "", "lease_expires_at": nil, "last_error": message,
		"attempts": gorm.Expr("attempts + 1"), "next_attempt_at": next, "updated_at": time.Now()}).Error
}

func (r *Repository) PublishResourceTransfer(resource *model.Resource, owner, reservationID string, storedLimit, dailyLimit int64) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := lockUploadStorage(tx, resource.UserID); err != nil {
			return err
		}
		claim := tx.Where("resource_id = ? AND user_id = ? AND lease_owner = ? AND lease_expires_at > ?", resource.ID, resource.UserID, owner, time.Now()).Delete(&model.ResourceTransfer{})
		if claim.Error != nil {
			return claim.Error
		}
		if claim.RowsAffected != 1 {
			return ErrTaskStateConflict
		}
		_, objectID, _ := strings.Cut(owner, ":")
		if err := tx.Delete(&model.ResourceDeletionJob{}, "id = ?", objectID).Error; err != nil {
			return err
		}
		var current model.Resource
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND user_id = ? AND status = ? AND transfer_pending = ?", resource.ID, resource.UserID, model.ResourceStatusReady, true).First(&current).Error; err != nil {
			return err
		}
		resource.TransferPending = false
		if err := New(tx).SaveResourceWithinStorageLimit(resource, storedLimit, dailyLimit, reservationID); err != nil {
			return err
		}
		return r.RefreshMaterializedResourceMetadata(tx, resource)
	})
}

// RefreshMaterializedResourceMetadata 在转存发布后回写「已经落库但记录还停留在待保存」的元数据。
//
// 生成结果刚创建时资源只有 ID 和上传键，bytes/width/height 尚未填充、transferPending 为真，
// 任务的 result_json 和已注册资产的 payload_json 都复制了这一份占位内容。发布完成时只把资源
// 行改成 ready，不会同步这些副本，于是历史结果块长期显示「待保存」、尺寸 0、资源已就绪也仍要
// 重新解析地址。这里在同一事务内刷新这些只读副本，保持与资源行一致。
func (r *Repository) RefreshMaterializedResourceMetadata(tx *gorm.DB, resource *model.Resource) error {
	if resource.SourceTaskID == "" || resource.Status != model.ResourceStatusReady || resource.TransferPending || resource.Size <= 0 {
		return nil
	}
	storageKey := "resource:" + resource.ID
	var task model.Task
	err := tx.Select("result_json").Where("id = ? AND status = ?", resource.SourceTaskID, model.TaskStatusSucceeded).First(&task).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return err
	}
	nextTaskResult, changed := refreshJSONMediaMetadata(task.ResultJSON, storageKey, resource)
	if changed {
		if err := tx.Model(&model.Task{}).Where("id = ?", resource.SourceTaskID).Update("result_json", nextTaskResult).Error; err != nil {
			return err
		}
		task.ResultJSON = nextTaskResult
	}
	// 生成资产的 payload 以 storageKey/resourceId 指向资源，不一定登记在 asset_representations，
	// 因此按 payload_json 内容匹配，避免只刷新了关联表里登记过的子集。
	var assets []model.Asset
	if err := tx.Select("id", "payload_json").
		Where("payload_json LIKE ?", "%\"storageKey\":\"resource:"+resource.ID+"\"%").
		Find(&assets).Error; err != nil {
		return err
	}
	for _, asset := range assets {
		nextPayload, changed := refreshJSONMediaMetadata(asset.PayloadJSON, storageKey, resource)
		if !changed {
			continue
		}
		if err := tx.Model(&model.Asset{}).Where("id = ?", asset.ID).Update("payload_json", nextPayload).Error; err != nil {
			return err
		}
	}
	return nil
}

// refreshJSONMediaMetadata 更新 result_json / payload_json 里与指定存储键匹配的媒体条目。
// 解析失败或结构不符时返回原内容和 false，避免用空 JSON 覆盖历史记录。
func refreshJSONMediaMetadata(raw, storageKey string, resource *model.Resource) (string, bool) {
	if raw == "" || storageKey == "" {
		return "", false
	}
	var payload map[string]any
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		return "", false
	}
	matchesStorageKey := func(entry map[string]any) bool {
		return stringValueOf(entry, "storageKey") == storageKey || stringValueOf(entry, "resourceId") == resource.ID
	}
	apply := func(entry map[string]any) {
		entry["bytes"] = resource.Size
		entry["width"] = resource.Width
		entry["height"] = resource.Height
		entry["transferPending"] = false
	}
	changed := false
	if items, ok := payload["images"].([]any); ok {
		for _, item := range items {
			entry, ok := item.(map[string]any)
			if !ok || !matchesStorageKey(entry) {
				continue
			}
			apply(entry)
			changed = true
		}
	}
	for _, key := range []string{"audios", "video", "audio"} {
		switch value := payload[key].(type) {
		case []any:
			for _, item := range value {
				entry, ok := item.(map[string]any)
				if !ok || !matchesStorageKey(entry) {
					continue
				}
				apply(entry)
				changed = true
			}
		case map[string]any:
			if matchesStorageKey(value) {
				apply(value)
				changed = true
			}
		}
	}
	if data, ok := payload["data"].(map[string]any); ok && matchesStorageKey(data) {
		apply(data)
		changed = true
	}
	if !changed {
		return "", false
	}
	encoded, err := json.Marshal(payload)
	if err != nil {
		return "", false
	}
	return string(encoded), true
}

func stringValueOf(entry map[string]any, key string) string {
	value, _ := entry[key].(string)
	return value
}

func (r *Repository) TrackResourceTransferObject(resource *model.Resource, owner string, cleanupAt time.Time) error {
	_, objectID, _ := strings.Cut(owner, ":")
	return r.db.Create(&model.ResourceDeletionJob{ID: objectID, UserID: resource.UserID, ResourceID: resource.ID,
		Provider: resource.Provider, Endpoint: resource.Endpoint, Bucket: resource.Bucket, StorageSettingID: resource.StorageSettingID,
		ObjectKey: resource.ObjectKey, Status: model.ResourceDeletionStatusPending, NextAttemptAt: cleanupAt}).Error
}

func (r *Repository) RemoveResourceTransfer(id, owner string) error {
	return r.db.Where("resource_id = ? AND lease_owner = ?", id, owner).Delete(&model.ResourceTransfer{}).Error
}

// FailResourceTransfer 结束一个无法再成功的保存任务：删除转存记录并标记资源失败，
// 避免临时直链过期后仍按指数退避无限重试。
func (r *Repository) FailResourceTransfer(userID, id, owner, message string) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		claim := tx.Where("resource_id = ? AND user_id = ? AND lease_owner = ?", id, userID, owner).Delete(&model.ResourceTransfer{})
		if claim.Error != nil {
			return claim.Error
		}
		if claim.RowsAffected != 1 {
			return ErrTaskStateConflict
		}
		return tx.Model(&model.Resource{}).
			Where("id = ? AND user_id = ?", id, userID).
			Updates(map[string]any{"status": model.ResourceStatusFailed, "error": message, "transfer_pending": false, "updated_at": time.Now()}).Error
	})
}

func (r *Repository) PublishBrowserThumbnail(userID, id, uploadID, mimeType string, size int64, width, height int, storedLimit, dailyLimit int64) (*model.Resource, error) {
	var resource model.Resource
	err := r.db.Transaction(func(tx *gorm.DB) error {
		if err := lockUploadStorage(tx, userID); err != nil {
			return err
		}
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("id = ? AND user_id = ? AND status = ? AND transfer_pending = ?", id, userID, model.ResourceStatusReady, false).First(&resource).Error; err != nil {
			return err
		}
		if resource.ThumbnailStatus == "ready" {
			return New(tx).ReleaseUploadSession(userID, uploadID)
		}
		resource.ThumbnailStatus, resource.ThumbnailMimeType, resource.ThumbnailSize = "ready", mimeType, size
		resource.ThumbnailWidth, resource.ThumbnailHeight, resource.UpdatedAt = width, height, time.Now()
		// The reservation accounts for thumbnail bytes, not the original's size.
		var reservation model.UploadReservation
		if err := tx.Where("id = ? AND user_id = ? AND size = ? AND expires_at > ?", uploadID, userID, size, time.Now()).First(&reservation).Error; err != nil {
			return err
		}
		day := time.Now().UTC().Format("2006-01-02")
		if reservation.Day != day {
			if err := New(tx).ReserveDailyUpload(userID, day, size, dailyLimit); err != nil {
				return err
			}
			if err := New(tx).ReleaseDailyUpload(userID, reservation.Day, size); err != nil {
				return err
			}
		}
		if err := tx.Delete(&reservation).Error; err != nil {
			return err
		}
		return New(tx).SaveResourceWithinStorageLimit(&resource, storedLimit, dailyLimit, "")
	})
	return &resource, err
}
