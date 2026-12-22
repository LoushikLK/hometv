package main

import (
	"errors"
	"log"

	"hometv/backend"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// App is the Wails v3 service exposing safe, allowlisted backend methods to the frontend.
type App struct {
	wailsApp *application.App
	window   *application.WebviewWindow
	apps     *backend.AppManager
	config   *backend.ConfigManager
}

// NewApp creates a new HomeTV App service instance.
func NewApp() *App {
	cfg, err := backend.NewConfigManager("")
	if err != nil {
		log.Printf("Warning: failed to initialize ConfigManager: %v", err)
	}
	a := &App{
		config: cfg,
	}
	a.apps = backend.NewAppManager(a.handleExternalAppExited)
	return a
}

// AttachRuntime binds the Wails v3 application and primary window references.
func (a *App) AttachRuntime(app *application.App, win *application.WebviewWindow) {
	a.wailsApp = app
	a.window = win
	log.Println("HomeTV Wails v3 backend attached")
}

func (a *App) handleExternalAppExited(ev backend.AppExitEvent) {
	if a.window != nil {
		a.window.Restore()
		a.window.Show()
		a.window.Fullscreen()
		a.window.Focus()
	}
	if a.wailsApp != nil {
		a.wailsApp.Event.Emit("hometv:app-exited", ev)
	}
}

// GetSystemStatus returns live OS, memory, uptime, and network status.
func (a *App) GetSystemStatus() backend.SystemStatus {
	return backend.GetSystemStatus()
}

// GetInstalledApps returns the allowlisted app registry with real installation status.
func (a *App) GetInstalledApps() []backend.AppEntry {
	return a.apps.GetInstalledApps()
}

// LaunchKodi launches Kodi in standalone mode.
func (a *App) LaunchKodi() error {
	return a.apps.LaunchKodi()
}

// LaunchChromium launches Chromium in kiosk/full-screen mode for a validated URL.
func (a *App) LaunchChromium(rawURL string) error {
	return a.apps.LaunchChromium(rawURL)
}

// LaunchApp launches an allowlisted app by ID.
func (a *App) LaunchApp(appID string) error {
	return a.apps.LaunchApp(appID)
}

// GetBluetoothStatus returns BlueZ adapter and paired/connected device state.
func (a *App) GetBluetoothStatus() backend.BluetoothStatus {
	return backend.GetBluetoothStatus()
}

// GetAudioStatus returns active PulseAudio/PipeWire/ALSA volume and mute state.
func (a *App) GetAudioStatus() backend.AudioStatus {
	return backend.GetAudioStatus()
}

// SetVolume sets the system volume level (0-100).
func (a *App) SetVolume(level int) (backend.AudioStatus, error) {
	return backend.SetVolume(level)
}

// ToggleMute toggles the default audio sink mute state.
func (a *App) ToggleMute() (backend.AudioStatus, error) {
	return backend.ToggleMute()
}

// GetRemoteStatus returns detected Linux HID/input devices.
func (a *App) GetRemoteStatus() backend.RemoteStatus {
	return backend.GetRemoteStatus()
}

// GetHomeTVSettings loads persistent HomeTV preferences.
func (a *App) GetHomeTVSettings() (backend.HomeTVSettings, error) {
	if a.config == nil {
		return backend.DefaultSettings(), errors.New("config manager unavailable")
	}
	return a.config.Load()
}

// SaveHomeTVSettings validates and persists HomeTV preferences.
func (a *App) SaveHomeTVSettings(settings backend.HomeTVSettings) (backend.HomeTVSettings, error) {
	if a.config == nil {
		return settings, errors.New("config manager unavailable")
	}
	return a.config.Save(settings)
}

// ShutdownSystem powers off the Linux host when explicitly confirmed.
func (a *App) ShutdownSystem(confirmed bool) error {
	return backend.ShutdownSystem(confirmed)
}

// RebootSystem reboots the Linux host when explicitly confirmed.
func (a *App) RebootSystem(confirmed bool) error {
	return backend.RebootSystem(confirmed)
}

// ExitToDesktop closes HomeTV cleanly when explicitly confirmed.
// Returns exit code 0 via launch.sh so the wrapper does not auto-restart HomeTV.
func (a *App) ExitToDesktop(confirmed bool) error {
	if !confirmed {
		return errors.New("exit requires explicit user confirmation")
	}
	if a.wailsApp != nil {
		a.wailsApp.Quit()
	}
	return nil
}
