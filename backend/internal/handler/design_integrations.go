package handler

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"mime"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/netip"
	"net/url"
	"os"
	"path"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"yingce/backend/internal/service"

	"github.com/gin-gonic/gin"
	xhtml "golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

const (
	designPinterestUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
	maxClipHTMLBytes  = 2 << 20
	maxProxyImageSize = 15 << 20
	maxSafeRedirects  = 5
)

var pinterestImageURLPattern = regexp.MustCompile(`(?i)https?://i\.pinimg\.com/(?:originals|736x|564x|474x|236x)/[^"'<>\\\s]+?\.(?:jpe?g|png|webp|gif|avif)(?:\?[^"'<>\\\s]*)?`)

type pinterestPinItem struct {
	ID            string `json:"id"`
	Title         string `json:"title"`
	Description   string `json:"description"`
	DominantColor string `json:"dominantColor"`
	Width         int    `json:"width"`
	Height        int    `json:"height"`
	ImageURL      string `json:"imageUrl"`
	ThumbURL      string `json:"thumbUrl"`
	ProxyImageURL string `json:"proxyImageUrl"`
	ProxyThumbURL string `json:"proxyThumbUrl"`
	PinURL        string `json:"pinUrl"`
	Author        string `json:"author"`
}

type pinterestSearchResult struct {
	Items    []pinterestPinItem `json:"items"`
	Bookmark string             `json:"bookmark"`
	Query    string             `json:"query"`
}

type pinterestBoardResult struct {
	Items      []pinterestPinItem `json:"items"`
	SourceType string             `json:"sourceType"`
	Title      string             `json:"title"`
	Handle     string             `json:"handle"`
}

type clippedImage struct {
	URL      string `json:"url"`
	ProxyURL string `json:"proxyUrl"`
	Alt      string `json:"alt"`
}

type clippedWebpageResult struct {
	URL           string         `json:"url"`
	Title         string         `json:"title"`
	Description   string         `json:"description"`
	SiteName      string         `json:"siteName"`
	Favicon       string         `json:"favicon"`
	CoverURL      string         `json:"coverUrl"`
	ProxyCoverURL string         `json:"proxyCoverUrl"`
	Images        []clippedImage `json:"images"`
}

type pinterestSessionSnapshot struct {
	cookies []*http.Cookie
	csrf    string
	expires time.Time
}

var pinterestSessionCache struct {
	sync.Mutex
	snapshot pinterestSessionSnapshot
}

var pinterestDirectTransport = func() *http.Transport {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	// Pinterest rejects this host's Go TLS 1.3 / HTTP 2 requests. Keep the
	// verified TLS 1.2 / HTTP 1.1 profile scoped to the explicit direct mode.
	transport.TLSClientConfig = &tls.Config{MaxVersion: tls.VersionTLS12}
	transport.ForceAttemptHTTP2 = false
	transport.Protocols = new(http.Protocols)
	transport.Protocols.SetHTTP1(true)
	return transport
}()

var pinterestDNSClient = &http.Client{
	Timeout: 5 * time.Second,
	Transport: &http.Transport{
		Proxy:                 nil,
		TLSHandshakeTimeout:   4 * time.Second,
		ResponseHeaderTimeout: 4 * time.Second,
		IdleConnTimeout:       30 * time.Second,
	},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

var errPinterestDNS = errors.New("Pinterest 域名解析失败")

type pinterestRSS struct {
	XMLName xml.Name      `xml:"rss"`
	Channel pinterestFeed `xml:"channel"`
}

type pinterestFeed struct {
	Title string             `xml:"title"`
	Items []pinterestRSSItem `xml:"item"`
}

type pinterestRSSItem struct {
	Title       string `xml:"title"`
	Link        string `xml:"link"`
	Description string `xml:"description"`
}

type cancelOnCloseBody struct {
	io.ReadCloser
	cancel context.CancelFunc
}

func (body *cancelOnCloseBody) Close() error {
	err := body.ReadCloser.Close()
	body.cancel()
	return err
}

// RegisterDesignIntegrationRoutes exposes authenticated adapters for external design references.
func RegisterDesignIntegrationRoutes(r *gin.RouterGroup, svc *service.Service) {
	r.GET("/design/pinterest/search", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		query := strings.TrimSpace(c.Query("q"))
		if !isValidPinterestQuery(query) {
			fail(c, http.StatusBadRequest, errors.New("请输入有效的 Pinterest 搜索关键词（最多 300 个字符）"))
			return
		}
		limit := 24
		if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
			parsed, err := strconv.Atoi(raw)
			if err != nil || parsed < 1 || parsed > 40 {
				fail(c, http.StatusBadRequest, errors.New("Pinterest 搜索数量需为 1 到 40"))
				return
			}
			limit = parsed
		}
		bookmark := strings.TrimSpace(c.Query("bookmark"))
		if len(bookmark) > 4096 {
			fail(c, http.StatusBadRequest, errors.New("Pinterest 翻页游标过长"))
			return
		}
		result, err := searchPinterest(c.Request.Context(), query, bookmark, limit)
		if err != nil {
			fail(c, http.StatusBadGateway, err)
			return
		}
		ok(c, result)
	})

	r.GET("/design/pinterest/board", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		input := strings.TrimSpace(c.Query("input"))
		if input == "" || len(input) > 2048 {
			fail(c, http.StatusBadRequest, errors.New("请输入 Pinterest 用户名、画板链接或 Pin 链接"))
			return
		}
		result, err := fetchPinterestBoard(c.Request.Context(), input)
		if err != nil {
			fail(c, http.StatusBadGateway, err)
			return
		}
		ok(c, result)
	})

	r.POST("/design/clipper/fetch", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8<<10)
		var request struct {
			URL string `json:"url"`
		}
		if err := c.ShouldBindJSON(&request); err != nil {
			fail(c, http.StatusBadRequest, errors.New("网页地址无效"))
			return
		}
		result, err := clipWebpage(c.Request.Context(), request.URL)
		if err != nil {
			fail(c, http.StatusBadGateway, err)
			return
		}
		ok(c, result)
	})

	r.GET("/design/media-proxy", func(c *gin.Context) {
		if _, err := currentUser(c, svc); err != nil {
			failService(c, err)
			return
		}
		rawURL := strings.TrimSpace(c.Query("url"))
		if rawURL == "" || len(rawURL) > 4096 {
			fail(c, http.StatusBadRequest, errors.New("图片地址无效"))
			return
		}
		headers := map[string]string{
			"Accept": "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
		}
		if parsed, parseErr := url.Parse(rawURL); parseErr == nil {
			host := strings.ToLower(strings.TrimSuffix(parsed.Hostname(), "."))
			if isPinterestImageHost(host) || isPinterestHost(host) {
				headers["Referer"] = "https://www.pinterest.com/"
			}
		}
		response, err := safePublicGETWithResolver(c.Request.Context(), rawURL, 10*time.Second, maxProxyImageSize, headers, nil, resolveDesignMediaPublicIPs)
		if err != nil {
			if errors.Is(err, errPinterestDNS) {
				fail(c, http.StatusBadGateway, err)
				return
			}
			fail(c, http.StatusBadGateway, errors.New("图片暂时无法安全获取，请检查图片地址后重试"))
			return
		}
		defer response.Body.Close()
		contentType := strings.ToLower(strings.TrimSpace(strings.Split(response.Header.Get("Content-Type"), ";")[0]))
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			fail(c, http.StatusBadGateway, errors.New("上游地址未返回受支持的图片"))
			return
		}
		data, err := io.ReadAll(io.LimitReader(response.Body, maxProxyImageSize+1))
		if err != nil || len(data) > maxProxyImageSize {
			fail(c, http.StatusBadGateway, errors.New("图片超过 15MB 限制或读取失败"))
			return
		}
		if len(data) == 0 {
			fail(c, http.StatusBadGateway, errors.New("上游图片为空"))
			return
		}
		contentType, ok := verifiedImageContentType(contentType, response.Request.URL.Path, data)
		if !ok {
			fail(c, http.StatusBadGateway, errors.New("上游地址未返回受支持的图片"))
			return
		}
		c.Header("Content-Type", contentType)
		c.Header("Cache-Control", "public, max-age=86400")
		c.Header("X-Content-Type-Options", "nosniff")
		c.Data(http.StatusOK, contentType, data)
	})
}

