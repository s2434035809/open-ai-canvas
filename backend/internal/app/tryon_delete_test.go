package app

import (
	"testing"

	"yingce/backend/internal/model"
)

func TestDeleteTryOnBatchIsAtomicAndScopedToOwnedImageTasks(t *testing.T) {
	for _, scenario := range []string{"completed", "running", "queued", "foreign", "rollback", "disabled"} {
		t.Run(scenario, func(t *testing.T) {
			svc, db, _ := newResourceDeletionTestService(t)
			features := defaultFeatureAvailability()
			features.EcommerceEnabled = scenario != "disabled"
			saveAdmissionFeatures(t, svc, features)
			status := model.TaskStatusSucceeded
			if scenario == "running" {
				status = model.TaskStatusRunning
			}
			if scenario == "queued" {
				status = model.TaskStatusQueued
			}
			const batchID = "tryon_outfit_batch123"
			const input = `{"metadata":{"workbench":{"batch":{"id":"tryon_outfit_batch123"}}}}`
			for _, record := range []any{
				&model.Task{ID: "batch-task", UserID: "user-1", WorkbenchKind: "image", Status: status, InputJSON: input},
				&model.Task{ID: "foreign-task", UserID: "user-2", WorkbenchKind: "image", Status: model.TaskStatusSucceeded, InputJSON: input},
				&model.Task{ID: "video-task", UserID: "user-1", WorkbenchKind: "video", Status: model.TaskStatusSucceeded, InputJSON: input},
				&model.Task{ID: "other-batch-task", UserID: "user-1", WorkbenchKind: "image", Status: model.TaskStatusSucceeded, InputJSON: `{}`},
				&model.Asset{ID: "batch-asset", UserID: "user-1", PayloadJSON: `{"metadata":{"taskId":"batch-task"},"data":{"storageKey":"resource:batch-resource"}}`},
				&model.Resource{ID: "batch-resource", UserID: "user-1", Status: model.ResourceStatusReady, Provider: "unsupported-test-provider", ObjectKey: "batch.png"},
				&model.TaskLog{ID: "batch-log", UserID: "user-1", TaskID: "batch-task"},
				&model.Result{ID: "batch-result", UserID: "user-1", TaskID: "batch-task"},
				&model.TaskTextDelta{ID: "batch-delta", UserID: "user-1", TaskID: "batch-task", Sequence: 1},
				&model.BillingOrder{ID: "batch-bill", UserID: "user-1", TaskID: "batch-task", IdempotencyKey: "batch-bill-key"},
			} {
				if err := db.Create(record).Error; err != nil {
					t.Fatal(err)
				}
			}
			if scenario == "rollback" {
				if err := db.Exec(`CREATE TRIGGER reject_tryon_task_delete BEFORE DELETE ON tasks BEGIN SELECT RAISE(ABORT, 'injected failure'); END`).Error; err != nil {
					t.Fatal(err)
				}
			}
			user := "user-1"
			if scenario == "foreign" {
				user = "user-3"
			}
			ids, err := svc.DeleteTryOnBatch(user, batchID)
			if wantSuccess := scenario == "completed" || scenario == "foreign"; (err == nil) != wantSuccess {
				t.Fatalf("delete error=%v", err)
			}
			want := int64(1)
			if scenario == "completed" {
				want = 0
				if len(ids) != 1 || ids[0] != "batch-asset" {
					t.Fatalf("deleted assets=%v", ids)
				}
			}
			if scenario == "foreign" && len(ids) != 0 {
				t.Fatalf("foreign deletion leaked assets=%v", ids)
			}
			for _, check := range []struct {
				record any
				id     string
				count  int64
			}{
				{&model.Task{}, "batch-task", want}, {&model.Asset{}, "batch-asset", want}, {&model.Resource{}, "batch-resource", want},
				{&model.TaskLog{}, "batch-log", want}, {&model.Result{}, "batch-result", want}, {&model.TaskTextDelta{}, "batch-delta", want},
				{&model.Task{}, "foreign-task", 1}, {&model.Task{}, "video-task", 1}, {&model.Task{}, "other-batch-task", 1}, {&model.BillingOrder{}, "batch-bill", 1},
			} {
				var count int64
				if err := db.Model(check.record).Where("id = ?", check.id).Count(&count).Error; err != nil || count != check.count {
					t.Fatalf("record %s count=%d want=%d err=%v", check.id, count, check.count, err)
				}
			}
			if scenario == "rollback" {
				var count int64
				if err := db.Model(&model.ResourceDeletionJob{}).Count(&count).Error; err != nil || count != 0 {
					t.Fatalf("rollback left deletion outbox jobs=%d err=%v", count, err)
				}
			}
		})
	}
}

func TestDeleteTryOnBatchRejectsInvalidBatchID(t *testing.T) {
	svc, _, _ := newResourceDeletionTestService(t)
	for _, id := range []string{"", "tryon_unknown_batch123", "tryon_outfit_", "tryon_outfit_batch-123", "other_outfit_batch123"} {
		if _, err := svc.DeleteTryOnBatch("user-1", id); err == nil {
			t.Fatalf("invalid batch %q accepted", id)
		}
	}
}
