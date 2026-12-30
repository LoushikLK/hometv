#!/usr/bin/env bash
# HomeTV Lifecycle Manager (installed as /usr/local/bin/hometv-ctl)
# Installs, upgrades, rolls back, runs, inspects, and uninstalls HomeTV using
# raw standalone binaries from GitHub Releases (no archives, no build toolchain).
#
# Quick start on the TV machine:
#   Install: curl -fsSL https://raw.githubusercontent.com/LoushikLK/hometv/main/scripts/hometv.sh -o /tmp/hometv.sh && sudo bash /tmp/hometv.sh install
#   Upgrade: sudo hometv-ctl upgrade
#   Run:     hometv-ctl run

set -euo pipefail

# ---------------------------------------------------------------------------
# Configurable Defaults (override via environment variables or CLI flags)
# Default GitHub repository (override via HOMETV_REPO env var or --repo flag).
# ---------------------------------------------------------------------------
HOMETV_REPO="${HOMETV_REPO:-LoushikLK/hometv}"
HOMETV_RELEASE_TAG="${HOMETV_RELEASE_TAG:-latest}"
HOMETV_REF="${HOMETV_REF:-main}"
HOMETV_REF_EXPLICIT=0
if [ -n "${HOMETV_REF:-}" ] && [ "${HOMETV_REF}" != "main" ]; then
  HOMETV_REF_EXPLICIT=1
fi

INSTALL_BIN="/usr/local/bin/hometv"
PREV_BIN="/usr/local/bin/hometv.prev"
LAUNCHER_BIN="/usr/local/bin/hometv-launch"
CTL_BIN="/usr/local/bin/hometv-ctl"
STATE_DIR="/var/lib/hometv"
STATE_FILE="${STATE_DIR}/installed.sha256"
XSESSION_FILE="/usr/share/xsessions/hometv.desktop"
LIGHTDM_CONF="/etc/lightdm/lightdm.conf.d/50-hometv.conf"
GDM3_CONF="/etc/gdm3/custom.conf"
GDM3_BAK="/etc/gdm3/custom.conf.hometv.bak"

# Temporary working directory (always cleaned up on exit)
TMP_DIR=""

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}
trap cleanup EXIT

ensure_tmp_dir() {
  if [ -z "$TMP_DIR" ]; then
    TMP_DIR="$(mktemp -d -t hometv-XXXXXX)"
  fi
}

# ---------------------------------------------------------------------------
# Logging & Helpers
# ---------------------------------------------------------------------------
log()  { printf '==> %s\n' "$*"; }
warn() { printf 'Warning: %s\n' "$*" >&2; }
die()  { printf 'Error: %s\n' "$*" >&2; exit 1; }

require_root() {
  if [ "$(id -u)" -ne 0 ]; then
    die "This command must be run as root. Try: sudo $0 $*"
  fi
}

require_apt() {
  if ! command -v apt-get >/dev/null 2>&1; then
    die "This script targets Debian/Ubuntu systems with apt-get."
  fi
}

