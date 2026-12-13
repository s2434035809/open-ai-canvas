package repository

import (
	"encoding/json"
	"errors"
	"strings"
	"time"

	"yingce/backend/internal/model"

	"gorm.io/gorm"
)

type UserAssetPageFilter struct {
	Kind          string
	Category      string
	FolderID      *string
	Uncategorized bool
	Status        string
	Query         string
	Scope         string
}

type UserAssetFacetRow struct {
	Key   string
	Count int64
}

func (r *Repository) UserAssetsPage(userID string, page int, pageSize int, filter UserAssetPageFilter) ([]model.Asset, int64, error) {
	var assets []model.Asset
	var total int64
	// 角色卡是用户素材的一种，和图片、音频一起出现在素材库；列表与 facets 使用同一查询口径。
	query := r.userAssetFilteredQuery(r.db.Model(&model.Asset{}).Where("user_id = ?", userID), filter, true)
	if err := query.Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := query.Order("updated_at desc, id desc").Offset((page - 1) * pageSize).Limit(pageSize).Find(&assets).Error
	return assets, total, err
}

func (r *Repository) UserAssetFacets(userID string, status string, scope string) ([]UserAssetFacetRow, []UserAssetFacetRow, []UserAssetFacetRow, error) {
	base := func() *gorm.DB {
		return r.userAssetFilteredQuery(r.db.Model(&model.Asset{}).Where("user_id = ?", userID), UserAssetPageFilter{Status: status, Scope: scope}, false)
	}
	var kindRows []UserAssetFacetRow
	if err := base().Select("kind AS key, COUNT(*) AS count").Group("kind").Scan(&kindRows).Error; err != nil {
		return nil, nil, nil, err
	}
	var categoryRows []UserAssetFacetRow
	if err := base().Select("category AS key, COUNT(*) AS count").Group("category").Scan(&categoryRows).Error; err != nil {
		return nil, nil, nil, err
	}
	var folderRows []UserAssetFacetRow
	if err := base().Select("folder_id AS key, COUNT(*) AS count").Group("folder_id").Scan(&folderRows).Error; err != nil {
		return nil, nil, nil, err
	}
	return kindRows, categoryRows, folderRows, nil
}

func (r *Repository) userAssetFilteredQuery(query *gorm.DB, filter UserAssetPageFilter, includeSearch bool) *gorm.DB {
	if filter.Scope == "ecommerce" {
		assetTaskID, assetProjectID, assetSource, assetWorkspace := r.assetMetadataExpressions("assets")
		taskScope := r.ecommerceTaskScopeCondition("ecommerce_tasks")
		projectTable := "ecommerce_projects ecommerce_asset_projects"
		query = query.Where("("+assetSource+" IN ? OR "+assetWorkspace+" OR EXISTS (SELECT 1 FROM "+projectTable+" WHERE ecommerce_asset_projects.id = "+assetProjectID+" AND ecommerce_asset_projects.user_id = assets.user_id) OR EXISTS (SELECT 1 FROM tasks ecommerce_tasks WHERE ecommerce_tasks.id = "+assetTaskID+" AND ecommerce_tasks.user_id = assets.user_id AND "+taskScope+"))", []string{"ecommerce-agent", "ecommerce-tryon"})
	}
	if value := strings.TrimSpace(filter.Kind); value != "" {
		query = query.Where("kind = ?", value)
	}
	if value := strings.TrimSpace(filter.Category); value != "" {
		query = query.Where("category = ?", value)
	}
	if filter.Uncategorized {
		query = query.Where("folder_id = ''")
	} else if filter.FolderID != nil {
		query = query.Where("folder_id = ?", strings.TrimSpace(*filter.FolderID))
	}
	switch strings.TrimSpace(filter.Status) {
	case "active":
		query = query.Where("status <> ?", model.AssetVersionStatusArchived)
	case "archived":
		query = query.Where("status = ?", model.AssetVersionStatusArchived)
	case "":
	default:
		query = query.Where("status = ?", strings.TrimSpace(filter.Status))
	}
	if includeSearch {
		if value := strings.ToLower(strings.TrimSpace(filter.Query)); value != "" {
			pattern := "%" + value + "%"
			query = query.Where("LOWER(title) LIKE ? OR LOWER(payload_json) LIKE ?", pattern, pattern)
		}
	}
	return query
}

