package app

import (
	"encoding/json"
	"strings"
	"testing"

	"yingce/backend/internal/model"
)

func TestTrustedEcommerceMediaDoesNotDependOnGenericWorkbenchSwitches(t *testing.T) {
	svc, _, _, _ := ecommerceCreationTestService(t)
	features := defaultFeatureAvailability()
	features.EcommerceEnabled = true
	features.EcommerceVideoEnabled = true
	features.ImageWorkbenchEnabled = false
	features.VideoWorkbenchEnabled = false
	saveAdmissionFeatures(t, svc, features)

	for _, tc := range []struct {
		name, kind, taskType string
	}{
		{name: "image", kind: WorkbenchKindImage, taskType: "canvas_image"},
		{name: "video", kind: WorkbenchKindVideo, taskType: "canvas_video"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := map[string]any{
				"mode":            tc.kind,
				"businessContext": ecommerceTaskBusinessContext("workbench"),
			}
			if err := svc.requireTaskGenerationFeatures("user", "", tc.taskType, "", tc.kind, input); err != nil {
				t.Fatalf("trusted ecommerce task was blocked by generic workbench switch: %v", err)
			}
		})
	}

	// An ordinary workbench request must still obey the generic switch.
	if err := svc.requireTaskGenerationFeatures("user", "", "canvas_image", "", WorkbenchKindImage, map[string]any{"mode": "image"}); err == nil || !strings.Contains(err.Error(), "生图") {
		t.Fatalf("generic image workbench request bypassed its feature switch: %v", err)
	}

	features.EcommerceVideoEnabled = false
	saveAdmissionFeatures(t, svc, features)
	if err := svc.requireTaskGenerationFeatures("user", "", "canvas_video", "", WorkbenchKindVideo, map[string]any{
		"mode":            "video",
		"businessContext": ecommerceTaskBusinessContext("workbench"),
	}); err == nil || !strings.Contains(err.Error(), "电商视频") {
		t.Fatalf("closed ecommerce-video feature admitted a trusted video task: %v", err)
	}
}

func TestPublicCreateTaskCannotForgeEcommerceBusinessContext(t *testing.T) {
	svc, _, _, _ := ecommerceCreationTestService(t)
	req := creationTextRequest()
	req.Input["businessContext"] = ecommerceTaskBusinessContext("canvas")
	if _, err := svc.CreateTask("user", req); err == nil || !strings.Contains(err.Error(), "业务来源由服务端设置") {
		t.Fatalf("public task creation accepted caller-supplied business context: %v", err)
	}
}

func TestEcommerceWorkbenchAndBatchCreatePersistTrustedContextWithGenericSwitchesOff(t *testing.T) {
	svc, _, request := executionFixture(t)
	features := defaultFeatureAvailability()
	features.EcommerceEnabled = true
	features.EcommerceVideoEnabled = true
	features.ImageWorkbenchEnabled = false
	features.VideoWorkbenchEnabled = false
	saveAdmissionFeatures(t, svc, features)

	request.Image.Prompt = "测试商品图"
	task, err := svc.CreateEcommerceWorkbenchTask("user", request.Image, "", "")
	if err != nil {
		t.Fatalf("dedicated ecommerce workbench rejected its own image request: %v", err)
	}
	assertEcommerceTaskContext(t, svc, task.ID, "workbench")

	batch, err := svc.StartEcommerceBatchExecution("user", EcommerceBatchExecutionRequest{
		ID: "shop-edit-independent-001", Kind: "shop-edit", Title: "批量测试",
		ClientState: json.RawMessage(`{"source":"shop-edit"}`),
		Jobs:        []EcommerceBatchJobRequest{{Key: "main", Request: request.Image}},
	})
	if err != nil {
		t.Fatalf("ecommerce batch admission depended on generic image workbench: %v", err)
	}
	batch = executionAdvance(t, svc, batch.ID)
	batchRun := executionDraft(t, batch).Execution
	if batchRun == nil || len(batchRun.Jobs) != 1 || batchRun.Jobs[0].TaskID == "" {
		t.Fatalf("batch image task was not created: %+v", batchRun)
	}
	assertEcommerceTaskContext(t, svc, batchRun.Jobs[0].TaskID, "execution")
}

func TestEcommerceExecutionPersistsTrustedContextWithGenericSwitchesOff(t *testing.T) {
	svc, db, req := executionFixture(t)
	features := defaultFeatureAvailability()
	features.EcommerceEnabled = true
	features.EcommerceVideoEnabled = true
	features.ImageWorkbenchEnabled = false
	features.VideoWorkbenchEnabled = false
	saveAdmissionFeatures(t, svc, features)

	project, err := svc.StartEcommerceExecution("user", req)
	if err != nil {
		t.Fatal(err)
	}
	project = executionAdvance(t, svc, project.ID)
	plannerID := executionDraft(t, project).PlanningTaskID
	if plannerID == "" {
		t.Fatalf("planner was not created: %s", project.DraftJSON)
	}
	assertEcommerceTaskContext(t, svc, plannerID, "planning")
	executionPlan(t, db, plannerID)
	project = executionAdvance(t, svc, project.ID)
	for range 3 {
		project = executionAdvance(t, svc, project.ID)
	}
	var plan model.EcommercePlan
	if err := json.Unmarshal([]byte(project.PlanJSON), &plan); err != nil {
		t.Fatal(err)
	}
	if len(plan.Images) == 0 || plan.Images[0].TaskID == "" {
		t.Fatalf("image execution task was not admitted: %s", project.PlanJSON)
	}
	assertEcommerceTaskContext(t, svc, plan.Images[0].TaskID, "execution")
}

func assertEcommerceTaskContext(t *testing.T, svc *Service, taskID, wantSurface string) {
	t.Helper()
	task, err := svc.repo.TaskForUser("user", taskID)
	if err != nil {
		t.Fatal(err)
	}
	var input map[string]any
	if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
		t.Fatal(err)
	}
	if !isEcommerceBusinessTask(input) {
		t.Fatalf("task %s lost trusted ecommerce context: %s", taskID, task.InputJSON)
	}
	context, ok := input["businessContext"].(map[string]any)
	if !ok || context["surface"] != wantSurface {
		t.Fatalf("task %s context = %#v, want surface %q", taskID, input["businessContext"], wantSurface)
	}
}
