package backend

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestRewriteM3U8Playlist(t *testing.T) {
	base, err := url.Parse("https://cdn.example.com/live/channel/index.m3u8")
	if err != nil {
		t.Fatal(err)
	}
	raw := `#EXTM3U
#EXT-X-VERSION:3
#EXT-X-KEY:METHOD=AES-128,URI="key.bin"
#EXTINF:6.0,
seg001.ts
#EXTINF:6.0,
https://other.example.com/seg002.ts
`
	rewritten := rewriteM3U8Playlist(raw, base, "tok123", "http://127.0.0.1:9999")
	if !strings.Contains(rewritten, `http://127.0.0.1:9999/stream-proxy?`) {
		t.Fatalf("expected rewritten proxy URLs, got:\n%s", rewritten)
	}
	if !strings.Contains(rewritten, url.QueryEscape("https://cdn.example.com/live/channel/key.bin")) {
		t.Fatalf("expected rewritten key URI, got:\n%s", rewritten)
	}
	if !strings.Contains(rewritten, url.QueryEscape("https://cdn.example.com/live/channel/seg001.ts")) {
		t.Fatalf("expected rewritten relative segment, got:\n%s", rewritten)
	}
	if !strings.Contains(rewritten, url.QueryEscape("https://other.example.com/seg002.ts")) {
		t.Fatalf("expected rewritten absolute segment, got:\n%s", rewritten)
	}
}

func TestStreamProxyValidation(t *testing.T) {
	root := t.TempDir()
	fm := NewFileManager(func() []string { return []string{root} }, nil)
	ms, err := NewMediaServer(fm)
	if err != nil {
		t.Fatal(err)
	}

	// Reject bad token
	req := httptest.NewRequest(http.MethodGet, "/stream-proxy?token=wrong&url="+url.QueryEscape("https://example.com/a.m3u8"), nil)
	rec := httptest.NewRecorder()
	ms.handleStreamProxy(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for bad token, got %d", rec.Code)
	}

	// Reject non-http(s) scheme
	req2 := httptest.NewRequest(http.MethodGet, "/stream-proxy?token="+ms.Info().Token+"&url="+url.QueryEscape("file:///etc/passwd"), nil)
	rec2 := httptest.NewRecorder()
	ms.handleStreamProxy(rec2, req2)
	if rec2.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for file:// scheme, got %d", rec2.Code)
	}
}

func TestNativePlayerValidateTarget(t *testing.T) {
	root := t.TempDir()
	fm := NewFileManager(func() []string { return []string{root} }, nil)
	nm := NewNativePlayerManager(fm, nil)

	if _, err := nm.validateTarget("rtsp://192.168.1.5/live"); err != nil {
		t.Fatalf("expected rtsp stream to be allowed, got %v", err)
	}
	if _, err := nm.validateTarget("https://example.com/stream.m3u8"); err != nil {
		t.Fatalf("expected https stream to be allowed, got %v", err)
	}
	if _, err := nm.validateTarget("file:///etc/passwd"); err == nil {
		t.Fatal("expected file:// scheme to be rejected")
	}
	if _, err := nm.validateTarget("/etc/passwd"); err == nil {
		t.Fatal("expected local path outside source roots to be rejected")
	}
}
