package app

import (
	"encoding/json"
	"errors"
	"fmt"
	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
	"time"
	"yingce/backend/internal/model"
	"yingce/backend/internal/repository"
)

func TestCreationHistoryReceiptRecoveryAndIncrementalValidation(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	id := "receipt-creation-conversation"
	if _, err := s.CreateCloudAgentSession("user", CloudAgentSessionRequest{ID: id, Surface: "creation"}); err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.Resource{ID: "reference", UserID: "user"}).Error; err != nil {
		t.Fatal(err)
	}
	input := CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{
		{ID: "prompt", Role: "user", Mode: "image", Content: "参考 @[node:ref] 创作", CreatedAt: time.Now().UTC(), Attachments: []CreationHistoryAttachment{{ID: "ref", StorageKey: "resource:reference", Name: "参考", Type: "image/png"}}, References: []CreationHistoryReference{{ID: "ref", Kind: "image", Label: "图片1", MentionToken: "@[node:ref]", AttachmentID: "ref"}}},
		{ID: "answer", Role: "assistant", Mode: "image", CreatedAt: time.Now().UTC(), ClientOperationID: "operation"},
	}}
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(map[string]any{"metadata": map[string]string{"source": "create-page", "conversationId": id, "creationSessionId": id, "messageId": "answer"}, "channel": map[string]string{"apiKey": "must-not-return"}})
	if err := db.Create(&model.Task{ID: "accepted", UserID: "user", Type: "canvas_image", Status: model.TaskStatusSucceeded, InputJSON: string(encoded)}).Error; err != nil {
		t.Fatal(err)
	}
	history, err := s.CreationHistory("user", id)
	if err != nil || len(history.Messages[1].TaskIDs) != 1 || history.Messages[1].TaskIDs[0] != "accepted" {
		t.Fatalf("lost receipt not recovered: %+v %v", history, err)
	}
	rows, err := s.repo.CreationSessionTasks("user", id, id)
	if err != nil || len(rows) != 1 {
		t.Fatalf("task lookup: %+v %v", rows, err)
	}
	var projected map[string]any
	if err := json.Unmarshal([]byte(rows[0].InputJSON), &projected); err != nil || projected["channel"] != nil {
		t.Fatalf("task credentials entered history lookup: %v", err)
	}
	input.Messages[1].TaskIDs = history.Messages[1].TaskIDs
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	// A previously validated reference may later expire independently. Appending
	// a new turn must not revalidate every old resource and task.
	if err := db.Delete(&model.Resource{}, "id = ?", "reference").Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Delete(&model.Task{}, "id = ?", "accepted").Error; err != nil {
		t.Fatal(err)
	}
	input.Messages = append(input.Messages, CreationHistoryMessage{ID: "next", Role: "user", Mode: "image", Content: "继续", CreatedAt: time.Now().UTC(), Settings: map[string]string{}})
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	input.Messages[1].TaskIDs = append(input.Messages[1].TaskIDs, "unvalidated")
	if _, err := s.SaveCreationHistory("user", id, input); err == nil {
		t.Fatal("accepted new unvalidated receipt")
	}
}