require_repo() {
  if [ -z "$HOMETV_REPO" ] || [ "$HOMETV_REPO" = "<OWNER>/<REPO>" ] || [[ "$HOMETV_REPO" != */* ]]; then
    die "HOMETV_REPO is not configured (currently '$HOMETV_REPO').
Set your public GitHub repository by editing HOMETV_REPO in scripts/hometv.sh,
passing --repo OWNER/REPO, or exporting HOMETV_REPO=OWNER/REPO."
  fi
}

detect_arch() {
  local machine
  machine="$(uname -m)"
  case "$machine" in
    x86_64|amd64)   printf 'amd64' ;;
    aarch64|arm64)  printf 'arm64' ;;
    *) die "Unsupported CPU architecture: $machine (supported: x86_64/amd64, aarch64/arm64)" ;;
  esac
}

effective_ref() {
  if [ "$HOMETV_REF_EXPLICIT" -eq 1 ]; then
    printf '%s' "$HOMETV_REF"
  elif [ "$HOMETV_RELEASE_TAG" = "latest" ]; then
    printf '%s' "latest"
  else
    printf '%s' "$HOMETV_REF"
  fi
}

ensure_fetch_tools() {
  local missing=()
  command -v curl >/dev/null 2>&1 || missing+=(curl)
  command -v sha256sum >/dev/null 2>&1 || missing+=(coreutils)

  if [ "${#missing[@]}" -gt 0 ]; then
    require_apt
    log "Installing missing helper tools: ${missing[*]}"
    apt-get update
    apt-get install -y "${missing[@]}" ca-certificates
  fi
}

compute_sha256() {
  local file="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$file" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$file" | awk '{print $1}'
  else
    die "Neither sha256sum nor shasum is available."
  fi
}

download_file() {
  local url="$1"
  local dest="$2"
  curl -fSL --retry 3 --retry-delay 2 --connect-timeout 15 -o "$dest" "$url"
}

fetch_sums() {
  local dest="$1"
  local sums_url="https://github.com/${HOMETV_REPO}/releases/download/${HOMETV_RELEASE_TAG}/SHA256SUMS"
  log "Downloading checksums from ${sums_url}"
  download_file "$sums_url" "$dest" || die "Failed to download SHA256SUMS from ${sums_url}"
}

expected_hash_for() {
  local sums_file="$1"
  local asset="$2"
  local hash
  hash="$(awk -v name="$asset" '{
    f = $2; sub(/^\*/, "", f);
    if (f == name) { print $1; exit }
  }' "$sums_file")"
  if [ -z "$hash" ]; then
    die "Checksum entry for '${asset}' not found in SHA256SUMS."
  fi
  printf '%s' "$hash"
}

download_and_verify() {
  local arch="$1"
  local asset="hometv-linux-${arch}"
  local out_path="$2"
  local sums_file="$3"
  local bin_url="https://github.com/${HOMETV_REPO}/releases/download/${HOMETV_RELEASE_TAG}/${asset}"
  local expected

  expected="$(expected_hash_for "$sums_file" "$asset")"

  log "Downloading ${asset} (${HOMETV_RELEASE_TAG}) from ${HOMETV_REPO}..."
  download_file "$bin_url" "$out_path" || die "Failed to download ${bin_url}"

  log "Verifying SHA256 checksum for ${asset}..."
  local check_file="${TMP_DIR}/${asset}.sha256"
  printf '%s  %s\n' "$expected" "$out_path" > "$check_file"
  sha256sum -c "$check_file" || die "Checksum verification failed for ${asset}!"

  if command -v file >/dev/null 2>&1; then
    if ! file "$out_path" | grep -q 'ELF'; then
      die "Downloaded file ${asset} does not appear to be an ELF binary."
    fi
  fi
}

atomic_install() {
  local src="$1"
  local dest="$2"
  local backup="${3:-}"
  local dir tmp_dest

  dir="$(dirname "$dest")"
  mkdir -p "$dir"
  tmp_dest="$(mktemp "${dir}/.hometv-tmp-XXXXXX")"

  install -m 0755 "$src" "$tmp_dest"
  if [ -n "$backup" ] && [ -f "$dest" ]; then
    cp -f "$dest" "$backup"
    chmod 0755 "$backup"
  fi
  mv -f "$tmp_dest" "$dest"
}

save_state_hash() {
  local hash="$1"
  mkdir -p "$STATE_DIR"
  printf '%s\n' "$hash" > "$STATE_FILE"
}

detect_dm() {
  if [ -f /etc/X11/default-display-manager ]; then
    basename "$(cat /etc/X11/default-display-manager)"
  fi
}

prompt_yes_no() {
  local prompt="$1"
  local reply=""
  if [ -t 0 ]; then
    read -r -p "$prompt" reply || true
  elif [ -r /dev/tty ]; then
    read -r -p "$prompt" reply < /dev/tty || true
  else
    return 1
  fi
  [[ "$reply" =~ ^[Yy]$ ]]
}

