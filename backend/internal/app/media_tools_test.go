package app

import (
	"context"
	"net/url"
	"testing"
)

func TestExtractMediaFromHTML(t *testing.T) {
	base, _ := url.Parse("https://example.com/articles/demo")
	rawHTML := `<!doctype html>
<html>
<head>
  <title>测试作品 - 影策</title>
  <meta property="og:image" content="/covers/hero.jpg" />
  <meta property="og:video" content="https://cdn.example.com/clip.mp4" />
</head>
<body>
  <img src="/assets/photo.png" />
  <img src="/favicon.ico" />
  <video poster="/covers/poster.webp"><source src="/videos/alt.webm" type="video/webm" /></video>
</body>
</html>`

	res := extractMediaFromHTML(base, "example.com", rawHTML)
	if res.Title != "测试作品 - 影策" {
		t.Fatalf("unexpected title: %q", res.Title)
	}
	if res.CoverURL != "https://example.com/covers/hero.jpg" {
		t.Fatalf("unexpected coverUrl: %q", res.CoverURL)
	}
	if len(res.Items) < 3 {
		t.Fatalf("expected at least 3 extracted media items, got %d: %+v", len(res.Items), res.Items)
	}
	foundVideo := false
	for _, item := range res.Items {
		if item.URL == "https://cdn.example.com/clip.mp4" && item.Kind == "video" {
			foundVideo = true
		}
		if item.URL == "https://example.com/favicon.ico" {
			t.Fatalf("favicon should have been skipped")
		}
	}
	if !foundVideo {
		t.Fatalf("expected og:video candidate to be extracted")
	}
}

func TestParsePublicMediaURLRejectsPrivateAddresses(t *testing.T) {
	svc := &Service{}
	for _, blocked := range []string{
		"http://127.0.0.1:8080/secret.png",
		"http://localhost:3000/test.mp4",
		"http://169.254.169.254/latest/meta-data/",
		"file:///etc/passwd",
	} {
		if _, err := svc.ParsePublicMediaURL(context.Background(), blocked); err == nil {
			t.Fatalf("expected SSRF URL %q to be rejected", blocked)
		}
	}
}
