package backend

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// DisplaySettings controls visual and performance behavior.
type DisplaySettings struct {
	LowEffects      bool `json:"lowEffects"`
	SafeAreaPercent int  `json:"safeAreaPercent"`
}

// PersonalizationSettings controls home screen layout preferences.
type PersonalizationSettings struct {
	ShowPlaceholderRows bool `json:"showPlaceholderRows"`
}

// SavedSource stores a user-pinned folder or network/media server definition.
type SavedSource struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Kind     string `json:"kind"` // "custom", "smb", "nfs", "nas", "jellyfin", "plex"
	Path     string `json:"path"` // local path or mounted path or server URL
	Pinned   bool   `json:"pinned"`
	ReadOnly bool   `json:"readOnly,omitempty"`
}

// FileManagerSettings controls remote-first file browser defaults.
type FileManagerSettings struct {
	ShowHidden       bool   `json:"showHidden"`
	DefaultSort      string `json:"defaultSort"`      // "name", "date", "size", "type"
	DefaultSortDir   string `json:"defaultSortDir"`   // "asc", "desc"
	DefaultViewMode  string `json:"defaultViewMode"`  // "grid", "list"
	SlideshowSeconds int    `json:"slideshowSeconds"` // 3..30
}

// IPTVSettings stores user playlist URL, optional XMLTV EPG URL, and pinned favorite channels.
type IPTVSettings struct {
	PlaylistURL string   `json:"playlistUrl"`
	EPGURL      string   `json:"epgUrl"`
	FavoriteIDs []string `json:"favoriteIds"`
}

// HomeTVSettings represents persistent user preferences.
type HomeTVSettings struct {
	Display         DisplaySettings         `json:"display"`
	Personalization PersonalizationSettings `json:"personalization"`
	FileManager     FileManagerSettings     `json:"fileManager"`
	IPTV            IPTVSettings            `json:"iptv"`
	Discovery       DiscoverySettings       `json:"discovery"`
	CustomSources   []SavedSource           `json:"customSources"`
	ResumePositions map[string]float64      `json:"resumePositions"`
	RemoteKeyMap    map[string][]string     `json:"remoteKeyMap"`
}

// ConfigManager handles loading, validating, and saving settings to disk.
type ConfigManager struct {
	mu         sync.Mutex
	configPath string
}

// NewConfigManager creates a ConfigManager using XDG config directory (or a custom path for tests).
func NewConfigManager(customPath string) (*ConfigManager, error) {
	LoadDotEnv()
	if customPath != "" {
		return &ConfigManager{configPath: customPath}, nil
	}
	baseDir, err := os.UserConfigDir()
	if err != nil {
		return nil, err
	}
	return &ConfigManager{
		configPath: filepath.Join(baseDir, "hometv", "config.json"),
	}, nil
}

// DefaultSettings returns safe defaults tuned for 1080p TVs and modest hardware.
func DefaultSettings() HomeTVSettings {
	defaults := HomeTVSettings{
		Display: DisplaySettings{
			LowEffects:      false,
			SafeAreaPercent: 4,
		},
		Personalization: PersonalizationSettings{
			ShowPlaceholderRows: true,
		},
		FileManager: FileManagerSettings{
			ShowHidden:       false,
			DefaultSort:      "name",
			DefaultSortDir:   "asc",
			DefaultViewMode:  "grid",
			SlideshowSeconds: 6,
		},
		IPTV: IPTVSettings{
			PlaylistURL: DefaultIPTVPlaylistURL,
			EPGURL:      DefaultIPTVEPGURL,
			FavoriteIDs: []string{},
		},
		Discovery:       DefaultDiscoverySettings(),
		CustomSources:   []SavedSource{},
		ResumePositions: map[string]float64{},
		RemoteKeyMap:    map[string][]string{},
	}
	ApplyEnvOverrides(&defaults)
	return defaults
}

// Validate normalizes and validates settings before persistence.
func ValidateSettings(s *HomeTVSettings) error {
	if s == nil {
		return errors.New("settings cannot be nil")
	}
	if s.Display.SafeAreaPercent < 0 {
		s.Display.SafeAreaPercent = 0
	}
	if s.Display.SafeAreaPercent > 12 {
		s.Display.SafeAreaPercent = 12
	}
	switch s.FileManager.DefaultSort {
	case "name", "date", "size", "type":
	default:
		s.FileManager.DefaultSort = "name"
	}
	switch s.FileManager.DefaultSortDir {
	case "asc", "desc":
	default:
		s.FileManager.DefaultSortDir = "asc"
	}
	switch s.FileManager.DefaultViewMode {
	case "grid", "list":
	default:
		s.FileManager.DefaultViewMode = "grid"
	}
	if s.FileManager.SlideshowSeconds < 2 {
		s.FileManager.SlideshowSeconds = 6
	}
	if s.FileManager.SlideshowSeconds > 60 {
		s.FileManager.SlideshowSeconds = 60
	}
	if s.IPTV.PlaylistURL == "" {
		s.IPTV.PlaylistURL = DefaultIPTVPlaylistURL
	}
	if s.IPTV.EPGURL == "" {
		s.IPTV.EPGURL = DefaultIPTVEPGURL
	}
	if s.IPTV.FavoriteIDs == nil {
		s.IPTV.FavoriteIDs = []string{}
	}
	NormalizeDiscoverySettings(&s.Discovery)
	if s.CustomSources == nil {
		s.CustomSources = []SavedSource{}
	}
	if s.ResumePositions == nil {
		s.ResumePositions = map[string]float64{}
	}
	if s.RemoteKeyMap == nil {
		s.RemoteKeyMap = map[string][]string{}
	}
	for action, keys := range s.RemoteKeyMap {
		if action == "" {
			return errors.New("remote keymap action name cannot be empty")
		}
		cleaned := make([]string, 0, len(keys))
		for _, k := range keys {
			if k != "" {
				cleaned = append(cleaned, k)
			}
		}
		s.RemoteKeyMap[action] = cleaned
	}
	return nil
}

// Load reads settings from disk, returning defaults if the file does not exist yet.
func (cm *ConfigManager) Load() (HomeTVSettings, error) {
	cm.mu.Lock()
	defer cm.mu.Unlock()

	defaults := DefaultSettings()
	data, err := os.ReadFile(cm.configPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return defaults, nil
		}
		return defaults, err
	}

	var loaded HomeTVSettings
	if err := json.Unmarshal(data, &loaded); err != nil {
		return defaults, err
	}
	ApplyEnvOverrides(&loaded)
	if err := ValidateSettings(&loaded); err != nil {
		return defaults, err
	}
	return loaded, nil
}

// Save validates and atomically writes settings to disk.
func (cm *ConfigManager) Save(s HomeTVSettings) (HomeTVSettings, error) {
	if err := ValidateSettings(&s); err != nil {
		return s, err
	}

	cm.mu.Lock()
	defer cm.mu.Unlock()

	dir := filepath.Dir(cm.configPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return s, err
	}

	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return s, err
	}

	tmpPath := cm.configPath + ".tmp"
	if err := os.WriteFile(tmpPath, data, 0o600); err != nil {
		return s, err
	}
	if err := os.Rename(tmpPath, cm.configPath); err != nil {
		return s, err
	}
	return s, nil
}
