package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strings"
	"time"
)

const (
	defaultTMDBBaseURL = "https://api.themoviedb.org/3"
	defaultTimeout     = 12 * time.Second
	maxResponseBytes   = 8 << 20 // 8 MiB safety cap per proxied response
)

// Config holds runtime configuration for the stateless TMDB proxy.
// No database, disk cache, or image storage is configured or used.
type Config struct {
	ListenAddr       string
	TMDBBaseURL      string
	TMDBAPIKey       string
	TMDBReadToken    string
	ClientAuthToken  string
	AllowedOrigin    string
	RequestTimeout   time.Duration
}

// ConfigFromEnv loads proxy configuration strictly from environment variables.
func ConfigFromEnv() Config {
	addr := strings.TrimSpace(os.Getenv("LISTEN_ADDR"))
	if addr == "" {
		port := strings.TrimSpace(os.Getenv("PORT"))
		if port == "" {
			port = "8080"
		}
		addr = ":" + port
	}
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("TMDB_BASE_URL")), "/")
	if base == "" {
		base = defaultTMDBBaseURL
	}
	origin := strings.TrimSpace(os.Getenv("ALLOWED_ORIGIN"))
	if origin == "" {
		origin = "*"
	}
	timeout := defaultTimeout
	if raw := strings.TrimSpace(os.Getenv("REQUEST_TIMEOUT")); raw != "" {
		if d, err := time.ParseDuration(raw); err == nil && d > 0 && d <= 60*time.Second {
			timeout = d
		}
	}
	return Config{
		ListenAddr:      addr,
		TMDBBaseURL:     base,
		TMDBAPIKey:      strings.TrimSpace(os.Getenv("TMDB_API_KEY")),
		TMDBReadToken:   strings.TrimSpace(os.Getenv("TMDB_READ_ACCESS_TOKEN")),
		ClientAuthToken: strings.TrimSpace(os.Getenv("PROXY_AUTH_TOKEN")),
		AllowedOrigin:   origin,
		RequestTimeout:  timeout,
	}
}

// allowedPaths restricts the stateless proxy to read-only TMDB discovery endpoints.
var allowedPaths = []*regexp.Regexp{
	regexp.MustCompile(`^/configuration$`),
	regexp.MustCompile(`^/trending/(all|movie|tv)/(day|week)$`),
	regexp.MustCompile(`^/movie/(popular|top_rated|now_playing|upcoming)$`),
	regexp.MustCompile(`^/tv/(popular|top_rated|on_the_air|airing_today)$`),
	regexp.MustCompile(`^/movie/\d+$`),
	regexp.MustCompile(`^/movie/\d+/(similar|recommendations|images|credits|videos|watch/providers)$`),
	regexp.MustCompile(`^/tv/\d+$`),
	regexp.MustCompile(`^/tv/\d+/(similar|recommendations|images|credits|videos|watch/providers)$`),
	regexp.MustCompile(`^/tv/\d+/season/\d+$`),
	regexp.MustCompile(`^/collection/\d+$`),
	regexp.MustCompile(`^/genre/(movie|tv)/list$`),
	regexp.MustCompile(`^/discover/(movie|tv)$`),
	regexp.MustCompile(`^/watch/providers/(movie|tv|regions)$`),
	regexp.MustCompile(`^/search/(multi|movie|tv)$`),
}

// Proxy is a strictly stateless HTTP forwarder to TMDB v3.
type Proxy struct {
	cfg        Config
	httpClient *http.Client
	mux        *http.ServeMux
}

// NewProxy constructs a stateless TMDB Proxy handler.
func NewProxy(cfg Config) (*Proxy, error) {
	if cfg.TMDBAPIKey == "" && cfg.TMDBReadToken == "" {
		return nil, errors.New("either TMDB_READ_ACCESS_TOKEN or TMDB_API_KEY must be set")
	}
	if cfg.TMDBBaseURL == "" {
		cfg.TMDBBaseURL = defaultTMDBBaseURL
	}
	if cfg.RequestTimeout <= 0 {
		cfg.RequestTimeout = defaultTimeout
	}
	p := &Proxy{
		cfg: cfg,
		httpClient: &http.Client{
			Timeout: cfg.RequestTimeout,
			Transport: &http.Transport{
				MaxIdleConns:        100,
				MaxIdleConnsPerHost: 20,
				IdleConnTimeout:     60 * time.Second,
			},
		},
		mux: http.NewServeMux(),
	}
	p.mux.HandleFunc("/healthz", p.handleHealth)
	p.mux.HandleFunc("/api/tmdb/", p.handleProxy)
	p.mux.HandleFunc("/", p.handleRoot)
	return p, nil
}

