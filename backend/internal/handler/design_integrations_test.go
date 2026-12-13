package handler

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"testing"
	"time"

	"yingce/backend/internal/service"

	"github.com/gin-gonic/gin"
)

func TestPinterestDirectModeUsesWorkingTLSProfileWithoutChangingGlobalTransport(t *testing.T) {
	t.Setenv("CANVAS_PINTEREST_DIRECT", "true")
	defaultTransport := http.DefaultTransport
	defaultTLSConfig := defaultTransport.(*http.Transport).TLSClientConfig
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.ProtoMajor != 1 || r.TLS.Version != tls.VersionTLS12 {
			t.Errorf("Pinterest direct connection used %s / TLS %x", r.Proto, r.TLS.Version)
		}
		w.Write([]byte("connected"))
	}))
	server.EnableHTTP2 = true
	server.StartTLS()
	defer server.Close()
	client := pinterestHTTPClient(time.Second, nil)
	transport := client.Transport.(*http.Transport).Clone()
	defer transport.CloseIdleConnections()
	transport.TLSClientConfig.RootCAs = x509.NewCertPool()
	transport.TLSClientConfig.RootCAs.AddCert(server.Certificate())
	client.Transport = transport
	response, err := client.Get(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil || string(body) != "connected" {
		t.Fatalf("Pinterest direct response body=%q err=%v", body, err)
	}
	if transport.Proxy != nil {
		t.Fatal("Pinterest direct mode still uses a proxy")
	}
	if http.DefaultTransport != defaultTransport || defaultTransport.(*http.Transport).TLSClientConfig != defaultTLSConfig {
		t.Fatal("Pinterest direct mode changed the global outbound transport")
	}
	redirect, _ := http.NewRequest(http.MethodGet, "https://other.example/", nil)
	if err := client.CheckRedirect(redirect, nil); err == nil {
		t.Fatal("Pinterest direct mode allowed a redirect outside official domains")
	}
}

func TestPinterestDefaultModePreservesConfiguredProxyTransport(t *testing.T) {
	for _, setting := range []string{"", "false"} {
		t.Run(setting, func(t *testing.T) {
			t.Setenv("CANVAS_PINTEREST_DIRECT", setting)
			client := pinterestHTTPClient(time.Second, nil)
			if client.Transport != nil {
				t.Fatal("default Pinterest mode should inherit the existing global proxy transport")
			}
		})
	}
}

type pinterestDNSRoundTripper func(*http.Request) (*http.Response, error)

func (roundTrip pinterestDNSRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	return roundTrip(req)
}

