package backend

import (
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// NativePlayerOption describes a detected system media player capable of VLC-level codec playback.
type NativePlayerOption struct {
	ID   string `json:"id"`   // "mpv", "vlc", "iina"
	Name string `json:"name"` // Human label
	Path string `json:"path"` // Executable path
}

// PlayerCapabilities reports what playback engines are installed on the host.
type PlayerCapabilities struct {
	HasFFmpeg       bool                 `json:"hasFfmpeg"`
	HasMPV          bool                 `json:"hasMpv"`
	HasVLC          bool                 `json:"hasVlc"`
	HasIINA         bool                 `json:"hasIina"`
	PreferredNative string               `json:"preferredNative"` // "mpv" | "vlc" | "iina" | ""
	Players         []NativePlayerOption `json:"players"`
}

// NativePlayerEvent is emitted when an embedded native player starts, exits, or errors.
type NativePlayerEvent struct {
	State  string `json:"state"` // "started" | "exited" | "error"
	Player string `json:"player"`
	Title  string `json:"title"`
	Error  string `json:"error,omitempty"`
}

// NativePlayerManager manages launching and controlling mpv/vlc/iina as a seamless fallback player.
type NativePlayerManager struct {
	mu       sync.Mutex
	cmd      *exec.Cmd
	playerID string
	ipcSock  string
	title    string
	fm       *FileManager
	onEvent  func(NativePlayerEvent)
}

// NewNativePlayerManager creates a NativePlayerManager validated against FileManager.
func NewNativePlayerManager(fm *FileManager, onEvent func(NativePlayerEvent)) *NativePlayerManager {
	return &NativePlayerManager{
		fm:      fm,
		onEvent: onEvent,
	}
}

func findExecutable(names []string, macApps []string) string {
	for _, n := range names {
		if p, err := exec.LookPath(n); err == nil {
			return p
		}
	}
	if runtime.GOOS == "darwin" {
		for _, appBin := range macApps {
			if info, err := os.Stat(appBin); err == nil && !info.IsDir() {
				return appBin
			}
		}
	}
	return ""
}

// DetectCapabilities inspects the host for ffmpeg, mpv, vlc, and iina.
func (nm *NativePlayerManager) DetectCapabilities() PlayerCapabilities {
	caps := PlayerCapabilities{
		Players: make([]NativePlayerOption, 0, 3),
	}

	if _, err := exec.LookPath("ffmpeg"); err == nil {
		caps.HasFFmpeg = true
	}

	if p := findExecutable(
		[]string{"mpv"},
		[]string{"/Applications/mpv.app/Contents/MacOS/mpv", "/opt/homebrew/bin/mpv", "/usr/local/bin/mpv"},
	); p != "" {
		caps.HasMPV = true
		caps.Players = append(caps.Players, NativePlayerOption{ID: "mpv", Name: "MPV", Path: p})
	}

	if p := findExecutable(
		[]string{"vlc", "cvlc"},
		[]string{"/Applications/VLC.app/Contents/MacOS/VLC", "/opt/homebrew/bin/vlc", "/usr/local/bin/vlc"},
	); p != "" {
		caps.HasVLC = true
		caps.Players = append(caps.Players, NativePlayerOption{ID: "vlc", Name: "VLC", Path: p})
	}

	if runtime.GOOS == "darwin" {
		if p := findExecutable(
			[]string{"iina-cli"},
			[]string{"/Applications/IINA.app/Contents/MacOS/IINA"},
		); p != "" {
			caps.HasIINA = true
			caps.Players = append(caps.Players, NativePlayerOption{ID: "iina", Name: "IINA", Path: p})
		}
	}

	if caps.HasMPV {
		caps.PreferredNative = "mpv"
	} else if caps.HasVLC {
		caps.PreferredNative = "vlc"
	} else if caps.HasIINA {
		caps.PreferredNative = "iina"
	}
	return caps
}

func (nm *NativePlayerManager) validateTarget(target string) (string, error) {
	t := strings.TrimSpace(target)
	if t == "" {
		return "", errors.New("media target cannot be empty")
	}
	if u, err := url.Parse(t); err == nil && u.Scheme != "" && len(u.Scheme) > 1 {
		switch strings.ToLower(u.Scheme) {
		case "http", "https", "rtsp", "rtsps", "rtmp", "rtmps", "mms", "mmsh", "udp", "rtp":
			return t, nil
		default:
			return "", fmt.Errorf("unsupported stream scheme: %s", u.Scheme)
		}
	}
	if nm.fm != nil {
		return nm.fm.ValidatePath(t, false)
	}
	return filepath.Clean(t), nil
}

// Launch opens a local file or stream URL fullscreen in the selected (or best available) native player.
func (nm *NativePlayerManager) Launch(target, title, preferredPlayer string, startSec float64) (string, error) {
	validated, err := nm.validateTarget(target)
	if err != nil {
		return "", err
	}
	caps := nm.DetectCapabilities()
	if len(caps.Players) == 0 {
		return "", errors.New("no native player (mpv or vlc) is installed on this system")
	}

	chosen := NativePlayerOption{}
	if preferredPlayer != "" {
		for _, p := range caps.Players {
			if p.ID == strings.ToLower(preferredPlayer) {
				chosen = p
				break
			}
		}
	}
	if chosen.ID == "" {
		chosen = caps.Players[0]
	}

	// Stop any previously launched native player
	_ = nm.Stop()

	var args []string
	var sockPath string
	switch chosen.ID {
	case "mpv":
		sockPath = filepath.Join(os.TempDir(), fmt.Sprintf("hometv-mpv-%d.sock", time.Now().UnixNano()))
		args = []string{
			"--fs",
			"--ontop",
			"--force-window=immediate",
			"--keep-open=no",
			"--osc=yes",
			"--hwdec=auto-safe",
			"--input-ipc-server=" + sockPath,
		}
		if title != "" {
			args = append(args, "--force-media-title="+title)
		}
		if startSec > 5 {
			args = append(args, fmt.Sprintf("--start=%.1f", startSec))
		}
		args = append(args, validated)

	case "vlc":
		args = []string{"--fullscreen", "--play-and-exit", "--no-video-title-show"}
		if title != "" {
			args = append(args, "--meta-title="+title)
		}
		if startSec > 5 {
			args = append(args, fmt.Sprintf("--start-time=%.0f", startSec))
		}
		args = append(args, validated)

	case "iina":
		args = []string{validated}
	}

	cmd := exec.Command(chosen.Path, args...)
	if err := cmd.Start(); err != nil {
		if sockPath != "" {
			_ = os.Remove(sockPath)
		}
		return "", fmt.Errorf("failed to start %s: %w", chosen.Name, err)
	}

	nm.mu.Lock()
	nm.cmd = cmd
	nm.playerID = chosen.ID
	nm.ipcSock = sockPath
	nm.title = title
	nm.mu.Unlock()

	if nm.onEvent != nil {
		nm.onEvent(NativePlayerEvent{State: "started", Player: chosen.ID, Title: title})
	}

	go func(c *exec.Cmd, pid, sock, t string) {
		waitErr := c.Wait()
		if sock != "" {
			_ = os.Remove(sock)
		}
		nm.mu.Lock()
		if nm.cmd == c {
			nm.cmd = nil
			nm.playerID = ""
			nm.ipcSock = ""
			nm.title = ""
		}
		nm.mu.Unlock()

		if nm.onEvent != nil {
			ev := NativePlayerEvent{State: "exited", Player: pid, Title: t}
			if waitErr != nil {
				ev.Error = waitErr.Error()
			}
			nm.onEvent(ev)
		}
	}(cmd, chosen.ID, sockPath, title)

	return chosen.ID, nil
}

// Stop terminates any running native player process started by HomeTV.
func (nm *NativePlayerManager) Stop() error {
	nm.mu.Lock()
	cmd := nm.cmd
	sock := nm.ipcSock
	nm.cmd = nil
	nm.playerID = ""
	nm.ipcSock = ""
	nm.title = ""
	nm.mu.Unlock()

	if sock != "" {
		_ = sendMPVCommand(sock, []any{"quit"})
		_ = os.Remove(sock)
	}
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	return nil
}

// SendCommand sends playback control commands ("toggle-pause", "seek", "stop") to mpv when active.
func (nm *NativePlayerManager) SendCommand(action string, value float64) error {
	nm.mu.Lock()
	sock := nm.ipcSock
	nm.mu.Unlock()

	if strings.ToLower(action) == "stop" {
		return nm.Stop()
	}
	if sock == "" {
		return errors.New("IPC control is only available when mpv is active")
	}
	switch strings.ToLower(action) {
	case "toggle-pause":
		return sendMPVCommand(sock, []any{"cycle", "pause"})
	case "seek":
		return sendMPVCommand(sock, []any{"seek", value, "relative"})
	default:
		return fmt.Errorf("unsupported command: %s", action)
	}
}

func sendMPVCommand(sockPath string, command []any) error {
	conn, err := net.DialTimeout("unix", sockPath, 500*time.Millisecond)
	if err != nil {
		return err
	}
	defer conn.Close()
	_ = conn.SetWriteDeadline(time.Now().Add(500 * time.Millisecond))
	payload, err := json.Marshal(map[string]any{"command": command})
	if err != nil {
		return err
	}
	payload = append(payload, '\n')
	_, err = conn.Write(payload)
	return err
}