func TestCreationHistoryPrivateStableSessionAndMerge(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	id := "stable-creation-conversation"
	req := CloudAgentSessionRequest{ID: id, Surface: "creation", Title: "普通图片"}
	first, err := s.CreateCloudAgentSession("user", req)
	if err != nil {
		t.Fatal(err)
	}
	second, err := s.CreateCloudAgentSession("user", req)
	if err != nil || first.ID != id || second.ID != id {
		t.Fatalf("unstable identity: %+v %v", second, err)
	}
	if _, err := s.CreateCloudAgentSession("other", req); err == nil {
		t.Fatal("foreign session reused")
	}
	message := CreationHistoryMessage{ID: "first-user", Role: "user", Mode: "image", Content: "原始用户输入", CreatedAt: time.Now().UTC()}
	input := CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{message}}
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	stored, _ := s.repo.AgentSession("user", id)
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	replayed, _ := s.repo.AgentSession("user", id)
	if !stored.UpdatedAt.Equal(replayed.UpdatedAt) {
		t.Fatal("reading/replaying history extended retention")
	}
	message.ID, message.Content = "second-device", "第二台设备"
	if _, err := s.SaveCreationHistory("user", id, CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{message}}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveCreationHistory("user", id, input); err != nil {
		t.Fatal(err)
	}
	history, err := s.CreationHistory("user", id)
	if err != nil || len(history.Messages) != 2 {
		t.Fatalf("stale snapshot erased messages: %+v %v", history, err)
	}
	if _, err := s.CreationHistory("other", id); err == nil {
		t.Fatal("foreign history readable")
	}
	input.Messages[0].Content = "篡改已有正文"
	if _, err := s.SaveCreationHistory("user", id, input); err == nil {
		t.Fatal("existing message replaced")
	}
	if err := db.Model(&model.AgentSession{}).Where("id = ?", id).Update("status", "deleted").Error; err != nil {
		t.Fatal(err)
	}
	if _, err := s.SaveCreationHistory("user", id, input); err == nil {
		t.Fatal("deleted history revived")
	}
	if _, err := s.CreateCloudAgentSession("user", req); err == nil {
		t.Fatal("deleted session recreated")
	}
}

func TestCreationHistoryRejectsForeignTasksAndAgentImpersonation(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	id := "private-creation-conversation"
	if _, err := s.CreateCloudAgentSession("user", CloudAgentSessionRequest{ID: id, Surface: "creation"}); err != nil {
		t.Fatal(err)
	}
	for _, task := range []model.Task{
		{ID: "own", UserID: "user", Type: "canvas_image", InputJSON: `{"metadata":{"source":"create-page","conversationId":"private-creation-conversation","messageId":"result"}}`},
		{ID: "foreign", UserID: "other", Type: "canvas_image"},
		{ID: "other-session", UserID: "user", Type: "canvas_image", InputJSON: `{"metadata":{"source":"create-page","conversationId":"another","messageId":"result"}}`},
		{ID: "agent", UserID: "user", Type: "canvas_image", AgentRunID: "run"},
	} {
		if err := db.Create(&task).Error; err != nil {
			t.Fatal(err)
		}
	}
	message := CreationHistoryMessage{ID: "result", Role: "assistant", Mode: "image", CreatedAt: time.Now().UTC()}
	for _, taskID := range []string{"foreign", "other-session", "agent"} {
		message.TaskIDs = []string{taskID}
		if _, err := s.SaveCreationHistory("user", id, CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{message}}); err == nil {
			t.Fatalf("accepted %s", taskID)
		}
	}
	message.TaskIDs = []string{"own"}
	if _, err := s.SaveCreationHistory("user", id, CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{message}}); err != nil {
		t.Fatal(err)
	}
	message.Mode = "agent"
	if _, err := s.SaveCreationHistory("user", id, CreationHistoryRequest{SourceConversationID: id, Messages: []CreationHistoryMessage{message}}); err == nil {
		t.Fatal("browser supplied native Agent history")
	}
}

