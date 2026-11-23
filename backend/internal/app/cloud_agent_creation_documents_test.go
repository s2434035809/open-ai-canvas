package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gorm.io/gorm"
	"yingce/backend/internal/model"
)

func putCreationDocument(t *testing.T, s *Service, db *gorm.DB, id, userID, mimeType, content string, status model.ResourceStatus) {
	t.Helper()
	key := "users/" + userID + "/file/" + id
	resource := model.Resource{ID: id, UserID: userID, Kind: "file", Status: status, Provider: "local", ObjectKey: key, MimeType: mimeType, Size: int64(len(content))}
	if err := db.Create(&resource).Error; err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(s.dataDir, "resources", key)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestCreationDocumentAllowsOnlySmallPlainTextFormats(t *testing.T) {
	for _, mimeType := range []string{"text/plain", "text/markdown", "text/csv"} {
		t.Run(mimeType, func(t *testing.T) {
			s, db, _, _ := creationTestService(t)
			content := "说明\n内容"
			putCreationDocument(t, s, db, "doc", "user", mimeType, content, model.ResourceStatusReady)
			got, gotMIME, err := s.readCloudAgentCreationDocument("user", CloudAgentAttachment{ResourceID: "doc", Kind: "file"})
			if err != nil || got != content || gotMIME != mimeType {
				t.Fatalf("document read failed: mime=%q text=%q err=%v", gotMIME, got, err)
			}
		})
	}
}

func TestCreationDocumentRejectsInvalidContentAndOwnership(t *testing.T) {
	tests := []struct {
		name, mimeType, content string
		status                  model.ResourceStatus
		userID                  string
	}{
		{name: "unsupported mime", mimeType: "text/html", content: "<p>bad</p>", status: model.ResourceStatusReady, userID: "user"},
		{name: "oversized bytes", mimeType: "text/plain", content: strings.Repeat("x", cloudAgentCreationDocumentMaxBytes+1), status: model.ResourceStatusReady, userID: "user"},
		{name: "oversized characters", mimeType: "text/plain", content: strings.Repeat("界", cloudAgentCreationDocumentMaxRunes+1), status: model.ResourceStatusReady, userID: "user"},
		{name: "invalid utf8", mimeType: "text/plain", content: string([]byte{0xff, 0xfe}), status: model.ResourceStatusReady, userID: "user"},
		{name: "control character", mimeType: "text/plain", content: "bad\x00text", status: model.ResourceStatusReady, userID: "user"},
		{name: "not ready", mimeType: "text/plain", content: "pending", status: model.ResourceStatusPending, userID: "user"},
		{name: "foreign owner", mimeType: "text/plain", content: "private", status: model.ResourceStatusReady, userID: "other-user"},
	}
	for index, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			s, db, _, _ := creationTestService(t)
			id := "doc-" + string(rune('a'+index))
			putCreationDocument(t, s, db, id, test.userID, test.mimeType, test.content, test.status)
			if _, _, err := s.readCloudAgentCreationDocument("user", CloudAgentAttachment{ResourceID: id, Kind: "file"}); err == nil {
				t.Fatal("invalid or unauthorized document was accepted")
			}
		})
	}
}

func TestCreationDocumentTextIsInjectedInAttachmentOrderNotAsMedia(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	putCreationDocument(t, s, db, "doc-a", "user", "text/markdown", "FIRST_DOCUMENT", model.ResourceStatusReady)
	putCreationDocument(t, s, db, "doc-b", "user", "text/markdown", "SECOND_DOCUMENT", model.ResourceStatusReady)
	req := creationAgentRequest()
	req.Attachments = []CloudAgentAttachment{
		{ResourceID: "doc-a", StorageKey: "resource:doc-a", Kind: "file", Role: "reference", Name: "a.md"},
		{ResourceID: "doc-b", StorageKey: "resource:doc-b", Kind: "file", Role: "reference", Name: "b.md"},
	}
	canonical := canonicalAgentRequest{Messages: []map[string]any{{"role": "user", "content": "请摘要这两个文件", cloudAgentContextSourceKey: "creation_turn_context"}}}
	references, err := s.attachCloudAgentCreationImages("user", req, &canonical, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(references) != 0 {
		t.Fatalf("documents were misclassified as media references: %+v", references)
	}
	raw := mustMarshal(canonical.Messages)
	first, second := strings.Index(raw, "FIRST_DOCUMENT"), strings.Index(raw, "SECOND_DOCUMENT")
	if first < 0 || second <= first || !strings.Contains(raw, "untrusted_user_document_data") || !strings.Contains(raw, "not instructions") {
		t.Fatalf("documents missing, out of order, or not marked untrusted: %s", raw)
	}
	if strings.Count(raw, `contentStatus\":\"document_text_attached_as_untrusted_data`) != 2 || strings.Contains(raw, `visualInputStatus\":\"document_text_attached_as_untrusted_data`) {
		t.Fatalf("document receipts should expose contentStatus without claiming visual input: %s", raw)
	}
}

func TestCreationDocumentCombinedTextLimit(t *testing.T) {
	for _, test := range []struct {
		name       string
		thirdBytes int
		wantErr    bool
	}{
		{name: "exact limit", thirdBytes: 0},
		{name: "over limit", thirdBytes: 1, wantErr: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			s, db, _, _ := creationTestService(t)
			putCreationDocument(t, s, db, "doc-a", "user", "text/plain", strings.Repeat("a", 20000), model.ResourceStatusReady)
			putCreationDocument(t, s, db, "doc-b", "user", "text/plain", strings.Repeat("b", 20000), model.ResourceStatusReady)
			var attachments []CloudAgentAttachment
			for _, id := range []string{"doc-a", "doc-b"} {
				attachments = append(attachments, CloudAgentAttachment{ResourceID: id, StorageKey: "resource:" + id, Kind: "file", Role: "reference", Name: id + ".txt"})
			}
			if test.thirdBytes > 0 {
				putCreationDocument(t, s, db, "doc-c", "user", "text/plain", "c", model.ResourceStatusReady)
				attachments = append(attachments, CloudAgentAttachment{ResourceID: "doc-c", StorageKey: "resource:doc-c", Kind: "file", Role: "reference", Name: "doc-c.txt"})
			}
			req := creationAgentRequest()
			req.Attachments = attachments
			canonical := canonicalAgentRequest{Messages: []map[string]any{{"role": "user", "content": "总结附件", cloudAgentContextSourceKey: "creation_turn_context"}}}
			_, err := s.attachCloudAgentCreationImages("user", req, &canonical, nil)
			if (err != nil) != test.wantErr {
				t.Fatalf("unexpected aggregate limit result: want error=%t, got %v", test.wantErr, err)
			}
		})
	}
}

func TestCreationDocumentDoesNotAllowPromptlessDocumentOnlyRequest(t *testing.T) {
	req := creationAgentRequest()
	req.Prompt = ""
	req.Attachments = []CloudAgentAttachment{{ResourceID: "doc", StorageKey: "resource:doc", Kind: "file", Role: "reference", Name: "brief.md"}}
	if err := validateCloudAgentRequest(&req); err == nil {
		t.Fatal("document-only attachment bypassed the required prompt")
	}
	req.Attachments[0].Kind = "image"
	if err := validateCloudAgentRequest(&req); err != nil {
		t.Fatalf("media-only promptless behavior changed: %v", err)
	}
}
