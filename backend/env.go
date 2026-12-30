package backend

import (
	"bufio"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"hometv/config"
)

// Supported environment variable names for URL and token configuration.
const (
	EnvTMDBProxyURL     = "HOMETV_TMDB_PROXY_URL"
	EnvTMDBProxyToken   = "HOMETV_TMDB_PROXY_TOKEN"
	EnvTMDBImageBaseURL = "HOMETV_TMDB_IMAGE_BASE_URL"
	EnvBingeBaseURL     = "HOMETV_BINGE_BASE_URL"
	EnvIPTVPlaylistURL  = "HOMETV_IPTV_PLAYLIST_URL"
	EnvIPTVEPGURL       = "HOMETV_IPTV_EPG_URL"
)

var loadEnvOnce sync.Once

// LoadDotEnv loads environment variables from optional .env files without
// overriding variables already present in the process environment.
// Search order: ./.env, <executable dir>/.env, <UserConfigDir>/hometv/.env
func LoadDotEnv() {
	loadEnvOnce.Do(func() {
		candidates := []string{".env"}
		if exe, err := os.Executable(); err == nil {
			candidates = append(candidates, filepath.Join(filepath.Dir(exe), ".env"))
		}
		if cfgDir, err := os.UserConfigDir(); err == nil {
			candidates = append(candidates, filepath.Join(cfgDir, "hometv", ".env"))
		}
		for _, path := range candidates {
			_ = loadDotEnvFile(path)
		}
	})
}

func loadDotEnvFile(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		idx := strings.IndexByte(line, '=')
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(line[:idx])
		val := strings.TrimSpace(line[idx+1:])
		if len(val) >= 2 {
			if (val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'') {
				val = val[1 : len(val)-1]
			}
		}
		if key == "" {
			continue
		}
		if _, exists := os.LookupEnv(key); !exists {
			_ = os.Setenv(key, val)
		}
	}
	return scanner.Err()
}

// ApplyDiscoveryEnvOverrides applies build-time config (dev.config.json / prod.config.json)
// as defaults when fields are empty, and optional environment variables as explicit overrides.
// Precedence: process env / .env > explicit saved value > build-time config JSON.
func ApplyDiscoveryEnvOverrides(d *DiscoverySettings) {
	if d == nil {
		return
	}
	bc := config.Load()
	if d.ProxyBaseURL == "" && bc.TMDBProxyURL != "" {
		d.ProxyBaseURL = bc.TMDBProxyURL
	}
	if d.ProxyAuthToken == "" && bc.TMDBProxyToken != "" {
		d.ProxyAuthToken = bc.TMDBProxyToken
	}
	if d.ImageBaseURL == "" && bc.TMDBImageBaseURL != "" {
		d.ImageBaseURL = bc.TMDBImageBaseURL
	}
	if d.BingeBaseURL == "" && bc.BingeBaseURL != "" {
		d.BingeBaseURL = bc.BingeBaseURL
	}
	if v := strings.TrimSpace(os.Getenv(EnvTMDBProxyURL)); v != "" {
		d.ProxyBaseURL = strings.TrimRight(v, "/")
	}
	if v := strings.TrimSpace(os.Getenv(EnvTMDBProxyToken)); v != "" {
		d.ProxyAuthToken = v
	}
	if v := strings.TrimSpace(os.Getenv(EnvTMDBImageBaseURL)); v != "" {
		d.ImageBaseURL = strings.TrimRight(v, "/")
	}
	if v := strings.TrimSpace(os.Getenv(EnvBingeBaseURL)); v != "" {
		d.BingeBaseURL = strings.TrimRight(v, "/")
	}
}

// ApplyEnvOverrides applies build-time config defaults and optional environment variable overrides
// to HomeTVSettings when set.
func ApplyEnvOverrides(s *HomeTVSettings) {
	if s == nil {
		return
	}
	bc := config.Load()
	if s.IPTV.PlaylistURL == "" && bc.IPTVPlaylistURL != "" {
		s.IPTV.PlaylistURL = bc.IPTVPlaylistURL
	}
	if s.IPTV.EPGURL == "" && bc.IPTVEPGURL != "" {
		s.IPTV.EPGURL = bc.IPTVEPGURL
	}
	ApplyDiscoveryEnvOverrides(&s.Discovery)
	if v := strings.TrimSpace(os.Getenv(EnvIPTVPlaylistURL)); v != "" {
		s.IPTV.PlaylistURL = v
	}
	if v := strings.TrimSpace(os.Getenv(EnvIPTVEPGURL)); v != "" {
		s.IPTV.EPGURL = v
	}
}
