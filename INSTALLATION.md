# HomeTV Installation & Auto-Start Guide (Debian / Ubuntu)

## 1. Required Linux Packages

On Debian-based systems (Debian 12+, Ubuntu 22.04+/24.04+):

```bash
sudo apt-get update
sudo apt-get install -y \
  kodi \
  chromium \
  bluez \
  network-manager \
  pulseaudio-utils \
  openbox \
  x11-xserver-utils \
  libgtk-3-0 \
  libwebkit2gtk-4.1-0
```

> On older Debian/Ubuntu releases where `libwebkit2gtk-4.1-0` is unavailable, install `libwebkit2gtk-4.0-37`.

## 2. Build HomeTV on Linux

See [DEVELOPMENT.md](DEVELOPMENT.md) for Go and Wails v3 CLI setup, then run:

```bash
wails3 generate bindings -b
go build -tags production -o build/bin/hometv .
```

This produces `build/bin/hometv`.

## 3. Install & Configure Automatic Startup

Run the provided installer script:

```bash
sudo ./scripts/install.sh
```

What `install.sh` does:
1. Installs Kodi, Chromium, BlueZ, NetworkManager, PulseAudio utilities, Openbox, and WebKitGTK runtime libraries.
2. Enables `bluetooth.service`.
3. Installs the `hometv` binary to `/usr/local/bin/hometv` and the crash-recovery wrapper to `/usr/local/bin/hometv-launch`.
4. Registers a dedicated X11 session at `/usr/share/xsessions/hometv.desktop`.
5. Detects your display manager (`lightdm` or `gdm3`) and **asks** before configuring automatic login into the `hometv` session.

> `install.sh` never modifies your bootloader, partition table, or existing desktop environment.

## 4. Recovery: Returning to Your Normal Linux Desktop

You can always recover your normal desktop in two ways:
- **From inside HomeTV**: Open **Settings → System → Exit to Linux Desktop** (or click the Power icon in the top-right bar → **Exit to Desktop**). HomeTV exits with code `0`, stopping the launcher loop cleanly.
- **At the Login Screen**: Log out or switch TTY (`Ctrl+Alt+F2`), or select your standard desktop session (e.g., GNOME, XFCE) on the display manager login screen.

## 5. Uninstall

```bash
sudo ./scripts/uninstall.sh
```

This removes `/usr/local/bin/hometv`, `/usr/local/bin/hometv-launch`, `/usr/share/xsessions/hometv.desktop`, and any LightDM/GDM3 autologin drop-in created by `install.sh`.
