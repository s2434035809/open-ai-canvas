package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"yingce/backend/internal/model"
	protocolcontract "yingce/backend/internal/protocol"
)

func TestProtocolFallbackTextThinkingConfig(t *testing.T) {
	t.Run("deepseek-chat undeclared thinking", func(t *testing.T) {
		baseInput := func(level string) canvasGenerationInput {
			return canvasGenerationInput{
				Config:      providerConfig{InterfaceType: "deepseek-chat", Model: "deepseek-v4.1-flash-1017"},
				TextOptions: canvasTextOptions{ThinkingLevel: level},
			}
		}

		// auto / empty preserves upstream default and keeps reasoning passback enabled.
		for _, level := range []string{"", ThinkingIntentAuto} {
			body := map[string]any{}
			input := baseInput(level)
			if applyTextThinking(body, input, protocolcontract.TextWireChatCompletion) || len(body) != 0 {
				t.Fatalf("deepseek-chat %q wrote unexpected fields: %#v", level, body)
			}
			plan, err := resolveTextThinkingPlan(input, protocolcontract.TextWireChatCompletion)
			if err != nil || plan.Level == ThinkingLevelOff {
				t.Fatalf("deepseek-chat %q resolved to %+v (err=%v); must not disable reasoning passback", level, plan, err)
			}
		}

		// explicit off sends DeepSeek's native thinking.type=disabled.
		body := map[string]any{}
		if applyTextThinking(body, baseInput(ThinkingLevelOff), protocolcontract.TextWireChatCompletion) {
			t.Fatal("deepseek-chat off should return enabled=false")
		}
		thinking, _ := body["thinking"].(map[string]any)
		if thinking["type"] != "disabled" {
			t.Fatalf("deepseek-chat off body = %#v, want thinking.type=disabled", body)
		}
		if _, hasEffort := body["reasoning_effort"]; hasEffort {
			t.Fatalf("deepseek-chat off must not send reasoning_effort: %#v", body)
		}

		// explicit level sends enabled + effort.
		body = map[string]any{}
		if !applyTextThinking(body, baseInput(ThinkingLevelMedium), protocolcontract.TextWireChatCompletion) {
			t.Fatal("deepseek-chat medium should return enabled=true")
		}
		thinking, _ = body["thinking"].(map[string]any)
		if thinking["type"] != "enabled" || body["reasoning_effort"] != "medium" {
			t.Fatalf("deepseek-chat medium body = %#v", body)
		}
	})

	t.Run("qianwen official undeclared thinking off", func(t *testing.T) {
		flash := canvasGenerationInput{
			Config:      providerConfig{InterfaceType: string(model.ChannelInterfaceChatCompletion), BaseURL: "https://maas.qianwenaiapi.com/compatible-mode/v1", Model: "qwen3.8-flash"},
			TextOptions: canvasTextOptions{ThinkingLevel: ThinkingLevelOff},
		}
		body := map[string]any{}
		if applyTextThinking(body, flash, protocolcontract.TextWireChatCompletion) || body["enable_thinking"] != false {
			t.Fatalf("qwen3.8-flash off body = %#v", body)
		}
		body = map[string]any{}
		flash.TextOptions.ThinkingLevel = ThinkingIntentAuto
		if applyTextThinking(body, flash, protocolcontract.TextWireChatCompletion) || len(body) != 0 {
			t.Fatalf("qwen3.8-flash auto body = %#v", body)
		}

		omni := canvasGenerationInput{
			Config:      providerConfig{InterfaceType: string(model.ChannelInterfaceChatCompletion), BaseURL: "https://maas.qianwenaiapi.com/compatible-mode/v1", Model: "qwen3.8-omni-flash"},
			TextOptions: canvasTextOptions{ThinkingLevel: ThinkingLevelOff},
		}
		body = map[string]any{}
		if applyTextThinking(body, omni, protocolcontract.TextWireChatCompletion) || body["reasoning_effort"] != "none" {
			t.Fatalf("qwen3.8-omni-flash off body = %#v", body)
		}
	})
}