func isValidPinterestQuery(query string) bool {
	return query != "" && utf8.RuneCountInString(query) <= 300
}

func searchPinterest(ctx context.Context, query, bookmark string, limit int) (pinterestSearchResult, error) {
	result := pinterestSearchResult{Items: []pinterestPinItem{}, Query: query}
	for attempt := 0; attempt < 2; attempt++ {
		session, err := getPinterestSession(ctx, attempt > 0)
		if err != nil {
			if attempt == 0 {
				continue
			}
			return result, errors.New("Pinterest 连接失败，请稍后重试或检查网络代理")
		}
		payload := map[string]any{"options": map[string]any{"query": query, "scope": "pins", "page_size": limit}, "context": map[string]any{}}
		options := payload["options"].(map[string]any)
		if bookmark != "" {
			options["bookmarks"] = []string{bookmark}
		}
		raw, _ := json.Marshal(payload)
		sourceURL := "/search/pins/?q=" + url.QueryEscape(query)
		values := url.Values{}
		values.Set("source_url", sourceURL)
		values.Set("data", string(raw))
		endpoint := "https://www.pinterest.com/resource/BaseSearchResource/get/?" + values.Encode()
		jar, _ := cookiejar.New(nil)
		jar.SetCookies(&url.URL{Scheme: "https", Host: "www.pinterest.com", Path: "/"}, cloneCookies(session.cookies))
		client := pinterestHTTPClient(12*time.Second, jar)
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return result, errors.New("Pinterest 搜索请求无效")
		}
		req.Header.Set("User-Agent", designPinterestUA)
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
		req.Header.Set("X-Pinterest-AppState", "active")
		req.Header.Set("X-Pinterest-PWS-Handler", "www/search/[scope].js")
		req.Header.Set("Referer", "https://www.pinterest.com/search/pins/?q="+url.QueryEscape(query))
		req.Header.Set("X-CSRFToken", session.csrf)
		resp, err := client.Do(req)
		if err != nil {
			if attempt == 0 {
				continue
			}
			return result, errors.New("Pinterest 搜索暂时连接超时或网络不可用，请稍后重试")
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
		resp.Body.Close()
		if readErr != nil {
			if attempt == 0 {
				continue
			}
			return result, errors.New("Pinterest 搜索结果读取失败，请稍后重试")
		}
		if isPinterestSessionFailure(resp.StatusCode) && attempt == 0 {
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			return result, errors.New("Pinterest 搜索暂不可用（可能触发上游限流），请稍后重试")
		}
		pins, next, err := parsePinterestSearchJSON(body)
		if err != nil {
			return result, errors.New("Pinterest 返回了无法识别的搜索数据，请稍后重试")
		}
		result.Items, result.Bookmark = pins, next
		return result, nil
	}
	return result, errors.New("Pinterest 会话已过期，请稍后重试")
}

func isPinterestSessionFailure(status int) bool {
	return status == http.StatusUnauthorized || status == http.StatusForbidden || status == 419
}

