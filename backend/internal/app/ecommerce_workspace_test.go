package app

import (
	"encoding/json"
	"strings"
	"testing"

	"yingce/backend/internal/model"
)

func TestEcommerceWorkspaceTaskAdmissionNeedsEnabledCommerceAndMedia(t *testing.T) {
	for _, tc := range []struct {
		name, taskType, mode, want             string
		ecommerce, image, video, commerceVideo bool
	}{
		{name: "commerce disabled", taskType: "canvas_image", mode: "image", image: true, want: "电商创作"},
		{name: "image disabled", taskType: "canvas_image", mode: "image", ecommerce: true, want: "生图"},
		{name: "image enabled", taskType: "canvas_image", mode: "image", ecommerce: true, image: true},
		{name: "commerce video disabled", taskType: "canvas_video", mode: "video", ecommerce: true, video: true, want: "电商视频"},
		{name: "video workbench disabled", taskType: "canvas_video", mode: "video", ecommerce: true, commerceVideo: true, want: "视频暂未开放"},
		{name: "video enabled", taskType: "canvas_video", mode: "video", ecommerce: true, video: true, commerceVideo: true},
		{name: "video mode cannot weaken admission", taskType: "canvas_text", mode: "video", ecommerce: true, video: true, want: "电商视频"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			svc, _, _, _ := ecommerceCreationTestService(t)
			features := defaultFeatureAvailability()
			features.EcommerceEnabled, features.EcommerceVideoEnabled = tc.ecommerce, tc.commerceVideo
			features.ImageWorkbenchEnabled, features.VideoWorkbenchEnabled = tc.image, tc.video
			saveAdmissionFeatures(t, svc, features)
			err := svc.requireTaskGenerationFeatures("user", "", tc.taskType, "", "", map[string]any{
				"mode": tc.mode, "metadata": map[string]any{"source": "canvas", "ecommerceWorkspace": true},
			})
			if tc.want == "" && err != nil || tc.want != "" && (err == nil || !strings.Contains(err.Error(), tc.want)) {
				t.Fatalf("admission=%v want=%q", err, tc.want)
			}
		})
	}
}

func TestEcommerceWorkspaceCannotReplaceOwnedAgentProject(t *testing.T) {
	svc, _, _, _ := ecommerceCreationTestService(t)
	err := svc.requireTaskGenerationFeatures("user", "", "canvas_text", "text", "", map[string]any{
		"mode": "text", "metadata": map[string]any{"source": "ecommerce-agent", "stage": "planning", "ecommerceWorkspace": true},
	})
	if err == nil || !strings.Contains(err.Error(), "必须关联") {
		t.Fatalf("workspace marker bypassed agent project ownership: %v", err)
	}
}

func TestEcommerceWorkspaceCreateTaskPersistsGateForWorkerAndRetry(t *testing.T) {
	svc, db, _, _ := ecommerceCreationTestService(t)
	req := creationTextRequest()
	req.Input["metadata"] = map[string]any{"source": "canvas", "ecommerceWorkspace": true}
	task, err := svc.CreateTask("user", req)
	if err != nil {
		t.Fatal(err)
	}
	stored, err := svc.repo.TaskForUser("user", task.ID)
	if err != nil {
		t.Fatal(err)
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(stored.InputJSON), &input); err != nil {
		t.Fatal(err)
	}
	metadata, _ := input["metadata"].(map[string]any)
	if metadata["source"] != "canvas" || metadata["ecommerceWorkspace"] != true {
		t.Fatalf("workspace identity was not persisted: %+v", metadata)
	}
	saveAdmissionFeatures(t, svc, defaultFeatureAvailability())
	if _, err := svc.CreateTask("user", req); err == nil || !strings.Contains(err.Error(), "电商创作") {
		t.Fatalf("disabled commerce admitted workspace task: %v", err)
	}
	if err := svc.requireTaskGenerationFeatures("user", stored.ProjectID, stored.Type, stored.Operation, stored.WorkbenchKind, input); err == nil || !strings.Contains(err.Error(), "电商创作") {
		t.Fatalf("worker input lost commerce gate: %v", err)
	}
	if err := db.Model(&model.Task{}).Where("id = ?", stored.ID).Update("status", model.TaskStatusFailed).Error; err != nil {
		t.Fatal(err)
	}
	if _, err := svc.RetryTask("user", stored.ID); err == nil || !strings.Contains(err.Error(), "电商创作") {
		t.Fatalf("retry bypassed disabled commerce: %v", err)
	}
}

func TestEcommerceWorkspaceWorkbenchBridgePreservesNativeSource(t *testing.T) {
	svc, _, request := executionFixture(t)
	request.Image.EcommerceWorkspace = true
	request.Image.Prompt = "商品图片"
	task, err := svc.CreateWorkbenchTask("user", request.Image, "", "")
	if err != nil {
		t.Fatal(err)
	}
	stored, err := svc.repo.TaskForUser("user", task.ID)
	if err != nil {
		t.Fatal(err)
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(stored.InputJSON), &input); err != nil {
		t.Fatal(err)
	}
	metadata, _ := input["metadata"].(map[string]any)
	if stored.WorkbenchKind != "image" || metadata["source"] != "workbench" || metadata["ecommerceWorkspace"] != true || metadata["ecommerceProjectId"] != nil {
		t.Fatalf("native history scope or commerce marker changed: task=%+v metadata=%+v", stored, metadata)
	}
	features := defaultFeatureAvailability()
	features.ImageWorkbenchEnabled = true
	saveAdmissionFeatures(t, svc, features)
	if _, err := svc.CreateWorkbenchTask("user", request.Image, "", ""); err == nil || !strings.Contains(err.Error(), "电商创作") {
		t.Fatalf("bridge bypassed disabled commerce: %v", err)
	}
}