func TestAgentStepOutputLimitEmptyClassification(t *testing.T) {
	allowLoopbackProviderTest(t)
	for _, tc := range []struct {
		name, wire, body string
		stream           bool
		wantTokens       int
	}{
		{
			name:       "stream chat reasoning hit length",
			wire:       "chat-completion",
			stream:     true,
			wantTokens: 16384,
			body: "data: {\"choices\":[{\"delta\":{\"content\":null,\"reasoning_content\":\"深度思考中...\"}}]}\n\n" +
				"data: {\"choices\":[{\"delta\":{\"content\":\"\"},\"finish_reason\":\"length\"}],\"usage\":{\"completion_tokens\":16384}}\n\n" +
				"data: [DONE]\n\n",
		},
		{
			name:       "stream claude thinking hit max_tokens",
			wire:       "claude-api",
			stream:     true,
			wantTokens: 8192,
			body: "data: {\"type\":\"content_block_start\",\"index\":0,\"content_block\":{\"type\":\"thinking\"}}\n\n" +
				"data: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"thinking_delta\",\"thinking\":\"思考\"}}\n\n" +
				"data: {\"type\":\"message_delta\",\"delta\":{\"stop_reason\":\"max_tokens\"},\"usage\":{\"output_tokens\":8192}}\n\n" +
				"data: {\"type\":\"message_stop\"}\n\n",
		},
		{
			name:       "stream responses incomplete max_output_tokens",
			wire:       "responses",
			stream:     true,
			wantTokens: 16384,
			body: "data: {\"type\":\"response.reasoning_summary_text.delta\",\"delta\":\"思考\"}\n\n" +
				"data: {\"type\":\"response.incomplete\",\"response\":{\"status\":\"incomplete\",\"incomplete_details\":{\"reason\":\"max_output_tokens\"},\"usage\":{\"output_tokens\":16384}}}\n\n",
		},
		{
			name:       "non-stream chat reasoning hit length",
			wire:       "chat-completion",
			stream:     false,
			wantTokens: 16384,
			body:       `{"choices":[{"message":{"content":"","reasoning_content":"思考"},"finish_reason":"length"}],"usage":{"completion_tokens":16384}}`,
		},
		{
			name:       "non-stream claude thinking hit max_tokens",
			wire:       "claude-api",
			stream:     false,
			wantTokens: 8192,
			body:       `{"content":[{"type":"thinking","thinking":"思考"}],"stop_reason":"max_tokens","usage":{"output_tokens":8192}}`,
		},
		{
			name:       "non-stream responses incomplete max_output_tokens",
			wire:       "responses",
			stream:     false,
			wantTokens: 16384,
			body:       `{"status":"incomplete","incomplete_details":{"reason":"max_output_tokens"},"output":[{"type":"reasoning","summary":[{"text":"思考"}]}],"usage":{"output_tokens":16384}}`,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if tc.stream {
					w.Header().Set("Content-Type", "text/event-stream")
				} else {
					w.Header().Set("Content-Type", "application/json")
				}
				_, _ = io.WriteString(w, tc.body)
			}))
			defer server.Close()
			input := canvasGenerationInput{Config: providerConfig{BaseURL: server.URL, APIKey: "local-test"}, StreamText: tc.stream}
			result, err := postAgentRequest(context.Background(), input, "/test", map[string]any{"max_tokens": tc.wantTokens}, tc.wire)
			if result != nil || err == nil {
				t.Fatalf("got result=%#v err=%v, want error", result, err)
			}
			if agentModelErrorReason(err) != agentModelFailureEmpty {
				t.Fatalf("reason = %s, want %s (err=%v)", agentModelErrorReason(err), agentModelFailureEmpty, err)
			}
			var streamErr *agentToolStreamError
			if !errors.As(err, &streamErr) {
				t.Fatalf("missing agentToolStreamError diagnostic on %v", err)
			}
			if streamErr.diagnostic.Failure != agentToolStreamOutputLimit || streamErr.diagnostic.FinishReason != "length" {
				t.Fatalf("unexpected diagnostic: %+v", streamErr.diagnostic)
			}
			if streamErr.diagnostic.CompletionTokens == nil || *streamErr.diagnostic.CompletionTokens != tc.wantTokens {
				t.Fatalf("unexpected completion tokens: %+v", streamErr.diagnostic)
			}
		})
	}
}