func TestCreationHistoryExpiryProtectsActiveWorkAndNewActivity(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	old := time.Now().Add(-48 * time.Hour)
	cutoff := time.Now().Add(-24 * time.Hour)
	for _, id := range []string{"expired", "busy", "fresh", "canvas"} {
		surface := "creation"
		if id == "canvas" {
			surface = "canvas"
		}
		if err := db.Create(&model.AgentSession{ID: id, UserID: "user", Surface: surface, Status: "active", CreatedAt: old, UpdatedAt: old}).Error; err != nil {
			t.Fatal(err)
		}
	}
	if err := db.Create(&model.Task{ID: "busy-task", UserID: "user", Type: "canvas_image", Status: model.TaskStatusRunning, InputJSON: `{"metadata":{"creationSessionId":"busy"}}`, CreatedAt: old, UpdatedAt: old}).Error; err != nil {
		t.Fatal(err)
	}
	if err := s.repo.TouchAgentSession("user", "fresh", "creation", ""); err != nil {
		t.Fatal(err)
	}
	if err := s.repo.ExpireCreationSession("user", "busy", cutoff); !errors.Is(err, repository.ErrAgentSessionBusy) {
		t.Fatalf("busy history expired: %v", err)
	}
	for _, id := range []string{"expired", "fresh", "canvas"} {
		if err := s.repo.ExpireCreationSession("user", id, cutoff); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"expired", "busy", "fresh", "canvas"} {
		row, _ := s.repo.AgentSession("user", id)
		if (row.Status == "deleted") != (id == "expired") {
			t.Fatalf("wrong retention: %s %s", id, row.Status)
		}
	}
	late := &model.Task{ID: "late", UserID: "user", Type: "canvas_image", Status: model.TaskStatusQueued, InputJSON: `{"metadata":{"creationSessionId":"expired"}}`}
	if err := s.repo.CreateTaskWithActiveLimit(late, 10); !errors.Is(err, repository.ErrAgentSessionUnavailable) {
		t.Fatalf("expired session admitted task: %v", err)
	}
	var tasks int64
	if err := db.Model(&model.Task{}).Count(&tasks).Error; err != nil || tasks != 1 {
		t.Fatalf("retention changed tasks: %d %v", tasks, err)
	}
}

func historyTestService(t *testing.T) (*Service, *gorm.DB) {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(filepath.Join(t.TempDir(), "history.db")+"?_journal_mode=WAL&_busy_timeout=5000"), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	if err = db.AutoMigrate(&model.CreationConversation{}, &model.CreationConversationMessage{}, &model.CreationConversationResource{}, &model.Resource{}, &model.Task{}, &model.CanvasProject{}); err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	t.Cleanup(func() { _ = sqlDB.Close() })
	return &Service{repo: repository.New(db)}, db
}

func historyMessage(id, text string, revision int64) CreationConversationHistoryMessage {
	return CreationConversationHistoryMessage{ID: id, Revision: revision, Data: map[string]any{"id": id, "role": "assistant", "content": text, "createdAt": "2026-10-24T01:00:00Z", "status": "done"}}
}
func syncHistory(t *testing.T, s *Service, id string, req CreationHistoryMutation) *CreationHistoryDetail {
	t.Helper()
	value, err := s.SyncCreationHistory("u1", id, req)
	if err != nil {
		t.Fatal(err)
	}
	return value
}

func TestCreationHistoryMigrationRetryAndConcurrentAppend(t *testing.T) {
	s, _ := historyTestService(t)
	verifyHistoryConcurrentAppend(t, s)
}

func verifyHistoryConcurrentAppend(t *testing.T, s *Service) {
	t.Helper()
	req := CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Title: "历史"}, Messages: []CreationConversationHistoryMessage{historyMessage("m1", "原记录", 0)}}
	first := syncHistory(t, s, "c1", req)
	retry := syncHistory(t, s, "c1", req)
	if first.Revision != retry.Revision || len(retry.Messages) != 1 || retry.Messages[0].Revision != 1 {
		t.Fatal("retry duplicated history or revisions")
	}
	var wg sync.WaitGroup
	errs := make(chan error, 8)
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, err := s.SyncCreationHistory("u1", "c1", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{historyMessage(fmt.Sprintf("append-%d", i), "追加", 0)}})
			errs <- err
		}(i)
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	all, err := s.GetCreationHistory("u1", "c1")
	if err != nil || len(all.Messages) != 9 {
		t.Fatalf("concurrent append lost messages: %v", err)
	}
	other, _ := s.ListCreationHistory("u2", "")
	if len(other["items"].([]model.CreationConversation)) != 0 {
		t.Fatal("list leaked another user")
	}
	if _, err := s.GetCreationHistory("u2", "c1"); err == nil {
		t.Fatal("get leaked another user")
	}
}

