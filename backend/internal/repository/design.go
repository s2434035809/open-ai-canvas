package repository

import (
	"time"

	"yingce/backend/internal/model"

	"gorm.io/gorm"
)

// 设计稿文档的全部读写都带 user_id 归属条件：跨用户读取返回 gorm.ErrRecordNotFound，
// 由上层统一投影为 404，不向调用方暴露记录是否真实存在。
//
// 读写按业务语义直接实现，不抽象成泛型仓储：当前只有设计稿一种文档，
// 过早泛化只会把差异塞进选项。

// DesignDocumentListItem 是设计稿列表的轻量投影。列表只取模块标记，不加载完整正文。
type DesignDocumentListItem struct {
	ID          string    `gorm:"column:id"`
	Title       string    `gorm:"column:title"`
	Description string    `gorm:"column:description"`
	SubModule   string    `gorm:"column:sub_module"`
	CoverURL    string    `gorm:"column:cover_url"`
	PageCount   int       `gorm:"column:page_count"`
	Revision    int64     `gorm:"column:revision"`
	CreatedAt   time.Time `gorm:"column:created_at"`
	UpdatedAt   time.Time `gorm:"column:updated_at"`
}

// designDocumentListColumns is the list projection, extracting only the module
// marker from doc_json while excluding the potentially large document body.
func designDocumentListColumns(driver string) string {
	const columns = "id, title, description, cover_url, page_count, revision, created_at, updated_at"
	if driver == "postgres" {
		return columns + ", (doc_json::jsonb #>> '{metadata,subModule}') AS sub_module"
	}
	return columns + ", CASE WHEN json_valid(doc_json) THEN json_extract(doc_json, '$.metadata.subModule') ELSE '' END AS sub_module"
}

// DesignDocumentUpdate 是保存设计稿时可变字段的载体；Revision 由数据库自增，
// 不从这里写入。
type DesignDocumentUpdate struct {
	Title       string
	Description string
	CoverURL    string
	PageCount   int
	DocJSON     string
}

func (r *Repository) ListDesignDocuments(userID string) ([]DesignDocumentListItem, error) {
	var documents []DesignDocumentListItem
	err := r.db.Table("design_documents").Select(designDocumentListColumns(r.db.Dialector.Name())).
		Where("user_id = ?", userID).
		Order("updated_at DESC").
		Find(&documents).Error
	return documents, err
}

func (r *Repository) GetDesignDocument(userID string, id string) (*model.DesignDocument, error) {
	var document model.DesignDocument
	if err := r.db.First(&document, "id = ? AND user_id = ?", id, userID).Error; err != nil {
		return nil, err
	}
	return &document, nil
}

func (r *Repository) CreateDesignDocument(document *model.DesignDocument) error {
	return r.db.Create(document).Error
}

// UpdateDesignDocument 以 where 归属条件做原子更新，并把 revision 与 updated_at
// 一起推进，避免先读后写的竞态。记录不存在或不属于该用户时返回 gorm.ErrRecordNotFound。
func (r *Repository) UpdateDesignDocument(userID string, id string, update DesignDocumentUpdate) error {
	result := r.db.Model(&model.DesignDocument{}).
		Where("id = ? AND user_id = ?", id, userID).
		Updates(map[string]any{
			"title":       update.Title,
			"description": update.Description,
			"cover_url":   update.CoverURL,
			"page_count":  update.PageCount,
			"doc_json":    update.DocJSON,
			"revision":    gorm.Expr("revision + 1"),
			"updated_at":  time.Now(),
		})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func (r *Repository) DeleteDesignDocument(userID string, id string) error {
	result := r.db.Where("id = ? AND user_id = ?", id, userID).Delete(&model.DesignDocument{})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return gorm.ErrRecordNotFound
	}
	return nil
}
