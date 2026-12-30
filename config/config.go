package config

import (
	"encoding/json"
	"strings"
)

// AppConfig holds build-time service URLs embedded from dev.config.json or prod.config.json.
type AppConfig struct {
	TMDBProxyURL     string `json:"tmdbProxyUrl"`
	TMDBProxyToken   string `json:"tmdbProxyToken"`
	TMDBImageBaseURL string `json:"tmdbImageBaseUrl"`
	BingeBaseURL     string `json:"bingeBaseUrl"`
	IPTVPlaylistURL  string `json:"iptvPlaylistUrl"`
	IPTVEPGURL       string `json:"iptvEpgUrl"`
}

// Mode returns the active build config profile ("dev" or "prod").
func Mode() string {
	return buildMode
}

// Load parses and returns the embedded build-time configuration.
func Load() AppConfig {
	var cfg AppConfig
	if err := json.Unmarshal(embeddedConfigJSON, &cfg); err != nil {
		return AppConfig{}
	}
	cfg.TMDBProxyURL = strings.TrimRight(strings.TrimSpace(cfg.TMDBProxyURL), "/")
	cfg.TMDBProxyToken = strings.TrimSpace(cfg.TMDBProxyToken)
	cfg.TMDBImageBaseURL = strings.TrimRight(strings.TrimSpace(cfg.TMDBImageBaseURL), "/")
	cfg.BingeBaseURL = strings.TrimRight(strings.TrimSpace(cfg.BingeBaseURL), "/")
	cfg.IPTVPlaylistURL = strings.TrimSpace(cfg.IPTVPlaylistURL)
	cfg.IPTVEPGURL = strings.TrimSpace(cfg.IPTVEPGURL)
	return cfg
}
