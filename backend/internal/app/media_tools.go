package app

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"regexp"
	"strings"
	"time"

	"yingce/backend/internal/outbound"
)

const (
	mediaParseMaxHTMLBytes     = 1536 << 10 // 1.5 MiB
	mediaDownloadMaxBytes      = 128 << 20  // 128 MiB
	mediaParseMaxCandidates    = 24
	mediaParserTimeout         = 20 * time.Second
	mediaDownloadStreamTimeout = 90 * time.Second
)

type MediaParseItem struct {
	URL       string `json:"url"`
	Kind      string `json:"kind"` // image | video | audio
	Title     string `json:"title,omitempty"`
	MimeType  string `json:"mimeType,omitempty"`
	SizeBytes int64  `json:"sizeBytes,omitempty"`
	Quality   string `json:"quality,omitempty"`
	Filename  string `json:"filename"`
}

type MediaParseResult struct {
	SourceURL    string           `json:"sourceUrl"`
	Title        string           `json:"title"`
	CoverURL     string           `json:"coverUrl,omitempty"`
	Author       string           `json:"author,omitempty"`
	Platform     string           `json:"platform"`
	ParserSource string           `json:"parserSource"` // direct | html | external
	Items        []MediaParseItem `json:"items"`
}

var (
	reHTMLTitle   = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	reHTMLMeta    = regexp.MustCompile(`(?is)<meta\s+[^>]*>`)
	reHTMLAttr    = regexp.MustCompile(`(?is)([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
	reHTMLMedia   = regexp.MustCompile(`(?is)<(video|audio|source|img)\s+[^>]*>`)
	reSafeFileBad = regexp.MustCompile(`[^a-zA-Z0-9._\-\p{Han}]+`)
)

// ParsePublicMediaURL 解析公开链接中的图片/视频/音频资源。
// 所有出站请求均强制经过 outbound.ValidateOutboundURL 与受控 HTTP Client，拒绝本机与内网 SSRF。
func (s *Service) ParsePublicMediaURL(ctx context.Context, rawURL string) (*MediaParseResult, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, NewAppError(http.StatusBadRequest, "请输入有效的公开媒体链接")
	}
	parsedURL, err := outbound.ValidateOutboundURL(trimmed)
	if err != nil {
		return nil, err
	}

	// 可选：如果部署者显式配置了 CANVAS_MEDIA_PARSER_URL，优先尝试外部解析服务
	if extBase := strings.TrimSpace(os.Getenv("CANVAS_MEDIA_PARSER_URL")); extBase != "" {
		if extResult, extErr := parseViaExternalMediaParser(ctx, extBase, parsedURL.String()); extErr == nil && extResult != nil && len(extResult.Items) > 0 {
			return extResult, nil
		}
	}

	client := outbound.ModelMediaHTTPClient(mediaParserTimeout)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsedURL.String(), nil)
	if err != nil {
		return nil, NewAppError(http.StatusBadRequest, "链接格式无效")
	}
	outbound.ApplyDefaultOutboundHeaders(req)
	req.Header.Set("Accept", "text/html,application/xhtml+xml,image/*,video/*,audio/*;q=0.9,*/*;q=0.8")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")

	resp, err := client.Do(req)
	if err != nil {
		return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("无法访问目标链接：%v", err))
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		return nil, NewAppError(http.StatusBadGateway, fmt.Sprintf("目标链接返回状态码 %d", resp.StatusCode))
	}

	finalURL := parsedURL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL
	}
	contentType := normalizeMime(resp.Header.Get("Content-Type"))
	platform := detectMediaPlatform(finalURL.Hostname())

	if kind := mediaKindFromMimeOrURL(contentType, finalURL); kind != "" {
		filename := buildMediaFilename(finalURL, "", contentType, kind)
		item := MediaParseItem{
			URL:       finalURL.String(),
			Kind:      kind,
			Title:     filename,
			MimeType:  contentType,
			SizeBytes: maxInt64(resp.ContentLength, 0),
			Quality:   qualityLabelForDirect(kind, contentType),
			Filename:  filename,
		}
		cover := ""
		if kind == "image" {
			cover = finalURL.String()
		}
		return &MediaParseResult{
			SourceURL:    finalURL.String(),
			Title:        filename,
			CoverURL:     cover,
			Platform:     platform,
			ParserSource: "direct",
			Items:        []MediaParseItem{item},
		}, nil
	}

	if !strings.Contains(contentType, "html") && !strings.Contains(contentType, "xml") && contentType != "" {
		return nil, NewAppError(http.StatusBadRequest, fmt.Sprintf("暂不支持解析该资源类型（%s）", contentType))
	}

	bodyBytes, err := io.ReadAll(io.LimitReader(resp.Body, mediaParseMaxHTMLBytes))
	if err != nil {
		return nil, NewAppError(http.StatusBadGateway, "读取页面内容失败")
	}
	return extractMediaFromHTML(finalURL, platform, string(bodyBytes)), nil
}

// OpenPublicMediaStream 以安全只读流方式拉取远端公开媒体资源供下载或转存。
func (s *Service) OpenPublicMediaStream(ctx context.Context, rawURL string, rangeHeader string) (*http.Response, string, error) {
	trimmed := strings.TrimSpace(rawURL)
	if trimmed == "" {
		return nil, "", NewAppError(http.StatusBadRequest, "下载地址不能为空")
	}
	parsedURL, err := outbound.ValidateOutboundURL(trimmed)
	if err != nil {
		return nil, "", err
	}

	client := outbound.ModelMediaHTTPClient(mediaDownloadStreamTimeout)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsedURL.String(), nil)
	if err != nil {
		return nil, "", NewAppError(http.StatusBadRequest, "下载地址无效")
	}
	outbound.ApplyDefaultOutboundHeaders(req)
	req.Header.Set("Accept", "image/*,video/*,audio/*,application/octet-stream;q=0.9,*/*;q=0.5")
	if strings.TrimSpace(rangeHeader) != "" {
		req.Header.Set("Range", strings.TrimSpace(rangeHeader))
	}

	resp, err := client.Do(req)
	if err != nil {
		return nil, "", NewAppError(http.StatusBadGateway, fmt.Sprintf("拉取媒体失败：%v", err))
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 400 {
		resp.Body.Close()
		return nil, "", NewAppError(http.StatusBadGateway, fmt.Sprintf("远端媒体返回状态码 %d", resp.StatusCode))
	}

	contentType := normalizeMime(resp.Header.Get("Content-Type"))
	kind := mediaKindFromMimeOrURL(contentType, parsedURL)
	if kind == "" && contentType != "application/octet-stream" {
		resp.Body.Close()
		return nil, "", NewAppError(http.StatusBadRequest, fmt.Sprintf("拒绝下载非媒体内容（%s）", contentType))
	}
	if resp.ContentLength > mediaDownloadMaxBytes {
		resp.Body.Close()
		return nil, "", NewAppError(http.StatusRequestEntityTooLarge, "媒体文件超过 128MB 安全下载上限")
	}

	filename := buildMediaFilename(parsedURL, "", contentType, kind)
	return resp, filename, nil
}

func extractMediaFromHTML(baseURL *url.URL, platform string, htmlText string) *MediaParseResult {
	title := ""
	if m := reHTMLTitle.FindStringSubmatch(htmlText); len(m) > 1 {
		title = cleanInlineText(html.UnescapeString(m[1]))
	}
	coverURL := ""
	author := ""
	seen := make(map[string]struct{})
	items := make([]MediaParseItem, 0, 8)

	addCandidate := func(raw string, kind string, quality string, mimeType string) {
		if len(items) >= mediaParseMaxCandidates {
			return
		}
		raw = strings.TrimSpace(html.UnescapeString(raw))
		if raw == "" || strings.HasPrefix(raw, "data:") || strings.HasPrefix(raw, "javascript:") || strings.HasPrefix(raw, "blob:") {
			return
		}
		ref, err := url.Parse(raw)
		if err != nil {
			return
		}
		resolved := baseURL.ResolveReference(ref)
		if _, err := outbound.ValidateOutboundURL(resolved.String()); err != nil {
			return
		}
		finalStr := resolved.String()
		if _, exists := seen[finalStr]; exists {
			return
		}
		if kind == "" {
			kind = mediaKindFromMimeOrURL(mimeType, resolved)
		}
		if kind == "" {
			return
		}
		seen[finalStr] = struct{}{}
		items = append(items, MediaParseItem{
			URL:      finalStr,
			Kind:     kind,
			Title:    title,
			MimeType: mimeType,
			Quality:  quality,
			Filename: buildMediaFilename(resolved, title, mimeType, kind),
		})
	}

	for _, tag := range reHTMLMeta.FindAllString(htmlText, -1) {
		attrs := parseHTMLAttrs(tag)
		key := strings.ToLower(mediaFirstNonEmpty(attrs["property"], attrs["name"], attrs["itemprop"]))
		content := attrs["content"]
		if key == "" || content == "" {
			continue
		}
		switch key {
		case "og:title", "twitter:title":
			if title == "" {
				title = cleanInlineText(html.UnescapeString(content))
			}
		case "author", "og:site_name":
			if author == "" {
				author = cleanInlineText(html.UnescapeString(content))
			}
		case "og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream":
			addCandidate(content, "video", "页面视频源", "")
		case "og:audio", "og:audio:secure_url":
			addCandidate(content, "audio", "页面音频源", "")
		case "og:image", "og:image:secure_url", "twitter:image", "twitter:image:src":
			if coverURL == "" {
				if ref, err := url.Parse(strings.TrimSpace(html.UnescapeString(content))); err == nil {
					resolved := baseURL.ResolveReference(ref)
					if _, err := outbound.ValidateOutboundURL(resolved.String()); err == nil {
						coverURL = resolved.String()
					}
				}
			}
			addCandidate(content, "image", "页面封面图", "")
		}
	}

	for _, tag := range reHTMLMedia.FindAllString(htmlText, -1) {
		attrs := parseHTMLAttrs(tag)
		lowerTag := strings.ToLower(tag)
		src := mediaFirstNonEmpty(attrs["src"], attrs["data-src"], attrs["data-original"])
		mimeType := normalizeMime(attrs["type"])
		if strings.HasPrefix(lowerTag, "<video") {
			if poster := attrs["poster"]; poster != "" && coverURL == "" {
				if ref, err := url.Parse(strings.TrimSpace(poster)); err == nil {
					resolved := baseURL.ResolveReference(ref)
					if _, err := outbound.ValidateOutboundURL(resolved.String()); err == nil {
						coverURL = resolved.String()
					}
				}
			}
			addCandidate(src, "video", "HTML5 视频", mimeType)
		} else if strings.HasPrefix(lowerTag, "<audio") {
			addCandidate(src, "audio", "HTML5 音频", mimeType)
		} else if strings.HasPrefix(lowerTag, "<source") {
			kind := mediaKindFromMimeOrURL(mimeType, nil)
			if kind == "" {
				kind = "video"
			}
			addCandidate(src, kind, "媒体流", mimeType)
		} else if strings.HasPrefix(lowerTag, "<img") {
			// 跳过明显是极小 icon/tracking pixel 的链接
			lowerSrc := strings.ToLower(src)
			if strings.Contains(lowerSrc, "favicon") || strings.Contains(lowerSrc, "sprite") || strings.HasSuffix(lowerSrc, ".ico") {
				continue
			}
			addCandidate(src, "image", "页面图片", mimeType)
		}
	}

	if title == "" {
		title = baseURL.Hostname()
	}

	return &MediaParseResult{
		SourceURL:    baseURL.String(),
		Title:        title,
		CoverURL:     coverURL,
		Author:       author,
		Platform:     platform,
		ParserSource: "html",
		Items:        items,
	}
}

func parseViaExternalMediaParser(ctx context.Context, baseURL string, targetURL string) (*MediaParseResult, error) {
	endpoint := strings.TrimRight(baseURL, "/") + "/api/v1/parse"
	if _, err := outbound.ValidateOutboundURL(endpoint); err != nil {
		return nil, err
	}
	payload, _ := json.Marshal(map[string]string{"url": targetURL})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if apiKey := strings.TrimSpace(os.Getenv("CANVAS_MEDIA_PARSER_API_KEY")); apiKey != "" {
		req.Header.Set("X-API-Key", apiKey)
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}
	client := outbound.OutboundHTTPClient(mediaParserTimeout)
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("external parser status %d", resp.StatusCode)
	}
	rawBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Title    string   `json:"title"`
		Author   string   `json:"author"`
		Cover    string   `json:"cover"`
		CoverURL string   `json:"cover_url"`
		Platform string   `json:"platform"`
		VideoURL string   `json:"video_url"`
		AudioURL string   `json:"audio_url"`
		Images   []string `json:"images"`
		Data     *struct {
			Title    string   `json:"title"`
			Author   string   `json:"author"`
			Cover    string   `json:"cover"`
			CoverURL string   `json:"cover_url"`
			Platform string   `json:"platform"`
			VideoURL string   `json:"video_url"`
			AudioURL string   `json:"audio_url"`
			Images   []string `json:"images"`
		} `json:"data"`
	}
	if err := json.Unmarshal(rawBody, &parsed); err != nil {
		return nil, err
	}
	title := parsed.Title
	author := parsed.Author
	cover := mediaFirstNonEmpty(parsed.CoverURL, parsed.Cover)
	platform := parsed.Platform
	videoURL := parsed.VideoURL
	audioURL := parsed.AudioURL
	images := parsed.Images
	if parsed.Data != nil {
		title = mediaFirstNonEmpty(parsed.Data.Title, title)
		author = mediaFirstNonEmpty(parsed.Data.Author, author)
		cover = mediaFirstNonEmpty(parsed.Data.CoverURL, parsed.Data.Cover, cover)
		platform = mediaFirstNonEmpty(parsed.Data.Platform, platform)
		videoURL = mediaFirstNonEmpty(parsed.Data.VideoURL, videoURL)
		audioURL = mediaFirstNonEmpty(parsed.Data.AudioURL, audioURL)
		if len(parsed.Data.Images) > 0 {
			images = parsed.Data.Images
		}
	}
	items := make([]MediaParseItem, 0, 8)
	appendValidated := func(raw string, kind string, quality string) {
		u, err := outbound.ValidateOutboundURL(strings.TrimSpace(raw))
		if err != nil {
			return
		}
		items = append(items, MediaParseItem{
			URL:      u.String(),
			Kind:     kind,
			Title:    title,
			Quality:  quality,
			Filename: buildMediaFilename(u, title, "", kind),
		})
	}
	if videoURL != "" {
		appendValidated(videoURL, "video", "高清原片")
	}
	if audioURL != "" {
		appendValidated(audioURL, "audio", "原声音频")
	}
	for idx, img := range images {
		if idx >= 16 {
			break
		}
		appendValidated(img, "image", fmt.Sprintf("图集 #%d", idx+1))
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("external parser returned no items")
	}
	return &MediaParseResult{
		SourceURL:    targetURL,
		Title:        mediaFirstNonEmpty(title, "解析媒体"),
		CoverURL:     cover,
		Author:       author,
		Platform:     mediaFirstNonEmpty(platform, detectMediaPlatform(hostOf(targetURL))),
		ParserSource: "external",
		Items:        items,
	}, nil
}

func parseHTMLAttrs(tag string) map[string]string {
	result := make(map[string]string)
	for _, match := range reHTMLAttr.FindAllStringSubmatch(tag, -1) {
		key := strings.ToLower(strings.TrimSpace(match[1]))
		val := mediaFirstNonEmpty(match[2], match[3], match[4])
		if key != "" && val != "" {
			result[key] = strings.TrimSpace(val)
		}
	}
	return result
}

func normalizeMime(raw string) string {
	mediaType, _, err := mime.ParseMediaType(strings.TrimSpace(raw))
	if err != nil {
		return strings.ToLower(strings.TrimSpace(strings.Split(raw, ";")[0]))
	}
	return strings.ToLower(mediaType)
}

func mediaKindFromMimeOrURL(contentType string, u *url.URL) string {
	switch {
	case strings.HasPrefix(contentType, "image/"):
		return "image"
	case strings.HasPrefix(contentType, "video/"):
		return "video"
	case strings.HasPrefix(contentType, "audio/"):
		return "audio"
	}
	if u == nil {
		return ""
	}
	ext := strings.ToLower(path.Ext(u.Path))
	switch ext {
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg", ".avif":
		return "image"
	case ".mp4", ".webm", ".mov", ".m4v", ".mkv":
		return "video"
	case ".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac":
		return "audio"
	default:
		return ""
	}
}

func detectMediaPlatform(host string) string {
	h := strings.ToLower(strings.TrimSpace(host))
	switch {
	case strings.Contains(h, "douyin"):
		return "抖音"
	case strings.Contains(h, "xiaohongshu") || strings.Contains(h, "xhslink"):
		return "小红书"
	case strings.Contains(h, "bilibili") || strings.Contains(h, "b23.tv"):
		return "Bilibili"
	case strings.Contains(h, "youtube") || strings.Contains(h, "youtu.be"):
		return "YouTube"
	case strings.Contains(h, "vimeo"):
		return "Vimeo"
	case strings.Contains(h, "github"):
		return "GitHub"
	case strings.Contains(h, "unsplash") || strings.Contains(h, "pexels"):
		return "摄影素材"
	case h == "":
		return "公开链接"
	default:
		return h
	}
}

func qualityLabelForDirect(kind string, contentType string) string {
	ext := strings.TrimPrefix(contentType, kind+"/")
	if ext == "" || ext == contentType {
		return "原始直链"
	}
	return "原始 " + strings.ToUpper(ext)
}

func buildMediaFilename(u *url.URL, fallbackTitle string, contentType string, kind string) string {
	base := ""
	if u != nil {
		base = strings.TrimSpace(path.Base(u.Path))
		if base == "." || base == "/" {
			base = ""
		}
	}
	if base == "" {
		base = strings.TrimSpace(fallbackTitle)
	}
	if base == "" {
		base = "media"
	}
	base = reSafeFileBad.ReplaceAllString(base, "_")
	base = strings.Trim(base, "._-")
	if base == "" {
		base = "media"
	}
	if len([]rune(base)) > 64 {
		base = string([]rune(base)[:64])
	}
	if path.Ext(base) == "" {
		ext := defaultExtForMedia(contentType, kind)
		base += ext
	}
	return base
}

func defaultExtForMedia(contentType string, kind string) string {
	switch contentType {
	case "image/png":
		return ".png"
	case "image/jpeg":
		return ".jpg"
	case "image/webp":
		return ".webp"
	case "image/gif":
		return ".gif"
	case "image/svg+xml":
		return ".svg"
	case "video/mp4":
		return ".mp4"
	case "video/webm":
		return ".webm"
	case "audio/mpeg":
		return ".mp3"
	case "audio/wav":
		return ".wav"
	}
	switch kind {
	case "image":
		return ".png"
	case "video":
		return ".mp4"
	case "audio":
		return ".mp3"
	default:
		return ".bin"
	}
}

func cleanInlineText(s string) string {
	return strings.TrimSpace(strings.Join(strings.Fields(s), " "))
}

func mediaFirstNonEmpty(values ...string) string {
	for _, v := range values {
		if trimmed := strings.TrimSpace(v); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func hostOf(raw string) string {
	if u, err := url.Parse(raw); err == nil {
		return u.Hostname()
	}
	return ""
}

func maxInt64(a, b int64) int64 {
	if a > b {
		return a
	}
	return b
}
