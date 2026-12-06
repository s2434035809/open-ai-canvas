package app

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

// Missing standalone canvases must not discard an already generated output.
// Save it to the owner's personal library without recreating the canvas; domain
// project membership and archived/deleted project guards remain authoritative.
func (s *Service) mediaTaskProject(task *model.Task) (string, error) {
	id := task.ProjectID
	if id == "" {
		// 删除实体会清空归属，但真实领域项目的删除/归档约束仍须生效。
		var input struct {
			DomainProjectID string `json:"domainProjectId"`
			Metadata        struct {
				DomainProjectID    string `json:"domainProjectId"`
				EcommerceProjectID string `json:"ecommerceProjectId"`
			} `json:"metadata"`
		}
		if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
			return "", err
		}
		id = strings.TrimSpace(input.DomainProjectID)
		if id == "" {
			id = strings.TrimSpace(input.Metadata.DomainProjectID)
		}
		if id == "" {
			id = strings.TrimSpace(input.Metadata.EcommerceProjectID)
		}
		if id == "" {
			return "", nil
		}
	}
	canvas, err := s.repo.CanvasProjectForUser(task.UserID, id)
	missingCanvas := errors.Is(err, gorm.ErrRecordNotFound)
	if err == nil {
		id = canvas.ProjectID
		if id == "" {
			return "", nil
		}
	} else if !errors.Is(err, gorm.ErrRecordNotFound) {
		return "", err
	}
	// Ecommerce workbench tasks store the ecommerce project ID in the shared
	// task.ProjectID column. It is not a domain or canvas project, so generated
	// media belongs to the owner's personal library without a project link.
	if _, ecommerceErr := s.repo.EcommerceProject(task.UserID, id); ecommerceErr == nil {
		return "", nil
	} else if !errors.Is(ecommerceErr, gorm.ErrRecordNotFound) {
		return "", ecommerceErr
	}
	// Standalone design documents store their document ID in task.ProjectID when
	// invoked from design studio / standalone art canvas, so register output to personal library.
	if _, designErr := s.repo.GetDesignDocument(task.UserID, id); designErr == nil {
		return "", nil
	} else if !errors.Is(designErr, gorm.ErrRecordNotFound) {
		return "", designErr
	}
	if isEcommerceMediaTask(task) {
		return "", NotFound("任务所属画布或项目已不存在")
	}
	project, err := s.repo.ProjectForUser(task.UserID, id)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		if missingCanvas && isStandaloneCanvasMediaTask(task) {
			return "", nil
		}
		// 电商任务的 projectId 是电商项目 ID：作品只进素材库，不挂业务项目素材库。
		if _, ecommerceErr := s.repo.EcommerceProject(task.UserID, id); ecommerceErr == nil {
			return "", nil
		} else if !errors.Is(ecommerceErr, gorm.ErrRecordNotFound) {
			return "", ecommerceErr
		}
		return "", NotFound("任务所属画布或项目已不存在")
	}
	if err != nil {
		return "", err
	}
	if project.Status == model.ProjectStatusArchived {
		return "", BadAuthRequest("项目已归档，无法恢复作品")
	}
	return project.ID, nil
}

func isEcommerceMediaTask(task *model.Task) bool {
	var input struct {
		EcommerceProjectID string `json:"ecommerceProjectId"`
		Metadata           struct {
			EcommerceProjectID string `json:"ecommerceProjectId"`
		} `json:"metadata"`
	}
	if json.Unmarshal([]byte(task.InputJSON), &input) != nil {
		return false
	}
	return strings.TrimSpace(input.EcommerceProjectID) != "" || strings.TrimSpace(input.Metadata.EcommerceProjectID) != ""
}

func isStandaloneCanvasMediaTask(task *model.Task) bool {
	switch task.Type {
	case "canvas_image", "canvas_video", "canvas_audio":
	default:
		return false
	}
	// Only inspect non-secret task routing metadata, including its public form
	// retained after completion. Do not infer a canvas from a missing project ID.
	var input struct {
		DomainProjectID string `json:"domainProjectId"`
		WorkflowStepID  string `json:"workflowStepId"`
		Metadata        struct {
			NodeID          string `json:"nodeId"`
			DomainProjectID string `json:"domainProjectId"`
			WorkflowStepID  string `json:"workflowStepId"`
		} `json:"metadata"`
	}
	if json.Unmarshal([]byte(task.InputJSON), &input) != nil {
		return false
	}
	return strings.TrimSpace(input.Metadata.NodeID) != "" && input.DomainProjectID == "" && input.WorkflowStepID == "" && input.Metadata.DomainProjectID == "" && input.Metadata.WorkflowStepID == ""
}

// AudioOutputDurationMs returns the measured duration of the first persisted
// audio output. A missing or unmeasured duration is returned as an error so
// per-second billing can enter review instead of silently undercharging.
func (s *Service) AudioOutputDurationMs(task model.Task) (int64, error) {
	if capabilityFromTaskType(task.Type) != "audio" {
		return 0, nil
	}
	resourceID, _ := taskOutputResource(task.ResultJSON, task.Type)
	if resourceID == "" {
		return 0, errors.New("音频结果缺少已保存的资源")
	}
	resource, err := s.repo.ResourceForUser(task.UserID, resourceID)
	if err != nil {
		return 0, err
	}
	if resource.DurationMs <= 0 {
		return 0, errors.New("音频结果缺少有效时长")
	}
	return resource.DurationMs, nil
}