func getPinterestSession(ctx context.Context, force bool) (pinterestSessionSnapshot, error) {
	pinterestSessionCache.Lock()
	defer pinterestSessionCache.Unlock()
	if !force && pinterestSessionCache.snapshot.csrf != "" && time.Now().Before(pinterestSessionCache.snapshot.expires) {
		return clonePinterestSnapshot(pinterestSessionCache.snapshot), nil
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		return pinterestSessionSnapshot{}, err
	}
	client := pinterestHTTPClient(12*time.Second, jar)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://www.pinterest.com/", nil)
	if err != nil {
		return pinterestSessionSnapshot{}, err
	}
	req.Header.Set("User-Agent", designPinterestUA)
	resp, err := client.Do(req)
	if err != nil {
		return pinterestSessionSnapshot{}, err
	}
	_, readErr := io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<20))
	resp.Body.Close()
	if readErr != nil || resp.StatusCode < 200 || resp.StatusCode >= 400 {
		return pinterestSessionSnapshot{}, fmt.Errorf("Pinterest home status %d", resp.StatusCode)
	}
	root, _ := url.Parse("https://www.pinterest.com/")
	cookies := jar.Cookies(root)
	csrf := ""
	for _, cookie := range cookies {
		if cookie.Name == "csrftoken" {
			csrf = cookie.Value
			break
		}
	}
	if csrf == "" {
		return pinterestSessionSnapshot{}, errors.New("Pinterest did not issue a CSRF cookie")
	}
	pinterestSessionCache.snapshot = pinterestSessionSnapshot{cookies: cloneCookies(cookies), csrf: csrf, expires: time.Now().Add(10 * time.Minute)}
	return clonePinterestSnapshot(pinterestSessionCache.snapshot), nil
}

func pinterestHTTPClient(timeout time.Duration, jar http.CookieJar) *http.Client {
	client := &http.Client{
		Timeout: timeout,
		Jar:     jar,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= maxSafeRedirects {
				return errors.New("Pinterest 重定向次数过多")
			}
			if req.URL.Scheme != "https" || !isPinterestHost(req.URL.Hostname()) {
				return errors.New("Pinterest 跳转到非官方域名")
			}
			return nil
		},
	}
	if pinterestDirectModeEnabled() {
		client.Transport = pinterestDirectTransport
	}
	return client
}

func pinterestDirectModeEnabled() bool {
	direct, _ := strconv.ParseBool(os.Getenv("CANVAS_PINTEREST_DIRECT"))
	return direct
}

func resolveDesignMediaPublicIPs(ctx context.Context, host string) ([]netip.Addr, error) {
	if pinterestDirectModeEnabled() && (isPinterestImageHost(host) || isPinterestHost(host)) {
		return resolvePinterestPublicIPs(ctx, host, pinterestDNSClient)
	}
	return resolvePublicIPs(ctx, host)
}