func TestPinterestDNSValidatesFixedResolverResponse(t *testing.T) {
	for _, test := range []struct {
		name    string
		payload string
		status  int
		wantIPs []netip.Addr
	}{
		{name: "public addresses", payload: `{"Status":0,"Answer":[{"type":5,"data":"cdn.example."},{"type":1,"data":"151.101.0.84"},{"type":1,"data":"151.101.0.84"},{"type":1,"data":"151.101.64.84"}]}`, wantIPs: []netip.Addr{netip.MustParseAddr("151.101.0.84"), netip.MustParseAddr("151.101.64.84")}},
		{name: "fake IP rejected", payload: `{"Status":0,"Answer":[{"type":1,"data":"198.18.1.129"}]}`},
		{name: "private IP rejected", payload: `{"Status":0,"Answer":[{"type":1,"data":"192.168.1.1"}]}`},
		{name: "mixed public and private rejected", payload: `{"Status":0,"Answer":[{"type":1,"data":"151.101.0.84"},{"type":1,"data":"127.0.0.1"}]}`},
		{name: "non IPv4 answer rejected", payload: `{"Status":0,"Answer":[{"type":1,"data":"::1"}]}`},
		{name: "invalid address rejected", payload: `{"Status":0,"Answer":[{"type":1,"data":"invalid"}]}`},
		{name: "empty response rejected", payload: `{"Status":0,"Answer":[]}`},
		{name: "CNAME without IP rejected", payload: `{"Status":0,"Answer":[{"type":5,"data":"cdn.example."}]}`},
		{name: "DNS failure rejected", payload: `{"Status":3}`},
		{name: "malformed response rejected", payload: `{invalid`},
		{name: "HTTP failure rejected", status: http.StatusBadGateway, payload: `{}`},
	} {
		t.Run(test.name, func(t *testing.T) {
			client := &http.Client{Transport: pinterestDNSRoundTripper(func(req *http.Request) (*http.Response, error) {
				if req.URL.Scheme != "https" || req.URL.Host != "1.1.1.1" || req.URL.Path != "/dns-query" || req.URL.Query().Get("name") != "i.pinimg.com" || req.URL.Query().Get("type") != "A" {
					t.Fatalf("unexpected DNS request destination: %s", req.URL)
				}
				if req.Header.Get("Accept") != "application/dns-json" {
					t.Fatal("DNS request is missing its JSON response type")
				}
				status := test.status
				if status == 0 {
					status = http.StatusOK
				}
				return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(test.payload)), Request: req}, nil
			})}
			addresses, err := resolvePinterestPublicIPs(t.Context(), "i.pinimg.com", client)
			if test.wantIPs == nil {
				if !errors.Is(err, errPinterestDNS) {
					t.Fatalf("unsafe or invalid DNS response should fail explicitly, got addresses=%v err=%v", addresses, err)
				}
				return
			}
			if err != nil || len(addresses) != len(test.wantIPs) {
				t.Fatalf("addresses=%v err=%v, want %v", addresses, err, test.wantIPs)
			}
			for index, address := range addresses {
				if address != test.wantIPs[index] {
					t.Fatalf("address %d=%s, want %s", index, address, test.wantIPs[index])
				}
			}
		})
	}
	client := &http.Client{Transport: pinterestDNSRoundTripper(func(*http.Request) (*http.Response, error) {
		return nil, context.DeadlineExceeded
	})}
	if _, err := resolvePinterestPublicIPs(t.Context(), "i.pinimg.com", client); !errors.Is(err, errPinterestDNS) {
		t.Fatalf("DNS connection failure must be explicit: %v", err)
	}
}

func TestPinterestDNSClientPreservesHTTPSVerificationAndRejectsRedirects(t *testing.T) {
	transport := pinterestDNSClient.Transport.(*http.Transport)
	if transport.Proxy != nil || (transport.TLSClientConfig != nil && transport.TLSClientConfig.InsecureSkipVerify) {
		t.Fatal("Pinterest image DNS must use direct HTTPS with certificate verification")
	}
	if pinterestDNSClient.Timeout <= 0 || pinterestDNSClient.Timeout > 5*time.Second {
		t.Fatal("Pinterest image DNS must have its bounded timeout")
	}
	req, _ := http.NewRequest(http.MethodGet, "https://other.example/", nil)
	if err := pinterestDNSClient.CheckRedirect(req, nil); err != http.ErrUseLastResponse {
		t.Fatal("the fixed DNS endpoint must reject redirects")
	}
}

func TestPinterestPageUsesVerifiedDNSInDirectMode(t *testing.T) {
	t.Setenv("CANVAS_PINTEREST_DIRECT", "true")
	originalClient := pinterestDNSClient
	t.Cleanup(func() { pinterestDNSClient = originalClient })
	for _, pageURL := range []string{
		"https://www.pinterest.com/example-user/feed.rss",
		"https://www.pinterest.com/example-user/posters.rss",
		"https://www.pinterest.com/example-user/posters/",
		"https://www.pinterest.com/pin/1234567890/",
		"https://pin.it/example",
	} {
		t.Run(pageURL, func(t *testing.T) {
			calls := 0
			pinterestDNSClient = &http.Client{Transport: pinterestDNSRoundTripper(func(req *http.Request) (*http.Response, error) {
				calls++
				parsed, _ := url.Parse(pageURL)
				if req.URL.Host != "1.1.1.1" || req.URL.Query().Get("name") != parsed.Hostname() {
					t.Fatalf("Pinterest page used unexpected DNS request %s", req.URL)
				}
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"Status":0,"Answer":[{"type":1,"data":"127.0.0.1"}]}`)), Request: req}, nil
			})}
			if _, _, _, err := fetchSafePinterestPage(t.Context(), pageURL, 1024); !errors.Is(err, errPinterestDNS) {
				t.Fatalf("Pinterest page did not use verified DNS and reject its private answer: %v", err)
			}
			if calls != 1 {
				t.Fatalf("Pinterest page DNS calls=%d, want 1", calls)
			}
		})
	}
}

func TestPinterestResolverCoversOfficialPageAndImageHosts(t *testing.T) {
	t.Setenv("CANVAS_PINTEREST_DIRECT", "true")
	originalClient := pinterestDNSClient
	t.Cleanup(func() { pinterestDNSClient = originalClient })
	for _, host := range []string{"pinterest.com", "www.pinterest.com", "UK.PINTEREST.COM.", "pin.it", "pinimg.com", "i.pinimg.com"} {
		t.Run(host, func(t *testing.T) {
			pinterestDNSClient = &http.Client{Transport: pinterestDNSRoundTripper(func(req *http.Request) (*http.Response, error) {
				if req.URL.Query().Get("name") != host {
					t.Fatalf("Pinterest resolver changed host %q to %q", host, req.URL.Query().Get("name"))
				}
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"Status":0,"Answer":[{"type":1,"data":"151.101.0.84"}]}`)), Request: req}, nil
			})}
			addresses, err := resolveDesignMediaPublicIPs(t.Context(), host)
			if err != nil || len(addresses) != 1 || addresses[0] != netip.MustParseAddr("151.101.0.84") {
				t.Fatalf("official Pinterest host did not use verified public DNS: addresses=%v err=%v", addresses, err)
			}
		})
	}
}

