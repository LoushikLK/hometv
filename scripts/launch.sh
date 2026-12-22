#!/usr/bin/env bash
# HomeTV Fullscreen Launcher Wrapper
# Runs HomeTV in a lightweight crash-recovery loop.
# Exit code 0 (e.g. "Exit to Desktop") stops the loop cleanly.
# Non-zero exit codes (crashes or SIGTERM=143 from hometv-ctl upgrade/rollback) restart HomeTV after a short delay.

set -u

HOMETV_BIN="${HOMETV_BIN:-/usr/local/bin/hometv}"
LOG_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/hometv"
LOG_FILE="$LOG_DIR/hometv.log"

mkdir -p "$LOG_DIR"

if [ ! -x "$HOMETV_BIN" ]; then
  echo "Error: HomeTV binary not found at $HOMETV_BIN" >&2
  exit 1
fi

# Prevent screen blanking / DPMS sleep during TV playback when running under X11
if command -v xset >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
  xset s off || true
  xset -dpms || true
  xset s noblank || true
fi

# Start a minimal window manager if none is running (keeps fullscreen & Kodi/Chromium focus clean)
if command -v openbox >/dev/null 2>&1 && [ -n "${DISPLAY:-}" ]; then
  if ! pgrep -x openbox >/dev/null 2>&1; then
    openbox --sm-disable &
    sleep 0.5
  fi
fi

echo "[$(date -Is)] Starting HomeTV launcher loop" >> "$LOG_FILE"

while true; do
  "$HOMETV_BIN" >> "$LOG_FILE" 2>&1
  EXIT_CODE=$?

  if [ "$EXIT_CODE" -eq 0 ]; then
    echo "[$(date -Is)] HomeTV exited cleanly (code 0). Stopping launcher." >> "$LOG_FILE"
    exit 0
  fi

  echo "[$(date -Is)] HomeTV exited unexpectedly (code $EXIT_CODE). Restarting in 2s..." >> "$LOG_FILE"
  sleep 2
done
