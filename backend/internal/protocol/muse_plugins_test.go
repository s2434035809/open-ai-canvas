package protocol

import (
	"context"
	"testing"
)

func TestMuseSparkChatMapsMessagesAndParsesText(t *testing.T) {
	adapter := officialPackageAdapter(t, "muse-spark.yingce-plugin", "muse-spark-chat")
	request := GenerationRequest{
		Model:        "muse-spark",
		Instructions: "只输出结论",
		Messages: []Message{
			{Role: "user", Content: "解释这段代码"},
			{Role: "assistant", Content: "请提供代码"},
			{Role: "user", Content: "package main"},
		},
		ProviderOptions: map[string]map[string]any{
			"muse-spark-chat": {"temperature": 0.4, "stream": false},
		},
	}
	create, err := adapter.BuildCreate(context.Background(), RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	if create.Method != "POST" || create.Path != "/v1/chat/completions" || create.ContentType != "application/json" {
		t.Fatalf("create = %#v", create)
	}
	body := manifestTestBody(t, create)
	if body["model"] != "muse-spark" || body["temperature"] != 0.4 || body["stream"] != false {
		t.Fatalf("body = %#v", body)
	}
	messages, ok := body["messages"].([]any)
	if !ok || len(messages) != 4 {
		t.Fatalf("messages = %#v, 期望 system 指令后接三条对话", body["messages"])
	}
	if system := messages[0].(map[string]any); system["role"] != "system" || system["content"] != "只输出结论" {
		t.Fatalf("system message = %#v", system)
	}

	created, err := adapter.ParseCreate(context.Background(), []byte(`{
		"id":"chat-1",
		"choices":[{"message":{"role":"assistant","content":"结论：可以运行"}}],
		"usage":{"prompt_tokens":12,"completion_tokens":8}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != StatusSucceeded || created.Result == nil || created.Result.Text != "结论：可以运行" {
		t.Fatalf("created = %#v", created)
	}
	if created.Result.Usage["completion_tokens"] != float64(8) {
		t.Fatalf("usage = %#v", created.Result.Usage)
	}
}

func TestMuseSparkResponsesMapsInputAndParsesOutput(t *testing.T) {
	adapter := officialPackageAdapter(t, "muse-spark.yingce-plugin", "muse-spark-responses")
	request := GenerationRequest{
		Model:        "muse-spark",
		Instructions: "用中文回答",
		Messages: []Message{
			{Role: "system", Content: "不要重复系统指令"},
			{Role: "user", Content: []any{
				map[string]any{"type": "text", "text": "描述这张图"},
				map[string]any{"type": "image_url", "image_url": map[string]any{"url": "https://cdn.example/ref.png"}},
			}},
		},
		ProviderOptions: map[string]map[string]any{
			"muse-spark-responses": {"max_output_tokens": 256, "response_format": map[string]any{"type": "json_object"}},
		},
	}
	create, err := adapter.BuildCreate(context.Background(), RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	if create.Method != "POST" || create.Path != "/v1/responses" {
		t.Fatalf("create = %#v", create)
	}
	body := manifestTestBody(t, create)
	if body["model"] != "muse-spark" || body["instructions"] != "用中文回答" || body["max_output_tokens"] != float64(256) {
		t.Fatalf("body = %#v", body)
	}
	input, ok := body["input"].([]any)
	if !ok || len(input) != 1 {
		t.Fatalf("input = %#v, system 消息不应重复进入 input", body["input"])
	}
	content, ok := input[0].(map[string]any)["content"].([]any)
	if !ok || len(content) != 2 {
		t.Fatalf("content = %#v", input[0])
	}
	if part := content[0].(map[string]any); part["type"] != "input_text" || part["text"] != "描述这张图" {
		t.Fatalf("text part = %#v", part)
	}
	if part := content[1].(map[string]any); part["type"] != "input_image" || part["image_url"] != "https://cdn.example/ref.png" {
		t.Fatalf("image part = %#v", part)
	}
	text, ok := body["text"].(map[string]any)
	if !ok || text["format"] == nil {
		t.Fatalf("text = %#v", body["text"])
	}

	created, err := adapter.ParseCreate(context.Background(), []byte(`{
		"id":"resp-1",
		"status":"completed",
		"output_text":"图中是一只猫",
		"usage":{"input_tokens":10,"output_tokens":5}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != StatusSucceeded || created.Result == nil || created.Result.Text != "图中是一只猫" {
		t.Fatalf("created = %#v", created)
	}
}

func TestMuseImageBuildsGenerationRequestAndParsesImages(t *testing.T) {
	adapter := officialPackageAdapter(t, "muse-image.yingce-plugin", "muse-image")
	request := GenerationRequest{
		Model:       "muse-image",
		Prompt:      "把背景改成海边",
		AspectRatio: "16:9",
		ImageCount:  2,
		Quality:     "high",
		Images: []MediaReference{
			{URL: "https://cdn.example/source.png", Order: 2},
			{DataURL: "data:image/png;base64,QUJD", Order: 1},
		},
	}
	create, err := adapter.BuildCreate(context.Background(), RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	if create.Method != "POST" || create.Path != "/v1/images/generations" || create.ContentType != "application/json" {
		t.Fatalf("create = %#v", create)
	}
	body := manifestTestBody(t, create)
	if body["model"] != "muse-image" || body["prompt"] != "把背景改成海边" || body["n"] != float64(2) {
		t.Fatalf("body = %#v", body)
	}
	if body["size"] != "16:9" || body["quality"] != "high" {
		t.Fatalf("body = %#v", body)
	}
	images, ok := body["images"].([]any)
	if !ok || len(images) != 2 {
		t.Fatalf("images = %#v", body["images"])
	}
	if first := images[0].(map[string]any); first["image_url"] != "data:image/png;base64,QUJD" {
		t.Fatalf("images[0] = %#v, 应按 order 排序", first)
	}
	if second := images[1].(map[string]any); second["image_url"] != "https://cdn.example/source.png" {
		t.Fatalf("images[1] = %#v", second)
	}

	created, err := adapter.ParseCreate(context.Background(), []byte(`{
		"created":1780000000,
		"data":[{"url":"https://cdn.example/out.png"},{"b64_json":"QUJD"}]
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if created.Status != StatusSucceeded || created.Result == nil || len(created.Result.Images) != 2 {
		t.Fatalf("created = %#v", created)
	}
	if created.Result.Images[0].URL != "https://cdn.example/out.png" {
		t.Fatalf("images[0] = %#v", created.Result.Images[0])
	}
	if created.Result.Images[1].DataURL != "data:image/png;base64,QUJD" {
		t.Fatalf("images[1] = %#v", created.Result.Images[1])
	}
}

func TestMuseVideoCreatesAndPollsTask(t *testing.T) {
	adapter := officialPackageAdapter(t, "muse-video.yingce-plugin", "muse-video")
	request := GenerationRequest{
		Model:       "muse-video",
		Prompt:      "镜头缓慢推进",
		Duration:    5,
		AspectRatio: "16:9",
		Resolution:  "720p",
		Images: []MediaReference{
			{URL: "https://cdn.example/frame.png", Order: 2},
			{URL: "https://cdn.example/first.png", Order: 1},
		},
	}
	create, err := adapter.BuildCreate(context.Background(), RequestContext{Request: request})
	if err != nil {
		t.Fatal(err)
	}
	if create.Method != "POST" || create.Path != "/v1/videos" || create.ContentType != "application/json" {
		t.Fatalf("create = %#v", create)
	}
	body := manifestTestBody(t, create)
	if body["model"] != "muse-video" || body["prompt"] != "镜头缓慢推进" || body["duration"] != float64(5) {
		t.Fatalf("body = %#v", body)
	}
	if body["aspect_ratio"] != "16:9" || body["resolution"] != "720p" {
		t.Fatalf("body = %#v", body)
	}
	images, ok := body["images"].([]any)
	if !ok || len(images) != 2 || images[0] != "https://cdn.example/first.png" {
		t.Fatalf("images = %#v, 应按 order 排序后发送 URL", body["images"])
	}

	created, err := adapter.ParseCreate(context.Background(), []byte(`{"id":"video-task-1","status":"queued"}`))
	if err != nil {
		t.Fatal(err)
	}
	if created.TaskID != "video-task-1" || created.Status != StatusPending {
		t.Fatalf("created = %#v", created)
	}

	poll, err := adapter.BuildPoll(context.Background(), PollContext{TaskID: "video-task-1"})
	if err != nil {
		t.Fatal(err)
	}
	if poll.Method != "GET" || poll.Path != "/v1/videos/video-task-1" {
		t.Fatalf("poll = %#v", poll)
	}

	processing, err := adapter.ParsePoll(context.Background(), PollContext{TaskID: "video-task-1"}, []byte(`{"id":"video-task-1","status":"in_progress"}`))
	if err != nil {
		t.Fatal(err)
	}
	if processing.Status != StatusProcessing {
		t.Fatalf("processing = %#v", processing)
	}

	completed, err := adapter.ParsePoll(context.Background(), PollContext{TaskID: "video-task-1"}, []byte(`{
		"id":"video-task-1",
		"status":"completed",
		"video_url":"https://cdn.example/result.mp4"
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if completed.Status != StatusSucceeded || completed.Result == nil || len(completed.Result.Videos) != 1 {
		t.Fatalf("completed = %#v", completed)
	}
	if completed.Result.Videos[0].URL != "https://cdn.example/result.mp4" || !completed.Result.Videos[0].Ephemeral {
		t.Fatalf("video = %#v", completed.Result.Videos[0])
	}

	failed, err := adapter.ParsePoll(context.Background(), PollContext{TaskID: "video-task-1"}, []byte(`{
		"id":"video-task-1",
		"status":"failed",
		"error":{"code":"generation_failed","message":"内容审核未通过"}
	}`))
	if err != nil {
		t.Fatal(err)
	}
	if failed.Status != StatusFailed || failed.Message != "内容审核未通过" {
		t.Fatalf("failed = %#v", failed)
	}
}