func (r *Repository) assetMetadataExpressions(alias string) (taskID, projectID, source, workspace string) {
	if r.Dialect() == "postgres" {
		prefix := alias + ".payload_json::jsonb -> 'metadata' ->> "
		return prefix + "'taskId'", prefix + "'ecommerceProjectId'", prefix + "'source'", "COALESCE(" + prefix + "'ecommerceWorkspace', 'false') = 'true'"
	}
	return "json_extract(" + alias + ".payload_json, '$.metadata.taskId')", "json_extract(" + alias + ".payload_json, '$.metadata.ecommerceProjectId')", "json_extract(" + alias + ".payload_json, '$.metadata.source')", "COALESCE(json_extract(" + alias + ".payload_json, '$.metadata.ecommerceWorkspace'), 0) = 1"
}

// ecommerceTaskScopeCondition is shared by task and asset history queries so legacy task metadata is classified consistently.
func (r *Repository) ecommerceTaskScopeCondition(alias string) string {
	column := func(name string) string {
		if alias == "" {
			return name
		}
		return alias + "." + name
	}
	input := column("input_json")
	userID := column("user_id")
	projectID := column("project_id")
	var scope, source, workspace, metadataProject string
	if r.Dialect() == "postgres" {
		json := input + "::jsonb"
		businessContext := json + " -> 'businessContext'"
		scope = "COALESCE(" + businessContext + " ->> 'scope', '') = 'ecommerce' AND " + businessContext + " ->> 'version' = '1' AND " + businessContext + " ->> 'surface' IN ('workbench', 'canvas', 'planning', 'execution')"
		source = "COALESCE(" + json + " -> 'metadata' ->> 'source', '') IN ('ecommerce-agent', 'ecommerce-tryon')"
		workspace = "COALESCE(" + json + " -> 'metadata' ->> 'ecommerceWorkspace', 'false') = 'true'"
		metadataProject = json + " -> 'metadata' ->> 'ecommerceProjectId'"
	} else {
		scope = "COALESCE(json_extract(" + input + ", '$.businessContext.scope'), '') = 'ecommerce' AND json_extract(" + input + ", '$.businessContext.version') = 1 AND json_extract(" + input + ", '$.businessContext.surface') IN ('workbench', 'canvas', 'planning', 'execution')"
		source = "COALESCE(json_extract(" + input + ", '$.metadata.source'), '') IN ('ecommerce-agent', 'ecommerce-tryon')"
		workspace = "COALESCE(json_extract(" + input + ", '$.metadata.ecommerceWorkspace'), 0) = 1"
		metadataProject = "json_extract(" + input + ", '$.metadata.ecommerceProjectId')"
	}
	return "(" + scope + " OR " + source + " OR " + workspace + " OR EXISTS (SELECT 1 FROM ecommerce_projects ecommerce_task_projects WHERE ecommerce_task_projects.id = " + projectID + " AND ecommerce_task_projects.user_id = " + userID + ") OR EXISTS (SELECT 1 FROM ecommerce_projects ecommerce_metadata_projects WHERE ecommerce_metadata_projects.id = " + metadataProject + " AND ecommerce_metadata_projects.user_id = " + userID + "))"
}

func (r *Repository) AssetFolders(userID string) ([]model.AssetFolder, error) {
	var folders []model.AssetFolder
	err := r.db.Where("user_id = ?", userID).Order("position asc, created_at asc").Find(&folders).Error
	return folders, err
}

