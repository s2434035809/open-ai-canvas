package app

import (
	"io"
	"strings"
	"unicode"
	"unicode/utf8"

	"yingce/backend/internal/model"
)

const (
	cloudAgentCreationDocumentMaxBytes  = 256 << 10
	cloudAgentCreationDocumentMaxRunes  = 20000
	cloudAgentCreationDocumentsMaxRunes = 40000
)

var cloudAgentCreationDocumentMIMETypes = map[string]struct{}{
	"text/plain":    {},
	"text/markdown": {},
	"text/csv":      {},
}

func cloudAgentCreationAttachmentResourceMatches(resource *model.Resource, attachment CloudAgentAttachment) bool {
	if resource == nil || resource.Status != model.ResourceStatusReady {
		return false
	}
	if attachment.Kind == "file" {
		mimeType := strings.ToLower(strings.TrimSpace(resource.MimeType))
		_, allowed := cloudAgentCreationDocumentMIMETypes[mimeType]
		return allowed && resource.Kind == "file" && resource.Size >= 0 && resource.Size <= cloudAgentCreationDocumentMaxBytes
	}
	return strings.HasPrefix(strings.ToLower(resource.MimeType), attachment.Kind+"/")
}

func (s *Service) readCloudAgentCreationDocument(userID string, attachment CloudAgentAttachment) (string, string, error) {
	resource, body, err := s.OpenResource(userID, attachment.ResourceID)
	if err != nil {
		return "", "", BadAuthRequest("文档不存在、不属于当前用户或尚未就绪")
	}
	defer body.Close()
	if !cloudAgentCreationAttachmentResourceMatches(resource, attachment) {
		return "", "", BadAuthRequest("仅支持已就绪且不超过 256 KiB 的纯文本、Markdown 或 CSV 文档")
	}
	content, err := io.ReadAll(io.LimitReader(body, cloudAgentCreationDocumentMaxBytes+1))
	if err != nil {
		return "", "", err
	}
	if len(content) > cloudAgentCreationDocumentMaxBytes || (resource.Size > 0 && int64(len(content)) != resource.Size) || !utf8.Valid(content) {
		return "", "", BadAuthRequest("文档内容无效或超过 256 KiB 限制")
	}
	text := string(content)
	if utf8.RuneCountInString(text) > cloudAgentCreationDocumentMaxRunes {
		return "", "", BadAuthRequest("文档文本超过 20000 字符限制")
	}
	for _, char := range text {
		if unicode.IsControl(char) && char != '\n' && char != '\r' && char != '\t' {
			return "", "", BadAuthRequest("文档包含不支持的控制字符")
		}
	}
	return text, strings.ToLower(strings.TrimSpace(resource.MimeType)), nil
}