func TestCreationHistoryPostgresConcurrency(t *testing.T) {
	dsn := os.Getenv("CANVAS_TEST_POSTGRES_DSN")
	if dsn == "" {
		t.Skip("set CANVAS_TEST_POSTGRES_DSN to an isolated test database")
	}
	base, err := gorm.Open(postgres.Open(dsn), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	baseSQL, _ := base.DB()
	t.Cleanup(func() { _ = baseSQL.Close() })
	schema := fmt.Sprintf("conversation_sync_%d", time.Now().UnixNano())
	if err := base.Exec("CREATE SCHEMA " + schema).Error; err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := base.Exec("DROP SCHEMA " + schema + " CASCADE").Error; err != nil {
			t.Error(err)
		}
	})
	parsed, err := url.Parse(dsn)
	if err != nil {
		t.Fatal(err)
	}
	query := parsed.Query()
	query.Set("search_path", schema)
	parsed.RawQuery = query.Encode()
	db, err := gorm.Open(postgres.Open(parsed.String()), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		t.Fatal(err)
	}
	sqlDB, _ := db.DB()
	t.Cleanup(func() { _ = sqlDB.Close() })
	if err := db.AutoMigrate(&model.CreationConversation{}, &model.CreationConversationMessage{}, &model.CreationConversationResource{}, &model.Resource{}, &model.Task{}, &model.CanvasProject{}); err != nil {
		t.Fatal(err)
	}
	verifyHistoryConcurrentAppend(t, &Service{repo: repository.New(db)})
}

func TestCreationConversationHistoryMessageTombstoneAndAtomicRollback(t *testing.T) {
	s, db := historyTestService(t)
	first := syncHistory(t, s, "c", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{historyMessage("m1", "keep", 0), historyMessage("m2", "remove", 0)}})
	deleted := syncHistory(t, s, "c", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{{ID: "m2", Revision: first.Messages[1].Revision, Deleted: true}}})
	retry := syncHistory(t, s, "c", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{{ID: "m2", Revision: first.Messages[1].Revision, Deleted: true}}})
	if deleted.Revision != retry.Revision || !retry.Messages[1].Deleted {
		t.Fatal("message delete retry is not idempotent")
	}
	stale := syncHistory(t, s, "c", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{historyMessage("m2", "stale", 1)}})
	if !stale.Messages[1].Deleted || len(stale.Conflicts) != 1 {
		t.Fatal("stale device revived deleted message")
	}
	var row model.CreationConversationMessage
	if err := db.First(&row, "id = ?", "m2").Error; err != nil || row.PayloadJSON != "" {
		t.Fatal("deleted message retained payload")
	}
	bad := historyMessage("bad", "bad", 0)
	bad.Data["config"] = "must reject"
	if _, err := s.SyncCreationHistory("u1", "rollback", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Title: "rollback"}, Messages: []CreationConversationHistoryMessage{historyMessage("valid", "valid", 0), bad}}); err == nil {
		t.Fatal("invalid batch accepted")
	}
	if _, err := s.GetCreationHistory("u1", "rollback"); err == nil {
		t.Fatal("invalid batch was partially committed")
	}
}

