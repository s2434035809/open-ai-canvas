package repository

import (
	"strings"
	"testing"

	"yingce/backend/internal/model"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestListDesignDocumentsProjectsSubModuleWithoutLoadingBody(t *testing.T) {
	db, err := gorm.Open(sqlite.Open("file:"+t.Name()+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.DesignDocument{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&[]model.DesignDocument{
		{ID: "art", UserID: "user", Title: "Art", DocJSON: `{"metadata":{"subModule":"art"}}`},
		{ID: "chat", UserID: "user", Title: "Chat", DocJSON: `{"metadata":{"subModule":"chat"}}`},
		{ID: "other-user", UserID: "other", Title: "Hidden", DocJSON: `{"metadata":{"subModule":"art"}}`},
	}).Error; err != nil {
		t.Fatal(err)
	}

	items, err := New(db).ListDesignDocuments("user")
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 2 {
		t.Fatalf("got %d items, want 2", len(items))
	}
	modules := map[string]string{}
	for _, item := range items {
		modules[item.ID] = item.SubModule
	}
	if modules["art"] != "art" || modules["chat"] != "chat" {
		t.Fatalf("unexpected module projection: %#v", items)
	}
}

func TestDesignDocumentListColumnsUsesPostgresJSONProjection(t *testing.T) {
	columns := designDocumentListColumns("postgres")
	if !strings.Contains(columns, "doc_json::jsonb #>> '{metadata,subModule}'") {
		t.Fatalf("postgres projection missing metadata path: %q", columns)
	}
}
