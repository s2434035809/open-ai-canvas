package platform

import (
	"fmt"
	"strings"
	"testing"
	"unicode/utf8"
)

// 回归测试：截断必须落在 UTF-8 字符边界上，且产出永远是合法 UTF-8，
// 否则调用日志写 PostgreSQL 会报 invalid byte sequence，订单被误标 uncertain。
func TestTruncateAPICallPayloadAlwaysValidUTF8(t *testing.T) {
	cases := []struct {
		name  string
		value string
	}{
		{"短文本原样返回", "你好，世界"},
		{"纯 ASCII 长文", strings.Repeat("a", maxAPICallPayloadBytes+500)},
		{"中文长文（3 字节字符）", strings.Repeat("测", (maxAPICallPayloadBytes+500)/3)},
		{"emoji 长文（4 字节字符）", strings.Repeat("🎬", (maxAPICallPayloadBytes+500)/4)},
		{"中日韩混排", strings.Repeat("测试テスト", (maxAPICallPayloadBytes+500)/18)},
		{"源报文本身含非法 UTF-8", strings.Repeat("ok", 70000) + "\xff\xfe" + strings.Repeat("尾", 100)},
	}
	for _, tc := range cases {
		tc := tc
		t.Run(tc.name, func(t *testing.T) {
			got := truncateAPICallPayload(tc.value)
			if !utf8.ValidString(got) {
				t.Fatalf("截断结果含非法 UTF-8")
			}
			if len(tc.value) <= maxAPICallPayloadBytes {
				if got != tc.value {
					t.Fatalf("短文本应原样返回")
				}
				return
			}
			if !strings.HasSuffix(got, fmt.Sprintf("[报文已截断，原始长度 %d 字节]", len(tc.value))) {
				t.Fatalf("缺少截断标记: %q", got[len(got)-60:])
			}
			if len(got) > maxAPICallPayloadBytes+64 {
				t.Fatalf("截断后长度越界: got %d", len(got))
			}
		})
	}
}

func TestSanitizeAPICallPayloadTruncatedJSONIsValidUTF8(t *testing.T) {
	// 中文 prompt + 大报文，走 json.MarshalIndent 格式化后仍超限的路径。
	big := make([]string, 0, 20000)
	for i := 0; i < 20000; i++ {
		big = append(big, `{"prompt":"用参考图画一段夜晚赛博朋克城市的天际线航拍镜头","index":`+fmt.Sprint(i)+`}`)
	}
	data := []byte("[" + strings.Join(big, ",") + "]")
	got := SanitizeAPICallPayload(data, "application/json")
	if !utf8.ValidString(got) {
		t.Fatalf("JSON 载体截断结果含非法 UTF-8")
	}
	if len(data) <= maxAPICallPayloadBytes {
		t.Fatalf("用例应超过截断阈值")
	}
}

func TestSanitizeAPICallPayloadRedactsTokensSSEFormsAndURLs(t *testing.T) {
	jsonPayload := []byte(`{"token":"raw-secret","refresh_token":"rt-123","input_tokens":150,"output_tokens":42,"url":"https://user:pass@cdn.example.invalid/a?sig=abc&access_key_id=ak1&v=1"}`)
	gotJSON := SanitizeAPICallPayload(jsonPayload, "application/json")
	for _, leaked := range []string{"raw-secret", "rt-123", "user:pass", "sig=abc", "ak1"} {
		if strings.Contains(gotJSON, leaked) {
			t.Fatalf("JSON redaction leaked %q in %s", leaked, gotJSON)
		}
	}
	if !strings.Contains(gotJSON, `"input_tokens": 150`) || !strings.Contains(gotJSON, `"output_tokens": 42`) {
		t.Fatalf("JSON redaction must preserve token usage counts: %s", gotJSON)
	}

	ssePayload := []byte("data: {\"refresh_token\":\"sse-rt\",\"text\":\"Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.sig123456789\"}\n\ndata: [DONE]\n")
	gotSSE := SanitizeAPICallPayload(ssePayload, "")
	if strings.Contains(gotSSE, "sse-rt") || strings.Contains(gotSSE, "eyJhbGci") {
		t.Fatalf("SSE redaction leaked secret: %s", gotSSE)
	}

	formPayload := []byte("grant_type=refresh_token&refresh_token=form-rt&model=gpt-4o")
	gotForm := SanitizeAPICallPayload(formPayload, "application/x-www-form-urlencoded")
	if strings.Contains(gotForm, "form-rt") || !strings.Contains(gotForm, "model=gpt-4o") {
		t.Fatalf("form redaction unexpected output: %s", gotForm)
	}

	plainErr := SanitizeAPICallText("upstream failed with Authorization: Bearer sk-proj-secretvalue123456 at https://u:p@api.example.invalid/v1?secret=xyz")
	for _, leaked := range []string{"sk-proj-secretvalue123456", "u:p", "secret=xyz"} {
		if strings.Contains(plainErr, leaked) {
			t.Fatalf("plain text redaction leaked %q: %s", leaked, plainErr)
		}
	}
}