func (r *Repository) AssetFolderForUser(userID string, folderID string) (*model.AssetFolder, error) {
	var folder model.AssetFolder
	if err := r.db.First(&folder, "id = ? AND user_id = ?", folderID, userID).Error; err != nil {
		return nil, err
	}
	return &folder, nil
}

func (r *Repository) AssetFolderNameExists(userID string, nameKey string, excludeID string) (bool, error) {
	query := r.db.Model(&model.AssetFolder{}).Where("user_id = ? AND name_key = ?", userID, nameKey)
	if excludeID != "" {
		query = query.Where("id <> ?", excludeID)
	}
	var count int64
	err := query.Count(&count).Error
	return count > 0, err
}

func (r *Repository) NextAssetFolderPosition(userID string) (int, error) {
	var row struct{ Maximum int }
	err := r.db.Model(&model.AssetFolder{}).Select("COALESCE(MAX(position), -1) AS maximum").Where("user_id = ?", userID).Scan(&row).Error
	return row.Maximum + 1, err
}

func (r *Repository) CreateAssetFolder(folder *model.AssetFolder) error {
	return r.db.Create(folder).Error
}

func (r *Repository) UpdateAssetFolder(folder *model.AssetFolder) error {
	result := r.db.Model(&model.AssetFolder{}).Where("id = ? AND user_id = ?", folder.ID, folder.UserID).Updates(map[string]any{
		"name": folder.Name, "name_key": folder.NameKey, "updated_at": folder.UpdatedAt,
	})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func (r *Repository) MoveUserAssetsToFolder(userID string, assetIDs []string, folderID string) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		return moveUserAssetsToFolder(tx, userID, assetIDs, folderID)
	})
}

func (r *Repository) DeleteAssetFolder(userID string, folderID string) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		var folder model.AssetFolder
		if err := tx.First(&folder, "id = ? AND user_id = ?", folderID, userID).Error; err != nil {
			return err
		}
		var assets []model.Asset
		if err := tx.Where("user_id = ? AND folder_id = ?", userID, folderID).Find(&assets).Error; err != nil {
			return err
		}
		ids := make([]string, len(assets))
		for index := range assets {
			ids[index] = assets[index].ID
		}
		if err := moveUserAssetsToFolder(tx, userID, ids, ""); err != nil {
			return err
		}
		result := tx.Delete(&model.AssetFolder{}, "id = ? AND user_id = ?", folderID, userID)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		return nil
	})
}

func moveUserAssetsToFolder(tx *gorm.DB, userID string, assetIDs []string, folderID string) error {
	if len(assetIDs) == 0 {
		return nil
	}
	var assets []model.Asset
	if err := tx.Where("user_id = ? AND id IN ?", userID, assetIDs).Find(&assets).Error; err != nil {
		return err
	}
	if len(assets) != len(assetIDs) {
		return gorm.ErrRecordNotFound
	}
	now := time.Now().UTC()
	for index := range assets {
		payloadJSON, err := assetPayloadWithFolder(assets[index].PayloadJSON, folderID, now)
		if err != nil {
			return err
		}
		if err := tx.Model(&model.Asset{}).Where("id = ? AND user_id = ?", assets[index].ID, userID).Updates(map[string]any{
			"folder_id": folderID, "payload_json": payloadJSON, "updated_at": now,
		}).Error; err != nil {
			return err
		}
	}
	return nil
}

func assetPayloadWithFolder(payloadJSON string, folderID string, updatedAt time.Time) (string, error) {
	var payload map[string]any
	if err := json.Unmarshal([]byte(payloadJSON), &payload); err != nil {
		return "", err
	}
	if folderID == "" {
		delete(payload, "folderId")
	} else {
		payload["folderId"] = folderID
	}
	payload["updatedAt"] = updatedAt.Format(time.RFC3339Nano)
	encoded, err := json.Marshal(payload)
	return string(encoded), err
}

func IsAssetFolderNotFound(err error) bool {
	return errors.Is(err, gorm.ErrRecordNotFound)
}
