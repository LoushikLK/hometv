package backend

import (
	"errors"
	"fmt"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
)

// AppEntry describes an allowlisted application or OTT streaming service.
type AppEntry struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Kind        string `json:"kind"` // "native", "chromium", "internal"
	URL         string `json:"url,omitempty"`
	ProfileName string `json:"profileName,omitempty"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
}

// AppExitEvent is emitted when an external child app exits.
type AppExitEvent struct {
	AppID string `json:"appId"`
	Name  string `json:"name"`
	Error string `json:"error,omitempty"`
}

// AppManager handles allowlisted application discovery and safe execution.
type AppManager struct {
	mu           sync.Mutex
	runningPID   int
	profileBase  string
	onAppExited  func(AppExitEvent)
	lookPathFunc func(string) (string, error)
}

// NewAppManager creates an AppManager with isolated Chromium profile storage.
func NewAppManager(onExit func(AppExitEvent)) *AppManager {
	cfgDir, err := os.UserConfigDir()
	if err != nil {
		cfgDir = os.TempDir()
	}
	return &AppManager{
		profileBase:  filepath.Join(cfgDir, "hometv", "chromium-profiles"),
		onAppExited:  onExit,
		lookPathFunc: exec.LookPath,
	}
}

func baseRegistry() []AppEntry {
	return []AppEntry{
		{
			ID:          "youtube",
			Name:        "YouTube",
			Category:    "streaming",
			Kind:        "chromium",
			URL:         "https://www.youtube.com/",
			ProfileName: "youtube",
			Description: "Watch YouTube in full-screen Chromium",
		},
		{
			ID:          "netflix",
			Name:        "Netflix",
			Category:    "streaming",
			Kind:        "chromium",
			URL:         "https://www.netflix.com/",
			ProfileName: "netflix",
			Description: "Stream Netflix in full-screen Chromium",
		},
		{
			ID:          "primevideo",
			Name:        "Prime Video",
			Category:    "streaming",
			Kind:        "chromium",
			URL:         "https://www.primevideo.com/",
			ProfileName: "primevideo",
			Description: "Stream Prime Video in full-screen Chromium",
		},
		{
			ID:          "kodi",
			Name:        "Kodi",
			Category:    "media",
			Kind:        "native",
			Description: "Local movie and TV show library",
		},
		{
			ID:          "browser",
			Name:        "Browser",
			Category:    "utility",
			Kind:        "chromium",
			URL:         "https://duckduckgo.com/",
			ProfileName: "default",
			Description: "Full-screen Chromium web browser",
		},
		{
			ID:          "settings",
			Name:        "Settings",
			Category:    "system",
			Kind:        "internal",
			Description: "Configure HomeTV and system preferences",
			Installed:   true,
		},
	}
}

func (am *AppManager) findKodiBinary() (string, bool) {
	for _, candidate := range []string{"kodi", "kodi-standalone"} {
		if p, err := am.lookPathFunc(candidate); err == nil && p != "" {
			return p, true
		}
	}
	return "", false
}

func (am *AppManager) findChromiumBinary() (string, bool) {
	for _, candidate := range []string{"chromium", "chromium-browser", "google-chrome", "google-chrome-stable"} {
		if p, err := am.lookPathFunc(candidate); err == nil && p != "" {
			return p, true
		}
	}
	return "", false
}

// GetInstalledApps returns the allowlisted app registry with real installation status.
func (am *AppManager) GetInstalledApps() []AppEntry {
	_, hasKodi := am.findKodiBinary()
	_, hasChromium := am.findChromiumBinary()

	list := baseRegistry()
	for i := range list {
		switch list[i].Kind {
		case "native":
			if list[i].ID == "kodi" {
				list[i].Installed = hasKodi
			}
		case "chromium":
			list[i].Installed = hasChromium
		case "internal":
			list[i].Installed = true
		}
	}
	return list
}

// ValidateURL ensures only safe http/https URLs are passed to Chromium.
func ValidateURL(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("URL cannot be empty")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return "", fmt.Errorf("invalid URL: %w", err)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("unsupported URL scheme %q (only http and https are allowed)", parsed.Scheme)
	}
	if parsed.Host == "" {
		return "", errors.New("URL must include a host")
	}
	return parsed.String(), nil
}

// LaunchApp launches an allowlisted application by ID.
func (am *AppManager) LaunchApp(appID string) error {
	id := strings.TrimSpace(strings.ToLower(appID))
	for _, entry := range am.GetInstalledApps() {
		if entry.ID == id {
			switch entry.ID {
			case "kodi":
				return am.LaunchKodi()
			case "settings":
				return nil
			default:
				if entry.Kind == "chromium" {
					return am.launchChromiumWithProfile(entry.ID, entry.Name, entry.URL, entry.ProfileName)
				}
				return fmt.Errorf("app %q has no launcher handler", id)
			}
		}
	}
	return fmt.Errorf("application %q is not in the HomeTV allowlist", appID)
}

// LaunchKodi launches Kodi in standalone/full-screen mode.
func (am *AppManager) LaunchKodi() error {
	binPath, ok := am.findKodiBinary()
	if !ok {
		return errors.New("Kodi is not installed on this system (install with: sudo apt install kodi)")
	}
	return am.startExternalProcess("kodi", "Kodi", binPath, []string{"--standalone"})
}

// LaunchChromium launches Chromium in full-screen kiosk mode for a validated URL.
func (am *AppManager) LaunchChromium(rawURL string) error {
	return am.launchChromiumWithProfile("chromium", "Chromium", rawURL, "default")
}

func (am *AppManager) launchChromiumWithProfile(appID, appName, rawURL, profileName string) error {
	safeURL, err := ValidateURL(rawURL)
	if err != nil {
		return err
	}
	binPath, ok := am.findChromiumBinary()
	if !ok {
		return errors.New("Chromium is not installed on this system (install with: sudo apt install chromium)")
	}

	if profileName == "" {
		profileName = "default"
	}
	profileDir := filepath.Join(am.profileBase, profileName)
	if err := os.MkdirAll(profileDir, 0o700); err != nil {
		return fmt.Errorf("failed to prepare browser profile directory: %w", err)
	}

	args := []string{
		"--kiosk",
		"--start-fullscreen",
		"--no-first-run",
		"--no-default-browser-check",
		"--disable-infobars",
		"--disable-session-crashed-bubble",
		"--user-data-dir=" + profileDir,
		"--app=" + safeURL,
	}
	return am.startExternalProcess(appID, appName, binPath, args)
}

func (am *AppManager) startExternalProcess(appID, appName, binPath string, args []string) error {
	am.mu.Lock()
	if am.runningPID != 0 {
		am.mu.Unlock()
		return errors.New("another external application is already running; close it first to return to HomeTV")
	}

	cmd := exec.Command(binPath, args...)
	if err := cmd.Start(); err != nil {
		am.mu.Unlock()
		return fmt.Errorf("failed to start %s: %w", appName, err)
	}
	am.runningPID = cmd.Process.Pid
	am.mu.Unlock()

	log.Printf("Launched %s (pid=%d, bin=%s)", appName, cmd.Process.Pid, binPath)

	go func() {
		err := cmd.Wait()
		am.mu.Lock()
		am.runningPID = 0
		am.mu.Unlock()

		ev := AppExitEvent{
			AppID: appID,
			Name:  appName,
		}
		if err != nil {
			ev.Error = fmt.Sprintf("%s exited unexpectedly: %v", appName, err)
			log.Printf("External app %s exited with error: %v", appName, err)
		} else {
			log.Printf("External app %s exited cleanly", appName)
		}
		if am.onAppExited != nil {
			am.onAppExited(ev)
		}
	}()

	return nil
}
