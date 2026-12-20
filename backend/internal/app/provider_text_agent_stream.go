// Agent 模型步的流式（SSE）解析：把三种协议的增量事件拼成完整的文本、推理与工具调用。
//
// 工具调用参数按 index/ID 逐段拼接；解析器只在 flush 时产出结果，中途断流视为失败而不是截断成功。

package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"yingce/backend/internal/eventstream"
	"yingce/backend/internal/model"
)

// 普通文本调用复用同一传输和解析器，不传 Agent 步选项。
type agentStreamOptions struct {
	onReasoning func(string)
}

func postStreamingAgent(ctx context.Context, config providerConfig, path string, body map[string]interface{}, protocol string, onDelta func(string), agent ...agentStreamOptions) (map[string]interface{}, error) {
	body["stream"] = true
	if protocol == "chat-completion" {
		if err := ensureChatCompletionStreamUsage(body); err != nil {
			return nil, err
		}
	}
	newParser := func() *streamingAgentParser {
		parser := newStreamingAgentRequestParser(protocol, body, onDelta)
		if len(agent) > 0 {
			parser.emitReasoning = agent[0].onReasoning
		}
		return parser
	}
	parser := newParser()
	data, mimeType, err := postStreamingBinary(ctx, config, path, body, parser.consume)
	if err != nil && protocol == "chat-completion" && streamUsageOptionRejected(err) {
		// 宿主补的 stream_options 被严格 schema 的上游拒收：去掉后重试一次，见 streamUsageOptionRejected。
		delete(body, "stream_options")
		parser = newParser()
		data, mimeType, err = postStreamingBinary(ctx, config, path, body, parser.consume)
	}
	if err != nil {
		return nil, err
	}
	if !strings.Contains(strings.ToLower(mimeType), "event-stream") {
		var payload map[string]interface{}
		if err := json.Unmarshal(data, &payload); err != nil {
			return nil, fmt.Errorf("Agent 接口返回格式无效：%w", err)
		}
		if len(agent) > 0 {
			return parseAgentStepPayload(payload, protocol)
		}
		return parseAgentToolPayload(payload, protocol)
	}
	parser.flush()
	if len(agent) > 0 {
		return parser.agentResult()
	}
	return parser.result()
}

// 只限制 Agent 已建立的 SSE 连续无进展时间，整步仍受运行策略的墙钟限制。
const cloudAgentStreamIdleTimeout = 90 * time.Second

type streamingAgentToolCall struct {
	id        string
	itemID    string
	name      string
	arguments string
}

type streamingAgentParser struct {
	protocol       string
	frames         eventstream.Decoder
	text           strings.Builder
	reasoning      strings.Builder
	toolCalls      map[int]*streamingAgentToolCall
	toolCallByID   map[string]int
	completed      map[string]interface{}
	geminiParts    []any
	geminiFinished bool
	terminal       bool
	incomplete     bool
	done           bool
	advanced       bool
	refused        bool
	diagnostic     model.AgentToolStreamDiagnostic
	err            error
	emit           func(string)
	emitReasoning  func(string)
	// claudeThinking 按内容块下标收集 Claude thinking / redacted_thinking 原文与签名，供多轮原样回传。
	claudeThinking map[int]map[string]interface{}
}

func newStreamingAgentParser(protocol string, emit func(string)) *streamingAgentParser {
	return &streamingAgentParser{protocol: protocol, toolCalls: map[int]*streamingAgentToolCall{}, toolCallByID: map[string]int{}, emit: emit}
}

func newStreamingAgentRequestParser(protocol string, body map[string]any, emit func(string)) *streamingAgentParser {
	parser := newStreamingAgentParser(protocol, emit)
	for _, field := range []string{"max_completion_tokens", "max_tokens", "max_output_tokens"} {
		if limit := intFromAny(body[field]); limit > 0 {
			parser.diagnostic.MaxOutputTokens = limit
			break
		}
	}
	return parser
}

const agentToolStreamOutputLimit = "output_limit"

type agentToolStreamError struct {
	error
	diagnostic model.AgentToolStreamDiagnostic
}

func (e *agentToolStreamError) Unwrap() error { return e.error }

func (p *streamingAgentParser) streamFailure(failure string, cause error) error {
	diagnostic := p.diagnostic
	diagnostic.Failure = failure
	return &agentToolStreamError{error: cause, diagnostic: diagnostic}
}

