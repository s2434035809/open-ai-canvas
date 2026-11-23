package app

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"yingce/backend/internal/model"
)

func requireTaskAdmissionStatus(t *testing.T, err error, status int) {
	t.Helper()
	var appErr *AppError
	if !errors.As(err, &appErr) || appErr.Status != status {
		t.Fatalf("task admission error = %T %v, want status %d", err, err, status)
	}
}

func TestDesignStudioTaskAdmission(t *testing.T) {
	svc, admin, user, other := creativeApplicationPackageTestService(t)
	input := func(id, mode string) map[string]any {
		return map[string]any{"mode": mode, "metadata": map[string]any{"pluginId": id}}
	}
	image := input(PluginDesignStudio, "image")
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_image", image), http.StatusForbidden)
	pkg := creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(PluginDesignStudio, "0.1.0"))
	if _, err := svc.InstallPluginForAdmin(admin, pkg, PluginDesignStudio+".yingce-plugin"); err != nil {
		t.Fatal(err)
	}
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_image", image), http.StatusForbidden)
	if _, err := svc.SetUserPluginEnabled(user, PluginDesignStudio, true); err != nil {
		t.Fatal(err)
	}
	for _, mode := range []string{"text", "image", "video", "audio"} {
		t.Run(mode, func(t *testing.T) {
			payload, taskType := input(PluginDesignStudio, mode), "canvas_"+mode
			if err := svc.requireCreativePluginTask(user.ID, taskType, payload); err != nil {
				t.Fatalf("enabled application rejected: %v", err)
			}
			requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(other.ID, taskType, payload), http.StatusForbidden)
			requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, mode, payload), http.StatusBadRequest)
		})
	}
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_video", image), http.StatusBadRequest)
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_unknown", input(PluginDesignStudio, "unknown")), http.StatusBadRequest)
	if _, err := svc.SetPluginPlatformAvailability(admin, PluginDesignStudio, false); err != nil {
		t.Fatal(err)
	}
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_image", image), http.StatusForbidden)
	if _, err := svc.SetPluginPlatformAvailability(admin, PluginDesignStudio, true); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetUserPluginEnabled(user, PluginDesignStudio, false); err != nil {
		t.Fatal(err)
	}
	requireTaskAdmissionStatus(t, svc.requireCreativePluginTask(user.ID, "canvas_image", image), http.StatusForbidden)
	for _, payload := range []map[string]any{nil, input("image-tools", "image"), input("unknown-host-tool", "text")} {
		if err := svc.requireCreativePluginTask(user.ID, "host-task", payload); err != nil {
			t.Fatalf("host admission changed: %v", err)
		}
	}
}

func TestCreateDesignStudioTaskUsesHostQueueAndBilling(t *testing.T) {
	svc, db, _, _ := creationTestService(t)
	center, err := newPluginRuntime(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	svc.pluginRuntime = center
	user := &model.User{ID: "user", Role: model.UserRoleUser}
	admin := &model.User{ID: "creative-package-admin", Role: model.UserRoleAdmin}
	req := creationTextRequest()
	req.Input["metadata"] = map[string]string{"pluginId": PluginDesignStudio, "subModule": "suite"}
	_, err = svc.CreateTask(user.ID, req)
	requireTaskAdmissionStatus(t, err, http.StatusForbidden)
	pkg := creativeApplicationPackageTestBytes(t, creativeApplicationPackageTestManifest(PluginDesignStudio, "0.1.0"))
	if _, err := svc.InstallPluginForAdmin(admin, pkg, PluginDesignStudio+".yingce-plugin"); err != nil {
		t.Fatal(err)
	}
	if _, err := svc.SetUserPluginEnabled(user, PluginDesignStudio, true); err != nil {
		t.Fatal(err)
	}
	task, err := svc.CreateTask(user.ID, req)
	if err != nil {
		t.Fatal(err)
	}
	if task.Status != model.TaskStatusQueued {
		t.Fatalf("task status = %s, want queued", task.Status)
	}
	var stored model.Task
	if err := db.First(&stored, "id = ?", task.ID).Error; err != nil {
		t.Fatal(err)
	}
	var input struct {
		Metadata map[string]string `json:"metadata"`
	}
	if err := json.Unmarshal([]byte(stored.InputJSON), &input); err != nil {
		t.Fatal(err)
	}
	if input.Metadata["pluginId"] != PluginDesignStudio || input.Metadata["subModule"] != "suite" {
		t.Fatalf("stored task metadata = %#v", input.Metadata)
	}
	var order model.BillingOrder
	if err := db.First(&order, "task_id = ?", task.ID).Error; err != nil {
		t.Fatal(err)
	}
	if order.AmountMicrocredits != 100 {
		t.Fatalf("host billing reserved %d microcredits, want 100", order.AmountMicrocredits)
	}
}
