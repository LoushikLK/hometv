package backend

import (
	"context"
	"os/exec"
	"strings"
	"time"
)

// BluetoothDevice represents a paired or connected BlueZ device.
type BluetoothDevice struct {
	Name      string `json:"name"`
	Address   string `json:"address"`
	Connected bool   `json:"connected"`
}

// BluetoothStatus represents the BlueZ adapter and device state.
type BluetoothStatus struct {
	Available bool              `json:"available"`
	Powered   bool              `json:"powered"`
	Adapter   string            `json:"adapter"`
	Devices   []BluetoothDevice `json:"devices"`
	Note      string            `json:"note,omitempty"`
}

// GetBluetoothStatus queries BlueZ via bluetoothctl without blocking or faking state.
func GetBluetoothStatus() BluetoothStatus {
	btPath, err := exec.LookPath("bluetoothctl")
	if err != nil {
		return BluetoothStatus{
			Available: false,
			Powered:   false,
			Adapter:   "BlueZ",
			Devices:   []BluetoothDevice{},
			Note:      "bluetoothctl not found. Install bluez on Linux to manage Bluetooth remotes.",
		}
	}

	status := BluetoothStatus{
		Available: true,
		Adapter:   "BlueZ",
		Devices:   []BluetoothDevice{},
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	showOut, err := exec.CommandContext(ctx, btPath, "show").Output()
	if err != nil {
		status.Available = false
		status.Note = "BlueZ service is not responding (ensure bluetooth.service is running)."
		return status
	}

	for _, line := range strings.Split(string(showOut), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "Powered:") {
			status.Powered = strings.Contains(trimmed, "yes")
		} else if strings.HasPrefix(trimmed, "Name:") {
			status.Adapter = strings.TrimSpace(strings.TrimPrefix(trimmed, "Name:"))
		}
	}

	devOut, err := exec.CommandContext(ctx, btPath, "devices").Output()
	if err != nil {
		return status
	}

	for _, line := range strings.Split(strings.TrimSpace(string(devOut)), "\n") {
		// Format: Device XX:XX:XX:XX:XX:XX Device Name
		if !strings.HasPrefix(line, "Device ") {
			continue
		}
		rest := strings.TrimPrefix(line, "Device ")
		parts := strings.SplitN(rest, " ", 2)
		if len(parts) < 1 {
			continue
		}
		addr := parts[0]
		name := addr
		if len(parts) == 2 && strings.TrimSpace(parts[1]) != "" {
			name = strings.TrimSpace(parts[1])
		}

		connected := isBluetoothDeviceConnected(ctx, btPath, addr)
		status.Devices = append(status.Devices, BluetoothDevice{
			Name:      name,
			Address:   addr,
			Connected: connected,
		})
	}

	return status
}

func isBluetoothDeviceConnected(ctx context.Context, btPath, addr string) bool {
	out, err := exec.CommandContext(ctx, btPath, "info", addr).Output()
	if err != nil {
		return false
	}
	for _, line := range strings.Split(string(out), "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "Connected:") {
			return strings.Contains(trimmed, "yes")
		}
	}
	return false
}