// ServeHTTP handles incoming requests with CORS headers and no server-side persistence.
func (p *Proxy) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", p.cfg.AllowedOrigin)
	w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept, Accept-Language, X-Request-ID")
	w.Header().Set("X-Proxy-Stateless", "true")

	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	p.mux.ServeHTTP(w, r)
}

func (p *Proxy) handleRoot(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/" {
		writeJSONError(w, http.StatusNotFound, "not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"service":   "hometv-tmdb-proxy",
		"stateless": true,
		"health":    "/healthz",
		"endpoint":  "/api/tmdb/{tmdb-v3-path}",
	})
}

func (p *Proxy) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"status":    "ok",
		"stateless": true,
	})
}

func (p *Proxy) isAuthorized(r *http.Request) bool {
	if p.cfg.ClientAuthToken == "" {
		return true
	}
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	expected := "Bearer " + p.cfg.ClientAuthToken
	return auth == expected
}

func isAllowedPath(tmdbPath string) bool {
	for _, re := range allowedPaths {
		if re.MatchString(tmdbPath) {
			return true
		}
	}
	return false
}

func (p *Proxy) handleProxy(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeJSONError(w, http.StatusMethodNotAllowed, "only GET requests are permitted")
		return
	}
	if !p.isAuthorized(r) {
		writeJSONError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	tmdbPath := "/" + strings.TrimPrefix(r.URL.Path, "/api/tmdb/")
	if strings.Contains(tmdbPath, "..") || strings.Contains(tmdbPath, "//") {
		writeJSONError(w, http.StatusBadRequest, "invalid path")
		return
	}
	if !isAllowedPath(tmdbPath) {
		writeJSONError(w, http.StatusForbidden, "endpoint not allowlisted")
		return
	}

	upstreamURL, err := url.Parse(p.cfg.TMDBBaseURL + tmdbPath)
	if err != nil {
		writeJSONError(w, http.StatusBadRequest, "invalid upstream URL")
		return
	}

	// Forward query parameters, stripping any caller-supplied api_key.
	q := r.URL.Query()
	q.Del("api_key")
	if p.cfg.TMDBReadToken == "" && p.cfg.TMDBAPIKey != "" {
		q.Set("api_key", p.cfg.TMDBAPIKey)
	}
	upstreamURL.RawQuery = q.Encode()

	ctx, cancel := context.WithTimeout(r.Context(), p.cfg.RequestTimeout)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, upstreamURL.String(), nil)
	if err != nil {
		writeJSONError(w, http.StatusInternalServerError, "failed to create upstream request")
		return
	}
	req.Header.Set("Accept", "application/json")
	if lang := r.Header.Get("Accept-Language"); lang != "" {
		req.Header.Set("Accept-Language", lang)
	}
	if reqID := r.Header.Get("X-Request-ID"); reqID != "" {
		req.Header.Set("X-Request-ID", reqID)
	}
	if p.cfg.TMDBReadToken != "" {
		req.Header.Set("Authorization", "Bearer "+p.cfg.TMDBReadToken)
	}

	resp, err := p.httpClient.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			writeJSONError(w, http.StatusGatewayTimeout, "upstream TMDB request timed out")
			return
		}
		if errors.Is(err, context.Canceled) {
			log.Printf("upstream canceled path=%s (client closed or timed out)", tmdbPath)
			return
		}
		log.Printf("upstream error path=%s err=%s", tmdbPath, sanitizeError(err, p.cfg.TMDBAPIKey))
		writeJSONError(w, http.StatusBadGateway, "upstream TMDB request failed")
		return
	}
	defer resp.Body.Close()

	// Forward safe response headers; do NOT cache or persist on server.
	for _, h := range []string{"Content-Type", "Retry-After", "X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset"} {
		if v := resp.Header.Get(h); v != "" {
			w.Header().Set(h, v)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(resp.StatusCode)

	limited := io.LimitReader(resp.Body, maxResponseBytes)
	if _, err := io.Copy(w, limited); err != nil {
		log.Printf("stream copy error path=%s err=%v", tmdbPath, err)
	}
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeJSONError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]any{
		"error":  message,
		"status": status,
	})
}

func formatStartMessage(addr string) string {
	return fmt.Sprintf("HomeTV stateless TMDB proxy listening on %s (no storage/cache)", addr)
}

func sanitizeError(err error, secret string) string {
	msg := err.Error()
	if secret != "" {
		msg = strings.ReplaceAll(msg, secret, "[REDACTED]")
	}
	return msg
}