func resolvePinterestPublicIPs(ctx context.Context, host string, client *http.Client) ([]netip.Addr, error) {
	// Fixed HTTPS DNS avoids the local proxy's fake-IP answers. The caller still
	// validates and pins every returned public IP through safePublicGETWithResolver.
	endpoint := "https://1.1.1.1/dns-query?" + url.Values{"name": {host}, "type": {"A"}}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("%w：请求无效", errPinterestDNS)
	}
	req.Header.Set("Accept", "application/dns-json")
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%w：DNS 服务暂时无法连接，请稍后重试", errPinterestDNS)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%w：DNS 服务返回状态 %d", errPinterestDNS, resp.StatusCode)
	}
	var payload struct {
		Status int `json:"Status"`
		Answer []struct {
			Type int    `json:"type"`
			Data string `json:"data"`
		} `json:"Answer"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 64<<10)).Decode(&payload); err != nil || payload.Status != 0 {
		return nil, fmt.Errorf("%w：DNS 响应无效", errPinterestDNS)
	}
	addresses := make([]netip.Addr, 0, len(payload.Answer))
	for _, answer := range payload.Answer {
		if answer.Type != 1 {
			continue
		}
		address, err := netip.ParseAddr(answer.Data)
		if err != nil || !address.Is4() {
			return nil, fmt.Errorf("%w：DNS 地址无效", errPinterestDNS)
		}
		addresses = append(addresses, address)
	}
	addresses, err = filterResolvedPublicIPs(addresses)
	if err != nil {
		return nil, fmt.Errorf("%w：%v", errPinterestDNS, err)
	}
	return addresses, nil
}

func cloneCookies(cookies []*http.Cookie) []*http.Cookie {
	result := make([]*http.Cookie, 0, len(cookies))
	for _, cookie := range cookies {
		copy := *cookie
		result = append(result, &copy)
	}
	return result
}

func clonePinterestSnapshot(source pinterestSessionSnapshot) pinterestSessionSnapshot {
	source.cookies = cloneCookies(source.cookies)
	return source
}

func parsePinterestSearchJSON(data []byte) ([]pinterestPinItem, string, error) {
	var root map[string]any
	if err := json.Unmarshal(data, &root); err != nil {
		return nil, "", err
	}
	resourceResponse, _ := root["resource_response"].(map[string]any)
	if resourceResponse == nil {
		return nil, "", errors.New("Pinterest response resource missing")
	}
	results, _ := resourceResponse["data"].(map[string]any)
	if results == nil {
		return nil, "", nil
	}
	itemsValue, _ := results["results"].([]any)
	items := make([]pinterestPinItem, 0, len(itemsValue))
	for _, value := range itemsValue {
		item, ok := value.(map[string]any)
		if !ok {
			continue
		}
		pin := normalizePinterestPin(item)
		if pin.ImageURL == "" || isPinterestUIItem(pin.Title) {
			continue
		}
		items = append(items, pin)
	}
	bookmark := firstString(
		getMapPath(root, "resource_response", "bookmark"),
		getMapPath(results, "bookmark"),
	)
	return items, bookmark, nil
}

func normalizePinterestPin(item map[string]any) pinterestPinItem {
	images, _ := item["images"].(map[string]any)
	imageURL, imageWidth, imageHeight := firstImage(images, "orig", "736x", "474x", "236x")
	thumbURL, _, _ := firstImage(images, "474x", "236x", "736x", "orig")
	id := firstString(item["id"], item["pin_id"])
	title := firstString(item["grid_title"], item["title"], item["auto_alt_text"], item["description"])
	description := firstString(item["description"], item["auto_alt_text"])
	if imageWidth == 0 {
		imageWidth = toInt(item["width"])
	}
	if imageHeight == 0 {
		imageHeight = toInt(item["height"])
	}
	author := firstString(getMapPath(item, "pinner", "username"), getMapPath(item, "user", "username"), item["pinner_name"])
	return newPinterestPin(id, title, description, firstString(item["dominant_color"], item["dominantColor"]), imageWidth, imageHeight, imageURL, thumbURL, author)
}

func newPinterestPin(id, title, description, color string, width, height int, imageURL, thumbURL, author string) pinterestPinItem {
	id = strings.TrimSpace(id)
	imageURL, thumbURL = normalizeRemoteImageURL(imageURL), normalizeRemoteImageURL(thumbURL)
	pinURL := ""
	if id != "" {
		pinURL = "https://www.pinterest.com/pin/" + url.PathEscape(id) + "/"
	}
	return pinterestPinItem{
		ID: id, Title: cleanHTMLText(title), Description: cleanHTMLText(description), DominantColor: color,
		Width: width, Height: height, ImageURL: imageURL, ThumbURL: thumbURL,
		ProxyImageURL: designMediaProxyPath(imageURL), ProxyThumbURL: designMediaProxyPath(thumbURL), PinURL: pinURL, Author: author,
	}
}

func firstImage(images map[string]any, keys ...string) (string, int, int) {
	for _, key := range keys {
		value, ok := images[key]
		if !ok {
			continue
		}
		if image, ok := value.(map[string]any); ok {
			imageURL := firstString(image["url"], image["src"])
			if imageURL != "" {
				return imageURL, toInt(image["width"]), toInt(image["height"])
			}
		} else if imageURL := firstString(value); imageURL != "" {
			return imageURL, 0, 0
		}
	}
	return "", 0, 0
}

func isPinterestUIItem(title string) bool {
	title = strings.ToLower(strings.TrimSpace(title))
	return strings.HasPrefix(title, "shop ") || title == "shop" || title == "more ideas" || title == "see more"
}

func firstString(values ...any) string {
	for _, value := range values {
		if text, ok := value.(string); ok && strings.TrimSpace(text) != "" {
			return strings.TrimSpace(text)
		}
	}
	return ""
}

func getMapPath(root any, keys ...string) any {
	value := root
	for _, key := range keys {
		object, ok := value.(map[string]any)
		if !ok {
			return nil
		}
		value = object[key]
	}
	return value
}

func toInt(value any) int {
	switch v := value.(type) {
	case float64:
		return int(v)
	case int:
		return v
	case json.Number:
		parsed, _ := v.Int64()
		return int(parsed)
	case string:
		parsed, _ := strconv.Atoi(v)
		return parsed
	}
	return 0
}

func fetchPinterestBoard(ctx context.Context, input string) (pinterestBoardResult, error) {
	if !strings.Contains(input, "://") && !strings.HasPrefix(input, "//") {
		input = strings.TrimPrefix(input, "@")
		if !pinterestHandlePattern.MatchString(input) {
			return pinterestBoardResult{}, errors.New("Pinterest 用户名格式无效")
		}
		return fetchPinterestRSS(ctx, input, "", "user")
	}
	parsed, err := url.Parse(input)
	if err != nil || !strings.EqualFold(parsed.Scheme, "https") || !isPinterestOrShortHost(parsed.Hostname()) || parsed.User != nil {
		return pinterestBoardResult{}, errors.New("仅支持 Pinterest 官方主页、画板或 Pin 链接")
	}
	segments := splitPath(parsed.Path)
	if strings.EqualFold(parsed.Hostname(), "pin.it") || (len(segments) > 0 && segments[0] == "pin") {
		return fetchPinterestPinPage(ctx, parsed)
	}
	if len(segments) == 0 {
		return pinterestBoardResult{}, errors.New("Pinterest 链接缺少用户名")
	}
	handle := segments[0]
	if !pinterestHandlePattern.MatchString(handle) {
		return pinterestBoardResult{}, errors.New("Pinterest 用户名格式无效")
	}
	if len(segments) == 1 {
		return fetchPinterestRSS(ctx, handle, "", "user")
	}
	board := strings.TrimSuffix(segments[1], ".rss")
	if !pinterestHandlePattern.MatchString(board) {
		return pinterestBoardResult{}, errors.New("Pinterest 画板名称格式无效")
	}
	result, rssErr := fetchPinterestRSS(ctx, handle, board, "board")
	if rssErr == nil && len(result.Items) > 0 {
		return result, nil
	}
	pageURL := &url.URL{Scheme: "https", Host: "www.pinterest.com", Path: "/" + handle + "/" + board + "/"}
	page, _, finalPageURL, fetchErr := fetchSafePinterestPage(ctx, pageURL.String(), maxClipHTMLBytes)
	if fetchErr != nil {
		if rssErr != nil {
			return pinterestBoardResult{}, errors.New("Pinterest 画板无法获取，请稍后重试")
		}
		return pinterestBoardResult{}, fetchErr
	}
	finalURL, _ := url.Parse(finalPageURL)
	title, description, images, _, _ := parseHTMLImages(finalURL, page)
	images = appendPinterestHTMLImages(finalURL, page, images)
	items := pinterestPinsFromPage(finalPageURL, title, description, images, handle)
	if len(items) == 0 {
		return pinterestBoardResult{}, errors.New("Pinterest 画板暂时没有可用图片或上游拒绝访问")
	}
	return pinterestBoardResult{Items: items, SourceType: "board", Title: firstString(title, board), Handle: handle}, nil
}

var pinterestHandlePattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,100}$`)

