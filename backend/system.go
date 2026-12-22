package backend

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// NetworkStatus describes real network connectivity.
type NetworkStatus struct {
	Connected bool   `json:"connected"`
	Type      string `json:"type"`
	SSID      string `json:"ssid"`
	Interface string `json:"interface"`
	IP        string `json:"ip"`
}

// SystemStatus holds live host metrics and network state.
type SystemStatus struct {
	Hostname      string        `json:"hostname"`
	OS            string        `json:"os"`
	Uptime        string        `json:"uptime"`
	MemoryTotalMB int           `json:"memoryTotalMB"`
	MemoryUsedMB  int           `json:"memoryUsedMB"`
	Network       NetworkStatus `json:"network"`
}

// GetSystemStatus collects real system information without external network calls.
func GetSystemStatus() SystemStatus {
	hostname, _ := os.Hostname()
	if hostname == "" {
		hostname = "localhost"
	}

	totalMB, usedMB := readLinuxMemoryMB()
	uptime := readLinuxUptime()
	netStatus := readNetworkStatus()

	return SystemStatus{
		Hostname:      hostname,
		OS:            runtime.GOOS + "/" + runtime.GOARCH,
		Uptime:        uptime,
		MemoryTotalMB: totalMB,
		MemoryUsedMB:  usedMB,
		Network:       netStatus,
	}
}

func readLinuxMemoryMB() (totalMB int, usedMB int) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	defer f.Close()

	var totalKB, availKB int
	scanner := bufio.NewScanner(f)
	for scanner.Scan() {
		line := scanner.Text()
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		val, err := strconv.Atoi(fields[1])
		if err != nil {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			totalKB = val
		case "MemAvailable:":
			availKB = val
		}
	}
	if totalKB > 0 {
		totalMB = totalKB / 1024
		usedMB = (totalKB - availKB) / 1024
	}
	return totalMB, usedMB
}

func readLinuxUptime() string {
	data, err := os.ReadFile("/proc/uptime")
	if err != nil {
		return "Active"
	}
	fields := strings.Fields(string(data))
	if len(fields) == 0 {
		return "Active"
	}
	secsFloat, err := strconv.ParseFloat(fields[0], 64)
	if err != nil {
		return "Active"
	}
	d := time.Duration(secsFloat) * time.Second
	hours := int(d.Hours())
	mins := int(d.Minutes()) % 60
	if hours > 0 {
		return fmt.Sprintf("%dh %dm", hours, mins)
	}
	return fmt.Sprintf("%dm", mins)
}

func readNetworkStatus() NetworkStatus {
	status := NetworkStatus{}

	// Prefer nmcli on Debian/Ubuntu Linux for Wi-Fi SSID & connection type
	if nmcliPath, err := exec.LookPath("nmcli"); err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 1500*time.Millisecond)
		defer cancel()
		out, err := exec.CommandContext(ctx, nmcliPath, "-t", "-f", "ACTIVE,TYPE,DEVICE,NAME", "connection", "show", "--active").Output()
		if err == nil {
			lines := strings.Split(strings.TrimSpace(string(out)), "\n")
			for _, line := range lines {
				parts := strings.Split(line, ":")
				if len(parts) >= 4 && parts[0] == "yes" {
					typ := parts[1]
					if typ == "loopback" {
						continue
					}
					status.Connected = true
					status.Type = typ
					status.Interface = parts[2]
					status.SSID = parts[3]
					break
				}
			}
		}
	}

	// Fallback / supplement with Go net.Interfaces for IP address
	ifaces, err := net.Interfaces()
	if err == nil {
		for _, iface := range ifaces {
			if iface.Flags&net.FlagUp == 0 || iface.Flags&net.FlagLoopback != 0 {
				continue
			}
			addrs, err := iface.Addrs()
			if err != nil {
				continue
			}
			for _, addr := range addrs {
				if ipNet, ok := addr.(*net.IPNet); ok && ipNet.IP.To4() != nil {
					status.Connected = true
					if status.Interface == "" {
						status.Interface = iface.Name
					}
					if status.Type == "" {
						if strings.HasPrefix(iface.Name, "wl") {
							status.Type = "wifi"
						} else {
							status.Type = "ethernet"
						}
					}
					status.IP = ipNet.IP.String()
					return status
				}
			}
		}
	}
	return status
}

// ShutdownSystem powers off the Linux host only when explicitly confirmed.
func ShutdownSystem(confirmed bool) error {
	if !confirmed {
		return errors.New("shutdown requires explicit user confirmation")
	}
	if runtime.GOOS != "linux" {
		return errors.New("system power off is only supported on Linux")
	}
	systemctl, err := exec.LookPath("systemctl")
	if err != nil {
		return errors.New("systemctl not found; cannot power off")
	}
	return exec.Command(systemctl, "poweroff").Start()
}

// RebootSystem reboots the Linux host only when explicitly confirmed.
func RebootSystem(confirmed bool) error {
	if !confirmed {
		return errors.New("reboot requires explicit user confirmation")
	}
	if runtime.GOOS != "linux" {
		return errors.New("system reboot is only supported on Linux")
	}
	systemctl, err := exec.LookPath("systemctl")
	if err != nil {
		return errors.New("systemctl not found; cannot reboot")
	}
	return exec.Command(systemctl, "reboot").Start()
}