install_runtime_deps() {
  log "Installing lightweight runtime dependencies (no -dev, Go, or Node packages)..."
  apt-get update

  local pkgs=(
    curl
    ca-certificates
    kodi
    bluez
    network-manager
    pulseaudio-utils
    openbox
    x11-xserver-utils
  )

  apt_has_candidate() {
    local cand
    cand="$(apt-cache policy "$1" 2>/dev/null | awk '/Candidate:/ {print $2; exit}')"
    [ -n "$cand" ] && [ "$cand" != "(none)" ]
  }

  if apt_has_candidate chromium; then
    pkgs+=(chromium)
  elif apt_has_candidate chromium-browser; then
    pkgs+=(chromium-browser)
  else
    warn "Neither 'chromium' nor 'chromium-browser' has an installation candidate in apt. Install a Chromium browser manually (or via Snap/Flatpak) for OTT streaming."
  fi

  local gtk_pkg=""
  if apt_has_candidate libgtk-3-0t64; then
    gtk_pkg="libgtk-3-0t64"
  elif apt_has_candidate libgtk-3-0; then
    gtk_pkg="libgtk-3-0"
  else
    die "Neither 'libgtk-3-0t64' nor 'libgtk-3-0' was found in apt."
  fi
  pkgs+=("$gtk_pkg")

  local webkit_pkg=""
  if apt_has_candidate libwebkit2gtk-4.1-0; then
    webkit_pkg="libwebkit2gtk-4.1-0"
  elif apt_has_candidate libwebkit2gtk-4.0-37; then
    webkit_pkg="libwebkit2gtk-4.0-37"
  else
    die "Neither 'libwebkit2gtk-4.1-0' nor 'libwebkit2gtk-4.0-37' was found in apt."
  fi
  pkgs+=("$webkit_pkg")

  apt-get install -y "${pkgs[@]}"

  log "Enabling bluetooth.service..."
  systemctl enable --now bluetooth.service || true
}

install_helper_scripts() {
  local ref="$1"
  local raw_base="https://raw.githubusercontent.com/${HOMETV_REPO}/${ref}/scripts"
  local tmp_launch="${TMP_DIR}/launch.sh"
  local tmp_ctl="${TMP_DIR}/hometv.sh"

  log "Fetching launcher script (${ref})..."
  download_file "${raw_base}/launch.sh" "$tmp_launch" || die "Failed to download ${raw_base}/launch.sh"
  atomic_install "$tmp_launch" "$LAUNCHER_BIN"

  # Prefer refreshing hometv-ctl from raw.githubusercontent.com during upgrades;
  # during initial install, copy the running local script if available on disk.
  local self_path="${BASH_SOURCE[0]:-}"
  if [ "$2" = "local-first" ] && [ -n "$self_path" ] && [ -f "$self_path" ] && [ "$self_path" != "$CTL_BIN" ]; then
    log "Installing control script from ${self_path} to ${CTL_BIN}..."
    atomic_install "$self_path" "$CTL_BIN"
  else
    log "Fetching control script (${ref})..."
    download_file "${raw_base}/hometv.sh" "$tmp_ctl" || die "Failed to download ${raw_base}/hometv.sh"
    atomic_install "$tmp_ctl" "$CTL_BIN"
  fi
}

write_xsession() {
  log "Creating HomeTV XSession (${XSESSION_FILE})..."
  mkdir -p "$(dirname "$XSESSION_FILE")"
  cat << EOF > "$XSESSION_FILE"
[Desktop Entry]
Name=HomeTV
Comment=HomeTV Smart TV Launcher Session
Exec=${LAUNCHER_BIN}
Type=Application
DesktopNames=HomeTV
EOF
}