func TestDeclarativeAgentThinkingFallbackCompat(t *testing.T) {
	allowLoopbackProviderTest(t)
	var mu sync.Mutex
	var bodies []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var decoded map[string]any
		_ = json.Unmarshal(raw, &decoded)
		mu.Lock()
		bodies = append(bodies, decoded)
		callNum := len(bodies)
		mu.Unlock()
		if callNum == 1 {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnprocessableEntity)
			_, _ = io.WriteString(w, `{"error":{"message":"unknown field 'thinking'"}}`)
			return
		}
		if callNum == 2 {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, `{"error":{"message":"invalid field reasoning_effort"}}`)
			return
		}
		w.Header().Set("Content-Type", "text/event-stream")
		writeSSE(w, sseDelta(map[string]any{"content": "兼容重试成功"}))
	}))
	defer server.Close()

	input := canvasGenerationInput{
		Config:      providerConfig{BaseURL: server.URL, APIKey: "local-test", InterfaceType: "deepseek-chat", Model: "deepseek-v4.1-flash-1017"},
		StreamText:  true,
		TextOptions: canvasTextOptions{ThinkingLevel: ThinkingLevelOff},
	}
	spec := protocolcontract.RequestSpec{Method: http.MethodPost, Path: "/v1/chat/completions", ContentType: "application/json"}
	body := map[string]any{"model": "deepseek-v4.1-flash-1017", "messages": []any{map[string]any{"role": "user", "content": "hi"}}}
	applyAgentThinking(body, input, protocolcontract.TextWireChatCompletion)
	spec.Body = body

	result, err := executeDeclarativeKnownWireStream(context.Background(), input, spec, body, protocolcontract.TextWireChatCompletion)
	if err != nil || result["text"] != "兼容重试成功" {
		t.Fatalf("got result=%#v err=%v", result, err)
	}
	if len(bodies) != 3 {
		t.Fatalf("expected 3 attempts, got %d", len(bodies))
	}
	if _, ok := bodies[0]["thinking"]; !ok {
		t.Fatalf("attempt 1 missing thinking: %#v", bodies[0])
	}
	if _, ok := bodies[1]["thinking"]; ok || bodies[1]["reasoning_effort"] != "none" {
		t.Fatalf("attempt 2 should fall back to reasoning_effort=none: %#v", bodies[1])
	}
	if _, ok := bodies[2]["thinking"]; ok {
		t.Fatalf("attempt 3 still had thinking: %#v", bodies[2])
	}
	if _, ok := bodies[2]["reasoning_effort"]; ok {
		t.Fatalf("attempt 3 still had reasoning_effort: %#v", bodies[2])
	}
}

