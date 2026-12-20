package app

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestAgentStepRequiresVisibleAnswerOrTool(t *testing.T) {
	allowLoopbackProviderTest(t)
	const chat, responses, claude = "chat-completion", "responses", "claude-api"
	for _, tc := range []struct {
		name, wire, body string
		stream           bool
		reason           agentModelFailureReason
	}{
		{"chat reasoning only", chat, `{"choices":[{"message":{"reasoning_content":"摘要"}}]}`, false, agentModelFailureEmpty},
		{"chat JSON fallback", chat, `{"choices":[{"message":{"content":"  ","reasoning_content":"摘要"}}]}`, true, agentModelFailureEmpty},
		{"chat blank delta", chat, `data: {"choices":[{"delta":{"content":"\n","reasoning_content":"摘要"},"finish_reason":"stop"}]}`, true, agentModelFailureEmpty},
		{"responses summary only", responses, `{"output":[{"type":"reasoning","summary":[{"text":"摘要"}]}]}`, false, agentModelFailureEmpty},
		{"responses empty terminal", responses, `data: {"type":"response.reasoning_summary_text.delta","delta":"摘要"}

data: {"type":"response.completed","response":{"output":[]}}`, true, agentModelFailureEmpty},
		{"claude blank answer", claude, `{"content":[{"type":"thinking","thinking":"摘要"},{"type":"text","text":"　"}]}`, false, agentModelFailureEmpty},
		{"chat refusal", chat, `{"choices":[{"message":{"refusal":"拒绝"}}]}`, false, agentModelFailurePermanent},
		{"chat filtered", chat, `data: {"choices":[{"delta":{},"finish_reason":"content_filter"}]}`, true, agentModelFailurePermanent},
		{"responses refusal", responses, `{"output":[{"type":"message","content":[{"type":"refusal","refusal":"拒绝"}]}]}`, false, agentModelFailurePermanent},
		{"responses filtered", responses, `data: {"type":"response.incomplete","response":{"incomplete_details":{"reason":"content_filter"}}}`, true, agentModelFailurePermanent},
		{"claude refused", claude, `data: {"type":"message_delta","delta":{"stop_reason":"refusal"}}`, true, agentModelFailurePermanent},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				if tc.body[0] == '{' {
					w.Header().Set("Content-Type", "application/json")
				} else {
					w.Header().Set("Content-Type", "text/event-stream")
				}
				_, _ = io.WriteString(w, tc.body+"\n\n")
			}))
			defer server.Close()
			input := canvasGenerationInput{Config: providerConfig{BaseURL: server.URL, APIKey: "local-test"}, StreamText: tc.stream}
			result, err := postAgentRequest(context.Background(), input, "/test", map[string]any{}, tc.wire)
			if result != nil || err == nil || agentModelErrorReason(err) != tc.reason {
				t.Fatalf("got result=%v err=%v, want %s", result, err, tc.reason)
			}
		})
	}
}

func TestAgentStepValidatesAfterStreamMerge(t *testing.T) {
	for _, tc := range []struct {
		name, wire, data, text string
		calls                  int
	}{
		{"delta with usage only terminal", "responses", `data: {"type":"response.output_text.delta","delta":"已完成"}

data: {"type":"response.completed","response":{"output":[],"usage":{"output_tokens":3}}}`, "已完成", 0},
		{"call without text", "chat-completion", `data: {"choices":[{"delta":{"tool_calls":[{"id":"step","function":{"name":"canvas_get_state","arguments":"{}"}}]},"finish_reason":"tool_calls"}]}`, "", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parser := newStreamingAgentParser(tc.wire, nil)
			parser.consume("text/event-stream", []byte(tc.data+"\n\n"))
			parser.flush()
			got, err := parser.agentResult()
			if err != nil || got["text"] != tc.text || len(interfaceSlice(got["toolCalls"])) != tc.calls {
				t.Fatalf("got result=%v err=%v", got, err)
			}
		})
	}
}