func TestPinterestFeedReportsVerifiedDNSFailure(t *testing.T) {
	t.Setenv("CANVAS_PINTEREST_DIRECT", "true")
	originalClient := pinterestDNSClient
	t.Cleanup(func() { pinterestDNSClient = originalClient })
	pinterestDNSClient = &http.Client{Transport: pinterestDNSRoundTripper(func(*http.Request) (*http.Response, error) {
		return nil, context.DeadlineExceeded
	})}
	_, err := fetchPinterestBoard(t.Context(), "https://www.pinterest.com/example-user/")
	if !errors.Is(err, errPinterestDNS) || !strings.Contains(err.Error(), "DNS") {
		t.Fatalf("profile feed hid its DNS connection failure: %v", err)
	}
}

func TestPinterestImageHostOnlyAcceptsOfficialDomains(t *testing.T) {
	for _, host := range []string{"pinimg.com", "i.pinimg.com", "S.PINIMG.COM."} {
		if !isPinterestImageHost(host) {
			t.Errorf("official image host rejected: %s", host)
		}
	}
	for _, host := range []string{"pinimg.com.evil.example", "evilpinimg.com", "pinterest.com", "localhost", "127.0.0.1"} {
		if isPinterestImageHost(host) {
			t.Errorf("unrelated image host accepted: %s", host)
		}
	}
}

func TestPinterestMediaResolverKeepsPrivateDestinationBlocked(t *testing.T) {
	for _, enabled := range []string{"true", "false"} {
		t.Run(enabled, func(t *testing.T) {
			t.Setenv("CANVAS_PINTEREST_DIRECT", enabled)
			for _, host := range []string{"127.0.0.1", "192.168.1.1", "pinimg.com.localhost"} {
				if _, err := resolveDesignMediaPublicIPs(t.Context(), host); err == nil {
					t.Errorf("private or unrelated destination allowed in direct mode %s: %s", enabled, host)
				}
			}
		})
	}
}

func TestParsePinterestSearchJSON(t *testing.T) {
	input := `{"resource_response":{"bookmark":"next-bookmark","data":{"results":[
		{"id":"12345","grid_title":"海边小屋","description":"海边风格","dominant_color":"#abcdef","pinner":{"username":"artist"},"images":{"orig":{"url":"https://i.pinimg.com/originals/a.jpg","width":1200,"height":800},"474x":{"url":"https://i.pinimg.com/474x/a.jpg","width":474,"height":316}}},
		{"id":"shop","grid_title":"Shop new ideas","images":{"orig":{"url":"https://i.pinimg.com/originals/shop.jpg"}}},
		{"id":"ui","grid_title":"More ideas","images":{"orig":{"url":"https://i.pinimg.com/originals/ui.jpg"}}},
		{"id":"text","grid_title":"无图片卡片","images":{}}
	]}}}`
	items, bookmark, err := parsePinterestSearchJSON([]byte(input))
	if err != nil {
		t.Fatal(err)
	}
	if bookmark != "next-bookmark" || len(items) != 1 {
		t.Fatalf("parsePinterestSearchJSON() items=%d bookmark=%q", len(items), bookmark)
	}
	item := items[0]
	if item.ID != "12345" || item.Title != "海边小屋" || item.Description != "海边风格" || item.Width != 1200 || item.Height != 800 {
		t.Fatalf("unexpected normalized pin: %#v", item)
	}
	if item.ImageURL != "https://i.pinimg.com/originals/a.jpg" || item.ThumbURL != "https://i.pinimg.com/474x/a.jpg" {
		t.Fatalf("image selection mismatch: %#v", item)
	}
	if !strings.HasPrefix(item.ProxyImageURL, "/api/design/media-proxy?url=") || !strings.Contains(item.PinURL, "/pin/12345/") || item.Author != "artist" {
		t.Fatalf("proxy/pin/author fields missing: %#v", item)
	}
}