configure_autologin() {
  local mode="$1"
  local target_user="${SUDO_USER:-$USER}"
  local detected_dm
  detected_dm="$(detect_dm)"

  echo ""
  echo "Detected Display Manager: ${detected_dm:-unknown}"

  local should_configure=0
  case "$mode" in
    yes) should_configure=1 ;;
    no)  should_configure=0 ;;
    ask)
      if prompt_yes_no "Configure automatic login into HomeTV for user '${target_user}'? [y/N] "; then
        should_configure=1
      fi
      ;;
  esac

  if [ "$should_configure" -ne 1 ]; then
    log "Skipping automatic login configuration."
    return 0
  fi

  case "$detected_dm" in
    lightdm)
      mkdir -p "$(dirname "$LIGHTDM_CONF")"
      cat << EOF > "$LIGHTDM_CONF"
[Seat:*]
autologin-user=${target_user}
autologin-user-timeout=0
user-session=hometv
EOF
      log "Configured LightDM autologin for ${target_user} (session: hometv)."
      ;;
    gdm3)
      if [ -f "$GDM3_CONF" ]; then
        if [ ! -f "$GDM3_BAK" ]; then
          cp "$GDM3_CONF" "$GDM3_BAK"
        fi
        sed -i "s/^#\?AutomaticLoginEnable.*/AutomaticLoginEnable = true/" "$GDM3_CONF"
        sed -i "s/^#\?AutomaticLogin .*/AutomaticLogin = ${target_user}/" "$GDM3_CONF"
        log "Updated ${GDM3_CONF} (backup saved to ${GDM3_BAK})."
        echo "Select 'HomeTV' at the login screen once so GDM remembers the session."
      else
        warn "${GDM3_CONF} not found; skipping GDM3 autologin."
      fi
      ;;
    *)
      warn "Display manager '${detected_dm:-unknown}' not auto-configured. See INSTALLATION.md for manual autologin steps."
      ;;
  esac
}

restart_if_running() {
  if ! command -v pgrep >/dev/null 2>&1; then
    return 0
  fi
  local pids
  pids="$(pgrep -f "^${INSTALL_BIN}(\$| )" || true)"
  if [ -n "$pids" ]; then
    log "Restarting running HomeTV instance (sending SIGTERM so hometv-launch restarts it)..."
    kill -TERM $pids || true
  fi
}

# ---------------------------------------------------------------------------
# Subcommands
# ---------------------------------------------------------------------------
usage() {
  cat << 'EOF'
HomeTV Lifecycle Manager (hometv-ctl)

Usage:
  hometv-ctl <command> [options]

Commands:
  install    Install runtime dependencies, HomeTV binary, launcher, and XSession (requires sudo)
  upgrade    Check SHA256SUMS, download/verify new binary, and atomically replace (requires sudo)
  rollback   Restore previous binary from /usr/local/bin/hometv.prev (requires sudo)
  run        Launch HomeTV fullscreen via /usr/local/bin/hometv-launch (normal user)
  status     Show architecture, installed binary hash, running PID, and config
  uninstall  Remove HomeTV binaries, XSession, autologin config, and state (requires sudo)

Options:
  --repo OWNER/REPO   GitHub repository (or set HOMETV_REPO)
  --tag TAG           Release tag to install/upgrade (default: latest; or set HOMETV_RELEASE_TAG)
  --ref REF           Git branch/tag for raw scripts (default: main; or set HOMETV_REF)
  --autologin         (install) Configure display manager autologin without prompting
  --no-autologin      (install) Skip display manager autologin without prompting
  --force             (upgrade) Re-download and reinstall even if SHA256 matches
  -h, --help          Show this help message
EOF
}