func TestCloudAgentPiDeepSeekOutputLimitEndToEnd(t *testing.T) {
	allowLoopbackProviderTest(t)
	t.Setenv("REDIS_URL", "")
	var mu sync.Mutex
	var requests []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var decoded map[string]any
		_ = json.Unmarshal(raw, &decoded)
		mu.Lock()
		requests = append(requests, decoded)
		attempt := len(requests)
		mu.Unlock()
		w.Header().Set("Content-Type", "text/event-stream")
		if attempt == 1 {
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":null,\"reasoning_content\":\"正在推演30秒分镜与9个人物形象\"}}]}\n\n")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"\"},\"finish_reason\":\"length\"}],\"usage\":{\"completion_tokens\":16384}}\n\n")
			fmt.Fprint(w, "data: [DONE]\n\n")
			return
		}
		writeSSE(w, sseDelta(map[string]any{"content": "已完成30秒分镜脚本"}))
	}))
	defer server.Close()

	s, db, _, _ := creationTestService(t)
	s = New(s.repo, s.dataDir)
	if s.pluginRuntimeErr != nil {
		t.Fatalf("pluginRuntimeErr: %v", s.pluginRuntimeErr)
	}
	s.disablePiRuntime = true
	s.legacyCloudAgentRootTask = false
	s.cloudAgentModelRetryBase = time.Millisecond
	t.Cleanup(func() { _ = s.Close() })
	if err := os.WriteFile(filepath.Join(s.dataDir, ".settings-key"), make([]byte, 32), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.ModelChannel{}).Where("id = ?", "channel").Updates(map[string]any{"base_url": server.URL, "api_key": "test-only"}).Error; err != nil {
		t.Fatal(err)
	}
	capCfg := DefaultModelCapabilityConfigForModel("deepseek-chat", "text-test")
	capCfg.Text.Thinking = nil
	capCfg.Text.ContextWindowTokens = 128000
	capCfg.Text.MaxOutputTokens = 16384
	if err := db.Model(&model.ChannelModel{}).Where("channel_id = ?", "channel").Updates(map[string]any{
		"protocol":               "deepseek-chat",
		"capability_config_json": mustEncodeModelCapabilityConfig(t, capCfg),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.CanvasProject{ID: "agent-canvas", UserID: "user", PayloadJSON: `{"nodes":[],"connections":[]}`}).Error; err != nil {
		t.Fatal(err)
	}
	req := agentTestRequest()
	req.ReasoningMode = ThinkingLevelMedium
	root, err := s.CreateCloudAgentRun("user", req, "")
	if err != nil {
		t.Fatalf("CreateCloudAgentRun: %v", err)
	}
	runID := root.ID

	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		res, err := s.cloudAgentPiModel(ctx, "user", runID, map[string]json.RawMessage{
			"messages":      json.RawMessage(`[{"role":"user","content":"按30秒写分镜"}]`),
			"thinkingLevel": json.RawMessage(`"medium"`),
		})
		if err == nil {
			m, _ := res.(map[string]any)
			if m["text"] != "已完成30秒分镜脚本" {
				err = fmt.Errorf("unexpected text: %#v", m)
			}
		} else {
			if latest, getErr := s.repo.CloudAgent("user", runID); getErr == nil {
				err = fmt.Errorf("%w (run status=%s err=%q)", err, latest.Status, latest.FailureMessage)
			}
		}
		done <- err
	}()

	prev := ""
	var firstTaskID string
	for i := 0; i < 2; i++ {
		prev = waitCloudAgentModelTask(t, ctx, s, runID, prev, done)
		if i == 0 {
			firstTaskID = prev
		}
		if err := s.ProcessNextTask(); err != nil && i == 1 {
			t.Fatalf("retry task processing failed: %v", err)
		}
	}
	if err := <-done; err != nil {
		t.Fatalf("cloudAgentPiModel failed: %v", err)
	}

	firstTask, err := s.repo.TaskForUser("user", firstTaskID)
	if err != nil {
		t.Fatal(err)
	}
	diag := taskExecutionDiagnostic(firstTask)
	if diag == nil || diag.Code != string(agentModelFailureEmpty) || diag.AgentToolStream == nil || diag.AgentToolStream.Failure != agentToolStreamOutputLimit {
		t.Fatalf("first task missing output_limit diagnostic: %s", firstTask.ExecutionDiagnosticJSON)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(requests) != 2 {
		t.Fatalf("expected 2 upstream requests, got %d", len(requests))
	}
	retryThinking, _ := requests[1]["thinking"].(map[string]any)
	if retryThinking["type"] != "disabled" {
		t.Fatalf("retry request did not disable DeepSeek thinking: %#v", requests[1]["thinking"])
	}
	if _, hasEffort := requests[1]["reasoning_effort"]; hasEffort {
		t.Fatalf("retry request should not send reasoning_effort: %#v", requests[1]["reasoning_effort"])
	}
	retryMsgs, _ := requests[1]["messages"].([]any)
	foundCorrection := false
	for _, item := range retryMsgs {
		m, _ := item.(map[string]any)
		content, _ := m["content"].(string)
		if strings.Contains(content, `"kind":"empty_output"`) && strings.Contains(content, "输出上限") {
			foundCorrection = true
			break
		}
	}
	if !foundCorrection {
		retryPayloadBytes, _ := json.Marshal(requests[1]["messages"])
		t.Fatalf("retry messages missing output-limit correction detail: %s", string(retryPayloadBytes))
	}

	_, state := agentInterjectionState(t, s, runID)
	foundProgress := false
	for _, ev := range state.Events {
		if ev.Type == "progress_summary" && ev.Payload["reason"] == "empty_output_retried" && strings.Contains(stringField(ev.Payload, "text"), "输出上限") {
			foundProgress = true
		}
	}
	if !foundProgress {
		t.Fatalf("missing output-limit progress_summary event: %+v", state.Events)
	}
}

