package app

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func withMediaDownloadTimeouts(t *testing.T, maxDuration, stall time.Duration) {
	t.Helper()
	previousMax, previousStall := mediaDownloadMaxDuration, mediaDownloadStallTimeout
	mediaDownloadMaxDuration, mediaDownloadStallTimeout = maxDuration, stall
	t.Cleanup(func() { mediaDownloadMaxDuration, mediaDownloadStallTimeout = previousMax, previousStall })
}

// 慢速结果服务器：总耗时远超停滞阈值，但每段之间都有进度，必须完整下载而不是被总时限截断。
func TestDownloadTaskMediaFinishesSlowButSteadyUpstream(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	withMediaDownloadTimeouts(t, 10*time.Second, 300*time.Millisecond)
	s, _ := newMediaRecoveryTestService(t)
	picture := mediaTestPNG(t)
	padded := append(append([]byte{}, picture...), bytes.Repeat([]byte{0}, 4096)...)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(http.StatusOK)
		flusher := w.(http.Flusher)
		for start := 0; start < len(padded); start += 512 {
			end := min(start+512, len(padded))
			_, _ = w.Write(padded[start:end])
			flusher.Flush()
			time.Sleep(100 * time.Millisecond)
		}
	}))
	defer server.Close()

	started := time.Now()
	name, mimeType, err := s.downloadTaskMedia(context.Background(), providerConfig{}, server.URL+"/result.png", "image")
	if err != nil {
		t.Fatalf("slow but steady download failed: %v", err)
	}
	if elapsed := time.Since(started); elapsed < 3*mediaDownloadStallTimeout {
		t.Fatalf("fixture finished too fast to prove the stall guard resets: %s", elapsed)
	}
	if mimeType != "image/png" {
		t.Fatalf("mime=%s", mimeType)
	}
	data, err := os.ReadFile(s.mediaTempPath(name))
	if err != nil || !bytes.Equal(data, padded) {
		t.Fatalf("staged file mismatch: %v len=%d want=%d", err, len(data), len(padded))
	}
}

// 上游发出响应头和部分内容后不再传输：按停滞放弃，错误可重试，且不必等满总时限。
func TestDownloadTaskMediaStopsStalledUpstreamAsRetryable(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	withMediaDownloadTimeouts(t, 10*time.Second, 200*time.Millisecond)
	s, _ := newMediaRecoveryTestService(t)
	picture := mediaTestPNG(t)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Content-Length", "4096")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(picture[:8])
		w.(http.Flusher).Flush()
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer server.Close()
	defer close(release)

	started := time.Now()
	_, _, err := s.downloadTaskMedia(context.Background(), providerConfig{}, server.URL+"/result.png", "image")
	if !errors.Is(err, errMediaDownloadStalled) {
		t.Fatalf("err=%v, want stalled", err)
	}
	if !retryableMediaRecovery(err) {
		t.Fatal("a stalled download must be retried, not treated as a permanent failure")
	}
	if elapsed := time.Since(started); elapsed > 3*time.Second {
		t.Fatalf("stalled download waited for the total deadline: %s", elapsed)
	}
	entries, err := os.ReadDir(filepath.Join(s.dataDir, "media-staging"))
	if err != nil || len(entries) != 0 {
		t.Fatalf("partial staging file left behind: %d %v", len(entries), err)
	}
}

// 任务租约失效、服务停止等外部取消不能被说成上游卡住。
func TestDownloadTaskMediaKeepsExternalCancellation(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	withMediaDownloadTimeouts(t, 10*time.Second, 5*time.Second)
	s, _ := newMediaRecoveryTestService(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		<-r.Context().Done()
	}))
	defer server.Close()

	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	_, _, err := s.downloadTaskMedia(ctx, providerConfig{}, server.URL+"/result.png", "image")
	if err == nil || errors.Is(err, errMediaDownloadStalled) {
		t.Fatalf("err=%v, want the caller's cancellation", err)
	}
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err=%v, want context.Canceled", err)
	}
}

