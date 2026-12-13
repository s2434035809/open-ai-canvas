package repository

import (
	"time"

	"yingce/backend/internal/model"
)

// A task, its charge and its project receipt commit together. A competing
// worker's stale revision fails before admission and cannot charge twice.
func (r *Repository) SaveEcommerceExecution(project *model.EcommerceProject, expected int64, admit func(*Repository) error) error {
	updatedAt := time.Now()
	err := r.Transaction(func(repo *Repository) error {
		stored, err := lockEcommerceProject(repo.db, project.UserID, project.ID)
		if err != nil {
			return err
		}
		if stored.Revision != expected {
			return ErrEcommerceRoundConflict
		}
		if admit != nil {
			if err := admit(repo); err != nil {
				return err
			}
		}
		result := repo.db.Model(&model.EcommerceProject{}).
			Where("id = ? AND user_id = ? AND revision = ?", project.ID, project.UserID, expected).
			Updates(map[string]any{"name": project.Name, "draft_json": project.DraftJSON, "plan_json": project.PlanJSON, "status": project.Status, "revision": expected + 1, "updated_at": updatedAt})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrEcommerceRoundConflict
		}
		return nil
	})
	if err == nil {
		project.Revision, project.UpdatedAt = expected+1, updatedAt
	}
	return err
}

func (r *Repository) ActiveEcommerceExecutions(afterID string, limit int) ([]model.EcommerceProject, error) {
	var rows []model.EcommerceProject
	err := r.db.Where("id > ? AND status IN ? AND draft_json LIKE ?", afterID, []string{"queued", "planning", "running"}, `%"execution":%`).Order("id").Limit(limit).Find(&rows).Error
	return rows, err
}
