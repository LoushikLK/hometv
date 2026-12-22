package backend

import (
	"bufio"
	"os"
	"strings"
)

// InputDeviceInfo describes a Linux HID/input device from /proc/bus/input/devices.
type InputDeviceInfo struct {
	Name           string `json:"name"`
	Path           string `json:"path"`
	IsRemoteLikely bool   `json:"isRemoteLikely"`
}

// RemoteStatus reports detected Linux input devices for remote troubleshooting.
type RemoteStatus struct {
	Available bool              `json:"available"`
	Devices   []InputDeviceInfo `json:"devices"`
	Note      string            `json:"note,omitempty"`
}

// GetRemoteStatus inspects /proc/bus/input/devices on Linux.
func GetRemoteStatus() RemoteStatus {
	f, err := os.Open("/proc/bus/input/devices")
	if err != nil {
		return RemoteStatus{
			Available: false,
			Devices:   []InputDeviceInfo{},
			Note:      "Linux /proc/bus/input/devices is unavailable on this platform.",
		}
	}
	defer f.Close()

	var devices []InputDeviceInfo
	var current InputDeviceInfo
	var hasName bool

	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			if hasName && current.Path != "" {
				devices = append(devices, current)
			}
			current = InputDeviceInfo{}
			hasName = false
			continue
		}

		if strings.HasPrefix(line, "N: Name=") {
			name := strings.Trim(strings.TrimPrefix(line, "N: Name="), `"`)
			current.Name = name
			hasName = true
			lower := strings.ToLower(name)
			if strings.Contains(lower, "remote") || strings.Contains(lower, "samsung") || strings.Contains(lower, "consumer control") || strings.Contains(lower, "hid") {
				current.IsRemoteLikely = true
			}
		} else if strings.HasPrefix(line, "H: Handlers=") {
			handlers := strings.Fields(strings.TrimPrefix(line, "H: Handlers="))
			for _, h := range handlers {
				if strings.HasPrefix(h, "event") {
					current.Path = "/dev/input/" + h
					break
				}
			}
		}
	}
	if hasName && current.Path != "" {
		devices = append(devices, current)
	}

	return RemoteStatus{
		Available: true,
		Devices:   devices,
	}
}
