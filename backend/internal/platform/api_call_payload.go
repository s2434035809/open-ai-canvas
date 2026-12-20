package platform

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"unicode/utf8"
	"yingce/backend/internal/kernel"
)

const maxAPICallPayloadBytes = 128 << 10
const maxAPICallPayloadSourceBytes = 1 << 20

var (
	reAuthBearer    = regexp.MustCompile(`(?i)\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*`)
	reProviderSK    = regexp.MustCompile(`\bsk-[A-Za-z0-9_\-]{12,}\b`)
	reJWT           = regexp.MustCompile(`\beyJ[A-Za-z0-9_\-]{8,}\.eyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\b`)
	reInlineURL     = regexp.MustCompile(`https?://[^\s"'<>\\]+`)
	reKeyValueToken = regexp.MustCompile(`(?i)\b(api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|auth[_-]?token|security[_-]?token|sts[_-]?token|token|authorization|password|passphrase|secret|private[_-]?key|cookie|credential|signature|x-api-key)\s*([:=])\s*("[^"]*"|'[^']*'|[^\s&,;}\]]+)`)
)

func isSecretAPICallKey(key string) bool {
	normalized := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(key), "_", ""), "-", ""))
	if normalized == "" {
		return false
	}
	// 保留 AI 用量计数字段（input_tokens / output_tokens / max_tokens / cached_tokens / total_tokens 等）。
	if normalized == "token" {
		return true
	}
	for _, secretKey := range []string{
		"apikey", "accesstoken", "refreshtoken", "idtoken", "sessiontoken",
		"authtoken", "securitytoken", "ststoken", "csrftoken", "authorization",
		"password", "passphrase", "secret", "privatekey", "cookie", "credential", "signature", "xapikey",
	} {
		if strings.Contains(normalized, secretKey) {
			return true
		}
	}
	return false
}

// SanitizeAPICallPayload 保留排障所需报文，同时阻止密钥、令牌和大段内嵌媒体进入日志库。
func SanitizeAPICallPayload(data []byte, contentType string) string {
	if len(data) == 0 {
		return ""
	}
	mediaType, params, _ := mime.ParseMediaType(contentType)
	if mediaType == "" {
		mediaType, _, _ = mime.ParseMediaType(http.DetectContentType(data))
	}
	if mediaType == "multipart/form-data" && params["boundary"] != "" {
		return sanitizeMultipartPayload(bytes.NewReader(data), params["boundary"])
	}
	if len(data) > maxAPICallPayloadSourceBytes {
		return fmt.Sprintf("[报文过大，已省略，共 %d 字节]", len(data))
	}
	if json.Valid(data) {
		var payload any
		if json.Unmarshal(data, &payload) == nil {
			formatted, err := json.MarshalIndent(sanitizeAPICallJSON(payload, ""), "", "  ")
			if err == nil {
				return truncateAPICallPayload(string(formatted))
			}
		}
	}
	if mediaType == "application/x-www-form-urlencoded" {
		if values, err := url.ParseQuery(string(data)); err == nil && len(values) > 0 {
			for key := range values {
				if isSecretAPICallKey(key) || strings.EqualFold(key, "key") || strings.EqualFold(key, "sig") {
					values.Set(key, "[REDACTED]")
				}
			}
			return truncateAPICallPayload(values.Encode())
		}
	}
	if strings.HasPrefix(mediaType, "image/") || strings.HasPrefix(mediaType, "video/") || strings.HasPrefix(mediaType, "audio/") || mediaType == "application/octet-stream" {
		return fmt.Sprintf("[%s 二进制报文，共 %d 字节]", kernel.DefaultString(mediaType, "未知类型"), len(data))
	}
	text := string(data)
	if mediaType == "text/event-stream" || strings.Contains(text, "\ndata:") || strings.HasPrefix(strings.TrimSpace(text), "data:") {
		return truncateAPICallPayload(sanitizeSSEPayload(text))
	}
	return truncateAPICallPayload(SanitizeAPICallText(text))
}

// SanitizeAPICallText 对非 JSON 文本与错误消息中的凭据、Bearer 令牌、JWT 和敏感 URL 做统一脱敏。
func SanitizeAPICallText(value string) string {
	if value == "" {
		return ""
	}
	cleaned := reInlineURL.ReplaceAllStringFunc(value, func(raw string) string {
		if sanitized, ok := sanitizeAPICallURL(raw); ok {
			return sanitized
		}
		return raw
	})
	cleaned = reAuthBearer.ReplaceAllString(cleaned, "$1 [REDACTED]")
	cleaned = reJWT.ReplaceAllString(cleaned, "[REDACTED]")
	cleaned = reProviderSK.ReplaceAllString(cleaned, "[REDACTED]")
	cleaned = reKeyValueToken.ReplaceAllString(cleaned, "$1$2[REDACTED]")
	return cleaned
}

// SanitizeAPICallURL 清理 URL 中的 userinfo 与敏感查询参数。
func SanitizeAPICallURL(value string) string {
	if sanitized, ok := sanitizeAPICallURL(value); ok {
		return sanitized
	}
	return SanitizeAPICallText(value)
}

