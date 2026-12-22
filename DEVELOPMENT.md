# HomeTV Development Guide

## Prerequisites

- **Go**: 1.26.0 (see `go.mod`)
- **Node.js & pnpm**: Node 22 + pnpm 10 (for `frontend/` Vite build)
- **Wails CLI** (only needed when regenerating `frontend/bindings/`): v3 (`go install github.com/wailsapp/wails/v3/cmd/wails3@latest`)
- **On Linux**: `libgtk-3-dev`, `libwebkit2gtk-4.1-dev`, `pkg-config`, `build-essential`

> HomeTV standardizes on **GTK3 + WebKit2GTK 4.1** (`-tags "production gtk3"`) rather than Wails v3's default GTK4 target, for broad compatibility across Debian 12/13 and Ubuntu 22.04–26.04.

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

Build the frontend first (embedded via `//go:embed all:frontend/dist` in `main.go`), then compile the Go binary with CGO and GTK3 enabled:

```bash
cd frontend
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run build
cd ..

CGO_ENABLED=1 go build -tags "production gtk3" -trimpath -ldflags="-s -w" -o build/bin/hometv .
```

## CI/CD & GitHub Releases

`.github/workflows/build.yml` runs on pushes to `main`, `v*` tags, pull requests to `main`, and manual `workflow_dispatch`:

1. **`frontend` (`ubuntu-24.04`)**: Installs dependencies with `pnpm`, runs `typecheck` and `build`, and uploads `frontend/dist`.
2. **`build` (native matrix)**:
   - `linux/amd64` on `ubuntu-22.04` (glibc 2.35 for Debian 12/13 & Ubuntu 22.04–26.04 compatibility)
   - `linux/arm64` on `ubuntu-24.04-arm`
   - Runs `gofmt -l .`, `go test -v ./...`, builds with `CGO_ENABLED=1 go build -tags "production gtk3" -trimpath -ldflags="-s -w"`, and verifies the binary architecture with `file`.
3. **`release` (`ubuntu-24.04`)**: Generates and verifies `SHA256SUMS`, then publishes raw standalone assets (`hometv-linux-amd64`, `hometv-linux-arm64`, `SHA256SUMS`):
   - Pushes to `main` force-update the rolling `latest` tag and GitHub Release.
   - Pushes to `v*` tags publish a versioned GitHub Release with auto-generated release notes.

## Running Tests & Checks

```bash
gofmt -l .
go test -v -tags "gtk3" ./...
```
