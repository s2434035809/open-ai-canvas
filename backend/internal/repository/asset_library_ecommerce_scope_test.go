package repository

import (
	"fmt"
	"testing"
	"time"

	"yingce/backend/internal/model"
)

func TestUserAssetsEcommerceScopeClassifiesTrustedLegacyAndOwnedProjectTasks(t *testing.T) {
	repo, db := newAssetLibraryTestRepository(t)
	if err := db.AutoMigrate(&model.Task{}, &model.EcommerceProject{}); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC()
	for _, project := range []model.EcommerceProject{
		{ID: "owner-commerce-project", UserID: "owner", Name: "owned", Status: "draft", DraftJSON: "{}", PlanJSON: "{}", Revision: 1},
		{ID: "other-commerce-project", UserID: "other", Name: "foreign", Status: "draft", DraftJSON: "{}", PlanJSON: "{}", Revision: 1},
	} {
		if err := db.Create(&project).Error; err != nil {
			t.Fatal(err)
		}
	}
	tasks := []model.Task{
		{ID: "trusted-context-task", UserID: "owner", Type: "canvas_image", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"workbench"}}`},
		{ID: "legacy-agent-task", UserID: "owner", Type: "canvas_image", InputJSON: `{"metadata":{"source":"ecommerce-agent"}}`},
		{ID: "legacy-workspace-task", UserID: "owner", Type: "canvas_image", InputJSON: `{"metadata":{"source":"workbench","ecommerceWorkspace":true}}`},
		{ID: "legacy-project-column-task", UserID: "owner", ProjectID: "owner-commerce-project", Type: "canvas_image", InputJSON: `{}`},
		{ID: "legacy-project-metadata-task", UserID: "owner", Type: "canvas_image", InputJSON: `{"metadata":{"ecommerceProjectId":"owner-commerce-project"}}`},
		{ID: "ordinary-task", UserID: "owner", Type: "canvas_image", InputJSON: `{"metadata":{"source":"canvas"}}`},
		{ID: "foreign-task", UserID: "other", ProjectID: "other-commerce-project", Type: "canvas_image", InputJSON: `{"businessContext":{"scope":"ecommerce","version":1,"surface":"workbench"}}`},
	}
	if err := db.Create(&tasks).Error; err != nil {
		t.Fatal(err)
	}
	assets := []struct {
		id, kind, category, folderID, metadata string
	}{
		{"asset-context", "image", string(model.AssetCategoryMaterial), "folder-a", `{"taskId":"trusted-context-task"}`},
		{"asset-legacy", "image", string(model.AssetCategoryMaterial), "folder-a", `{"taskId":"legacy-agent-task"}`},
		{"asset-workspace", "text", string(model.AssetCategoryOther), "folder-b", `{"taskId":"legacy-workspace-task"}`},
		{"asset-project-column", "image", string(model.AssetCategoryMaterial), "folder-b", `{"taskId":"legacy-project-column-task"}`},
		{"asset-project-metadata", "text", string(model.AssetCategoryOther), "", `{"taskId":"legacy-project-metadata-task"}`},
		{"asset-ordinary", "image", string(model.AssetCategoryMaterial), "", `{"taskId":"ordinary-task"}`},
		{"asset-foreign-task", "image", string(model.AssetCategoryMaterial), "", `{"taskId":"foreign-task"}`},
		{"asset-foreign-project", "image", string(model.AssetCategoryMaterial), "", `{"ecommerceProjectId":"other-commerce-project"}`},
		{"asset-unlinked", "image", string(model.AssetCategoryMaterial), "", `{}`},
	}
	for index, item := range assets {
		asset := model.Asset{
			ID: item.id, UserID: "owner", Kind: item.kind, Category: model.AssetCategory(item.category),
			FolderID: item.folderID, Status: model.AssetVersionStatusConfirmed, Title: item.id,
			PayloadJSON: fmt.Sprintf(`{"metadata":%s}`, item.metadata),
			CreatedAt:   now, UpdatedAt: now.Add(time.Duration(index) * time.Second),
		}
		if err := db.Create(&asset).Error; err != nil {
			t.Fatal(err)
		}
	}

	page, total, err := repo.UserAssetsPage("owner", 2, 2, UserAssetPageFilter{Scope: "ecommerce"})
	if err != nil {
		t.Fatal(err)
	}
	if total != 5 || len(page) != 2 {
		t.Fatalf("scoped page total=%d rows=%d, want total 5 and page size 2", total, len(page))
	}
	for _, asset := range page {
		if asset.ID == "asset-ordinary" || asset.ID == "asset-foreign-task" || asset.ID == "asset-foreign-project" || asset.ID == "asset-unlinked" {
			t.Errorf("ecommerce page included unrelated or foreign-linked asset %q", asset.ID)
		}
	}

	kinds, categories, folders, err := repo.UserAssetFacets("owner", "", "ecommerce")
	if err != nil {
		t.Fatal(err)
	}
	assertFacetCounts(t, "kind", kinds, map[string]int64{"image": 3, "text": 2})
	assertFacetCounts(t, "category", categories, map[string]int64{string(model.AssetCategoryMaterial): 3, string(model.AssetCategoryOther): 2})
	assertFacetCounts(t, "folder", folders, map[string]int64{"folder-a": 2, "folder-b": 2, "": 1})

	// The new scope is opt-in; ordinary listing retains its prior user-owned result set.
	all, allTotal, err := repo.UserAssetsPage("owner", 1, 20, UserAssetPageFilter{})
	if err != nil {
		t.Fatal(err)
	}
	if allTotal != int64(len(assets)) || len(all) != len(assets) {
		t.Fatalf("unscoped page total=%d rows=%d, want %d", allTotal, len(all), len(assets))
	}
}

func assertFacetCounts(t *testing.T, name string, rows []UserAssetFacetRow, want map[string]int64) {
	t.Helper()
	got := make(map[string]int64, len(rows))
	for _, row := range rows {
		got[row.Key] = row.Count
	}
	if len(got) != len(want) {
		t.Fatalf("%s facets = %#v, want %#v", name, got, want)
	}
	for key, count := range want {
		if got[key] != count {
			t.Errorf("%s facet %q = %d, want %d (all %#v)", name, key, got[key], count, got)
		}
	}
}
