package backend

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ErrProxyNotConfigured is returned when no remote TMDB proxy URL is configured.
var ErrProxyNotConfigured = errors.New("TMDB proxy URL is not configured")

// ProxyHTTPError represents an HTTP error returned by the TMDB proxy or upstream TMDB API.
type ProxyHTTPError struct {
	StatusCode int
	Message    string
	RetryAfter time.Duration
}

func (e *ProxyHTTPError) Error() string {
	if e.Message != "" {
		return fmt.Sprintf("proxy HTTP %d: %s", e.StatusCode, e.Message)
	}
	return fmt.Sprintf("proxy HTTP %d", e.StatusCode)
}

type flightCall struct {
	done chan struct{}
	data []byte
	err  error
}

// TMDBProxyClient communicates strictly with the remote stateless TMDB proxy.
// No TMDB API keys are stored or sent by the client.
type TMDBProxyClient struct {
	mu         sync.Mutex
	baseURL    string
	authToken  string
	httpClient *http.Client
	inFlight   map[string]*flightCall
	maxRetries int
}

// NewTMDBProxyClient constructs a client for the remote stateless TMDB proxy.
func NewTMDBProxyClient(baseURL, authToken string) *TMDBProxyClient {
	return &TMDBProxyClient{
		baseURL:   strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		authToken: strings.TrimSpace(authToken),
		httpClient: &http.Client{
			Timeout: 12 * time.Second,
		},
		inFlight:   map[string]*flightCall{},
		maxRetries: 2,
	}
}

// UpdateConfig updates the proxy base URL and optional client bearer token.
func (c *TMDBProxyClient) UpdateConfig(baseURL, authToken string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.baseURL = strings.TrimRight(strings.TrimSpace(baseURL), "/")
	c.authToken = strings.TrimSpace(authToken)
}

// IsConfigured reports whether a remote proxy URL is set.
func (c *TMDBProxyClient) IsConfigured() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.baseURL != ""
}

// Get fetches a TMDB v3 path via the remote proxy with in-flight deduplication and retry/backoff.
func (c *TMDBProxyClient) Get(ctx context.Context, tmdbPath string, query url.Values) ([]byte, error) {
	c.mu.Lock()
	baseURL := c.baseURL
	authToken := c.authToken
	c.mu.Unlock()

	if baseURL == "" {
		return nil, ErrProxyNotConfigured
	}
	cleanPath := "/" + strings.TrimLeft(tmdbPath, "/")
	fullURL := baseURL + "/api/tmdb" + cleanPath
	if len(query) > 0 {
		fullURL += "?" + query.Encode()
	}

	// Deduplicate concurrent identical requests (singleflight)
	c.mu.Lock()
	if existing, ok := c.inFlight[fullURL]; ok {
		c.mu.Unlock()
		select {
		case <-existing.done:
			return existing.data, existing.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &flightCall{done: make(chan struct{})}
	c.inFlight[fullURL] = call
	c.mu.Unlock()

	defer func() {
		c.mu.Lock()
		delete(c.inFlight, fullURL)
		c.mu.Unlock()
		close(call.done)
	}()

	data, err := c.doWithRetry(ctx, fullURL, authToken)
	call.data = data
	call.err = err
	return data, err
}

// HealthCheck checks the proxy /healthz endpoint quickly.
func (c *TMDBProxyClient) HealthCheck(ctx context.Context) error {
	c.mu.Lock()
	baseURL := c.baseURL
	c.mu.Unlock()
	if baseURL == "" {
		return ErrProxyNotConfigured
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/healthz", nil)
	if err != nil {
		return err
	}
	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return &ProxyHTTPError{StatusCode: resp.StatusCode, Message: "proxy unhealthy"}
	}
	return nil
}

func (c *TMDBProxyClient) doWithRetry(ctx context.Context, fullURL, authToken string) ([]byte, error) {
	var lastErr error
	for attempt := 0; attempt <= c.maxRetries; attempt++ {
		if attempt > 0 {
			wait := time.Duration(attempt*attempt) * 350 * time.Millisecond
			var httpErr *ProxyHTTPError
			if errors.As(lastErr, &httpErr) && httpErr.RetryAfter > 0 && httpErr.RetryAfter <= 5*time.Second {
				wait = httpErr.RetryAfter
			}
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(wait):
			}
		}

		req, err := http.NewRequestWithContext(ctx, http.MethodGet, fullURL, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Accept", "application/json")
		if authToken != "" {
			req.Header.Set("Authorization", "Bearer "+authToken)
		}

		resp, err := c.httpClient.Do(req)
		if err != nil {
			lastErr = err
			if errors.Is(err, context.Canceled) {
				return nil, err
			}
			continue
		}

		body, readErr := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		resp.Body.Close()
		if readErr != nil {
			lastErr = readErr
			continue
		}

		if resp.StatusCode == http.StatusOK {
			if !json.Valid(body) {
				return nil, errors.New("invalid JSON returned by TMDB proxy")
			}
			return body, nil
		}

		retryAfter := parseRetryAfter(resp.Header.Get("Retry-After"))
		httpErr := &ProxyHTTPError{
			StatusCode: resp.StatusCode,
			Message:    strings.TrimSpace(string(body)),
			RetryAfter: retryAfter,
		}
		if len(httpErr.Message) > 200 {
			httpErr.Message = httpErr.Message[:200]
		}

		// Do not retry client auth/not-found errors.
		if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusBadRequest {
			return nil, httpErr
		}
		lastErr = httpErr
		if resp.StatusCode != http.StatusTooManyRequests && resp.StatusCode < 500 {
			return nil, httpErr
		}
	}
	return nil, lastErr
}

func parseRetryAfter(val string) time.Duration {
	val = strings.TrimSpace(val)
	if val == "" {
		return 0
	}
	if secs, err := strconv.Atoi(val); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	return 0
}