func fetchPinterestRSS(ctx context.Context, handle, board, sourceType string) (pinterestBoardResult, error) {
	feedPath := "/" + handle + "/feed.rss"
	if board != "" {
		feedPath = "/" + handle + "/" + board + ".rss"
	}
	feedURL := "https://www.pinterest.com" + feedPath
	body, status, _, err := fetchSafePinterestPage(ctx, feedURL, maxClipHTMLBytes)
	if err != nil {
		if errors.Is(err, errPinterestDNS) {
			return pinterestBoardResult{}, err
		}
		return pinterestBoardResult{}, errors.New("Pinterest 订阅源暂时无法访问，请稍后重试")
	}
	if status < 200 || status >= 300 {
		return pinterestBoardResult{}, errors.New("Pinterest 订阅源返回了错误状态")
	}
	items, title, err := parsePinterestRSS(body, handle)
	if err != nil {
		return pinterestBoardResult{}, errors.New("Pinterest 订阅源格式无法识别")
	}
	return pinterestBoardResult{Items: items, SourceType: sourceType, Title: firstString(title, board, handle), Handle: handle}, nil
}

func parsePinterestRSS(data []byte, handle string) ([]pinterestPinItem, string, error) {
	var feed pinterestRSS
	if err := xml.Unmarshal(data, &feed); err != nil {
		return nil, "", err
	}
	items := make([]pinterestPinItem, 0, len(feed.Channel.Items))
	for _, item := range feed.Channel.Items {
		link := strings.TrimSpace(html.UnescapeString(item.Link))
		images := extractHTMLImageSources(item.Description)
		if len(images) == 0 {
			continue
		}
		thumbURL := images[0]
		imageURL := strings.Replace(thumbURL, "/236x/", "/736x/", 1)
		id := pinIDFromURL(link)
		items = append(items, newPinterestPin(id, item.Title, stripHTML(item.Description), "", 0, 0, imageURL, thumbURL, handle))
	}
	return items, feed.Channel.Title, nil
}

func fetchPinterestPinPage(ctx context.Context, pinURL *url.URL) (pinterestBoardResult, error) {
	if !isPinterestOrShortHost(pinURL.Hostname()) {
		return pinterestBoardResult{}, errors.New("Pin 链接域名无效")
	}
	body, status, finalPageURL, err := fetchSafePinterestPage(ctx, pinURL.String(), maxClipHTMLBytes)
	if err != nil || status < 200 || status >= 400 {
		return pinterestBoardResult{}, errors.New("Pinterest Pin 页面暂时无法访问")
	}
	if len(body) == 0 {
		return pinterestBoardResult{}, errors.New("Pinterest Pin 页面没有可读取内容")
	}
	finalURL, _ := url.Parse(finalPageURL)
	title, description, images, _, _ := parseHTMLImages(finalURL, body)
	images = appendPinterestHTMLImages(finalURL, body, images)
	items := pinterestPinsFromPage(finalPageURL, title, description, images, "")
	if len(items) == 0 {
		return pinterestBoardResult{}, errors.New("Pinterest Pin 页面没有提取到图片")
	}
	return pinterestBoardResult{Items: items, SourceType: "pin", Title: title, Handle: ""}, nil
}

func pinterestPinsFromPage(pageURL, title, description string, images []clippedImage, author string) []pinterestPinItem {
	id := pinIDFromURL(pageURL)
	items := make([]pinterestPinItem, 0, len(images))
	seen := make(map[string]bool)
	for _, image := range images {
		parsed, err := url.Parse(image.URL)
		if err != nil || !strings.EqualFold(parsed.Hostname(), "i.pinimg.com") || seen[image.URL] {
			continue
		}
		seen[image.URL] = true
		items = append(items, newPinterestPin(id, firstString(image.Alt, title), description, "", 0, 0, upgradePinterestImage(image.URL), image.URL, author))
	}
	return items
}

func appendPinterestHTMLImages(page *url.URL, body []byte, images []clippedImage) []clippedImage {
	seen := make(map[string]bool, len(images))
	for _, image := range images {
		seen[image.URL] = true
	}
	markup := strings.NewReplacer(`\u002F`, "/", `\/`, "/", `\u0026`, "&", `&amp;`, "&").Replace(string(body))
	for _, raw := range pinterestImageURLPattern.FindAllString(markup, 100) {
		resolved := absoluteHTTPURL(page, raw)
		if resolved == "" || seen[resolved] {
			continue
		}
		seen[resolved] = true
		images = append(images, clippedImage{URL: resolved})
	}
	return images
}

func upgradePinterestImage(value string) string {
	for _, size := range []string{"236x", "474x", "564x"} {
		if strings.Contains(value, "/"+size+"/") {
			return strings.Replace(value, "/"+size+"/", "/736x/", 1)
		}
	}
	return value
}

func pinIDFromURL(value string) string {
	parsed, err := url.Parse(value)
	if err != nil {
		return ""
	}
	parts := splitPath(parsed.Path)
	if len(parts) >= 2 && parts[0] == "pin" {
		return parts[1]
	}
	return ""
}