func TestCreationHistoryStaleMigrationRenameAndDeleteWins(t *testing.T) {
	s, db := historyTestService(t)
	first := syncHistory(t, s, "c1", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Title: "original"}, Messages: []CreationConversationHistoryMessage{historyMessage("m1", "new cloud", 0)}})
	stale := syncHistory(t, s, "c1", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Title: "old cache"}, Messages: []CreationConversationHistoryMessage{historyMessage("m1", "old cache", 0), historyMessage("m2", "missing on cloud", 0)}})
	if len(stale.Conflicts) != 2 || stale.Title != "original" || len(stale.Messages) != 2 {
		t.Fatal("legacy cache overwrote cloud or lost distinct message")
	}
	renamed := syncHistory(t, s, "c1", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Revision: first.MetadataRevision, Title: "new title"}})
	lost := syncHistory(t, s, "c1", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Revision: first.MetadataRevision, Title: "other title"}})
	if lost.Title != renamed.Title || len(lost.Conflicts) != 1 {
		t.Fatal("stale rename overwrote cloud")
	}
	deleted := syncHistory(t, s, "c1", CreationHistoryMutation{Delete: true})
	revived := syncHistory(t, s, "c1", CreationHistoryMutation{Metadata: &CreationHistoryMetadata{Title: "resurrect"}, Messages: []CreationConversationHistoryMessage{historyMessage("m3", "offline", 0)}})
	if !revived.Deleted || revived.Revision != deleted.Revision || len(revived.Messages) != 0 {
		t.Fatal("old device resurrected deleted history")
	}
	var n int64
	db.Model(&model.CreationConversationMessage{}).Count(&n)
	if n != 0 {
		t.Fatal("deleted history retained message payload")
	}
	// Delete before an offline conversation ever uploads must also create a tombstone.
	syncHistory(t, s, "offline", CreationHistoryMutation{Delete: true})
	if !syncHistory(t, s, "offline", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{historyMessage("m", "late upload", 0)}}).Deleted {
		t.Fatal("missing-row tombstone ignored")
	}
}

func TestCreationHistoryMediaTaskOwnershipAndNoCascade(t *testing.T) {
	s, db := historyTestService(t)
	for _, row := range []any{&model.Resource{ID: "r1", UserID: "u1", Status: model.ResourceStatusReady}, &model.Resource{ID: "r2", UserID: "u2", Status: model.ResourceStatusReady}, &model.Task{ID: "t1", UserID: "u1"}, &model.Task{ID: "t2", UserID: "u2"}} {
		if err := db.Create(row).Error; err != nil {
			t.Fatal(err)
		}
	}
	message := historyMessage("m1", "result", 0)
	message.Data["resultStorageKeys"] = []any{"resource:r2"}
	if _, err := s.SyncCreationHistory("u1", "c1", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}}); err == nil {
		t.Fatal("foreign resource accepted")
	}
	message.Data["resultStorageKeys"] = []any{"resource:r1"}
	message.Data["taskIds"] = []any{"t2"}
	if _, err := s.SyncCreationHistory("u1", "c1", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}}); err == nil {
		t.Fatal("foreign task accepted")
	}
	message.Data["taskIds"] = []any{"t1"}
	result := syncHistory(t, s, "c1", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}})
	if result.Messages[0].Data["taskIds"].([]any)[0] != "t1" {
		t.Fatal("lost task recovery association")
	}
	var links int64
	db.Model(&model.CreationConversationResource{}).Count(&links)
	if links != 1 {
		t.Fatal("missing media reference protection")
	}
	syncHistory(t, s, "c1", CreationHistoryMutation{Delete: true})
	var resources, tasks int64
	db.Model(&model.Resource{}).Count(&resources)
	db.Model(&model.Task{}).Count(&tasks)
	if resources != 2 || tasks != 2 {
		t.Fatal("history delete cascaded into tasks or resources")
	}
	db.Model(&model.CreationConversationResource{}).Count(&links)
	if links != 0 {
		t.Fatal("history reference retained after delete")
	}
}

func TestCreationHistoryRejectsTransientAndCredentialPayloads(t *testing.T) {
	s, _ := historyTestService(t)
	for _, bad := range []map[string]any{{"resultUrls": []any{"blob:local"}}, {"config": map[string]any{"apiKey": "test-only"}}, {"attachments": []any{map[string]any{"storageKey": "image:local", "url": "data:image/png;base64,AA=="}}}, {"references": []any{map[string]any{"storageKey": "resource:r1", "skill": map[string]any{"config": "x"}}}}} {
		message := historyMessage("m1", "test", 0)
		for key, value := range bad {
			message.Data[key] = value
		}
		if _, err := s.SyncCreationHistory("u1", "bad", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}}); err == nil {
			encoded, _ := json.Marshal(bad)
			t.Fatalf("accepted invalid schema: %s", encoded)
		}
	}
	if _, err := s.SyncCreationHistory("", "c1", CreationHistoryMutation{Delete: true}); err == nil {
		t.Fatal("empty user accepted")
	}
}

