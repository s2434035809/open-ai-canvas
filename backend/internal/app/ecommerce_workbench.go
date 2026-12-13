package app

import (
	"strings"

	"yingce/backend/internal/model"
)

func isEcommerceWorkbenchTool(id, categoryID string) bool {
	if categoryID == "ecommerce" || categoryID == "product" {
		return true
	}
	switch id {
	case "354031b5-c2cc-5688-9c16-8f84c82c0f65", "90d8f5d7-da51-541e-b03a-066d54793821",
		"d2d7d137-5e1f-5391-b343-453e6db5c71e", "0361faa9-520d-5105-80bd-f029a6d2755e",
		"c4c9c0fe-41cb-5730-991e-418e51843c0c", "2d51cf32-d098-5e8c-b93d-6903f2b07ca8",
		"41125721-244f-5d8f-a412-60afdc549ee7":
		return true
	default:
		return false
	}
}

func (s *Service) requireEcommerceWorkbenchTool(kind, id string) error {
	if id = strings.TrimSpace(id); id == "" {
		return nil
	}
	tool, err := s.repo.WorkbenchTool(id)
	if err != nil || !tool.Enabled || tool.Kind != kind || !isEcommerceWorkbenchTool(tool.ID, tool.CategoryID) {
		return BadAuthRequest("所选工具不属于当前电商工作台或已停用")
	}
	return nil
}

func (s *Service) EcommerceWorkbenchTools(kind string) ([]WorkbenchToolView, error) {
	if kind != WorkbenchKindImage && kind != WorkbenchKindVideo {
		return nil, BadAuthRequest("工作台类型无效")
	}
	if err := s.RequireFeature(FeatureEcommerce); err != nil {
		return nil, err
	}
	if kind == WorkbenchKindVideo {
		if err := s.RequireFeature(FeatureEcommerceVideo); err != nil {
			return nil, err
		}
	}
	tools, err := s.workbenchDomain().PublicTools(kind)
	if err != nil {
		return nil, err
	}
	result := make([]WorkbenchToolView, 0, len(tools))
	for _, tool := range tools {
		if isEcommerceWorkbenchTool(tool.ID, tool.CategoryID) {
			result = append(result, tool)
		}
	}
	return result, nil
}

func (s *Service) CreateEcommerceWorkbenchTask(userID string, req WorkbenchTaskInput, traceID, requestID string) (*model.Task, error) {
	return s.createWorkbenchTaskWithContext(userID, req, traceID, requestID, nil, "workbench")
}

func (s *Service) createEcommerceExecutionTask(userID string, req WorkbenchTaskInput, prepare *creationTaskPreparation) (*model.Task, error) {
	return s.createWorkbenchTaskWithContext(userID, req, "", "", prepare, "execution")
}

func (s *Service) EcommerceWorkbenchTasks(userID, kind string, activeOnly bool, limit int) ([]TaskSummary, error) {
	if kind != WorkbenchKindImage && kind != WorkbenchKindVideo {
		return nil, BadAuthRequest("工作台类型无效")
	}
	return s.TasksWithOptions(userID, TaskListOptions{Limit: limit, ActiveOnly: activeOnly, WorkbenchKind: kind, WorkbenchScope: "ecommerce"})
}

func (s *Service) CreateEcommerceTask(userID string, req CreateTaskRequest) (*model.Task, error) {
	if err := s.RequireFeature(FeatureEcommerce); err != nil {
		return nil, err
	}
	mode := stringValue(req.Input["mode"])
	metadata, _ := req.Input["metadata"].(map[string]any)
	switch {
	case req.Type == "canvas_image" && mode == "image", req.Type == "canvas_video" && mode == "video":
		toolID := stringValue(metadata["workbenchToolId"])
		if snapshot, ok := metadata["workbench"].(map[string]any); ok {
			if id := stringValue(snapshot["toolId"]); id != "" {
				if toolID != "" && toolID != id {
					return nil, BadAuthRequest("工具来源与工作台快照不一致")
				}
				toolID = id
			}
		}
		if err := s.requireEcommerceWorkbenchTool(mode, toolID); err != nil {
			return nil, err
		}
	case req.Type == "canvas_text" && mode == "text":
		source, stage := stringValue(metadata["source"]), stringValue(metadata["stage"])
		switch {
		case source == "ecommerce-agent" && stage == ecommercePackageRecognitionStage:
		case source == "ecommerce-agent" && (stage == "planning" || stage == "creative-directions" || stage == "product-understanding"):
			return s.CreateEcommercePlanningTask(userID, req.ProjectID, req)
		case source == "ecommerce-tryon" && stage == "tryon-planning":
			if err := s.RequireEcommerceTryOn(userID, stringValue(metadata["tryonFunction"])); err != nil {
				return nil, err
			}
		default:
			return nil, BadAuthRequest("电商文本入口只接收商品识别、商品策划或换装分析任务")
		}
	default:
		return nil, BadAuthRequest("电商任务类型与生成模式不匹配")
	}
	req.ecommerceSurface = "canvas"
	return s.CreateTask(userID, req)
}