func (p *streamingAgentParser) consume(mimeType string, chunk []byte) providerStreamUpdate {
	if p == nil || p.err != nil || !strings.Contains(strings.ToLower(mimeType), "event-stream") || len(chunk) == 0 {
		return providerStreamUpdate{}
	}
	p.advanced = false
	p.frames.Feed(chunk, p.consumeEvent)
	return providerStreamUpdate{advanced: p.advanced, terminal: p.terminal, done: p.done || p.err != nil || p.refused}
}

func (p *streamingAgentParser) flush() {
	p.frames = eventstream.Decoder{}
}

func (p *streamingAgentParser) consumeEvent(eventName, data string) {
	if p.err != nil {
		return
	}
	raw := strings.TrimSpace(data)
	if raw == "" {
		return
	}
	if raw == "[DONE]" {
		p.terminal = true
		p.done = true
		return
	}
	var payload map[string]interface{}
	if err := json.Unmarshal([]byte(raw), &payload); err != nil {
		p.err = fmt.Errorf("Agent 流式事件解析失败：%w", err)
		return
	}
	if err := validateTextPayload(payload); err != nil {
		p.err = err
		return
	}
	switch p.protocol {
	case officialGeminiAgentInterface:
		p.consumeGeminiEvent(payload)
	case "responses":
		p.consumeResponsesEvent(eventName, payload)
	case "claude-api":
		p.consumeClaudeEvent(payload)
	default:
		p.consumeChatCompletionEvent(payload)
	}
}

func (p *streamingAgentParser) consumeResponsesEvent(eventName string, payload map[string]interface{}) {
	eventType := firstNonEmptyString(strings.TrimSpace(eventName), stringField(payload, "type"))
	switch eventType {
	case "response.output_text.delta", "output_text.delta":
		p.appendText(stringField(payload, "delta"))
	case "response.reasoning.delta", "response.reasoning_text.delta", "response.reasoning_summary_text.delta":
		p.appendReasoning(stringField(payload, "delta"))
	case "response.completed":
		p.terminal = true
		p.done = true
		p.completed, _ = payload["response"].(map[string]interface{})
	case "response.refusal.delta", "response.refusal.done":
		p.refused = true
	case "response.incomplete":
		p.terminal = true
		p.done = true
		p.incomplete = true
		response, _ := payload["response"].(map[string]any)
		p.refused = p.refused || agentPayloadRefused(response)
		if details, _ := response["incomplete_details"].(map[string]any); stringField(details, "reason") == "max_output_tokens" {
			p.diagnostic.FinishReason = "length"
		}
		if usage, _ := response["usage"].(map[string]any); usage != nil {
			if tokens := intField(usage, "output_tokens", -1); tokens >= 0 {
				p.diagnostic.CompletionTokens = &tokens
			}
		}
	case "response.failed":
		p.terminal = true
		response, _ := payload["response"].(map[string]interface{})
		errorValue, _ := response["error"].(map[string]interface{})
		p.err = errors.New(defaultString(stringField(errorValue, "message"), "Responses 上游返回失败"))
	case "response.output_item.added":
		item, _ := payload["item"].(map[string]interface{})
		if stringField(item, "type") == "function_call" {
			index := intField(payload, "output_index", len(p.toolCalls))
			p.setToolCall(index, firstNonEmptyString(stringField(item, "call_id"), stringField(item, "id")), stringField(item, "id"), stringField(item, "name"), stringField(item, "arguments"))
		}
	case "response.function_call_arguments.delta":
		index := p.responseToolCallIndex(payload)
		delta := stringField(payload, "delta")
		p.toolCall(index).arguments += delta
		p.advanced = p.advanced || delta != ""
	case "response.function_call_arguments.done":
		index := p.responseToolCallIndex(payload)
		if arguments := stringField(payload, "arguments"); arguments != "" {
			p.toolCall(index).arguments = arguments
			p.advanced = true
		}
	}
}

func (p *streamingAgentParser) responseToolCallIndex(payload map[string]interface{}) int {
	itemID := firstNonEmptyString(stringField(payload, "item_id"), stringField(payload, "call_id"))
	if index, ok := p.toolCallByID[itemID]; ok {
		return index
	}
	return intField(payload, "output_index", len(p.toolCalls))
}

