package app

import (
	"encoding/json"
	"strings"

	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func (s *Service) DeleteTryOnBatch(userID, batchID string) ([]string, error) {
	batchID = strings.TrimSpace(batchID)
	function := tryOnFunctionFromBatchID(batchID)
	if function == "" {
		return nil, BadAuthRequest("换装批次编号无效")
	}
	if err := s.RequireEcommerceTryOn(userID, function); err != nil {
		return nil, err
	}
	assetIDs := []string{}
	err := s.repo.Transaction(func(repo *repository.Repository) error {
		tasks, err := repo.TryOnBatchTasks(userID, batchID)
		if err != nil {
			return err
		}
		taskIDs := make([]string, 0, len(tasks))
		taskSet := map[string]bool{}
		for _, task := range tasks {
			switch task.Status {
			case model.TaskStatusSucceeded, model.TaskStatusFailed, model.TaskStatusCancelled:
			default:
				return BadAuthRequest("这批图片仍在处理中，请完成后再删除")
			}
			taskIDs = append(taskIDs, task.ID)
			taskSet[task.ID] = true
		}
		assets, err := repo.Assets(userID)
		if err != nil {
			return err
		}
		for _, asset := range assets {
			var payload struct {
				Metadata struct {
					TaskID string `json:"taskId"`
				} `json:"metadata"`
			}
			if json.Unmarshal([]byte(asset.PayloadJSON), &payload) == nil && taskSet[payload.Metadata.TaskID] {
				assetIDs = append(assetIDs, asset.ID)
			}
		}
		if len(assetIDs) > 0 {
			if err := s.deleteUserAssetsWithResources(userID, assetIDs, true, repo); err != nil {
				return err
			}
		}
		return repo.DeleteTerminalTasks(userID, taskIDs)
	})
	if err == nil && len(assetIDs) > 0 {
		s.runWorkerTask(func() { s.drainResourceDeletionJobs(1000) })
	}
	return assetIDs, err
}
