package app

import "encoding/json"

// This context is only stamped by ecommerce service boundaries. CreateTask
// rejects the reserved field from public input; retry and workers read it back.
func ecommerceTaskBusinessContext(surface string) map[string]any {
	return map[string]any{"scope": "ecommerce", "version": 1, "surface": surface}
}

func isEcommerceBusinessTask(input map[string]any) bool {
	context, _ := input["businessContext"].(map[string]any)
	if stringValue(context["scope"]) != "ecommerce" {
		return false
	}
	switch context["version"] {
	case 1, float64(1), json.Number("1"):
	default:
		return false
	}
	switch stringValue(context["surface"]) {
	case "workbench", "canvas", "planning", "execution":
		return true
	default:
		return false
	}
}