func fetchSafePinterestPage(ctx context.Context, rawURL string, maxBytes int64) ([]byte, int, string, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Scheme != "https" || !isPinterestHost(parsed.Hostname()) {
		return nil, 0, "", errors.New("Pinterest 地址无效")
	}
	resp, err := safePublicGETWithResolver(ctx, rawURL, 12*time.Second, maxBytes, map[string]string{"Accept": "text/html,application/xml,application/rss+xml,*/*"}, isPinterestHost, resolveDesignMediaPublicIPs)
	if err != nil {
		return nil, 0, "", err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
	if err != nil || int64(len(data)) > maxBytes {
		return nil, resp.StatusCode, "", errors.New("Pinterest 响应过大或读取失败")
	}
	finalURL := rawURL
	if resp.Request != nil && resp.Request.URL != nil {
		finalURL = resp.Request.URL.String()
	}
	return data, resp.StatusCode, finalURL, nil
}

func clipWebpage(ctx context.Context, raw string) (clippedWebpageResult, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || len(raw) > 4096 {
		return clippedWebpageResult{}, errors.New("网页地址无效或过长")
	}
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	resp, err := safePublicGET(ctx, raw, 10*time.Second, maxClipHTMLBytes, map[string]string{"User-Agent": designPinterestUA, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8"}, nil)
	if err != nil {
		return clippedWebpageResult{}, errors.New("网页无法安全访问，请检查网址和网络后重试")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return clippedWebpageResult{}, errors.New("网页返回了错误状态，无法剪藏")
	}
	contentType := strings.ToLower(resp.Header.Get("Content-Type"))
	if strings.HasPrefix(contentType, "image/") {
		finalURL := resp.Request.URL
		imgURL := finalURL.String()
		return clippedWebpageResult{
			URL:           imgURL,
			Title:         "直链参考图片",
			SiteName:      finalURL.Hostname(),
			CoverURL:      imgURL,
			ProxyCoverURL: designMediaProxyPath(imgURL),
			Images: []clippedImage{
				{URL: imgURL, ProxyURL: designMediaProxyPath(imgURL), Alt: "网页图片直链"},
			},
		}, nil
	}
	if contentType != "" && !strings.Contains(contentType, "text/html") && !strings.Contains(contentType, "application/xhtml+xml") {
		return clippedWebpageResult{}, errors.New("目标地址不是 HTML 网页")
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxClipHTMLBytes+1))
	if err != nil || len(body) > maxClipHTMLBytes {
		return clippedWebpageResult{}, errors.New("网页内容超过 2MB 限制或读取失败")
	}
	finalURL := resp.Request.URL
	title, description, images, favicon, siteName := parseHTMLImages(finalURL, body)
	cover := ""
	if len(images) > 0 {
		cover = images[0].URL
	}
	host := finalURL.Hostname()
	return clippedWebpageResult{
		URL: finalURL.String(), Title: title, Description: description, SiteName: firstString(siteName, host),
		Favicon: favicon, CoverURL: cover, ProxyCoverURL: designMediaProxyPath(cover), Images: proxyClipImages(images),
	}, nil
}

func parseHTMLImages(page *url.URL, body []byte) (title, description string, images []clippedImage, favicon, siteName string) {
	doc, err := xhtml.Parse(strings.NewReader(string(body)))
	if err != nil {
		return "", "", []clippedImage{}, "", ""
	}
	imageSeen := make(map[string]bool)
	var ogImages, twitterImages, contentImages []clippedImage
	var ogDescription, metaDescription string
	var visit func(*xhtml.Node)
	visit = func(node *xhtml.Node) {
		if node.Type == xhtml.ElementNode {
			switch node.DataAtom {
			case atom.Title:
				if title == "" {
					title = cleanHTMLText(nodeText(node))
				}
			case atom.Meta:
				name := strings.ToLower(attribute(node, "name"))
				property := strings.ToLower(attribute(node, "property"))
				content := strings.TrimSpace(attribute(node, "content"))
				switch {
				case property == "og:title" && content != "":
					title = firstString(content, title)
				case property == "og:description" && content != "":
					ogDescription = firstString(ogDescription, content)
				case name == "description" && content != "":
					metaDescription = firstString(metaDescription, content)
				case property == "og:site_name" && content != "":
					siteName = content
				case (property == "og:image" || property == "og:image:url") && content != "":
					addPageImage(page, content, attribute(node, "alt"), imageSeen, &ogImages)
				case (name == "twitter:image" || name == "twitter:image:src") && content != "":
					addPageImage(page, content, attribute(node, "alt"), imageSeen, &twitterImages)
				}
			case atom.Link:
				rel := strings.ToLower(attribute(node, "rel"))
				if favicon == "" && (strings.Contains(rel, "icon") || strings.Contains(rel, "shortcut icon")) {
					favicon = absoluteHTTPURL(page, attribute(node, "href"))
				}
			case atom.Img:
				if isTrackingImage(node) {
					break
				}
				alt := attribute(node, "alt")
				addPageImage(page, attribute(node, "data-src"), alt, imageSeen, &contentImages)
				addPageImage(page, attribute(node, "src"), alt, imageSeen, &contentImages)
				for _, srcsetURL := range parseSrcset(attribute(node, "srcset")) {
					addPageImage(page, srcsetURL, alt, imageSeen, &contentImages)
				}
			}
		}
		for child := node.FirstChild; child != nil && len(ogImages)+len(twitterImages)+len(contentImages) < 60; child = child.NextSibling {
			visit(child)
		}
	}
	visit(doc)
	images = append(ogImages, twitterImages...)
	images = append(images, contentImages...)
	if len(images) > 30 {
		images = images[:30]
	}
	description = firstString(ogDescription, metaDescription)
	return cleanHTMLText(title), cleanHTMLText(description), images, favicon, cleanHTMLText(siteName)
}

func isTrackingImage(node *xhtml.Node) bool {
	width, _ := strconv.Atoi(attribute(node, "width"))
	height, _ := strconv.Atoi(attribute(node, "height"))
	return width == 1 && height == 1
}

func addPageImage(page *url.URL, raw, alt string, seen map[string]bool, images *[]clippedImage) {
	if len(*images) >= 60 {
		return
	}
	resolved := absoluteHTTPURL(page, raw)
	if resolved == "" || seen[resolved] || isTrackingURL(raw) {
		return
	}
	seen[resolved] = true
	*images = append(*images, clippedImage{URL: resolved, Alt: cleanHTMLText(alt)})
}

func isTrackingURL(raw string) bool {
	lower := strings.ToLower(strings.TrimSpace(raw))
	return strings.HasPrefix(lower, "data:") || strings.HasPrefix(lower, "javascript:") || strings.Contains(lower, "1x1") || strings.Contains(lower, "pixel.gif") || strings.Contains(lower, "spacer.gif")
}

func absoluteHTTPURL(base *url.URL, raw string) string {
	raw = strings.TrimSpace(html.UnescapeString(raw))
	if raw == "" || strings.HasPrefix(strings.ToLower(raw), "data:") || strings.HasPrefix(strings.ToLower(raw), "javascript:") {
		return ""
	}
	parsed, err := url.Parse(raw)
	if err != nil {
		return ""
	}
	resolved := base.ResolveReference(parsed)
	if (resolved.Scheme != "http" && resolved.Scheme != "https") || resolved.Hostname() == "" || resolved.User != nil {
		return ""
	}
	resolved.Fragment = ""
	return resolved.String()
}

func parseSrcset(value string) []string {
	var urls []string
	for _, candidate := range strings.Split(value, ",") {
		fields := strings.Fields(strings.TrimSpace(candidate))
		if len(fields) > 0 && !isTrackingURL(fields[0]) {
			urls = append(urls, fields[0])
		}
	}
	return urls
}

func bestSrcset(value string) string {
	urls := parseSrcset(value)
	if len(urls) == 0 {
		return ""
	}
	return urls[len(urls)-1]
}

func extractHTMLImageSources(fragment string) []string {
	doc, err := xhtml.Parse(strings.NewReader(html.UnescapeString(fragment)))
	if err != nil {
		return nil
	}
	var sources []string
	var visit func(*xhtml.Node)
	visit = func(node *xhtml.Node) {
		if node.Type == xhtml.ElementNode && node.DataAtom == atom.Img {
			if source := firstString(attribute(node, "src"), attribute(node, "data-src")); source != "" {
				sources = append(sources, source)
			}
		}
		for child := node.FirstChild; child != nil; child = child.NextSibling {
			visit(child)
		}
	}
	visit(doc)
	return sources
}

func proxyClipImages(images []clippedImage) []clippedImage {
	for i := range images {
		images[i].ProxyURL = designMediaProxyPath(images[i].URL)
	}
	return images
}

func designMediaProxyPath(raw string) string {
	if raw == "" {
		return ""
	}
	return "/api/design/media-proxy?url=" + url.QueryEscape(raw)
}

func safeImageContentType(value string) bool {
	return strings.HasPrefix(value, "image/") && value != "image/svg+xml"
}

func verifiedImageContentType(contentType, imagePath string, data []byte) (string, bool) {
	if safeImageContentType(contentType) {
		return contentType, true
	}
	if contentType != "" && contentType != "application/octet-stream" && contentType != "binary/octet-stream" {
		return "", false
	}
	extensionType := mime.TypeByExtension(path.Ext(imagePath))
	extensionType = strings.ToLower(strings.TrimSpace(strings.Split(extensionType, ";")[0]))
	if !safeImageContentType(extensionType) {
		return "", false
	}
	detectedType := strings.ToLower(strings.TrimSpace(strings.Split(http.DetectContentType(data), ";")[0]))
	if !safeImageContentType(detectedType) {
		return "", false
	}
	return detectedType, true
}

func cleanHTMLText(value string) string {
	value = html.UnescapeString(value)
	return strings.Join(strings.Fields(strings.TrimSpace(stripHTML(value))), " ")
}

func stripHTML(value string) string {
	doc, err := xhtml.Parse(strings.NewReader(value))
	if err != nil {
		return value
	}
	return strings.TrimSpace(nodeText(doc))
}

func nodeText(node *xhtml.Node) string {
	if node.Type == xhtml.TextNode {
		return node.Data
	}
	var parts []string
	for child := node.FirstChild; child != nil; child = child.NextSibling {
		if value := nodeText(child); value != "" {
			parts = append(parts, value)
		}
	}
	return strings.Join(parts, " ")
}

func attribute(node *xhtml.Node, key string) string {
	for _, attribute := range node.Attr {
		if strings.EqualFold(attribute.Key, key) {
			return attribute.Val
		}
	}
	return ""
}

func normalizeRemoteImageURL(value string) string {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil || (parsed.Scheme != "https" && parsed.Scheme != "http") || parsed.Hostname() == "" || parsed.User != nil {
		return ""
	}
	return parsed.String()
}

func splitPath(value string) []string {
	var parts []string
	for _, part := range strings.Split(strings.Trim(value, "/"), "/") {
		if part != "" {
			parts = append(parts, part)
		}
	}
	return parts
}

func isPinterestHost(host string) bool {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	return host == "pinterest.com" || strings.HasSuffix(host, ".pinterest.com") || host == "pin.it"
}

func isPinterestImageHost(host string) bool {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	return host == "pinimg.com" || strings.HasSuffix(host, ".pinimg.com")
}

func isPinterestOrShortHost(host string) bool {
	return isPinterestHost(host)
}

// safePublicGET resolves and pins one public IP per redirect hop. This deliberately
// bypasses configured proxies so their remote DNS cannot bypass destination checks.
func safePublicGET(ctx context.Context, rawURL string, timeout time.Duration, maxBytes int64, headers map[string]string, allowHost func(string) bool) (*http.Response, error) {
	return safePublicGETWithResolver(ctx, rawURL, timeout, maxBytes, headers, allowHost, resolvePublicIPs)
}

func safePublicGETWithResolver(ctx context.Context, rawURL string, timeout time.Duration, maxBytes int64, headers map[string]string, allowHost func(string) bool, resolve func(context.Context, string) ([]netip.Addr, error)) (*http.Response, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	current, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || !current.IsAbs() || current.Hostname() == "" || current.User != nil {
		cancel()
		return nil, errors.New("网址格式无效")
	}
	// Fragments are client-side only and are never sent in HTTP requests.
	current.Fragment = ""
	current.RawFragment = ""
	for redirects := 0; redirects <= maxSafeRedirects; redirects++ {
		if current.Scheme != "http" && current.Scheme != "https" {
			cancel()
			return nil, errors.New("只允许访问 HTTP 或 HTTPS 网页")
		}
		if current.User != nil || (allowHost != nil && !allowHost(current.Hostname())) {
			cancel()
			return nil, errors.New("网页跳转地址不受支持")
		}
		addresses, err := resolve(ctx, current.Hostname())
		if err != nil {
			cancel()
			return nil, err
		}
		transport := &http.Transport{
			Proxy: nil,
			DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
				host, port, err := net.SplitHostPort(address)
				if err != nil || !strings.EqualFold(strings.TrimSuffix(host, "."), strings.TrimSuffix(current.Hostname(), ".")) {
					return nil, errors.New("目标主机与已校验地址不一致")
				}
				var dialErr error
				for _, ip := range addresses {
					conn, err := (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
					if err == nil {
						return conn, nil
					}
					dialErr = err
				}
				return nil, dialErr
			},
			TLSHandshakeTimeout:   5 * time.Second,
			ResponseHeaderTimeout: 8 * time.Second,
			DisableKeepAlives:     true,
		}
		client := &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, current.String(), nil)
		if err != nil {
			transport.CloseIdleConnections()
			cancel()
			return nil, err
		}
		req.Header.Set("User-Agent", designPinterestUA)
		for name, value := range headers {
			req.Header.Set(name, value)
		}
		resp, err := client.Do(req)
		transport.CloseIdleConnections()
		if err != nil {
			cancel()
			return nil, err
		}
		if resp.StatusCode < 300 || resp.StatusCode >= 400 {
			if resp.ContentLength > maxBytes && maxBytes > 0 {
				resp.Body.Close()
				cancel()
				return nil, errors.New("响应超过大小限制")
			}
			resp.Body = &cancelOnCloseBody{ReadCloser: resp.Body, cancel: cancel}
			return resp, nil
		}
		location := strings.TrimSpace(resp.Header.Get("Location"))
		resp.Body.Close()
		if location == "" || redirects == maxSafeRedirects {
			cancel()
			return nil, errors.New("网页重定向无效或次数过多")
		}
		reference, err := url.Parse(location)
		if err != nil {
			cancel()
			return nil, errors.New("网页重定向地址无效")
		}
		current = current.ResolveReference(reference)
		current.Fragment = ""
		current.RawFragment = ""
	}
	cancel()
	return nil, errors.New("网页重定向次数过多")
}

func resolvePublicIPs(ctx context.Context, host string) ([]netip.Addr, error) {
	if strings.TrimSpace(host) == "" || strings.EqualFold(host, "localhost") || strings.HasSuffix(strings.ToLower(strings.TrimSuffix(host, ".")), ".localhost") {
		return nil, errors.New("不允许访问本机或内网地址")
	}
	if literal, err := netip.ParseAddr(strings.Trim(host, "[]")); err == nil {
		if blockedPublicAddress(literal) {
			return nil, errors.New("不允许访问本机、私网或特殊地址")
		}
		return []netip.Addr{literal}, nil
	}
	answers, err := net.DefaultResolver.LookupNetIP(ctx, "ip", strings.TrimSuffix(host, "."))
	if err != nil || len(answers) == 0 {
		return nil, errors.New("网页域名解析失败")
	}
	return filterResolvedPublicIPs(answers)
}

func filterResolvedPublicIPs(answers []netip.Addr) ([]netip.Addr, error) {
	seen := make(map[netip.Addr]struct{}, len(answers))
	ipv4 := make([]netip.Addr, 0, len(answers))
	ipv6 := make([]netip.Addr, 0, len(answers))
	for _, address := range answers {
		address = address.Unmap()
		if isDisallowedPrivateAddress(address) {
			return nil, errors.New("网页域名解析到本机、私网或特殊地址，已拦截")
		}
		// Skip non-private special-purpose/Teredo records (e.g. 2001::/23 returned
		// alongside public IPv4 by some resolvers) instead of failing valid public hosts.
		if isUnroutableSpecialAddress(address) {
			continue
		}
		if _, dup := seen[address]; dup {
			continue
		}
		seen[address] = struct{}{}
		if address.Is4() {
			ipv4 = append(ipv4, address)
		} else {
			ipv6 = append(ipv6, address)
		}
	}
	addresses := append(ipv4, ipv6...)
	if len(addresses) == 0 {
		return nil, errors.New("网页域名解析到本机、私网或特殊地址，已拦截")
	}
	return addresses, nil
}

var disallowedPrivatePrefixes = []netip.Prefix{
	netip.MustParsePrefix("0.0.0.0/8"),
	netip.MustParsePrefix("100.64.0.0/10"),
	netip.MustParsePrefix("192.0.0.0/24"),
	netip.MustParsePrefix("240.0.0.0/4"),
	netip.MustParsePrefix("100::/64"),
	netip.MustParsePrefix("2002::/16"),
	netip.MustParsePrefix("64:ff9b::/96"),
	netip.MustParsePrefix("64:ff9b:1::/48"),
}

var unroutableSpecialPrefixes = []netip.Prefix{
	netip.MustParsePrefix("192.0.2.0/24"),
	netip.MustParsePrefix("198.18.0.0/15"),
	netip.MustParsePrefix("198.51.100.0/24"),
	netip.MustParsePrefix("203.0.113.0/24"),
	netip.MustParsePrefix("2001::/23"),
	netip.MustParsePrefix("2001:db8::/32"),
}

func isDisallowedPrivateAddress(address netip.Addr) bool {
	if !address.IsValid() {
		return true
	}
	address = address.Unmap()
	if !address.IsGlobalUnicast() || address.IsPrivate() || address.IsLoopback() || address.IsLinkLocalUnicast() || address.IsLinkLocalMulticast() || address.IsUnspecified() || address.IsMulticast() {
		return true
	}
	if address.Is6() && !netip.MustParsePrefix("2000::/3").Contains(address) {
		return true
	}
	for _, prefix := range disallowedPrivatePrefixes {
		if prefix.Contains(address) {
			return true
		}
	}
	return false
}

func isUnroutableSpecialAddress(address netip.Addr) bool {
	address = address.Unmap()
	for _, prefix := range unroutableSpecialPrefixes {
		if prefix.Contains(address) {
			return true
		}
	}
	return false
}

func blockedPublicAddress(address netip.Addr) bool {
	return isDisallowedPrivateAddress(address) || isUnroutableSpecialAddress(address)
}