func TestMediaDownloadLogErrorIsRedacted(t *testing.T) {
	for _, tc := range []struct {
		err  error
		want string
	}{
		{errMediaDownloadStalled, "结果下载长时间没有进度"},
		{context.DeadlineExceeded, "结果下载超时"},
		{errors.New(`Get "http://example.test/result.png?token=secret": connection reset`), "结果下载失败"},
	} {
		if got := mediaDownloadLogError(tc.err).Error(); got != tc.want {
			t.Fatalf("%v => %s, want %s", tc.err, got, tc.want)
		}
	}
}

func TestMediaDownloadAttemptsPrefersDirectForCrossOrigin(t *testing.T) {
	proxy := "http://127.0.0.1:7897"
	crossOrigin := "https://download.example-cdn.test/task-media/a.png"
	if got := mediaDownloadAttempts("https://api.example.test", crossOrigin, proxy); len(got) != 2 || got[0] != "" || got[1] != proxy {
		t.Fatalf("cross-origin attempts=%v, want direct then proxy", got)
	}
	sameOrigin := "https://api.example.test/files/a.png"
	if got := mediaDownloadAttempts("https://api.example.test", sameOrigin, proxy); len(got) != 1 || got[0] != proxy {
		t.Fatalf("same-origin attempts=%v, want proxy only", got)
	}
	if got := mediaDownloadAttempts("https://api.example.test", crossOrigin, ""); len(got) != 1 || got[0] != "" {
		t.Fatalf("no-proxy attempts=%v, want direct only", got)
	}
}

// 跨域结果直连卡住时自动改用渠道代理取回，而不是把可下载的结果判成失败。
func TestDownloadTaskMediaFallsBackToProxyWhenDirectStalls(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	withMediaDownloadTimeouts(t, 5*time.Second, 200*time.Millisecond)
	s, _ := newMediaRecoveryTestService(t)
	picture := mediaTestPNG(t)
	release := make(chan struct{})
	direct := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "image/png")
		w.Header().Set("Content-Length", "4096")
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		select {
		case <-release:
		case <-r.Context().Done():
		}
	}))
	defer direct.Close()
	defer close(release)
	var proxyHits atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		proxyHits.Add(1)
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(picture)
	}))
	defer proxy.Close()

	ctx := context.WithValue(context.Background(), providerAnalyticsKey{}, providerAnalyticsContext{ProxyURL: proxy.URL})
	name, mimeType, err := s.downloadTaskMedia(ctx, providerConfig{BaseURL: "https://api.example.test"}, direct.URL+"/result.png", "image")
	if err != nil {
		t.Fatalf("proxy fallback failed: %v", err)
	}
	if mimeType != "image/png" {
		t.Fatalf("mime=%s", mimeType)
	}
	if proxyHits.Load() == 0 {
		t.Fatal("proxy was never used after the direct download stalled")
	}
	data, err := os.ReadFile(s.mediaTempPath(name))
	if err != nil || !bytes.Equal(data, picture) {
		t.Fatalf("staged file mismatch: %v", err)
	}
}

// 404 表示结果已失效，换代理再试没有意义，也不能把过期说成可重试失败。
func TestDownloadTaskMediaDoesNotFallBackOnExpiredResult(t *testing.T) {
	t.Setenv("CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS", "127.0.0.1")
	withMediaDownloadTimeouts(t, 5*time.Second, 200*time.Millisecond)
	s, _ := newMediaRecoveryTestService(t)
	direct := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "gone", http.StatusNotFound)
	}))
	defer direct.Close()
	var proxyHits atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		proxyHits.Add(1)
		w.Header().Set("Content-Type", "image/png")
	}))
	defer proxy.Close()

	ctx := context.WithValue(context.Background(), providerAnalyticsKey{}, providerAnalyticsContext{ProxyURL: proxy.URL})
	_, _, err := s.downloadTaskMedia(ctx, providerConfig{BaseURL: "https://api.example.test"}, direct.URL+"/result.png", "image")
	var expired mediaResultExpiredError
	if !errors.As(err, &expired) {
		t.Fatalf("err=%v, want expired result", err)
	}
	if proxyHits.Load() != 0 {
		t.Fatal("an expired result must not be retried through the channel proxy")
	}
}
