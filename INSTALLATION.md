# HomeTV Installation & Auto-Start Guide (Debian / Ubuntu)

HomeTV is distributed via **GitHub Releases** as raw standalone Linux binaries (`hometv-linux-amd64` and `hometv-linux-arm64`) with SHA256 checksums. No Go, Node.js, `gcc`, or `-dev` toolchain is required on your TV machine.

## 1. Quick Install (3 Commands)

Replace `<OWNER>/<REPO>` with your public GitHub repository (or set `HOMETV_REPO=<OWNER>/<REPO>`).

```bash
# 1. Install runtime dependencies, HomeTV binary, launcher, and XSession
curl -fsSL https://raw.githubusercontent.com/<OWNER>/<REPO>/main/scripts/hometv.sh -o /tmp/hometv.sh && sudo bash /tmp/hometv.sh install

# 2. Upgrade to the latest release later
sudo hometv-ctl upgrade

# 3. Run HomeTV fullscreen now (normal user, no sudo)
hometv-ctl run
```

Useful lifecycle commands:

```bash
# Check architecture, installed SHA256, running PID, and autologin config
hometv-ctl status

# Roll back to the previous binary (/usr/local/bin/hometv.prev)
sudo hometv-ctl rollback

# Force re-download of the current release tag
sudo hometv-ctl upgrade --force

# Non-interactive install options
sudo bash /tmp/hometv.sh install --autologin
sudo bash /tmp/hometv.sh install --no-autologin
```

What `scripts/hometv.sh install` does:
1. Installs lightweight runtime dependencies (`curl`, `ca-certificates`, `kodi`, `chromium` / `chromium-browser`, `bluez`, `network-manager`, `pulseaudio-utils`, `openbox`, `x11-xserver-utils`, `libgtk-3-0t64` or `libgtk-3-0`, and `libwebkit2gtk-4.1-0` or `libwebkit2gtk-4.0-37`).
2. Enables `bluetooth.service`.
3. Downloads `hometv-linux-<arch>` and `SHA256SUMS` from GitHub Releases, verifies the checksum, and atomically installs the binary to `/usr/local/bin/hometv`.
4. Installs `/usr/local/bin/hometv-launch` (crash-recovery wrapper) and `/usr/local/bin/hometv-ctl` (lifecycle manager).
5. Registers a dedicated X11 session at `/usr/share/xsessions/hometv.desktop`.
6. Detects your display manager (`lightdm` or `gdm3`) and **asks** before configuring automatic login into the `hometv` session.

> `hometv.sh` never modifies your bootloader, partition table, or existing desktop environment.

## 2. Target Hardware & Appliance Mode

- **Primary target:** Older Intel Pentium (`linux/amd64`) with **4 GB RAM**, running HomeTV as a primary fullscreen TV appliance inside a minimal **X11 + Openbox** kiosk session (no heavy desktop environment required).
- **Secondary target:** `linux/arm64` (for ARM64 VM / Raspberry Pi testing).
- **Low-Effects Mode:** On 4 GB RAM hardware, enable **Low-Effects Mode** inside HomeTV Settings to reduce blur/compositing overhead for smoother remote navigation.

## 3. Runtime Packages (Debian 12/13 & Ubuntu 22.04–26.04)

Ubuntu 24.04+ and 26.04 renamed `libgtk-3-0` to `libgtk-3-0t64`. Both `scripts/hometv.sh` and `scripts/install.sh` detect the right package automatically via `apt-cache show`.

If installing manually:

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
  libwebkit2gtk-4.1-0 \
  libgtk-3-0t64   # Use libgtk-3-0 on Debian 12 / Ubuntu 22.04
```

> On older releases where `libwebkit2gtk-4.1-0` is unavailable, install `libwebkit2gtk-4.0-37`.

## 4. Installing from a Local Binary (Optional)

If you built `build/bin/hometv` locally (see [DEVELOPMENT.md](DEVELOPMENT.md)):

```bash
sudo ./scripts/install.sh [--autologin|--no-autologin] [path-to-hometv-binary]
```

## 5. Recovery: Returning to Your Normal Linux Desktop

You can always recover your normal desktop in two ways:
- **From inside HomeTV**: Open **Settings → System → Exit to Linux Desktop** (or click the Power icon in the top-right bar → **Exit to Desktop**). HomeTV exits with code `0`, stopping the launcher loop cleanly.
- **At the Login Screen / TTY**: Log out or switch TTY (`Ctrl+Alt+F2`), or select your standard desktop session (e.g., GNOME, XFCE) on the display manager login screen.

## 6. Uninstall

```bash
sudo hometv-ctl uninstall
# or, from a local repo checkout:
sudo ./scripts/uninstall.sh
```

This removes `/usr/local/bin/hometv`, `/usr/local/bin/hometv.prev`, `/usr/local/bin/hometv-launch`, `/usr/local/bin/hometv-ctl`, `/var/lib/hometv`, `/usr/share/xsessions/hometv.desktop`, and any LightDM/GDM3 autologin drop-in created by the installer.
