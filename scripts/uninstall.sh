#!/usr/bin/env bash
# HomeTV Uninstall Script
# Cleanly removes HomeTV binaries, XSession, and LightDM autologin drop-in.

set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run with sudo: sudo $0"
  exit 1
fi

echo "==> Removing HomeTV binaries and XSession..."
rm -f /usr/local/bin/hometv
rm -f /usr/local/bin/hometv.prev
rm -f /usr/local/bin/hometv-launch
rm -f /usr/local/bin/hometv-ctl
rm -f /usr/share/xsessions/hometv.desktop
rm -rf /var/lib/hometv

if [ -f /etc/lightdm/lightdm.conf.d/50-hometv.conf ]; then
  echo "==> Removing LightDM HomeTV autologin configuration..."
  rm -f /etc/lightdm/lightdm.conf.d/50-hometv.conf
fi

if [ -f /etc/gdm3/custom.conf.hometv.bak ]; then
  echo "==> Restoring GDM3 backup configuration..."
  mv /etc/gdm3/custom.conf.hometv.bak /etc/gdm3/custom.conf
fi

echo "HomeTV uninstalled. Your normal Linux desktop session remains intact."
