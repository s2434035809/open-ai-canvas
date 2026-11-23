package app

import (
	"encoding/json"
	"strings"
	"testing"

	agenttool "yingce/backend/internal/agent/tool"
	"yingce/backend/internal/model"
)

const designAgentTestDoc = `{"pages":[{"id":"page","name":"海报","width":800,"height":1000,"elements":[{"id":"image","kind":"image","x":0,"y":0,"width":800,"height":1000}]}]}`

func TestDesignAgentShellRunAndProfile(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	if err := db.Create(&model.DesignDocument{ID: "design-1", UserID: "user", Title: "海报", DocJSON: designAgentTestDoc, Revision: 3}).Error; err != nil {
		t.Fatal(err)
	}
	// Profile reads lazily create the shell before the first run.
	if _, err := s.CloudAgentProfile("user", "ds-design-1"); err != nil {
		t.Fatal(err)
	}
	before, err := s.repo.CanvasProjectForUser("user", "ds-design-1")
	if err != nil {
		t.Fatal(err)
	}
	if err := s.ensureCloudAgentDesignShell("user", "design-1"); err != nil {
		t.Fatal(err)
	}
	after, err := s.repo.CanvasProjectForUser("user", "ds-design-1")
	if err != nil || before.Revision != after.Revision {
		t.Fatalf("shell rewritten: %v", err)
	}
	if _, err := s.UpdateCloudAgentProfile("user", AgentProfileRequest{Scope: model.AgentProfileScopeCanvas, CanvasID: "ds-design-1", Content: "保持原图比例"}); err != nil {
		t.Fatal(err)
	}
	req := agentTestRequest()
	req.CanvasID = "ds-design-1"
	req.ContextScope = nil
	if _, err := s.CreateCloudAgentRun("user", req, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.ensureCloudAgentDesignShell("other", "design-1"); err == nil {
		t.Fatal("foreign design shell allowed")
	}
	// Existing shells never bypass the source document's ownership check.
	if err := db.Model(&model.DesignDocument{}).Where("id = ?", "design-1").Update("user_id", "other").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.CloudAgentProfile("user", "ds-design-1"); err == nil {
		t.Fatal("orphan shell bypassed ownership")
	}
}

func TestDesignAgentRegistryReadAndProposals(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	if err := db.Create(&model.DesignDocument{ID: "design-1", UserID: "user", DocJSON: designAgentTestDoc, Revision: 3}).Error; err != nil {
		t.Fatal(err)
	}
	req := agentTestRequest()
	req.CanvasID = "ds-design-1"
	req.ContextScope = nil
	for _, name := range []string{agenttool.DesignReadDocument, agenttool.DesignProposeLayouts} {
		if !cloudAgentToolAllowed(req, name) {
			t.Fatalf("design tool missing: %s", name)
		}
		ordinary := req
		ordinary.CanvasID = "ordinary"
		if cloudAgentToolAllowed(ordinary, name) {
			t.Fatalf("design tool leaked: %s", name)
		}
	}
	if cloudAgentToolAllowed(req, agenttool.DesignInspectImage) {
		t.Fatal("vision gate bypassed")
	}
	req.VisionEnabled = true
	if !cloudAgentToolAllowed(req, agenttool.DesignInspectImage) {
		t.Fatal("design vision unavailable")
	}
	state := &cloudAgentRuntime{Request: req, RuntimeRunID: "run"}
	call := cloudAgentCall{}
	call.Function.Name = agenttool.DesignReadDocument
	call.Function.Arguments = `{"pageId":"page"}`
	read, err := cloudAgentReadTool(s.repo, "user", state, call, s)
	if err != nil {
		t.Fatal(err)
	}
	if read.(map[string]any)["revision"] != int64(3) {
		t.Fatal("document revision lost")
	}
	call.Function.Name = agenttool.DesignProposeLayouts
	call.Function.Arguments = `{"pageId":"page","options":[{"name":"方案一","elements":[{"elementId":"image","x":10,"width":780}]},{"name":"方案二","elements":[{"kind":"text","text":"标题","x":20,"y":20,"width":200,"height":60}]}]}`
	if _, err := cloudAgentReadTool(s.repo, "user", state, call, s); err != nil {
		t.Fatal(err)
	}
	var proposal map[string]any
	for _, event := range state.Events {
		if event.Type == "design_layouts_proposed" {
			body, err := json.Marshal(event.Payload)
			if err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal(body, &proposal); err != nil {
				t.Fatal(err)
			}
		}
	}
	if proposal["documentId"] != "design-1" || proposal["pageId"] != "page" || len(proposal["options"].([]any)) != 2 {
		t.Fatal("layout event payload lost")
	}
	meta, err := s.repo.GetDesignDocument("user", "design-1")
	if err != nil || meta.Revision != 3 || meta.DocJSON != designAgentTestDoc {
		t.Fatal("proposal mutated source")
	}
	call.Function.Arguments = `{"pageId":"page","options":[{"name":"一","elements":[{"elementId":"foreign"}]},{"name":"二","elements":[{"elementId":"image","x":900}]}]}`
	if _, err := cloudAgentReadTool(s.repo, "user", state, call, s); err == nil {
		t.Fatal("invalid proposal accepted")
	}
	call.Function.Name = agenttool.DesignInspectImage
	call.Function.Arguments = `{"elementId":"image"}`
	if _, err := s.prepareCloudAgentImageInspection("user", req.CanvasID, state, call); err == nil {
		t.Fatal("unuploaded image accepted")
	}
}

func TestDesignAgentInspectionUsesOwnedImagePipeline(t *testing.T) {
	s, db, _ := cloudAgentVisionFixture(t)
	doc := strings.Replace(designAgentTestDoc, `"kind":"image"`, `"kind":"image","assetId":"resource:ref-one"`, 1)
	if err := db.Create(&model.DesignDocument{ID: "design-vision", UserID: "user", DocJSON: doc, Revision: 2}).Error; err != nil {
		t.Fatal(err)
	}
	req := agentTestRequest()
	req.CanvasID, req.ContextScope, req.VisionEnabled = "ds-design-vision", nil, true
	state := &cloudAgentRuntime{Request: req}
	call := cloudAgentStoryboardCall(t, agenttool.DesignInspectImage, "design-inspect", map[string]any{"elementId": "image"})
	result, err := s.prepareCloudAgentImageInspection("user", req.CanvasID, state, call)
	if err != nil {
		t.Fatal(err)
	}
	inspection := result.(cloudAgentImageInspection)
	if inspection.ImageURL != "resource:ref-one" || inspection.Receipt["elementId"] != "image" {
		t.Fatalf("inspection lost design resource: %+v", inspection)
	}
	canonical := canonicalAgentRequest{ToolChoice: "auto", Messages: []map[string]any{{"role": "user", "content": cloudAgentImageContentParts(inspection)}}}
	refs, err := s.cloudAgentImageReferences("user", req, &canonical)
	if err != nil || len(refs) != 1 || refs[0].StorageKey != "resource:ref-one" {
		t.Fatalf("design image did not enter vision pipeline: %v, %+v", err, refs)
	}
	if err := db.Model(&model.Resource{}).Where("id = ?", "ref-one").Update("user_id", "other").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.prepareCloudAgentImageInspection("user", req.CanvasID, state, call); err == nil {
		t.Fatal("foreign image accepted")
	}
}