cmd_install() {
  local autologin_mode="ask"
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --autologin)     autologin_mode="yes"; shift ;;
      --no-autologin)  autologin_mode="no"; shift ;;
      --repo)          HOMETV_REPO="${2:?--repo requires OWNER/REPO}"; shift 2 ;;
      --tag)           HOMETV_RELEASE_TAG="${2:?--tag requires TAG}"; shift 2 ;;
      --ref)           HOMETV_REF="${2:?--ref requires REF}"; HOMETV_REF_EXPLICIT=1; shift 2 ;;
      -h|--help)       usage; exit 0 ;;
      *) die "Unknown option for install: $1" ;;
    esac
  done

  require_root "install"
  require_apt
  require_repo
  ensure_tmp_dir

  local arch sums_file bin_tmp new_hash ref
  arch="$(detect_arch)"
  ref="$(effective_ref)"
  sums_file="${TMP_DIR}/SHA256SUMS"
  bin_tmp="${TMP_DIR}/hometv-linux-${arch}"

  install_runtime_deps
  ensure_fetch_tools

  fetch_sums "$sums_file"
  download_and_verify "$arch" "$bin_tmp" "$sums_file"
  new_hash="$(expected_hash_for "$sums_file" "hometv-linux-${arch}")"

  log "Atomically installing HomeTV binary to ${INSTALL_BIN}..."
  atomic_install "$bin_tmp" "$INSTALL_BIN" "$PREV_BIN"
  save_state_hash "$new_hash"

  install_helper_scripts "$ref" "local-first"
  write_xsession
  configure_autologin "$autologin_mode"

  echo ""
  echo "HomeTV installation complete!"
  echo "  Architecture : ${arch}"
  echo "  Binary       : ${INSTALL_BIN}"
  echo "  SHA256       : ${new_hash}"
  echo "  Run now      : hometv-ctl run"
  echo "  Upgrade      : sudo hometv-ctl upgrade"
  echo "  Recovery     : Choose 'Exit to Desktop' inside HomeTV, or press Ctrl+Alt+F2."
}

cmd_upgrade() {
  local force=0
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --force)   force=1; shift ;;
      --repo)    HOMETV_REPO="${2:?--repo requires OWNER/REPO}"; shift 2 ;;
      --tag)     HOMETV_RELEASE_TAG="${2:?--tag requires TAG}"; shift 2 ;;
      --ref)     HOMETV_REF="${2:?--ref requires REF}"; HOMETV_REF_EXPLICIT=1; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) die "Unknown option for upgrade: $1" ;;
    esac
  done

  require_root "upgrade"
  require_repo
  ensure_fetch_tools
  ensure_tmp_dir

  local arch sums_file bin_tmp remote_hash local_hash ref
  arch="$(detect_arch)"
  ref="$(effective_ref)"
  sums_file="${TMP_DIR}/SHA256SUMS"
  bin_tmp="${TMP_DIR}/hometv-linux-${arch}"

  fetch_sums "$sums_file"
  remote_hash="$(expected_hash_for "$sums_file" "hometv-linux-${arch}")"

  if [ -f "$INSTALL_BIN" ]; then
    local_hash="$(compute_sha256 "$INSTALL_BIN")"
  else
    local_hash=""
  fi

  if [ "$force" -eq 0 ] && [ -n "$local_hash" ] && [ "$local_hash" = "$remote_hash" ]; then
    log "HomeTV is already up to date (${local_hash}). Use --force to reinstall."
    exit 0
  fi

  download_and_verify "$arch" "$bin_tmp" "$sums_file"

  log "Atomically upgrading ${INSTALL_BIN} (backup saved to ${PREV_BIN})..."
  atomic_install "$bin_tmp" "$INSTALL_BIN" "$PREV_BIN"
  save_state_hash "$remote_hash"

  install_helper_scripts "$ref" "remote-only"
  restart_if_running

  log "Upgrade complete! Installed SHA256: ${remote_hash}"
}

cmd_rollback() {
  require_root "rollback"
  if [ ! -f "$PREV_BIN" ]; then
    die "No rollback backup found at ${PREV_BIN}."
  fi

  local prev_hash
  prev_hash="$(compute_sha256 "$PREV_BIN")"
  log "Restoring ${PREV_BIN} to ${INSTALL_BIN}..."
  atomic_install "$PREV_BIN" "$INSTALL_BIN"
  save_state_hash "$prev_hash"
  restart_if_running

  log "Rollback complete! Active SHA256: ${prev_hash}"
}