func (p *streamingAgentParser) consumeChatCompletionEvent(payload map[string]interface{}) {
	choices, _ := payload["choices"].([]interface{})
	for _, value := range choices {
		choice, _ := value.(map[string]interface{})
		if stringField(choice, "finish_reason") != "" {
			p.terminal = true
		}
		delta, _ := choice["delta"].(map[string]interface{})
		if choice["finish_reason"] == "content_filter" || stringField(delta, "refusal") != "" {
			p.refused = true
		}
		p.appendText(streamContentText(delta["content"]))
		p.appendReasoning(firstRawString(stringField(delta, "reasoning_content"), stringField(delta, "reasoning"), stringField(delta, "reasoning_text")))
		for fallbackIndex, toolValue := range interfaceSlice(delta["tool_calls"]) {
			tool, _ := toolValue.(map[string]interface{})
			index := intField(tool, "index", fallbackIndex)
			function, _ := tool["function"].(map[string]interface{})
			current := p.toolCall(index)
			if id := stringField(tool, "id"); id != "" {
				current.id = id
				p.toolCallByID[id] = index
			}
			if name := stringField(function, "name"); name != "" {
				current.name = mergeToolNameFragment(current.name, name)
			}
			arguments := stringField(function, "arguments")
			current.arguments += arguments
			p.advanced = p.advanced || arguments != "" || stringField(function, "name") != ""
		}
	}
}

// mergeToolNameFragment 合并工具名分片。
//
// 标准 OpenAI 语义只在首片带 name（或无 name 的纯增量分片），直接拼接即可；
// 但部分网关（DSH 网关已实测复现）会在每个分片上重发完整工具名，按增量拼接
// 会把名字重复 N 次，超出运行时 80 字符上限后被判为结构性无效调用而整步失败。
// 这里按前缀关系区分「完整名快照」与「真增量分片」：重复/前缀退回不叠加。
func mergeToolNameFragment(current string, fragment string) string {
	switch {
	case fragment == current:
		return current
	case current == "":
		return fragment
	case strings.HasPrefix(fragment, current):
		return fragment
	case strings.HasPrefix(current, fragment):
		return current
	default:
		return current + fragment
	}
}

func (p *streamingAgentParser) consumeClaudeEvent(payload map[string]interface{}) {
	switch stringField(payload, "type") {
	case "content_block_start":
		block, _ := payload["content_block"].(map[string]interface{})
		index := intField(payload, "index", len(p.toolCalls))
		switch stringField(block, "type") {
		case "text":
			p.appendText(stringField(block, "text"))
		case "thinking":
			thinking := firstRawString(stringField(block, "thinking"), stringField(block, "text"))
			p.appendReasoning(thinking)
			p.claudeThinkingBlock(index, "thinking")["thinking"] = thinking
			if signature := stringField(block, "signature"); signature != "" {
				p.claudeThinkingBlock(index, "thinking")["signature"] = signature
			}
		case "redacted_thinking":
			p.claudeThinkingBlock(index, "redacted_thinking")["data"] = stringField(block, "data")
		case "tool_use":
			arguments := ""
			if input := block["input"]; input != nil {
				if encoded, err := json.Marshal(input); err == nil && string(encoded) != "{}" {
					arguments = string(encoded)
				}
			}
			p.setToolCall(index, stringField(block, "id"), "", stringField(block, "name"), arguments)
		}
	case "content_block_delta":
		delta, _ := payload["delta"].(map[string]interface{})
		index := intField(payload, "index", len(p.toolCalls)-1)
		if stringField(delta, "type") == "text_delta" {
			p.appendText(stringField(delta, "text"))
		}
		if stringField(delta, "type") == "thinking_delta" {
			thinking := firstRawString(stringField(delta, "thinking"), stringField(delta, "text"))
			p.appendReasoning(thinking)
			block := p.claudeThinkingBlock(index, "thinking")
			block["thinking"] = stringField(block, "thinking") + thinking
		}
		if stringField(delta, "type") == "signature_delta" {
			block := p.claudeThinkingBlock(index, "thinking")
			block["signature"] = stringField(block, "signature") + stringField(delta, "signature")
			p.advanced = p.advanced || stringField(delta, "signature") != ""
		}
		if stringField(delta, "type") == "input_json_delta" {
			partial := stringField(delta, "partial_json")
			p.toolCall(index).arguments += partial
			p.advanced = p.advanced || partial != ""
		}
	case "message_delta":
		if usage, _ := payload["usage"].(map[string]interface{}); usage != nil {
			if tokens := intField(usage, "output_tokens", -1); tokens >= 0 {
				p.diagnostic.CompletionTokens = &tokens
			}
		}
		delta, _ := payload["delta"].(map[string]interface{})
		if stopReason := stringField(delta, "stop_reason"); stopReason != "" {
			p.terminal = true
			p.refused = p.refused || stopReason == "refusal"
			if stopReason == "max_tokens" {
				p.diagnostic.FinishReason = "length"
			}
		}
	case "message_stop":
		p.terminal = true
		p.done = true
	case "error":
		errValue, _ := payload["error"].(map[string]interface{})
		p.err = errors.New(defaultString(stringField(errValue, "message"), "Claude 上游返回失败"))
	}
}

