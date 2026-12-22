# HomeTV

**Your entertainment. Your home.**

HomeTV is a full-screen, remote-controlled Smart TV launcher for Linux built with **Go**, **Wails v3**, and a lightweight **Liquid Glass** frontend (`HTML + CSS + ES Modules`). It is designed for modest hardware (such as the HP 240 G5 with 4 GB RAM, mechanical HDD, and integrated graphics) and pairs with a Samsung Bluetooth Smart Remote, **Kodi** for local media, and **Chromium** for OTT streaming.

## Features

- **Liquid Glass Interface**: Selective `backdrop-filter` blur on floating chrome, subtle gradients, fine borders, soft blue focus glow (`#78AFFF`), and a **Low-Effects Mode** for 4 GB RAM hardware.
- **100% Remote-Controlled**: Centralized spatial D-pad navigation, logical focus groups, dialog focus trapping, focus restoration after external apps exit, and a built-in Remote Key Tester.
- **Safe Go Backend**: Allowlisted application registry, validated URLs, explicit binary execution (no arbitrary shell execution), and confirmation-gated power operations.
- **Kodi & Chromium OTT Integration**: Launch Kodi in `--standalone` mode for local movies/shows, and launch YouTube, Netflix, Prime Video, or Browser in isolated full-screen Chromium kiosk profiles.
- **Linux System Integration**: Live status for Network (`nmcli` / `net.Interfaces`), Bluetooth (`bluetoothctl` / BlueZ), Audio (`pactl` / `wpctl` / `amixer`), and HID input devices (`/proc/bus/input/devices`).

## Quick Install (Linux TV Box)

Replace `<OWNER>/<REPO>` with your public GitHub repository:

```bash
# Install
curl -fsSL https://raw.githubusercontent.com/<OWNER>/<REPO>/main/scripts/hometv.sh -o /tmp/hometv.sh && sudo bash /tmp/hometv.sh install

# Upgrade
sudo hometv-ctl upgrade

# Run
hometv-ctl run
```

See [INSTALLATION.md](INSTALLATION.md) for rollback, status, autologin, recovery, and uninstall details.

## Documentation

- [INSTALLATION.md](INSTALLATION.md) — Linux packages, building, auto-start, recovery, and uninstall.
- [REMOTE_SETUP.md](REMOTE_SETUP.md) — BlueZ pairing, key testing, and keymap configuration.
- [DEVELOPMENT.md](DEVELOPMENT.md) — Wails dev workflow, architecture, and build instructions.
- [TROUBLESHOOTING.md](TROUBLESHOOTING.md) — Common issues with Kodi, Chromium DRM, Bluetooth, and audio.
- [docs/TEST_PLAN.md](docs/TEST_PLAN.md) — Verification checklist for 1920×1080 and 1366×768.