func TestAgentStepStreamProgress(t *testing.T) {
	for _, tc := range []struct {
		protocol, frame string
		advances        bool
	}{
		{"chat-completion", ": heartbeat", false},
		{"chat-completion", "data: {\"choices\":[{\"delta\":{}}]}", false},
		{"chat-completion", "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"思考\"}}]}", true},
		{"chat-completion", "data: {\"choices\":[{\"delta\":{\"content\":\"分镜\"}}]}", true},
		{"chat-completion", "data: {\"choices\":[{\"delta\":{\"tool_calls\":[{\"index\":0,\"function\":{\"arguments\":\"{}\"}}]}}]}", true},
		{"responses", "data: {\"type\":\"response.function_call_arguments.delta\",\"delta\":\"{}\"}", true},
		{"claude-api", "data: {\"type\":\"content_block_delta\",\"delta\":{\"type\":\"input_json_delta\",\"partial_json\":\"{}\"}}", true},
		{"claude-api", "data: {\"type\":\"ping\"}", false},
	} {
		p := newStreamingAgentParser(tc.protocol, nil)
		update := p.consume("text/event-stream", []byte(tc.frame+"\n\n"))
		if update.advanced != tc.advances || update.done || update.terminal {
			t.Errorf("frame %s: %+v", tc.frame, update)
		}
		if p.consume("text/event-stream", []byte(": keepalive\n\n")).advanced {
			t.Fatal("heartbeat inherited progress")
		}
	}
}

func TestAgentStepStreamRecoveryBoundaries(t *testing.T) {
	allowLoopbackProviderTest(t)
	for _, tc := range []struct {
		name, frame string
		reason      agentModelFailureReason
	}{
		{"missing-end", "data: {\"choices\":[{\"delta\":{\"content\":\"半截\"}}]}\n\n", agentModelFailureStreamInterrupted},
		{"broken-body", "data: {\"choices\":[{\"delta\":{\"reasoning_content\":\"摘要\"}}]}\n\n", agentModelFailureStreamInterrupted},
		{"cancel", "data: {\"choices\":[{\"delta\":{\"content\":\"正在写分镜\"}}]}\n\n", agentModelFailureCancelled},
		{"done-without-eof", "data: {\"choices\":[{\"delta\":{\"content\":\"完成\"},\"finish_reason\":\"stop\"}]}\n\ndata: {\"choices\":[],\"usage\":{\"completion_tokens\":2}}\n\ndata: [DONE]\n\n", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "text/event-stream")
				if tc.name == "broken-body" {
					w.Header().Set("Content-Length", "4096")
				}
				_, _ = io.WriteString(w, tc.frame)
				w.(http.Flusher).Flush()
				if tc.name == "cancel" || tc.name == "done-without-eof" {
					<-r.Context().Done()
				}
			}))
			defer server.Close()
			ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
			defer cancel()
			ctx = context.WithValue(ctx, providerAnalyticsKey{}, providerAnalyticsContext{Operation: cloudAgentStepOperation})
			input := canvasGenerationInput{Config: providerConfig{BaseURL: server.URL}, StreamText: true}
			if tc.name == "cancel" {
				input.OnTextDelta = func(string) { cancel() }
			}
			result, err := postAgentRequest(ctx, input, "/test", map[string]any{}, "chat-completion")
			if tc.reason == "" {
				if err != nil || result["text"] != "完成" || ctx.Err() != nil {
					t.Fatalf("completed stream waited for disconnect: %v", err)
				}
			} else if err == nil || result != nil || agentModelErrorReason(err) != tc.reason {
				t.Fatalf("result=%v err=%v reason=%s", result, err, agentModelErrorReason(err))
			}
		})
	}
}

func TestAgentStepIncompleteResponseNeverDeliversPartialToolBatch(t *testing.T) {
	p := newStreamingAgentParser("responses", nil)
	p.consume("text/event-stream", []byte("data: {\"type\":\"response.output_item.added\",\"item\":{\"type\":\"function_call\",\"name\":\"canvas_apply_ops\",\"call_id\":\"c\",\"arguments\":\"{}\"}}\n\ndata: {\"type\":\"response.incomplete\"}\n\n"))
	if result, err := p.agentResult(); result != nil || agentModelErrorReason(err) != agentModelFailureStreamInterrupted {
		t.Fatalf("incomplete tool batch returned %#v, %v", result, err)
	}
}
