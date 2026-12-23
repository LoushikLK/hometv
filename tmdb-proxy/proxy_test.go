package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestProxyStatelessForwardingAndAllowlist(t *testing.T) {
	var gotAuth, gotQuery, gotPath string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotQuery = r.URL.RawQuery
		gotPath = r.URL.Path
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-RateLimit-Remaining", "39")
		_, _ = io.WriteString(w, `{"results":[{"id":101,"title":"Test Movie"}]}`)
	}))
	defer upstream.Close()

	p, err := NewProxy(Config{
		TMDBBaseURL:     upstream.URL,
		TMDBReadToken:   "secret-tmdb-token",
		ClientAuthToken: "client-token",
	})
	if err != nil {
		t.Fatalf("NewProxy failed: %v", err)
	}

	// 1. Health endpoint works without client auth
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	p.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for /healthz, got %d", rec.Code)
	}

	// 2. Unauthorized client rejected
	req = httptest.NewRequest(http.MethodGet, "/api/tmdb/trending/movie/day", nil)
	rec = httptest.NewRecorder()
	p.ServeHTTP(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 without bearer token, got %d", rec.Code)
	}

	// 3. Disallowed path rejected
	req = httptest.NewRequest(http.MethodGet, "/api/tmdb/account/123", nil)
	req.Header.Set("Authorization", "Bearer client-token")
	rec = httptest.NewRecorder()
	p.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-allowlisted path, got %d", rec.Code)
	}

	// 4. Valid request forwards query params, strips api_key, injects TMDB token, sets no-store
	req = httptest.NewRequest(http.MethodGet, "/api/tmdb/discover/movie?with_genres=28&api_key=evil", nil)
	req.Header.Set("Authorization", "Bearer client-token")
	rec = httptest.NewRecorder()
	p.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d (%s)", rec.Code, rec.Body.String())
	}
	if gotPath != "/discover/movie" {
		t.Fatalf("expected path /discover/movie, got %q", gotPath)
	}
	if gotAuth != "Bearer secret-tmdb-token" {
		t.Fatalf("expected TMDB bearer token, got %q", gotAuth)
	}
	if strings.Contains(gotQuery, "api_key") || !strings.Contains(gotQuery, "with_genres=28") {
		t.Fatalf("unexpected forwarded query: %q", gotQuery)
	}
	if rec.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", rec.Header().Get("Cache-Control"))
	}
	if rec.Header().Get("X-Proxy-Stateless") != "true" {
		t.Fatalf("expected X-Proxy-Stateless: true")
	}
	if rec.Header().Get("X-RateLimit-Remaining") != "39" {
		t.Fatalf("expected rate limit header forwarded")
	}
}