func TestCreationHistoryPersistsOrdinaryBatchRecoveryFields(t *testing.T) {
	s, _ := historyTestService(t)
	message := historyMessage("m1", "批次恢复", 0)
	message.Data["submissionPending"] = true
	message.Data["batchTotal"] = float64(3)
	message.Data["batchCompletedCount"] = float64(1)
	message.Data["batchFailedCount"] = float64(0)
	message.Data["resultDownloadNames"] = []any{"产品正面.png"}
	message.Data["settings"] = map[string]any{"imageResolution": "2K", "imageParameters": `{"quality":"high"}`, "transparentBackground": "true"}
	syncHistory(t, s, "batch-recovery", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}})
	stored, err := s.GetCreationHistory("u1", "batch-recovery")
	if err != nil || len(stored.Messages) != 1 || !reflect.DeepEqual(stored.Messages[0].Data, message.Data) {
		t.Fatalf("ordinary batch recovery fields lost: %#v %v", stored, err)
	}
}

func TestCreationHistoryRejectsInvalidBatchFieldsAndAgentState(t *testing.T) {
	for _, invalid := range []map[string]any{
		{"submissionPending": "true"},
		{"batchTotal": -1.0},
		{"batchCompletedCount": 1.5},
		{"batchFailedCount": "0"},
		{"resultDownloadNames": []any{true}},
		{"settings": map[string]any{"transparentBackground": true}},
		{"agentRunId": "run"},
		{"commercePlan": map[string]any{}},
	} {
		message := historyMessage("m1", "invalid", 0)
		for key, value := range invalid {
			message.Data[key] = value
		}
		if _, _, _, err := historyPayload(message.Data, message.ID); err == nil {
			t.Fatalf("accepted invalid batch or Agent state: %#v", invalid)
		}
	}
}

func TestCreationHistorySameTimestampOrderAndTerminalMonotonicity(t *testing.T) {
	s, _ := historyTestService(t)
	first := syncHistory(t, s, "ordered", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{historyMessage("z-user", "first", 0), historyMessage("a-reply", "second", 0)}})
	if first.Messages[0].ID != "z-user" || first.Messages[1].ID != "a-reply" {
		t.Fatal("random IDs reordered same-timestamp messages")
	}
	regression := historyMessage("a-reply", "", first.Messages[1].Revision)
	regression.Data["status"] = "pending"
	result := syncHistory(t, s, "ordered", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{regression}})
	if len(result.Conflicts) != 1 || result.Messages[1].Data["status"] != "done" {
		t.Fatal("completed message regressed to generating")
	}
}

func TestCreationHistoryProtectsMediaFromDetachedCleanup(t *testing.T) {
	svc, db, _ := newResourceDeletionTestService(t)
	resource := model.Resource{ID: "history-only-resource", UserID: "u1", Status: model.ResourceStatusReady, Provider: "local", ObjectKey: "users/u1/image/history-only.png"}
	if err := db.Create(&resource).Error; err != nil {
		t.Fatal(err)
	}
	message := historyMessage("m1", "history only", 0)
	message.Data["resultStorageKeys"] = []any{"resource:history-only-resource"}
	syncHistory(t, svc, "media-history", CreationHistoryMutation{Messages: []CreationConversationHistoryMessage{message}})
	if err := svc.cleanupDetachedUserResources("u1", []model.Resource{resource}); err != nil {
		t.Fatal(err)
	}
	var count int64
	if err := db.Model(&model.Resource{}).Where("id = ?", resource.ID).Count(&count).Error; err != nil || count != 1 {
		t.Fatalf("history media was collected: %v", err)
	}
}
