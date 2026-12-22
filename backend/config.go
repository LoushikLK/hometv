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

// HomeTVSettings represents persistent user preferences.
type HomeTVSettings struct {
	Display         DisplaySettings         `json:"display"`
	Personalization PersonalizationSettings `json:"personalization"`
	RemoteKeyMap    map[string][]string     `json:"remoteKeyMap"`
}

// ConfigManager handles loading, validating, and saving settings to disk.
type ConfigManager struct {
	mu         sync.Mutex
	configPath string
}

// NewConfigManager creates a ConfigManager using XDG config directory (or a custom path for tests).
func NewConfigManager(customPath string) (*ConfigManager, error) {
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
	return HomeTVSettings{
		Display: DisplaySettings{
			LowEffects:      false,
			SafeAreaPercent: 4,
		},
		Personalization: PersonalizationSettings{
			ShowPlaceholderRows: true,
		},
		RemoteKeyMap: map[string][]string{},
	}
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