func TestCloudAgentPiAnalysisRetrySurvivesTransientError(t *testing.T) {
	s, db, runID := piOutputLimitFixture(t)
	s.cloudAgentModelRetryBase = time.Millisecond
	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		res, err := s.cloudAgentPiModel(ctx, "user", runID, map[string]json.RawMessage{
			"messages":      json.RawMessage(`[{"role":"user","content":"分析"}]`),
			"thinkingLevel": json.RawMessage(`"medium"`),
		})
		if err == nil {
			m, _ := res.(map[string]any)
			if m["text"] != "恢复成功" {
				err = fmt.Errorf("unexpected text: %#v", m)
			}
		}
		done <- err
	}()

	// Attempt 0: empty output (consumes the 1 analysis retry)
	t0 := waitCloudAgentModelTask(t, ctx, s, runID, "", done)
	if err := db.Model(&model.Task{}).Where("id = ?", t0).Updates(map[string]any{
		"status":                    model.TaskStatusFailed,
		"error":                     "本步思考内容已达到输出上限",
		"execution_diagnostic_json": `{"phase":"execution","code":"model_empty_output","agentToolStream":{"failure":"output_limit","finishReason":"length"}}`,
	}).Error; err != nil {
		t.Fatal(err)
	}

	// Attempt 1 (thinking off): transient 502 error (should still retry!)
	t1 := waitCloudAgentModelTask(t, ctx, s, runID, t0, done)
	if err := db.Create(&model.ApiCallLog{
		ID: "log-502-" + t1, TaskID: t1, Status: model.ApiCallStatusFailed, StatusCode: 502, Error: "HTTP 502",
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.Task{}).Where("id = ?", t1).Updates(map[string]any{
		"status": model.TaskStatusFailed,
		"error":  "模型服务暂时不可用（HTTP 502）",
	}).Error; err != nil {
		t.Fatal(err)
	}

	// Attempt 2: succeeds with thinking still off and keeps PiModelRetryTaskID without duplicate progress_summary
	t2 := waitCloudAgentModelTask(t, ctx, s, runID, t1, done)
	_, activeState := agentInterjectionState(t, s, runID)
	if activeState.PiModelRetryTaskID != t2 {
		t.Fatalf("attempt 2 lost PiModelRetryTaskID: got %q want %q", activeState.PiModelRetryTaskID, t2)
	}
	progressEvents := 0
	for _, ev := range activeState.Events {
		if ev.Type == "progress_summary" && ev.Payload["reason"] == "empty_output_retried" {
			progressEvents++
		}
	}
	if progressEvents != 1 {
		t.Fatalf("expected exactly 1 empty_output_retried progress_summary, got %d", progressEvents)
	}
	task2, err := s.repo.TaskForUser("user", t2)
	if err != nil {
		t.Fatal(err)
	}
	var in2 canvasGenerationInput
	_ = json.Unmarshal([]byte(task2.InputJSON), &in2)
	if in2.TextOptions.ThinkingLevel != ThinkingLevelOff {
		t.Fatalf("attempt 2 lost ThinkingLevelOff: %q", in2.TextOptions.ThinkingLevel)
	}
	if err := db.Model(&model.Task{}).Where("id = ?", t2).Updates(map[string]any{
		"status":      model.TaskStatusSucceeded,
		"result_json": `{"text":"恢复成功"}`,
	}).Error; err != nil {
		t.Fatal(err)
	}

	if err := <-done; err != nil {
		t.Fatalf("expected recovery after transient 502 on retry, got %v", err)
	}
}

