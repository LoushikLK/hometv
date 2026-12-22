# HomeTV Development Guide

## Prerequisites

- **Go**: 1.24+
- **Wails CLI**: v3 (`go install github.com/wailsapp/wails/v3/cmd/wails3@latest`)
- **On Linux**: `libgtk-3-dev`, `libwebkit2gtk-4.1-dev` (or `4.0-dev`), `pkg-config`, `build-essential`

## Project Structure

- `main.go` — Wails v3 `application.New` setup, `WebviewWindowOptions` (`WindowStateFullscreen`, frameless, `WebviewGpuPolicyOnDemand`), and embedded `frontend/` assets.
- `app.go` — Wails v3 service (`App`) exposing safe Go methods and emitting `hometv:app-exited` events.
- `backend/` — Modular Go services:
  - `apps.go`: Allowlisted app registry, Kodi/Chromium launching, process monitoring.
  - `config.go`: Persistent JSON config in XDG config dir (`~/.config/hometv/config.json`).
  - `system.go`: Hostname, `/proc/meminfo`, `/proc/uptime`, `nmcli`/`net.Interfaces`, confirmation-gated power actions.
  - `bluetooth.go`: `bluetoothctl` adapter and device inspection.
  - `audio.go`: `pactl` / `wpctl` / `amixer` volume & mute control.
  - `remote.go`: `/proc/bus/input/devices` HID device enumeration.
- `frontend/` — Lightweight vanilla HTML/CSS/ES-Module UI (no bundler or framework overhead).
- `scripts/` — Debian installation, crash-recovery launcher, and uninstall scripts.

## Generating Bindings & Development Mode

Regenerate bundled JS bindings (when Go service methods change) and run dev mode:

```bash
wails3 generate bindings -b
wails3 dev
```

## Production Build

```bash
wails3 generate bindings -b
go build -tags production -o build/bin/hometv .
```

## Running Tests & Checks

```bash
gofmt -l .
go test -v ./...
```
