# HomeTV Test Plan

## 1. Automated Backend & Build Checks

- [x] `gofmt -l .` — Verify Go formatting across all files.
- [x] `go test -v ./...` — Verify:
  - `TestValidateURL`: rejects `javascript:`, `file://`, empty, and malformed URLs; allows `http`/`https`.
  - `TestAppAllowlistAndMissingBinaries`: rejects arbitrary commands (`LaunchApp("rm -rf /")`); returns clear error when Kodi or Chromium is missing.
  - `TestConfigSaveLoadAndValidate`: verifies defaults, `SafeAreaPercent` clamping (`0..12`), keymap sanitization, and persistence.
  - `TestPowerOperationsRequireConfirmation`: ensures `ShutdownSystem(false)` and `RebootSystem(false)` fail without explicit confirmation.
  - `TestGetSystemStatus`: verifies non-empty hostname and OS reporting.
- [x] `wails3 generate bindings -b` & `go build -tags production` — Verify Wails v3 bindings generation and production build succeed.

## 2. Manual & Target-Hardware Verification Checklist (Linux / HP 240 G5)

| Area | Test Case | Expected Result |
| :--- | :--- | :--- |
| **Startup** | Launch `hometv` | Opens fullscreen, frameless, Liquid Glass home screen appears without desktop clutter. |
| **Resolution 1080p** | Display at `1920 × 1080` | Hero, App Launcher, Continue Watching, and Nav bar fit inside TV safe areas with no horizontal overflow. |
| **Resolution 768p** | Display at `1366 × 768` | All text remains legible, nav bar tabs do not clip, rows scroll horizontally cleanly. |
| **Remote Navigation** | `ArrowUp/Down/Left/Right`, `Enter`, `Escape`/`Backspace`, `Home` | Focus ring is always visible; group memory works; `Home` returns to Home view; browser scrolling is prevented. |
| **Dialogs** | Open Wi-Fi / BT / Audio / Power dialogs | Focus traps inside dialog; `Escape` closes dialog and restores focus to the exact triggering button. |
| **Kodi Integration** | Launch Kodi when installed / when missing | Missing Kodi shows clear error dialog; installed Kodi launches `--standalone` and restores HomeTV on exit. |
| **Chromium OTT** | Launch YouTube, Netflix, Prime Video | Opens isolated `--user-data-dir` profile in `--kiosk` mode; restores HomeTV on exit. |
| **Settings Persistence** | Toggle Low-Effects Mode & Placeholder Rows | Persists across restarts in `~/.config/hometv/config.json`; Low-Effects Mode disables `backdrop-filter`. |
| **Power Safety** | Trigger Shutdown / Reboot | Always requires explicit confirmation dialog before executing `systemctl`. |
| **Recovery** | Select "Exit to Desktop" | Exits with code `0`; `launch.sh` stops without restarting HomeTV. |
