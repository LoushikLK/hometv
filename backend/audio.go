package backend

import (
	"context"
	"fmt"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
)

// AudioStatus describes the active system audio output.
type AudioStatus struct {
	Available bool   `json:"available"`
	Volume    int    `json:"volume"`
	Muted     bool   `json:"muted"`
	SinkName  string `json:"sinkName"`
	Backend   string `json:"backend"`
}

var percentRegex = regexp.MustCompile(`(\d{1,3})%`)

// GetAudioStatus inspects PipeWire (wpctl), PulseAudio (pactl), or ALSA (amixer).
func GetAudioStatus() AudioStatus {
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()

	if pactl, err := exec.LookPath("pactl"); err == nil {
		if st, ok := readPactl(ctx, pactl); ok {
			return st
		}
	}
	if wpctl, err := exec.LookPath("wpctl"); err == nil {
		if st, ok := readWpctl(ctx, wpctl); ok {
			return st
		}
	}
	if amixer, err := exec.LookPath("amixer"); err == nil {
		if st, ok := readAmixer(ctx, amixer); ok {
			return st
		}
	}

	return AudioStatus{
		Available: false,
		Volume:    0,
		Muted:     false,
		SinkName:  "Unavailable",
		Backend:   "none",
	}
}

// SetVolume sets the system volume (0-100) using the available Linux audio backend.
func SetVolume(level int) (AudioStatus, error) {
	if level < 0 {
		level = 0
	}
	if level > 100 {
		level = 100
	}

	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()

	if pactl, err := exec.LookPath("pactl"); err == nil {
		if err := exec.CommandContext(ctx, pactl, "set-sink-volume", "@DEFAULT_SINK@", fmt.Sprintf("%d%%", level)).Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}
	if wpctl, err := exec.LookPath("wpctl"); err == nil {
		if err := exec.CommandContext(ctx, wpctl, "set-volume", "@DEFAULT_AUDIO_SINK@", fmt.Sprintf("%d%%", level)).Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}
	if amixer, err := exec.LookPath("amixer"); err == nil {
		if err := exec.CommandContext(ctx, amixer, "sset", "Master", fmt.Sprintf("%d%%", level)).Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}

	return GetAudioStatus(), fmt.Errorf("no supported audio control tool (pactl, wpctl, amixer) succeeded")
}

// ToggleMute toggles the default audio sink mute state.
func ToggleMute() (AudioStatus, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
	defer cancel()

	if pactl, err := exec.LookPath("pactl"); err == nil {
		if err := exec.CommandContext(ctx, pactl, "set-sink-mute", "@DEFAULT_SINK@", "toggle").Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}
	if wpctl, err := exec.LookPath("wpctl"); err == nil {
		if err := exec.CommandContext(ctx, wpctl, "set-mute", "@DEFAULT_AUDIO_SINK@", "toggle").Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}
	if amixer, err := exec.LookPath("amixer"); err == nil {
		if err := exec.CommandContext(ctx, amixer, "sset", "Master", "toggle").Run(); err == nil {
			return GetAudioStatus(), nil
		}
	}

	return GetAudioStatus(), fmt.Errorf("no supported audio mute tool succeeded")
}

func readPactl(ctx context.Context, pactl string) (AudioStatus, bool) {
	volOut, err := exec.CommandContext(ctx, pactl, "get-sink-volume", "@DEFAULT_SINK@").Output()
	if err != nil {
		return AudioStatus{}, false
	}
	muteOut, _ := exec.CommandContext(ctx, pactl, "get-sink-mute", "@DEFAULT_SINK@").Output()

	vol := 50
	if m := percentRegex.FindStringSubmatch(string(volOut)); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			vol = v
		}
	}
	muted := strings.Contains(strings.ToLower(string(muteOut)), "yes")

	return AudioStatus{
		Available: true,
		Volume:    vol,
		Muted:     muted,
		SinkName:  "PulseAudio / PipeWire",
		Backend:   "pactl",
	}, true
}

func readWpctl(ctx context.Context, wpctl string) (AudioStatus, bool) {
	out, err := exec.CommandContext(ctx, wpctl, "get-volume", "@DEFAULT_AUDIO_SINK@").Output()
	if err != nil {
		return AudioStatus{}, false
	}
	// Format: Volume: 0.65 [MUTED]
	text := string(out)
	muted := strings.Contains(text, "MUTED")
	vol := 50
	fields := strings.Fields(text)
	for _, f := range fields {
		if v, err := strconv.ParseFloat(f, 64); err == nil {
			vol = int(v*100 + 0.5)
			break
		}
	}
	return AudioStatus{
		Available: true,
		Volume:    vol,
		Muted:     muted,
		SinkName:  "PipeWire",
		Backend:   "wpctl",
	}, true
}

func readAmixer(ctx context.Context, amixer string) (AudioStatus, bool) {
	out, err := exec.CommandContext(ctx, amixer, "sget", "Master").Output()
	if err != nil {
		return AudioStatus{}, false
	}
	text := string(out)
	vol := 50
	if m := percentRegex.FindStringSubmatch(text); len(m) == 2 {
		if v, err := strconv.Atoi(m[1]); err == nil {
			vol = v
		}
	}
	muted := strings.Contains(text, "[off]")
	return AudioStatus{
		Available: true,
		Volume:    vol,
		Muted:     muted,
		SinkName:  "ALSA Master",
		Backend:   "amixer",
	}, true
}