func sanitizeSSEPayload(text string) string {
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "data:") {
			payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
			if payload != "" && payload != "[DONE]" && json.Valid([]byte(payload)) {
				var decoded any
				if json.Unmarshal([]byte(payload), &decoded) == nil {
					if encoded, err := json.Marshal(sanitizeAPICallJSON(decoded, "")); err == nil {
						lines[i] = "data: " + string(encoded)
						continue
					}
				}
			}
		}
		lines[i] = SanitizeAPICallText(line)
	}
	return strings.Join(lines, "\n")
}

func RequestPayloadForLog(req *http.Request) string {
	if req == nil || req.GetBody == nil {
		return ""
	}
	body, err := req.GetBody()
	if err != nil {
		return ""
	}
	defer body.Close()
	mediaType, params, _ := mime.ParseMediaType(req.Header.Get("Content-Type"))
	if mediaType == "multipart/form-data" && params["boundary"] != "" {
		return sanitizeMultipartPayload(body, params["boundary"])
	}
	data, err := io.ReadAll(io.LimitReader(body, maxAPICallPayloadSourceBytes+1))
	if err != nil {
		return ""
	}
	if len(data) > maxAPICallPayloadSourceBytes {
		return fmt.Sprintf("[请求报文过大，已省略，超过 %d 字节]", maxAPICallPayloadSourceBytes)
	}
	return SanitizeAPICallPayload(data, req.Header.Get("Content-Type"))
}

func sanitizeMultipartPayload(source io.Reader, boundary string) string {
	reader := multipart.NewReader(source, boundary)
	fields := make(map[string]any)
	for partIndex := 0; partIndex < 100; partIndex++ {
		part, err := reader.NextPart()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "[multipart 请求报文无法解析]"
		}
		name := part.FormName()
		if part.FileName() != "" {
			size, _ := io.Copy(io.Discard, part)
			fields[name] = map[string]any{"fileName": part.FileName(), "contentType": part.Header.Get("Content-Type"), "size": size}
		} else {
			content, _ := io.ReadAll(io.LimitReader(part, maxAPICallPayloadBytes+1))
			fields[name] = sanitizeAPICallJSON(string(content), name)
		}
		part.Close()
	}
	formatted, _ := json.MarshalIndent(fields, "", "  ")
	return truncateAPICallPayload(string(formatted))
}

func sanitizeAPICallJSON(value any, key string) any {
	normalizedKey := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(key, "_", ""), "-", ""))
	if isSecretAPICallKey(key) {
		return "[REDACTED]"
	}
	switch typed := value.(type) {
	case map[string]any:
		result := make(map[string]any, len(typed))
		for childKey, childValue := range typed {
			result[childKey] = sanitizeAPICallJSON(childValue, childKey)
		}
		return result
	case []any:
		result := make([]any, len(typed))
		for index, childValue := range typed {
			result[index] = sanitizeAPICallJSON(childValue, key)
		}
		return result
	case string:
		if strings.HasPrefix(typed, "data:") {
			mediaType := strings.TrimPrefix(strings.SplitN(typed, ";", 2)[0], "data:")
			return fmt.Sprintf("[内嵌媒体 %s，共 %d 字符]", kernel.DefaultString(mediaType, "未知类型"), len(typed))
		}
		if strings.Contains(normalizedKey, "base64") || strings.Contains(normalizedKey, "b64") {
			return fmt.Sprintf("[内嵌编码数据，共 %d 字符]", len(typed))
		}
		if sanitizedURL, ok := sanitizeAPICallURL(typed); ok {
			return sanitizedURL
		}
		return SanitizeAPICallText(typed)
	default:
		return value
	}
}

func sanitizeAPICallURL(value string) (string, bool) {
	parsed, err := url.Parse(value)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" {
		return "", false
	}
	parsed.User = nil
	query := parsed.Query()
	for key := range query {
		normalized := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(key, "_", ""), "-", ""))
		if isSecretAPICallKey(key) || strings.Contains(normalized, "token") || normalized == "key" || normalized == "sig" || normalized == "auth" || strings.Contains(normalized, "accesskeyid") {
			query.Set(key, "[REDACTED]")
		}
	}
	parsed.RawQuery = query.Encode()
	return parsed.String(), true
}

func truncateAPICallPayload(value string) string {
	if len(value) <= maxAPICallPayloadBytes {
		return value
	}
	cut := maxAPICallPayloadBytes
	for cut > 0 && !utf8.RuneStart(value[cut]) {
		cut--
	}
	// 上游报文不保证是合法 UTF-8，直接入库会被 PostgreSQL 以 invalid byte sequence 拒收。
	truncated := value[:cut]
	if !utf8.ValidString(truncated) {
		truncated = strings.ToValidUTF8(truncated, string(utf8.RuneError))
	}
	return truncated + fmt.Sprintf("\n[报文已截断，原始长度 %d 字节]", len(value))
}
