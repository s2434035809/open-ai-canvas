package app

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
	"time"

	"yingce/backend/internal/model"
)

// 走真实 /model 调度与检查点，只在任务表中模拟上游结果。
func TestCloudAgentPiAnalysisRecovery(t *testing.T) {
	for _, tc := range []struct {
		name, code, reason string
		adopt, failAgain   bool
	}{
		{"timeout", "model_step_timeout", "step_timeout_retried", false, false},
		{"empty", "model_empty_output", "empty_output_retried", false, false},
		{"interrupted", "model_stream_interrupted", "stream_interrupted_retried", false, false},
		{"adopt-reasoning-only", "model_empty_output", "empty_output_retried", true, false},
		{"timeout-twice", "model_step_timeout", "step_timeout_retried", false, true},
		{"restart-during-retry", "model_step_timeout", "step_timeout_retried", false, true},
		{"empty-twice", "model_empty_output", "empty_output_retried", false, true},
		{"interrupted-twice", "model_stream_interrupted", "stream_interrupted_retried", false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			s, db, runID := piOutputLimitFixture(t)
			run, initial := agentInterjectionState(t, s, runID)
			initial.Policy.ReasoningMode = ThinkingIntentDeep
			initial.Request.ReasoningMode = ThinkingIntentDeep
			interjectionSaveState(t, s, db, run, &initial)

			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()
			done := make(chan error, 1)
			call := func(callCtx context.Context) {
				result, err := s.cloudAgentPiModel(callCtx, "user", runID, map[string]json.RawMessage{
					"messages":      json.RawMessage(`[{"role":"user","content":"分析剧情"}]`),
					"thinkingLevel": json.RawMessage(`"medium"`),
				})
				response, _ := result.(map[string]any)
				if err == nil && response["text"] != "已完成分析" {
					err = errors.New("unexpected model answer")
				}
				done <- err
			}
			next := func(previous, level string, correction bool) string {
				t.Helper()
				id := waitCloudAgentModelTask(t, ctx, s, runID, previous, done)
				task, err := s.repo.TaskForUser("user", id)
				if err != nil {
					t.Fatal(err)
				}
				var input canvasGenerationInput
				if err := json.Unmarshal([]byte(task.InputJSON), &input); err != nil {
					t.Fatal(err)
				}
				if input.TextOptions.ThinkingLevel != level || input.AgentRequests == nil || input.AgentRequests.Canonical == nil {
					t.Fatalf("task %s thinking=%q want=%q or missing canonical", id, input.TextOptions.ThinkingLevel, level)
				}
				if hasEmptyOutputCorrection(input.AgentRequests.Canonical.Messages) != correction {
					t.Fatalf("task %s expected empty_output correction=%t", id, correction)
				}
				return id
			}
			finish := func(id string, fields map[string]any) {
				t.Helper()
				if err := db.Model(&model.Task{}).Where("id = ?", id).Updates(fields).Error; err != nil {
					t.Fatal(err)
				}
			}
			fail := func(id string) {
				finish(id, map[string]any{
					"status": model.TaskStatusFailed, "error": "模型步骤未完成",
					"execution_diagnostic_json": `{"phase":"execution","code":"` + tc.code + `"}`,
				})
			}
			succeed := func(id string) {
				finish(id, map[string]any{"status": model.TaskStatusSucceeded, "result_json": `{"text":"已完成分析"}`})
			}

			firstCtx, interrupt := context.WithCancel(ctx)
			defer interrupt()
			go call(firstCtx)
			first := next("", ThinkingIntentDeep, false)
			if tc.adopt {
				// 模拟进程退出后，旧版本任务把仅含思考摘要的结果记为了成功。
				interrupt()
				if err := <-done; !errors.Is(err, context.Canceled) {
					t.Fatalf("first runner returned %v", err)
				}
				finish(first, map[string]any{"status": model.TaskStatusSucceeded, "result_json": `{"text":" \n","reasoning":"正在分析","toolCalls":[]}`})
				go call(ctx)
			} else {
				fail(first)
			}
			retry := next(first, ThinkingLevelOff, tc.code == "model_empty_output")
			if tc.name == "restart-during-retry" {
				interrupt()
				if err := <-done; !errors.Is(err, context.Canceled) {
					t.Fatalf("interrupted retry returned %v", err)
				}
				go call(ctx)
			}
			if tc.failAgain {
				fail(retry)
			} else {
				succeed(retry)
			}
			err := <-done
			if ctx.Err() != nil || (err != nil) != tc.failAgain || (tc.failAgain && string(agentModelErrorReason(err)) != tc.code) {
				t.Fatalf("analysis recovery did not settle as expected: err=%v ctx=%v", err, ctx.Err())
			}
			_, state := agentInterjectionState(t, s, runID)
			if state.ActiveTaskID != "" || state.PiModelRetryTaskID != "" || len(state.Calls) != 0 || state.ForceThinkingOff || hasEmptyOutputCorrection(state.Canonical.Messages) {
				t.Fatal("analysis retry left active work or temporary settings in the checkpoint")
			}
			progress := 0
			for _, event := range state.Events {
				switch event.Type {
				case "progress_summary":
					if event.Payload["reason"] == tc.reason && event.Payload["taskId"] == first && stringField(event.Payload, "text") != "" {
						progress++
					}
				case "tool_completed", "canvas_updated", "approval_requested":
					t.Fatalf("unexpected side effect: %s", event.Type)
				}
			}
			var count int64
			if err := db.Model(&model.Task{}).Where("agent_run_id = ? AND operation = ?", runID, cloudAgentStepOperation).Count(&count).Error; err != nil || count != 2 || progress != 1 {
				t.Fatalf("expected exactly one retry: tasks=%d progress=%d err=%v", count, progress, err)
			}
			if !tc.failAgain {
				go call(ctx)
				succeed(next(retry, ThinkingIntentDeep, false))
				if err := <-done; err != nil {
					t.Fatalf("next step failed: %v", err)
				}
			}
		})
	}
}

func hasEmptyOutputCorrection(messages []map[string]any) bool {
	for _, message := range messages {
		text := stringField(message, "content")
		if strings.HasPrefix(text, cloudAgentRuntimeContextMarker) && strings.Contains(text, `"kind":"empty_output"`) {
			return true
		}
	}
	return false
}
