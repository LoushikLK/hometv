#!/usr/bin/env bash
# HomeTV Debian/Ubuntu Installation Script
# Safe deployment: installs packages, registers an optional HomeTV XSession,
# and optionally configures Display Manager autologin without touching bootloaders or partitions.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
BINARY_SRC="${1:-$PROJECT_ROOT/build/bin/hometv}"
TARGET_USER="${SUDO_USER:-$USER}"

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run with sudo: sudo $0 [path-to-hometv-binary]"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo "Error: This installer targets Debian-based distributions with apt-get."
  exit 1
fi

if [ ! -f "$BINARY_SRC" ]; then
  echo "Error: HomeTV binary not found at: $BINARY_SRC"
  echo "Build it first on Linux with: wails build"
  exit 1
fi

echo "==> Installing system dependencies (Kodi, Chromium, BlueZ, Audio, Openbox)..."
apt-get update
apt-get install -y \
  kodi \
  chromium \
  bluez \
  network-manager \
  pulseaudio-utils \
  openbox \
  x11-xserver-utils

# Install WebKitGTK runtime required by Wails on Debian/Ubuntu
if apt-cache show libwebkit2gtk-4.1-0 >/dev/null 2>&1; then
  apt-get install -y libwebkit2gtk-4.1-0 libgtk-3-0
elif apt-cache show libwebkit2gtk-4.0-37 >/dev/null 2>&1; then
  apt-get install -y libwebkit2gtk-4.0-37 libgtk-3-0
fi

echo "==> Enabling Bluetooth service..."
systemctl enable --now bluetooth.service || true

echo "==> Installing HomeTV binary and launcher..."
install -m 0755 "$BINARY_SRC" /usr/local/bin/hometv
install -m 0755 "$SCRIPT_DIR/launch.sh" /usr/local/bin/hometv-launch

echo "==> Creating HomeTV XSession (/usr/share/xsessions/hometv.desktop)..."
mkdir -p /usr/share/xsessions
cat << 'EOF' > /usr/share/xsessions/hometv.desktop
[Desktop Entry]
Name=HomeTV
Comment=HomeTV Smart TV Launcher Session
Exec=/usr/local/bin/hometv-launch
Type=Application
DesktopNames=HomeTV
EOF

# Detect Display Manager without assuming one
DETECTED_DM=""
if [ -f /etc/X11/default-display-manager ]; then
  DETECTED_DM="$(basename "$(cat /etc/X11/default-display-manager)")"
fi

echo ""
echo "Detected Display Manager: ${DETECTED_DM:-unknown}"
read -r -p "Configure automatic login into HomeTV for user '$TARGET_USER'? [y/N] " REPLY
if [[ "$REPLY" =~ ^[Yy]$ ]]; then
  case "$DETECTED_DM" in
    lightdm)
      mkdir -p /etc/lightdm/lightdm.conf.d
      cat << EOF > /etc/lightdm/lightdm.conf.d/50-hometv.conf
[Seat:*]
autologin-user=$TARGET_USER
autologin-user-timeout=0
user-session=hometv
EOF
      echo "Configured LightDM autologin for $TARGET_USER (session: hometv)."
      ;;
    gdm3)
      if [ -f /etc/gdm3/custom.conf ]; then
        cp /etc/gdm3/custom.conf /etc/gdm3/custom.conf.hometv.bak
        sed -i "s/^#\?AutomaticLoginEnable.*/AutomaticLoginEnable = true/" /etc/gdm3/custom.conf
        sed -i "s/^#\?AutomaticLogin .*/AutomaticLogin = $TARGET_USER/" /etc/gdm3/custom.conf
        echo "Updated /etc/gdm3/custom.conf (backup saved to custom.conf.hometv.bak)."
        echo "Select 'HomeTV' at the login screen once so GDM remembers the session."
      fi
      ;;
    *)
      echo "Display manager '$DETECTED_DM' not auto-configured. See INSTALLATION.md for manual autologin steps."
      ;;
  esac
fi

echo ""
echo "HomeTV installation complete!"
echo "Recovery: Select your normal desktop session at the login screen, or choose 'Exit to Desktop' inside HomeTV."