func generationMediaAssetID(taskID string, index int) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("materialize:%s:%d", taskID, index)))
	return "generation_" + hex.EncodeToString(sum[:])
}

func generationMediaAssetTitle(task model.Task, kind string, index, count int) string {
	title := ""
	if context := taskClientContext(task.InputJSON); context != nil {
		title = context.AssetTitle
	}
	if title == "" {
		title = strings.Join(strings.Fields(task.Prompt), " ")
		if runes := []rune(title); len(runes) > 48 {
			title = string(runes[:48]) + "…"
		}
	}
	if title == "" {
		title = map[string]string{"text": "生成文本", "image": "生成图片", "video": "生成视频", "audio": "生成音频"}[kind] + " · " + task.ID[:min(len(task.ID), 8)]
	}
	if count > 1 {
		title += fmt.Sprintf(" · %d", index+1)
	}
	return title
}

// Uses the same effect key and ID as browser materialization, so reconnecting
// the canvas cannot create a second asset for a server-delivered output.
func (s *Service) registerRecoveredMediaAssets(task model.Task) error {
	projectID, err := s.mediaTaskProject(&task)
	if err != nil {
		return err
	}
	checkpoint, err := s.decodeMediaCheckpoint(&task)
	if err != nil {
		return err
	}
	representations, err := s.repo.AssetRepresentationsForTask(task.ID)
	if err != nil {
		return err
	}
	policy, err := s.RuntimePolicy()
	if err != nil {
		return err
	}
	for index, item := range checkpoint.Items {
		registered := false
		for _, representation := range representations {
			if representation.ResourceID == item.ResourceID && representation.AssetVersionID != "" {
				registered = true
				break
			}
		}
		if registered {
			continue
		}
		resource, err := s.repo.ResourceForUser(task.UserID, item.ResourceID)
		if err != nil {
			return err
		}
		if resource.Status != model.ResourceStatusReady {
			return errors.New("作品文件尚未保存完成")
		}
		effectKey := fmt.Sprintf("materialize:%s:%d", task.ID, index)
		assetID := generationMediaAssetID(task.ID, index)
		// Preserve existing user edits on replay; the deterministic key is unique.
		if _, err := s.repo.AssetForUser(task.UserID, assetID); err == nil {
			continue
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}
		now := time.Now()
		url := resourceFileURL(resource.ID)
		data := map[string]any{"storageKey": "resource:" + resource.ID, "mimeType": resource.MimeType, "bytes": resource.Size, "width": resource.Width, "height": resource.Height, "durationMs": resource.DurationMs}
		if checkpoint.Mode == "image" {
			data["dataUrl"] = url
		} else {
			data["url"] = url
		}
		title := generationMediaAssetTitle(task, checkpoint.Mode, index, len(checkpoint.Items))
		metadata := map[string]any{"source": "generation-task", "generationEffectKey": effectKey, "taskId": task.ID, "outputIndex": index}
		if projectID != "" {
			metadata["projectIds"] = []string{projectID}
		}
		payload, err := json.Marshal(map[string]any{"id": assetID, "kind": checkpoint.Mode, "category": model.AssetCategoryMaterial, "status": model.AssetVersionStatusConfirmed, "source": "生成任务", "title": title, "coverUrl": url, "tags": []string{"生成"}, "createdAt": now.UTC().Format(time.RFC3339Nano), "updatedAt": now.UTC().Format(time.RFC3339Nano), "data": data, "metadata": metadata})
		if err != nil {
			return err
		}
		usage, err := s.repo.UserStorageUsage(task.UserID)
		if err != nil {
			return err
		}
		if err := validateStructuredStorageQuotaWithPolicy(usage, "asset", true, int64(len(payload)), policy.Resource); err != nil {
			return err
		}
		asset := &model.Asset{ID: assetID, UserID: task.UserID, Kind: checkpoint.Mode, Category: model.AssetCategoryMaterial, Status: model.AssetVersionStatusConfirmed, Title: title, PayloadJSON: string(payload), CreatedAt: now, UpdatedAt: now}
		if err := s.repo.UpsertAsset(asset); err != nil {
			return err
		}
		if projectID != "" {
			if err := s.linkAssetToProject(asset, projectID, now); err != nil {
				return err
			}
		}
	}
	return nil
}

// linkAssetToProject 把素材挂到项目素材库根目录末尾；链接已存在时 LinkProjectAsset 不做修改（幂等）。
func (s *Service) linkAssetToProject(asset *model.Asset, projectID string, now time.Time) error {
	position, err := s.repo.NextProjectAssetPosition(projectID, "")
	if err != nil {
		return err
	}
	_, err = s.repo.LinkProjectAsset(asset, nil, &model.ProjectAssetLink{ID: newID(), ProjectID: projectID, AssetID: asset.ID, Position: position, CreatedAt: now})
	return err
}