func TestParsePinterestSearchJSONRejectsMalformedPayload(t *testing.T) {
	if _, _, err := parsePinterestSearchJSON([]byte(`{broken`)); err == nil {
		t.Fatal("malformed Pinterest response should fail")
	}
}

func TestPinterestQueryLengthUsesUnicodeCharacters(t *testing.T) {
	if !isValidPinterestQuery(strings.Repeat("海", 300)) {
		t.Fatal("300 Chinese characters should be accepted")
	}
	if isValidPinterestQuery(strings.Repeat("海", 301)) {
		t.Fatal("301 Chinese characters should be rejected")
	}
}

func TestParsePinterestRSSExtractsImageAndUpgradesVariant(t *testing.T) {
	feed := `<?xml version="1.0"?><rss version="2.0"><channel><title>我的画板</title><item>
	<title>建筑参考</title><link>https://www.pinterest.com/pin/987654321/</link>
	<description>&lt;a href="https://www.pinterest.com/pin/987654321/"&gt;&lt;img src="https://i.pinimg.com/236x/ab/cd/photo.jpg" alt="木屋" /&gt;&lt;/a&gt;</description>
	</item></channel></rss>`
	items, title, err := parsePinterestRSS([]byte(feed), "artist")
	if err != nil {
		t.Fatal(err)
	}
	if title != "我的画板" || len(items) != 1 {
		t.Fatalf("RSS result title=%q items=%d", title, len(items))
	}
	if items[0].ImageURL != "https://i.pinimg.com/736x/ab/cd/photo.jpg" || items[0].ThumbURL != "https://i.pinimg.com/236x/ab/cd/photo.jpg" {
		t.Fatalf("unexpected RSS image variants: %#v", items[0])
	}
	if items[0].Title != "建筑参考" || items[0].ID != "987654321" || items[0].Author != "artist" {
		t.Fatalf("unexpected RSS pin fields: %#v", items[0])
	}
}

func TestParseHTMLImagesExtractsMetadataRelativeImagesAndFiltersTracking(t *testing.T) {
	page, _ := urlParseForTest("https://example.com/articles/post")
	markup := []byte(`<!doctype html><html><head>
		<title>页面标题</title><meta property="og:title" content="文章卡片">
		<meta property="og:description" content="摘要内容"><meta property="og:site_name" content="示例站点">
		<meta property="og:image" content="/covers/main.jpg"><link rel="icon" href="/favicon.ico">
	</head><body><img src="/images/one.jpg" alt="第一张">
	<img data-src="https://cdn.example.com/lazy.webp" alt="延迟图">
	<img src="/images/one.jpg" srcset="/images/two.jpg 2x" alt="响应图">
	<img width="1" height="1" src="/pixel.gif"><img src="data:image/svg+xml,%3Csvg%20width%3D%221%22%3E"></body></html>`)
	title, description, images, favicon, siteName := parseHTMLImages(page, markup)
	if title != "文章卡片" || description != "摘要内容" || siteName != "示例站点" {
		t.Fatalf("metadata mismatch: title=%q description=%q site=%q", title, description, siteName)
	}
	if favicon != "https://example.com/favicon.ico" {
		t.Fatalf("favicon = %q", favicon)
	}
	if len(images) != 4 {
		t.Fatalf("images = %#v, want og:image + one + lazy + srcset image", images)
	}
	for _, image := range images {
		if strings.Contains(image.URL, "pixel") || strings.HasPrefix(image.URL, "data:") || strings.Contains(image.URL, "svg") {
			t.Fatalf("tracking image retained: %#v", image)
		}
	}
	if images[0].URL != "https://example.com/covers/main.jpg" || images[1].URL != "https://example.com/images/one.jpg" {
		t.Fatalf("relative image resolution failed: %#v", images)
	}
}