cmd_run() {
  if [ ! -x "$LAUNCHER_BIN" ]; then
    die "HomeTV launcher not found at ${LAUNCHER_BIN}. Run 'install' first."
  fi
  exec "$LAUNCHER_BIN" "$@"
}

cmd_status() {
  local arch="unknown"
  arch="$(detect_arch 2>/dev/null || uname -m)"

  echo "HomeTV Status"
  echo "  Architecture    : ${arch}"
  echo "  Repository      : ${HOMETV_REPO}"
  echo "  Release tag     : ${HOMETV_RELEASE_TAG}"
  echo "  Scripts ref     : $(effective_ref)"
  echo "  Binary path     : ${INSTALL_BIN}"

  if [ -f "$INSTALL_BIN" ]; then
    echo "  Installed SHA256: $(compute_sha256 "$INSTALL_BIN")"
  else
    echo "  Installed SHA256: (not installed)"
  fi

  if [ -f "$PREV_BIN" ]; then
    echo "  Rollback backup : present (${PREV_BIN})"
  else
    echo "  Rollback backup : none"
  fi

  if [ -f "$STATE_FILE" ]; then
    echo "  Recorded state  : $(cat "$STATE_FILE")"
  fi

  local pids=""
  if command -v pgrep >/dev/null 2>&1; then
    pids="$(pgrep -f "^${INSTALL_BIN}(\$| )" || true)"
  fi
  echo "  Running PID(s)  : ${pids:-none}"

  local dm=""
  dm="$(detect_dm || true)"
  echo "  Display manager : ${dm:-unknown}"
  if [ -f "$LIGHTDM_CONF" ]; then
    echo "  Autologin       : LightDM (${LIGHTDM_CONF})"
  elif [ -f "$GDM3_BAK" ]; then
    echo "  Autologin       : GDM3 (backup at ${GDM3_BAK})"
  else
    echo "  Autologin       : not configured by HomeTV"
  fi
}

cmd_uninstall() {
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --repo)    HOMETV_REPO="${2:?--repo requires OWNER/REPO}"; shift 2 ;;
      --ref)     HOMETV_REF="${2:?--ref requires REF}"; HOMETV_REF_EXPLICIT=1; shift 2 ;;
      -h|--help) usage; exit 0 ;;
      *) die "Unknown option for uninstall: $1" ;;
    esac
  done

  require_root "uninstall"

  local self_dir local_uninstall
  self_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  local_uninstall="${self_dir}/uninstall.sh"

  if [ -f "$local_uninstall" ]; then
    log "Running local uninstall script: ${local_uninstall}"
    bash "$local_uninstall"
  else
    require_repo
    ensure_fetch_tools
    ensure_tmp_dir
    local ref raw_url tmp_uninstall
    ref="$(effective_ref)"
    raw_url="https://raw.githubusercontent.com/${HOMETV_REPO}/${ref}/scripts/uninstall.sh"
    tmp_uninstall="${TMP_DIR}/uninstall.sh"
    log "Fetching uninstall script (${ref})..."
    download_file "$raw_url" "$tmp_uninstall" || die "Failed to download ${raw_url}"
    bash "$tmp_uninstall"
  fi

  rm -f "$CTL_BIN" "$PREV_BIN"
  rm -rf "$STATE_DIR"
  log "Removed ${CTL_BIN}, ${PREV_BIN}, and ${STATE_DIR}."
}

# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
main() {
  local cmd="${1:-}"
  if [ -z "$cmd" ]; then
    usage
    exit 1
  fi
  shift

  case "$cmd" in
    install)    cmd_install "$@" ;;
    upgrade)    cmd_upgrade "$@" ;;
    rollback)   cmd_rollback "$@" ;;
    run)        cmd_run "$@" ;;
    status)     cmd_status "$@" ;;
    uninstall)  cmd_uninstall "$@" ;;
    -h|--help|help) usage ;;
    *) die "Unknown command: ${cmd}. Run '$0 --help' for usage." ;;
  esac
}

main "$@"