func resultString(value map[string]interface{}, key string) string {
	return stringField(value, key)
}

func (p *streamingAgentParser) claudeThinkingBlock(index int, kind string) map[string]interface{} {
	if p.claudeThinking == nil {
		p.claudeThinking = map[int]map[string]interface{}{}
	}
	block := p.claudeThinking[index]
	if block == nil {
		block = map[string]interface{}{"type": kind}
		p.claudeThinking[index] = block
	}
	return block
}

func (p *streamingAgentParser) claudeThinkingBlocks() []interface{} {
	if len(p.claudeThinking) == 0 {
		return nil
	}
	indices := make([]int, 0, len(p.claudeThinking))
	for index := range p.claudeThinking {
		indices = append(indices, index)
	}
	sort.Ints(indices)
	blocks := make([]interface{}, 0, len(indices))
	for _, index := range indices {
		blocks = append(blocks, p.claudeThinking[index])
	}
	return blocks
}

func (p *streamingAgentParser) appendText(delta string) {
	if delta == "" {
		return
	}
	p.text.WriteString(delta)
	p.advanced = p.advanced || strings.TrimSpace(delta) != ""
	if p.emit != nil {
		p.emit(delta)
	}
}

func (p *streamingAgentParser) appendReasoning(delta string) {
	if delta == "" {
		return
	}
	p.reasoning.WriteString(delta)
	p.advanced = p.advanced || strings.TrimSpace(delta) != ""
	if p.emitReasoning != nil {
		p.emitReasoning(delta)
	}
}

func (p *streamingAgentParser) toolCall(index int) *streamingAgentToolCall {
	if index < 0 {
		index = 0
	}
	if p.toolCalls[index] == nil {
		p.toolCalls[index] = &streamingAgentToolCall{}
	}
	return p.toolCalls[index]
}

func (p *streamingAgentParser) setToolCall(index int, id string, itemID string, name string, arguments string) {
	call := p.toolCall(index)
	call.id, call.itemID, call.name, call.arguments = id, itemID, name, arguments
	p.advanced = true
	if id != "" {
		p.toolCallByID[id] = index
	}
	if itemID != "" {
		p.toolCallByID[itemID] = index
	}
}

func (p *streamingAgentParser) agentResult() (map[string]any, error) {
	if p.refused {
		return nil, agentModelFailure(agentModelFailurePermanent, errors.New("上游模型拒绝了本次请求"))
	}
	if p.err == nil && p.incomplete && p.diagnostic.FinishReason == "length" {
		if len(p.toolCalls) > 0 {
			return nil, p.streamFailure(agentToolStreamOutputLimit, agentModelFailure(agentModelFailureArguments, errors.New("上游达到输出长度上限，工具调用批次未完成")))
		}
		if strings.TrimSpace(p.text.String()) == "" {
			return nil, p.streamFailure(agentToolStreamOutputLimit, agentModelFailure(agentModelFailureEmpty, errors.New("本步思考内容已达到输出上限，未返回正文或工具调用")))
		}
	}
	if p.err == nil && (!p.terminal || p.incomplete) {
		return nil, p.streamFailure("stream_interrupted", agentModelFailure(agentModelFailureStreamInterrupted, errors.New("分析中断，未收到完整结果")))
	}
	result, err := p.result()
	if err == nil && p.diagnostic.FinishReason == "length" && strings.TrimSpace(stringField(result, "text")) == "" && len(interfaceSlice(result["toolCalls"])) == 0 {
		return nil, p.streamFailure(agentToolStreamOutputLimit, agentModelFailure(agentModelFailureEmpty, errors.New("本步思考内容已达到输出上限，未返回正文或工具调用")))
	}
	return validateAgentStepResult(result, err, p.refused || agentPayloadRefused(p.completed))
}

