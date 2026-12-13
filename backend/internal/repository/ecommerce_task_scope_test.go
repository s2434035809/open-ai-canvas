package repository

import (
	"testing"
	"time"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

func TestTasksWithWorkbenchScopeFiltersBeforePaginationAndKeepsOwnership(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}
	if err := db.AutoMigrate(&model.Task{}, &model.EcommerceProject{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	tasks := []model.Task{
		{ID: "ecommerce-old", UserID: "user", Type: "canvas_image", WorkbenchKind: "image", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"workbench"}}`, CreatedAt: now},
		{ID: "generic-newer", UserID: "user", Type: "canvas_image", WorkbenchKind: "image", InputJSON: `{"metadata":{"source":"workbench","workbenchKind":"image"}}`, CreatedAt: now.Add(time.Second)},
		{ID: "ecommerce-newer", UserID: "user", Type: "canvas_image", WorkbenchKind: "image", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"canvas"}}`, CreatedAt: now.Add(2 * time.Second)},
		{ID: "foreign-ecommerce", UserID: "other", Type: "canvas_image", WorkbenchKind: "image", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"canvas"}}`, CreatedAt: now.Add(3 * time.Second)},
		{ID: "wrong-kind-ecommerce", UserID: "user", Type: "canvas_video", WorkbenchKind: "video", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"workbench"}}`, CreatedAt: now.Add(4 * time.Second)},
	}
	if err := db.Create(&tasks).Error; err != nil {
		t.Fatal(err)
	}
	repo := New(db)

	ecommerce, err := repo.TasksWithWorkbenchScope("user", 1, "", false, "image", "ecommerce")
	if err != nil {
		t.Fatal(err)
	}
	if len(ecommerce) != 1 || ecommerce[0].ID != "ecommerce-newer" {
		t.Fatalf("ecommerce page = %#v, want the newest scoped image task", ecommerce)
	}

	generic, err := repo.TasksWithWorkbenchScope("user", 10, "", false, "image", "generic")
	if err != nil {
		t.Fatal(err)
	}
	got := make(map[string]bool, len(generic))
	for _, task := range generic {
		got[task.ID] = true
	}
	for _, id := range []string{"generic-newer"} {
		if !got[id] {
			t.Errorf("generic history omitted %q: %#v", id, generic)
		}
	}
	for _, id := range []string{"ecommerce-old", "ecommerce-newer", "foreign-ecommerce", "wrong-kind-ecommerce"} {
		if got[id] {
			t.Errorf("generic image history included %q", id)
		}
	}
}