func TestParseHTMLImagesUsesOpenGraphDescriptionAndCollectsLazyAndSrcsetImages(t *testing.T) {
	page, _ := url.Parse("https://example.com/article")
	markup := []byte(`<html><head>
		<meta name="description" content="普通摘要">
		<meta property="og:description" content="社交摘要">
	</head><body><img src="/low.jpg" data-src="/large.jpg" srcset="/medium.jpg 1x, /large.jpg 2x"></body></html>`)
	_, description, images, _, _ := parseHTMLImages(page, markup)
	if description != "社交摘要" {
		t.Fatalf("description = %q, want Open Graph description", description)
	}
	want := []string{"https://example.com/large.jpg", "https://example.com/low.jpg", "https://example.com/medium.jpg"}
	if len(images) != len(want) {
		t.Fatalf("images = %#v, want %d unique image URLs", images, len(want))
	}
	for index, expected := range want {
		if images[index].URL != expected {
			t.Errorf("images[%d].URL = %q, want %q", index, images[index].URL, expected)
		}
	}
}

func TestParseHTMLImagesKeepsNonSquareOnePixelDimensionAndPrioritizesMetadata(t *testing.T) {
	page, _ := url.Parse("https://example.com/article")
	markup := []byte(`<html><head><meta property="og:image" content="/cover.jpg"></head><body>
		<img width="1" height="240" src="/thin.jpg" alt="细长图">
		<img width="1" height="1" src="/tracking.jpg">
	</body></html>`)
	_, _, images, _, _ := parseHTMLImages(page, markup)
	want := []string{"https://example.com/cover.jpg", "https://example.com/thin.jpg"}
	if len(images) != len(want) {
		t.Fatalf("images = %#v, want metadata image and non-square one-pixel image", images)
	}
	for index, expected := range want {
		if images[index].URL != expected {
			t.Errorf("images[%d].URL = %q, want %q", index, images[index].URL, expected)
		}
	}
}

func TestAppendPinterestHTMLImagesFindsEscapedScriptURLs(t *testing.T) {
	page, _ := url.Parse("https://www.pinterest.com/pin/123/")
	body := []byte(`window.__PWS_DATA__={"image":"https:\/\/i.pinimg.com\/736x\/ab\/cd\/image.jpg?x=1\u0026y=2"}`)
	images := appendPinterestHTMLImages(page, body, nil)
	if len(images) != 1 || images[0].URL != "https://i.pinimg.com/736x/ab/cd/image.jpg?x=1&y=2" {
		t.Fatalf("escaped Pinterest image extraction = %#v", images)
	}
}

func TestPinterestHostAllowsOnlyExactShortDomain(t *testing.T) {
	for host, want := range map[string]bool{
		"pin.it": true, "www.pinterest.com": true, "evil.pin.it": false,
		"pinterest.com.attacker.example": false, "notpinterest.com": false,
	} {
		if got := isPinterestHost(host); got != want {
			t.Errorf("isPinterestHost(%q) = %v, want %v", host, got, want)
		}
	}
}

func TestVerifiedImageContentTypeRequiresImageResponse(t *testing.T) {
	if contentType, ok := verifiedImageContentType("image/jpeg", "/cover.jpg", []byte("jpeg")); !ok || contentType != "image/jpeg" {
		t.Fatalf("valid image content type rejected: %q, %v", contentType, ok)
	}
	if _, ok := verifiedImageContentType("text/html", "/cover.jpg", []byte("<html>not an image</html>")); ok {
		t.Fatal("HTML response accepted as image")
	}
	if _, ok := verifiedImageContentType("application/octet-stream", "/cover.png", []byte{0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a}); !ok {
		t.Fatal("PNG bytes with a common image extension should be accepted")
	}
	if _, ok := verifiedImageContentType("image/svg+xml", "/cover.svg", []byte("<svg/>")); ok {
		t.Fatal("SVG should not be served as a passive image")
	}
}

