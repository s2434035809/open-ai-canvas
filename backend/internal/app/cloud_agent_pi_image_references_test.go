package app

import "testing"

// 复现：canvas_inspect_image 看图后下一次模型调用报「模型协议引用了未获准的图片」。
func TestCloudAgentPiStepImageReferencesSatisfyPlaceholderPreflight(t *testing.T) {
	s, _, _ := cloudAgentVisionFixture(t)
	state := cloudAgentRuntime{Request: agentTestRequest()}
	state.Request.VisionEnabled = true
	call := cloudAgentStoryboardCall(t, "canvas_inspect_image", "inspect-cat", map[string]any{"nodeId": "cat"})
	result, err := s.prepareCloudAgentImageInspection("user", "agent-canvas", &state, call)
	if err != nil {
		t.Fatal(err)
	}
	history := []map[string]any{
		{"role": "user", "content": "参考左侧素材"},
		{"role": "user", "content": cloudAgentImageContentParts(result.(cloudAgentImageInspection))},
	}

	// 不带清单时预检拒绝，复现修复前的失败。
	bare := canonicalAgentRequest{ToolChoice: "auto", Messages: history}
	if err := validateAgentResourcePlaceholders(canvasGenerationInput{Mode: "text", AgentRequests: &agentToolRequests{Canonical: &bare}}); err == nil {
		t.Fatal("placeholder without approved references passed preflight")
	}

	canonical := canonicalAgentRequest{ToolChoice: "auto", Messages: history}
	references, err := s.cloudAgentPiStepImageReferences("user", state.Request, &canonical)
	if err != nil {
		t.Fatal(err)
	}
	if len(references) != 1 {
		t.Fatalf("references = %#v, want the inspected image", references)
	}
	input := canvasGenerationInput{Mode: "text", ReferenceImages: references, AgentRequests: &agentToolRequests{Canonical: &canonical}}
	if err := validateAgentResourcePlaceholders(input); err != nil {
		t.Fatalf("preflight still rejects the inspected image: %v", err)
	}

	// 没有图片的历史不产生清单，也不报错。
	plain := canonicalAgentRequest{ToolChoice: "auto", Messages: history[:1]}
	if refs, err := s.cloudAgentPiStepImageReferences("user", state.Request, &plain); err != nil || len(refs) != 0 {
		t.Fatalf("text-only history: refs=%#v err=%v", refs, err)
	}
}

func TestCloudAgentPiAttachInspectedImagesFromNativePiHistory(t *testing.T) {
	callID := "inspect-cat-call"
	inspection := cloudAgentImageInspection{
		Receipt:  map[string]any{"nodeId": "cat", "title": "猫咪", "purpose": "查看细节"},
		ImageURL: "resource:cat-resource-id",
	}
	state := cloudAgentRuntime{}
	state.bindInspectedImages(callID, []cloudAgentImageInspection{inspection})

	// Pi 原生会话历史只有 assistant tool_call 与 tool receipt 纯文本消息，不含图片
	piNativeMessages := []map[string]any{
		{"role": "user", "content": "帮我看看这张图"},
		{"role": "assistant", "tool_calls": []map[string]any{{"id": callID, "type": "function", "function": map[string]any{"name": "canvas_inspect_image", "arguments": `{"nodeId":"cat"}`}}}},
		{"role": "tool", "tool_call_id": callID, "content": `{"nodeId":"cat","title":"猫咪"}`},
	}
	canonical := canonicalAgentRequest{ToolChoice: "auto", Messages: piNativeMessages}

	// 执行补齐
	cloudAgentPiAttachInspectedImages(&state, &canonical)
	if len(canonical.Messages) != 4 {
		t.Fatalf("messages count = %d, want 4", len(canonical.Messages))
	}
	lastMsg := canonical.Messages[3]
	if lastMsg["role"] != "user" {
		t.Fatalf("last message role = %v, want user", lastMsg["role"])
	}
	nodes := cloudAgentImageMessageNodeIDs(lastMsg)
	if len(nodes) != 1 || nodes[0] != "cat" {
		t.Fatalf("inspected nodes = %#v, want ['cat']", nodes)
	}

	// 验证包含图片 URL
	parts, ok := lastMsg["content"].([]any)
	if !ok || len(parts) != 2 {
		t.Fatalf("parts = %#v, want 2 parts", parts)
	}
	imgPart, _ := parts[1].(map[string]any)
	imgUrl, _ := imgPart["image_url"].(map[string]any)
	if imgUrl["url"] != "resource:cat-resource-id" {
		t.Fatalf("image_url = %v, want resource:cat-resource-id", imgUrl["url"])
	}

	// 再次调用不会重复附加
	cloudAgentPiAttachInspectedImages(&state, &canonical)
	if len(canonical.Messages) != 4 {
		t.Fatalf("duplicate attachment occurred: len = %d", len(canonical.Messages))
	}
}