func TestCloudAgentPiDeepSeekTruncatedToolOutputLimitEndToEnd(t *testing.T) {
	allowLoopbackProviderTest(t)
	t.Setenv("REDIS_URL", "")
	var mu sync.Mutex
	var requests []map[string]any
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		var decoded map[string]any
		_ = json.Unmarshal(raw, &decoded)
		mu.Lock()
		requests = append(requests, decoded)
		attempt := len(requests)
		mu.Unlock()
		w.Header().Set("Content-Type", "text/event-stream")
		if attempt == 1 {
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":null,\"reasoning_content\":\"正在详细推演9个分镜和9个人物形象\"}}]}\n\n")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"content\":\"现在把9镜结构化分镜写入画布：\",\"tool_calls\":[{\"index\":0,\"id\":\"call_1\",\"type\":\"function\",\"function\":{\"name\":\"canvas_get_state\",\"arguments\":\"{\\\"page\\\":1\"}}]}}]}\n\n")
			fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{},\"finish_reason\":\"length\"}],\"usage\":{\"completion_tokens\":16384}}\n\n")
			fmt.Fprint(w, "data: [DONE]\n\n")
			return
		}
		fmt.Fprint(w, "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"id\":\"call_2\",\"type\":\"function\",\"function\":{\"name\":\"canvas_get_state\",\"arguments\":\"{\\\"page\\\":1}\"}}]},\"finish_reason\":\"tool_calls\"}],\"usage\":{\"completion_tokens\":48}}\n\n")
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	defer server.Close()

	s, db, _, _ := creationTestService(t)
	s = New(s.repo, s.dataDir)
	if s.pluginRuntimeErr != nil {
		t.Fatalf("pluginRuntimeErr: %v", s.pluginRuntimeErr)
	}
	s.disablePiRuntime = true
	s.legacyCloudAgentRootTask = false
	s.cloudAgentModelRetryBase = time.Millisecond
	t.Cleanup(func() { _ = s.Close() })
	if err := os.WriteFile(filepath.Join(s.dataDir, ".settings-key"), make([]byte, 32), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := db.Model(&model.ModelChannel{}).Where("id = ?", "channel").Updates(map[string]any{"base_url": server.URL, "api_key": "test-only"}).Error; err != nil {
		t.Fatal(err)
	}
	capCfg := DefaultModelCapabilityConfigForModel("deepseek-chat", "text-test")
	capCfg.Text.Thinking = nil
	capCfg.Text.ContextWindowTokens = 128000
	capCfg.Text.MaxOutputTokens = 16384
	if err := db.Model(&model.ChannelModel{}).Where("channel_id = ?", "channel").Updates(map[string]any{
		"protocol":               "deepseek-chat",
		"capability_config_json": mustEncodeModelCapabilityConfig(t, capCfg),
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&model.CanvasProject{ID: "agent-canvas", UserID: "user", PayloadJSON: `{"nodes":[],"connections":[]}`}).Error; err != nil {
		t.Fatal(err)
	}
	req := agentTestRequest()
	req.ReasoningMode = ThinkingLevelMedium
	root, err := s.CreateCloudAgentRun("user", req, "")
	if err != nil {
		t.Fatalf("CreateCloudAgentRun: %v", err)
	}
	runID := root.ID

	ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
	defer cancel()
	done := make(chan error, 1)
	go func() {
		res, err := s.cloudAgentPiModel(ctx, "user", runID, map[string]json.RawMessage{
			"messages":      json.RawMessage(`[{"role":"user","content":"写入9镜分镜"}]`),
			"thinkingLevel": json.RawMessage(`"medium"`),
		})
		if err == nil {
			m, _ := res.(map[string]any)
			calls, _ := m["toolCalls"].([]map[string]any)
			if len(calls) != 1 || calls[0]["name"] != "canvas_get_state" {
				err = fmt.Errorf("unexpected toolCalls: %#v", m)
			}
		}
		done <- err
	}()

	prev := ""
	var firstTaskID string
	for i := 0; i < 2; i++ {
		prev = waitCloudAgentModelTask(t, ctx, s, runID, prev, done)
		if i == 0 {
			firstTaskID = prev
		}
		if err := s.ProcessNextTask(); err != nil && i == 1 {
			t.Fatalf("retry task processing failed: %v", err)
		}
	}
	if err := <-done; err != nil {
		t.Fatalf("cloudAgentPiModel failed: %v", err)
	}

	firstTask, err := s.repo.TaskForUser("user", firstTaskID)
	if err != nil {
		t.Fatal(err)
	}
	diag := taskExecutionDiagnostic(firstTask)
	if diag == nil || diag.Code != string(agentModelFailureArguments) || diag.AgentToolStream == nil || diag.AgentToolStream.Failure != agentToolStreamOutputLimit {
		t.Fatalf("first task missing truncated output_limit diagnostic: %s", firstTask.ExecutionDiagnosticJSON)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(requests) != 2 {
		t.Fatalf("expected 2 upstream requests, got %d", len(requests))
	}
	retryThinking, _ := requests[1]["thinking"].(map[string]any)
	if retryThinking["type"] != "disabled" {
		t.Fatalf("truncated-tool retry did not disable DeepSeek thinking: %#v", requests[1]["thinking"])
	}
	if _, hasEffort := requests[1]["reasoning_effort"]; hasEffort {
		t.Fatalf("truncated-tool retry should not send reasoning_effort: %#v", requests[1]["reasoning_effort"])
	}
	retryMsgs, _ := requests[1]["messages"].([]any)
	foundCorrection := false
	for _, item := range retryMsgs {
		m, _ := item.(map[string]any)
		content, _ := m["content"].(string)
		if strings.Contains(content, `"kind":"truncated_tool_arguments"`) && strings.Contains(content, "分批") {
			foundCorrection = true
			break
		}
	}
	if !foundCorrection {
		b, _ := json.Marshal(requests[1]["messages"])
		t.Fatalf("retry messages missing split-batch truncated_tool_arguments detail: %s", string(b))
	}

	_, state := agentInterjectionState(t, s, runID)
	foundProgress := false
	for _, ev := range state.Events {
		if ev.Type == "progress_summary" && ev.Payload["reason"] == "empty_output_retried" && ev.Payload["taskId"] == firstTaskID && strings.Contains(stringField(ev.Payload, "text"), "关闭思考") {
			foundProgress = true
		}
	}
	if !foundProgress {
		t.Fatalf("missing truncated-tool output-limit progress_summary event: %+v", state.Events)
	}
}
