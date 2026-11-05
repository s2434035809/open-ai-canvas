package repository

import (
	"time"

	"yingce/backend/internal/model"
)

// The existing task lease fences every checkpoint write, including after cancellation.
func (r *Repository) SaveTaskMediaCheckpoint(task *model.Task, encrypted, stage string) error {
	result := taskLeaseWriter(r.db.Model(&model.Task{}), task.LeaseOwner).
		Where("id = ? AND user_id = ? AND status = ? AND route_run = ?", task.ID, task.UserID, model.TaskStatusRunning, task.RouteRun).
		Updates(map[string]any{"media_recovery_json": encrypted, "media_stage": stage, "stage": "作品已生成，正在保存", "updated_at": time.Now()})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrTaskStateConflict
	}
	task.MediaRecoveryJSON, task.MediaStage = encrypted, stage
	return nil
}

// ClearTaskMediaCheckpoint 结束不可恢复的作品保存：上游结果地址已过期时，
// 检查点里的地址永远下载不到，必须清空才能让任务不再对外提供“重新保存”。
func (r *Repository) ClearTaskMediaCheckpoint(task *model.Task, stage string) error {
	result := taskLeaseWriter(r.db.Model(&model.Task{}), task.LeaseOwner).
		Where("id = ? AND user_id = ? AND status = ? AND route_run = ?", task.ID, task.UserID, model.TaskStatusRunning, task.RouteRun).
		Updates(map[string]any{"media_recovery_json": "", "media_stage": stage, "updated_at": time.Now()})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrTaskStateConflict
	}
	task.MediaRecoveryJSON, task.MediaStage = "", stage
	return nil
}

// Manual recovery requeues the same task and order, never a new generation.
func (r *Repository) RequeueTaskMediaRecovery(task *model.Task, encrypted string) error {
	now := time.Now()
	result := r.db.Model(&model.Task{}).
		Where("id = ? AND user_id = ? AND status = ? AND media_recovery_json = ? AND (lease_expires_at IS NULL OR lease_expires_at <= ?)", task.ID, task.UserID, model.TaskStatusFailed, task.MediaRecoveryJSON, now).
		Updates(map[string]any{"status": model.TaskStatusQueued, "stage": "等待恢复作品保存", "error": "", "completed_at": nil, "next_poll_at": nil, "lease_owner": "", "lease_expires_at": nil, "media_recovery_json": encrypted, "updated_at": now})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return ErrTaskStateConflict
	}
	return nil
}

// TasksWithPendingMediaCheckpoint 返回作品尚未保存完成、仍可能需要暂存文件的任务。
// 只读取解析检查点需要的列。
func (r *Repository) TasksWithPendingMediaCheckpoint(updatedSince time.Time, afterID string, limit int) ([]model.Task, error) {
	var tasks []model.Task
	if limit <= 0 || limit > 1000 {
		limit = 500
	}
	query := r.db.Select("id", "user_id", "media_recovery_json").
		Where("COALESCE(media_recovery_json, '') <> '' AND status IN ? AND updated_at >= ?", []model.TaskStatus{model.TaskStatusQueued, model.TaskStatusRunning, model.TaskStatusFailed}, updatedSince)
	if afterID != "" {
		query = query.Where("id > ?", afterID)
	}
	err := query.Order("id ASC").Limit(limit).Find(&tasks).Error
	return tasks, err
}
