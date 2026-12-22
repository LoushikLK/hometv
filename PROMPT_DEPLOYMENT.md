 Implement a release-based distribution, one-script lifecycle manager, and GitHub Actions CI/CD pipeline for this **HomeTV** repository (`Go` +
    `Wails v3.0.0` + `pnpm`/`Vite` frontend). 
        
    ### Goals & Target Hardware
    - **Primary target:** Older **Intel Pentium (`linux/amd64`) with 4 GB RAM**, running HomeTV as a **primary fullscreen TV appliance** (minimal
    X11 + Openbox kiosk session, no heavy desktop environment).
    - **Secondary target:** **`linux/arm64`** (for ARM64 VM / Raspberry Pi testing).
    - **Distribution model:** **Public GitHub repository**, using **GitHub Releases** with **raw standalone binaries** (no `.tar.gz` or `.zip`
    archives) and scripts hosted directly in the repo (fetched via `curl` from `raw.githubusercontent.com`).
    - **3 simple user commands** on the TV machine (zero Go/Node/`gcc`/`-dev` toolchain required on the target machine):
      1. **Install:** `curl -fsSL https://raw.githubusercontent.com/<OWNER>/<REPO>/main/scripts/hometv.sh -o /tmp/hometv.sh && sudo bash           
      /tmp/hometv.sh install`
      2. **Upgrade:** `sudo hometv-ctl upgrade`
      3. **Run:** `hometv-ctl run`
    - **Important:** Do NOT modify application logic in `main.go`, `app.go`, `backend/`, or `frontend/src/`. Keep changes strictly scoped to CI,   
    scripts, and docs.
  
    ---
  
    ### Key Technical Constraints in This Repo
    1. **Standardize on GTK3 + WebKit2GTK 4.1 (`-tags "production gtk3"`):**
       - Wails `v3.0.0` defaults to GTK4 + WebKitGTK 6.0 (`linux_cgo.go`), while `-tags "production gtk3"` (`linux_cgo_gtk3.go`) uses `gtk+-3.0`,  
       `webkit2gtk-4.1`, and `gdk-3.0`.
       - Use GTK3 across CI, scripts, and docs for broad compatibility across Debian 12/13 and Ubuntu 22.04/24.04/26.04.
    2. **Always build with `CGO_ENABLED=1`:** Without CGO, Wails v3 fails to compile with `undefined: pointer`.
    3. **Frontend embedding:** `main.go` uses `//go:embed all:frontend/dist`, and `frontend/dist/` is in `.gitignore`. CI MUST build the frontend  
    using **pnpm** (`frontend/pnpm-lock.yaml`, `frontend/pnpm-workspace.yaml` with `esbuild`) before building the Go binary.
    4. **Bindings already exist:** `frontend/bindings/` is already in the repo, so `wails3` is not needed in CI.
    5. **Go version & tests:** `go.mod` specifies `go 1.26.0`. Existing unit tests are in `backend/` (`apps_test.go`, `config_test.go`,            
    `system_test.go`).
    6. **Binary compatibility (glibc):** Build `linux/amd64` on **`ubuntu-22.04`** (glibc 2.35) so the binary runs cleanly on Ubuntu
    22.04/24.04/26.04 and Debian 12/13 without `GLIBC_2.38 not found` errors. Build `linux/arm64` on **`ubuntu-24.04-arm`**.
    7. **GTK3 runtime package name:** Ubuntu 24.04+/26.04 renamed `libgtk-3-0` to `libgtk-3-0t64`. Detect the available package via `apt-cache     
    show` before installing.
    8. **Binary size for 4 GB RAM / HDD:** Build with `-trimpath -ldflags="-s -w"` to strip debug symbols and reduce binary size.
  
    ---
  
    ### Changes to Make
  
    #### 1. Create GitHub Actions Workflow: `.github/workflows/build.yml`
    - **Triggers:**
      - `push` to `main`
      - `push` tags matching `v*`
      - `pull_request` to `main`
      - `workflow_dispatch`
    - **Concurrency:** Group by `${{ github.workflow }}-${{ github.ref }}` (`cancel-in-progress: false` for `main`/tags so a rolling `latest`      
    release is never interrupted mid-update).
    - **Permissions:** Least privilege — `contents: read` at workflow level; `contents: write` only on the `release` job. 
    - **Job 1: `frontend`** (`ubuntu-24.04`)
      - Setup `pnpm` (`pnpm/action-setup`) and Node 22 (`actions/setup-node` with `cache: pnpm` and `cache-dependency-path:
      frontend/pnpm-lock.yaml`).
      - Run in `frontend/`: `pnpm install --frozen-lockfile`, `pnpm run typecheck`, `pnpm run build`.
      - Upload `frontend/dist` via `actions/upload-artifact@v4` (short retention, e.g. 1 day).
    - **Job 2: `build`** (native matrix, NO cross-compilation):
      - Matrix:
        - `{ arch: amd64, runner: ubuntu-22.04 }`
        - `{ arch: arm64, runner: ubuntu-24.04-arm }`
      - `needs: frontend`
      - Steps: 
        1. Checkout repository.
        2. Download `frontend-dist` artifact into `frontend/dist`.
        3. `actions/setup-go@v5` with `go-version-file: go.mod` and caching enabled.
        4. Install build deps: `sudo apt-get update && sudo apt-get install -y pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev`.
        5. Run formatting check (`gofmt -l .` — fail if non-empty) and `go test -v ./...`.
        6. Build: `CGO_ENABLED=1 go build -tags "production gtk3" -trimpath -ldflags="-s -w" -o dist/hometv-linux-${{ matrix.arch }} .`
        7. Verify binary architecture with `file dist/hometv-linux-${{ matrix.arch }}`.
        8. Upload `dist/hometv-linux-${{ matrix.arch }}` via `actions/upload-artifact@v4` (30-day retention). 
    - **Job 3: `release`** (`ubuntu-24.04`, `needs: build`, runs only when `github.event_name == 'push' && (github.ref == 'refs/heads/main' ||
    startsWith(github.ref, 'refs/tags/v'))`): 
      - `permissions: contents: write`
      - Download both `hometv-linux-amd64` and `hometv-linux-arm64` artifacts into `release/`.
      - Generate `release/SHA256SUMS` using `sha256sum hometv-linux-amd64 hometv-linux-arm64 > SHA256SUMS`.
      - Verify `sha256sum -c SHA256SUMS`.
      - If `github.ref == 'refs/heads/main'`:
        - Update the rolling GitHub tag `latest` to point to `${{ github.sha }}` (`git tag -f latest "$GITHUB_SHA" && git push -f origin latest`) —
        note this won't re-trigger the workflow because the tag trigger only matches `v*`.
        - Publish/update release tag `latest` (with `softprops/action-gh-release@v2` or `gh release`) containing the 3 raw assets:    
        `hometv-linux-amd64`, `hometv-linux-arm64`, `SHA256SUMS`. Mark prerelease false and include commit SHA / build date in the release body. 
      - If `startsWith(github.ref, 'refs/tags/v')`:
        - Publish a versioned GitHub Release for `${{ github.ref_name }}` with the same 3 raw assets and auto-generated release notes. 
        
    #### 2. Create Single Control Script: `scripts/hometv.sh` (installed to `/usr/local/bin/hometv-ctl`)
    Use `set -euo pipefail`, `chmod +x`, clean log messages, and zero archive (`tar`/`unzip`) requirements. 
        
    - **Configurable defaults at top of script:** 
      - `HOMETV_REPO="${HOMETV_REPO:-<OWNER>/<REPO>}"` (placeholder for the user to replace, clearly commented; fail with a helpful message if    
      still `<OWNER>/<REPO>`).
      - `HOMETV_RELEASE_TAG="${HOMETV_RELEASE_TAG:-latest}"`
      - `HOMETV_REF="${HOMETV_REF:-main}"` (branch or tag used for raw script downloads; default to `latest` when upgrading against the `latest`
      release or `HOMETV_REF` if set).
      - `INSTALL_BIN="/usr/local/bin/hometv"`
      - `PREV_BIN="/usr/local/bin/hometv.prev"`
      - `LAUNCHER_BIN="/usr/local/bin/hometv-launch"`                                                                                              
      - `CTL_BIN="/usr/local/bin/hometv-ctl"`
      - `STATE_FILE="/usr/local/share/hometv/installed.sha256"` (or `/var/lib/hometv/installed.sha256`)
    - **Architecture detection:** Map `uname -m`: `x86_64` -> `amd64`, `aarch64|arm64` -> `arm64`; fail clearly on unsupported arch.
    - **Safety helpers:**
      - Create temp dir with `mktemp -d` and clean it up via `trap ... EXIT`.
      - Check required tools (`curl`, `sha256sum`) and install them via `apt-get` if missing during `install`/`upgrade`.
      - `download_and_verify`: downloads `hometv-linux-<arch>` and `SHA256SUMS` from
      `https://github.com/${HOMETV_REPO}/releases/download/${HOMETV_RELEASE_TAG}/...`, validates the exact expected checksum with `sha256sum -c`,  
      and verifies it is an ELF binary if `file` is available.
      - `atomic_install`: installs to a temp file in `/usr/local/bin/` with `install -m 0755`, backs up existing `/usr/local/bin/hometv` to        
      `/usr/local/bin/hometv.prev` (if present), then atomically `mv`s the new binary into place.
      - Interactive prompt helper: read from `/dev/tty` when stdin is not a TTY; also support `--autologin` and `--no-autologin` flags for         
      non-interactive runs.
    - **Subcommands:**
      1. `install [--autologin|--no-autologin] [--repo OWNER/REPO] [--tag TAG] [--ref REF]`
         - Must run as root (`sudo`). Verify Debian/Ubuntu (`apt-get`).
         - Install lightweight runtime deps (no `-dev` packages, no Go/Node): `curl`, `ca-certificates`, `kodi`, `chromium` (or fallback note if   
         `chromium-browser`), `bluez`, `network-manager`, `pulseaudio-utils`, `openbox`, `x11-xserver-utils`, `libwebkit2gtk-4.1-0` (or `4.0-37`   
         fallback), and `libgtk-3-0t64` (falling back to `libgtk-3-0`).
         - Enable `bluetooth.service` (`|| true`).
         - Download & SHA256-verify `hometv-linux-<arch>` and atomically install to `/usr/local/bin/hometv`, saving its hash to `STATE_FILE`.      
         - Download `scripts/launch.sh` from `https://raw.githubusercontent.com/${HOMETV_REPO}/${HOMETV_REF}/scripts/launch.sh` to                 
         `/usr/local/bin/hometv-launch` (mode `0755`).                                                                                             
         - Install itself to `/usr/local/bin/hometv-ctl` (mode `0755`) — copying from the running script file if on disk, or fetching from         
         `raw.githubusercontent.com`.
         - Create `/usr/share/xsessions/hometv.desktop` pointing to `/usr/local/bin/hometv-launch`.
         - Configure optional autologin for LightDM (`/etc/lightdm/lightdm.conf.d/50-hometv.conf`) or GDM3 (`/etc/gdm3/custom.conf`, keeping       
         `.hometv.bak`), preserving recovery via "Exit to Desktop" and TTY (`Ctrl+Alt+F2`).
      2. `upgrade [--force] [--repo OWNER/REPO] [--tag TAG] [--ref REF]`
         - Must run as root (`sudo`).
         - Fetch `SHA256SUMS` for `HOMETV_RELEASE_TAG` and compare against the current hash of `/usr/local/bin/hometv` (skip download and exit     
         cleanly if already up to date, unless `--force`).
         - Download & SHA256-verify `hometv-linux-<arch>`.
         - Atomically replace `/usr/local/bin/hometv` (backing up old binary to `/usr/local/bin/hometv.prev`) and update `STATE_FILE`.             
         - Refresh `/usr/local/bin/hometv-launch` and `/usr/local/bin/hometv-ctl` from `HOMETV_REF` (via temp file + `mv` so replacing the running 
         script is safe).
         - If HomeTV is currently running, restart it cleanly (send `TERM` to `/usr/local/bin/hometv` so `hometv-launch`'s crash-recovery loop     
         automatically restarts the new binary — note: `launch.sh` exits only on exit code `0` and restarts on non-zero, so verify how signal exit 
         code behaves or document restart behavior cleanly).
      3. `rollback`
         - Must run as root (`sudo`).
         - Atomically restore `/usr/local/bin/hometv.prev` to `/usr/local/bin/hometv`, update `STATE_FILE`, and restart if running.
      4. `run`
         - Runs as a normal user (do NOT force root).
         - Executes `exec /usr/local/bin/hometv-launch` (or gives a clear message telling the user to run `install` first if missing).             
      5. `status`
         - Prints architecture, installed binary path & SHA256, whether a rollback backup exists, running PID (if any), configured `HOMETV_REPO` / 
         `HOMETV_RELEASE_TAG`, and detected display manager / autologin config.
      6. `uninstall`
         - Must run as root (`sudo`).
         - Runs local `scripts/uninstall.sh` if present, otherwise fetches `scripts/uninstall.sh` from `raw.githubusercontent.com` into a temp file
         and runs it. Also removes `/usr/local/bin/hometv-ctl`, `/usr/local/bin/hometv.prev`, and `/var/lib/hometv` (or `STATE_FILE` dir).         
  
    #### 3. Update Existing Scripts (Minimal Changes)
    - **`scripts/install.sh`**:
      - Fix the stale `wails build` error message on line 25 to point to `scripts/hometv.sh install` or `DEVELOPMENT.md`.
      - Fix GTK3 runtime package detection to handle both `libgtk-3-0t64` (Ubuntu 24.04+/26.04) and `libgtk-3-0` (Debian 12 / Ubuntu 22.04).       
      - Read interactive autologin prompt safely from `/dev/tty` when stdin isn't a TTY, and support optional `--autologin`/`--no-autologin`.      
      - Keep it working cleanly as a standalone local installer when given a local binary path.                                                    
    - **`scripts/uninstall.sh`**:                                                                                                                  
      - Also remove `/usr/local/bin/hometv-ctl`, `/usr/local/bin/hometv.prev`, and `/var/lib/hometv` (if present).                                 
    - **`scripts/launch.sh`**:                                                                                                                     
      - Verify whether `TERM` causes a non-zero exit code (e.g. `143`) so `upgrade`/`rollback` restarts it cleanly inside the loop — keep existing 
      behavior intact where code `0` stops the loop cleanly for "Exit to Desktop".
  
    #### 4. Update Documentation (Minimal & Accurate)
    - **`INSTALLATION.md`**:
      - Put the 3-command GitHub Release flow (`install`, `upgrade`, `run`) plus `rollback` and `status` front and center, clearly noting where to 
      replace `<OWNER>/<REPO>`.
      - Update runtime package notes to include `libgtk-3-0t64` (Ubuntu 24.04+/26.04) and `libgtk-3-0` (Debian 12 / Ubuntu 22.04).
      - Mention the minimal X11 + Openbox primary appliance mode and **Low-Effects Mode** for 4 GB RAM Intel Pentium hardware.
      - Keep the existing recovery instructions ("Exit to Linux Desktop" and `Ctrl+Alt+F2`).
    - **`DEVELOPMENT.md`**:
      - Clarify that HomeTV standardizes on **GTK3 + WebKit2GTK 4.1**, so local Linux builds use:
        `CGO_ENABLED=1 go build -tags "production gtk3" -o build/bin/hometv .`
      - Document the GitHub Actions workflow, rolling `latest` release, and `v*` versioned releases.
    - **`README.md`**:
      - Add a short "Quick Install (Linux TV Box)" section showing the 3 commands.
  
    ---
  
    ### Verification Steps (Run Before Finishing)
    1. Run `bash -n scripts/hometv.sh scripts/install.sh scripts/launch.sh scripts/uninstall.sh` (and `shellcheck` if installed).
    2. Validate `.github/workflows/build.yml` YAML syntax (e.g. `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/build.yml'))"` and
    `actionlint` if installed).
    3. Test `scripts/hometv.sh --help` and `scripts/hometv.sh status` safely without root.
    4. Run `go test ./...` and check `gofmt -l .`.
    5. Note clearly in the final summary what could NOT be tested locally (e.g. actual GitHub Actions run, `ubuntu-22.04` / `ubuntu-24.04-arm`     
    runners, and live `curl` download until pushed to a public GitHub repo with `<OWNER>/<REPO>` filled in).
  
    ### Final Output
    Summarize every file created/changed, show the exact 3 commands (plus rollback), and tell me the 2 manual steps left for me: replacing         
    `<OWNER>/<REPO>` (or setting `HOMETV_REPO`) and pushing to my public GitHub repo.
  