func TestResolvePublicIPsRejectsPrivateAndSpecialAddresses(t *testing.T) {
	t.Setenv("CANVAS_ALLOW_PRIVATE_UPSTREAMS", "true")
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1,10.0.0.1")
	for _, host := range []string{
		"127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254",
		"::1", "::", "fc00::1", "fe80::1", "fec0::1", "2001::1", "2002::7f00:1", "64:ff9b::7f00:1",
		"100.64.0.1", "192.0.2.1", "2001:db8::1", "::ffff:127.0.0.1",
		"localhost", "machine.localhost",
	} {
		if _, err := resolvePublicIPs(t.Context(), host); err == nil {
			t.Errorf("resolvePublicIPs(%q) unexpectedly allowed blocked address", host)
		}
	}
	if blockedPublicAddress(netip.MustParseAddr("1.1.1.1")) {
		t.Fatal("public IP was rejected")
	}
}

func TestFilterResolvedPublicIPsSkipsTeredoWhenPublicIPv4Exists(t *testing.T) {
	ips, err := filterResolvedPublicIPs([]netip.Addr{
		netip.MustParseAddr("2001::6ca0:a609"),
		netip.MustParseAddr("108.160.165.139"),
		netip.MustParseAddr("108.160.165.139"),
	})
	if err != nil {
		t.Fatalf("expected public IPv4 to pass when paired with Teredo IPv6: %v", err)
	}
	if len(ips) != 1 || ips[0] != netip.MustParseAddr("108.160.165.139") {
		t.Fatalf("unexpected filtered IPs: %v", ips)
	}
	if _, err := filterResolvedPublicIPs([]netip.Addr{
		netip.MustParseAddr("108.160.165.139"),
		netip.MustParseAddr("127.0.0.1"),
	}); err == nil {
		t.Fatal("mixed public + loopback address must still be rejected")
	}
	if _, err := filterResolvedPublicIPs([]netip.Addr{
		netip.MustParseAddr("2001::6ca0:a609"),
	}); err == nil {
		t.Fatal("Teredo-only address must still be rejected")
	}
}

func TestSafePublicGETRejectsLocalURLAndPrivateRedirect(t *testing.T) {
	for _, rawURL := range []string{"http://127.0.0.1/", "http://169.254.169.254/latest/meta-data", "file:///etc/passwd"} {
		if _, err := safePublicGET(t.Context(), rawURL, time.Second, 1024, nil, nil); err == nil {
			t.Errorf("safePublicGET(%q) should reject unsafe destination", rawURL)
		}
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://127.0.0.1:1/private", http.StatusFound)
	}))
	defer server.Close()
	serverURL, err := url.Parse(server.URL)
	if err != nil {
		t.Fatal(err)
	}
	port := serverURL.Port()
	startURL := "http://public.example:" + port + "/start"
	resolver := func(ctx context.Context, host string) ([]netip.Addr, error) {
		if host == "public.example" {
			return []netip.Addr{netip.MustParseAddr("127.0.0.1")}, nil
		}
		return resolvePublicIPs(ctx, host)
	}
	if _, err := safePublicGETWithResolver(t.Context(), startURL, time.Second, 1024, nil, nil, resolver); err == nil || !strings.Contains(err.Error(), "不允许访问本机") {
		t.Fatalf("public redirect to a private destination should be rejected before dialing; err=%v", err)
	}
}

func TestRegisterDesignIntegrationRoutesRequireSessionCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)
	router := gin.New()
	RegisterDesignIntegrationRoutes(router.Group("/api"), &service.Service{})
	wanted := map[string]bool{
		"GET /api/design/pinterest/search": false,
		"GET /api/design/pinterest/board":  false,
		"POST /api/design/clipper/fetch":   false,
		"GET /api/design/media-proxy":      false,
	}
	for _, route := range router.Routes() {
		key := route.Method + " " + route.Path
		if _, exists := wanted[key]; exists {
			wanted[key] = true
		}
	}
	for route, registered := range wanted {
		if !registered {
			t.Errorf("route %s was not registered", route)
		}
	}
	response := httptest.NewRecorder()
	router.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/api/design/media-proxy?url=https%3A%2F%2Fexample.com%2Fimage.jpg", nil))
	if response.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated media proxy status=%d body=%s", response.Code, response.Body.String())
	}
}

func urlParseForTest(value string) (*url.URL, error) {
	return url.Parse(value)
}