func (p *streamingAgentParser) result() (map[string]interface{}, error) {
	if p.err != nil {
		return nil, p.err
	}
	if !p.terminal {
		return nil, errors.New("上游流式响应提前中断：未收到结束标记")
	}
	if p.completed != nil {
		result, err := parseAgentToolPayload(p.completed, p.protocol)
		if err != nil {
			return nil, err
		}
		if p.text.Len() > 0 {
			result["text"] = p.text.String()
		}
		if p.reasoning.Len() > 0 {
			result["reasoning"] = p.reasoning.String()
		}
		markAgentReasoningWire(result, p.protocol)
		return result, nil
	}
	result := map[string]interface{}{"mode": "text", "text": p.text.String(), "toolCalls": []interface{}{}}
	if p.reasoning.Len() > 0 {
		result["reasoning"] = p.reasoning.String()
	}
	if blocks := p.claudeThinkingBlocks(); len(blocks) > 0 {
		result["reasoningBlocks"] = blocks
	}
	markAgentReasoningWire(result, p.protocol)
	indices := make([]int, 0, len(p.toolCalls))
	for index := range p.toolCalls {
		indices = append(indices, index)
	}
	sort.Ints(indices)
	calls := make([]interface{}, 0, len(indices))
	for _, index := range indices {
		call := p.toolCalls[index]
		if call == nil || strings.TrimSpace(call.id) == "" || strings.TrimSpace(call.name) == "" {
			continue
		}
		arguments := call.arguments
		if strings.TrimSpace(arguments) == "" {
			arguments = "{}"
		}
		var parsed interface{}
		if err := json.Unmarshal([]byte(arguments), &parsed); err != nil {
			return nil, agentModelFailure(agentModelFailureArguments, fmt.Errorf("Agent 工具参数不是完整 JSON：%w", err))
		}
		mapped := map[string]interface{}{"id": call.id, "type": "function", "function": map[string]interface{}{"name": call.name, "arguments": arguments}}
		if call.itemID != "" {
			mapped["item_id"] = call.itemID
		}
		calls = append(calls, mapped)
	}
	result["toolCalls"] = calls
	if p.text.Len() == 0 && len(calls) == 0 {
		if p.diagnostic.FinishReason == "length" {
			return nil, p.streamFailure(agentToolStreamOutputLimit, agentModelFailure(agentModelFailureEmpty, errors.New("本步思考内容已达到输出上限，未返回正文或工具调用")))
		}
		return nil, agentModelFailure(agentModelFailureEmpty, errors.New("画布 Agent 接口没有返回内容"))
	}
	return result, nil
}

func intField(value map[string]interface{}, key string, fallback int) int {
	number, ok := value[key].(float64)
	if !ok || math.IsNaN(number) || math.IsInf(number, 0) {
		return fallback
	}
	return int(number)
}

func extractResponseReasoning(payload map[string]interface{}) string {
	var chunks []string
	for _, value := range interfaceSlice(payload["output"]) {
		item, _ := value.(map[string]interface{})
		if stringField(item, "type") != "reasoning" {
			continue
		}
		for _, key := range []string{"summary", "content"} {
			for _, part := range interfaceSlice(item[key]) {
				record, _ := part.(map[string]interface{})
				if text := strings.TrimSpace(stringField(record, "text")); text != "" {
					chunks = append(chunks, text)
				}
			}
		}
	}
	return strings.Join(chunks, "\n")
}

func interfaceSlice(value interface{}) []interface{} {
	items, _ := value.([]interface{})
	return items
}

func cloneStringAnyMap(value map[string]interface{}) map[string]interface{} {
	cloned := make(map[string]interface{}, len(value)+1)
	for key, item := range value {
		cloned[key] = item
	}
	return cloned
}
