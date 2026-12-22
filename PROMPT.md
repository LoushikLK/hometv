# MASTER DEVELOPMENT PROMPT — HOMETV

You are a senior Linux desktop application engineer, Go developer, Wails specialist, UI/UX designer and Smart TV operating-system architect.

Your task is to build **HomeTV**, a complete, functional, remote-controlled Smart TV launcher for Linux.

This is a real software project, not a design mockup.

## 1. Read the design specification first

Before writing any code:

1. Inspect the entire project directory.
2. Find and read `design.md` in the project root.
3. Treat `design.md` as the authoritative visual design specification.
4. Follow its Liquid Glass design language throughout the application.
5. Do not replace its design direction with a generic dashboard or desktop interface.

If `design.md` is missing, stop and report that it must be created before implementation.

Do not silently ignore any section of the design document.

## 2. Product objective

Build HomeTV as a full-screen Smart TV interface.

The user should be able to:
- Turn on the computer.
- Have Linux automatically launch HomeTV.
- Navigate the entire interface using a Samsung Bluetooth remote.
- Launch Kodi for local media.
- Launch Chromium for OTT services.
- Return to HomeTV without interacting with a traditional desktop.

The operating system should remain in the background.

There must be no visible desktop, taskbar, window decorations or unnecessary mouse interaction during normal operation.

## 3. Technology stack

Use:

- Go for the backend.
- Wails for the desktop application framework.
- HTML for structure.
- CSS for the Liquid Glass interface.
- JavaScript or TypeScript for frontend interactions.
- Linux system services for hardware and OS integration.

Use the stable Wails version compatible with the installed Go toolchain.

Prefer a lightweight frontend architecture.

Avoid Electron.

Avoid unnecessarily large dependencies.

Do not introduce a frontend framework unless it provides a clear benefit.

## 4. Application architecture

Keep the project modular.

Suggested structure:

HomeTV/
├── design.md
├── README.md
├── go.mod
├── main.go
├── app.go
├── backend/
│   ├── apps.go
│   ├── system.go
│   ├── bluetooth.go
│   ├── audio.go
│   ├── remote.go
│   └── config.go
├── frontend/
│   ├── index.html
│   ├── src/
│   │   ├── main.js
│   │   ├── styles/
│   │   │   ├── global.css
│   │   │   ├── glass.css
│   │   │   ├── home.css
│   │   │   └── components.css
│   │   ├── components/
│   │   ├── views/
│   │   └── services/
│   └── assets/
├── scripts/
│   ├── install.sh
│   ├── launch.sh
│   └── uninstall.sh
└── docs/

You may improve this structure if necessary, but keep frontend, backend, system integration and deployment code clearly separated.

## 5. Build the HomeTV interface

Implement the complete interface described in `design.md`.

The home screen must contain:

- Floating glass navigation bar.
- HomeTV branding.
- Featured content section.
- App launcher.
- YouTube.
- Netflix.
- Prime Video.
- Kodi.
- Browser.
- Settings.
- Continue Watching section.
- Additional content rows.
- System status indicators.

Use appropriate placeholder artwork where actual content data is unavailable.

Do not fabricate API integrations or pretend that placeholder data is real.

The interface must be polished at 1920 × 1080 and adapt to smaller screens.

## 6. Liquid Glass requirements

Implement the Liquid Glass appearance carefully.

Use:
- Translucent glass surfaces.
- Selective backdrop blur.
- Subtle gradients.
- Fine borders.
- Reflections.
- Soft shadows.
- Smooth focus transitions.
- Depth and layered composition.

Avoid applying expensive backdrop filters to every element.

Include a low-effects mode for the 4 GB RAM target machine.

If blur is unsupported, provide attractive fallback surfaces.

## 7. Remote control system

Remote navigation is a critical feature.

Implement a centralized navigation manager.

Support:

- ArrowUp
- ArrowDown
- ArrowLeft
- ArrowRight
- Enter
- Escape
- Backspace
- Home
- MediaPlayPause
- MediaNextTrack
- MediaPreviousTrack
- VolumeUp
- VolumeDown
- VolumeMute

Not every remote will expose all these keys. Detect actual input rather than assuming every key exists.

The application must support:
- Automatic focus management.
- Logical focus groups.
- Horizontal and vertical navigation.
- Focus restoration after dialogs close.
- Focus restoration after returning from external applications.
- Visible focus states.
- Home shortcut handling.

Prevent key events from causing unwanted browser navigation.

Use a configurable key mapping system.

For Bluetooth support, investigate Linux input events and standard HID behavior.

Do not claim compatibility with every Samsung Smart Remote.

If system-level Bluetooth pairing is required, use supported Linux tools such as BlueZ and document the setup.

Do not attempt to implement proprietary Samsung pairing protocols without verifying the exact remote model and protocol.

## 8. Go backend

Implement clean Wails bindings.

The frontend must never execute arbitrary shell commands.

Create safe backend functions such as:

- GetSystemStatus()
- GetInstalledApps()
- LaunchKodi()
- LaunchChromium(url)
- LaunchApp(appID)
- GetBluetoothStatus()
- GetAudioStatus()
- SetVolume(level)
- GetHomeTVSettings()
- SaveHomeTVSettings(settings)
- ShutdownSystem()
- RebootSystem()

Implement application launching through an allowlisted registry.

Validate application IDs and URLs.

Never accept arbitrary shell commands from the frontend.

Use safe process execution with explicit executable paths and arguments.

Handle missing programs and launch failures gracefully.

Power operations must require explicit confirmation and must not be triggered by accidental remote input.

## 9. Kodi integration

Kodi is the local media application.

Requirements:

- Detect whether Kodi is installed.
- Launch Kodi.
- Show a useful error if Kodi is missing.
- Support returning to HomeTV.
- Preserve HomeTV usability after Kodi exits.

Do not build a replacement media player.

Kodi should handle local movie playback and media-library functionality.

## 10. Chromium integration

Chromium handles OTT streaming.

Create a configurable application registry.

Initial entries:

- YouTube: https://www.youtube.com/
- Netflix: https://www.netflix.com/
- Prime Video: https://www.primevideo.com/

Launch Chromium in kiosk/full-screen mode using safe arguments.

Use separate browser profiles where appropriate.

Provide a reliable method to return to HomeTV.

Do not promise HD or 4K playback. DRM support, service policies, codecs and browser compatibility depend on the installed Linux environment.

Do not scrape streaming services or bypass DRM.

## 11. Settings interface

Build settings screens for:

- Network.
- Bluetooth.
- Display.
- Sound.
- Remote Control.
- Applications.
- Personalization.
- System.
- About HomeTV.

Settings must be accessible using only a remote.

Save preferences persistently.

Validate settings before applying them.

Never expose passwords or secrets in logs.

## 12. Automatic startup

Prepare Linux deployment scripts for Debian-based systems.

The final setup should support:

1. Automatic user login.
2. Starting the graphical session.
3. Launching HomeTV automatically.
4. Full-screen presentation.
5. Hiding the desktop environment during normal use.
6. Restarting HomeTV if it crashes.
7. Graceful shutdown.

Do not assume a particular display manager or desktop environment without checking.

Provide a documented installation method and a recovery method to access the normal Linux desktop.

Do not replace or modify the user's bootloader, partition table or operating system automatically.

## 13. Hardware target

Primary development target:

- HP 240 G5 Notebook PC.
- 4 GB RAM.
- Mechanical HDD.
- Integrated graphics.
- Bluetooth Samsung Smart Remote.

Optimize for modest hardware.

Avoid:
- Heavy background services.
- Excessive animations.
- Unnecessary dependencies.
- Large memory usage.
- Continuous polling.
- Unnecessary image downloads.

The app should remain usable even when system resources are limited.

## 14. Code quality

Write actual working code.

Do not:
- Create empty placeholder functions and claim they work.
- Fake Bluetooth connectivity.
- Fake application launching.
- Invent system information.
- Hardcode fake device states.
- Ignore errors.
- Leave important features as TODO comments without documenting them.

Use clear interfaces, error handling and logging.

Keep security-sensitive operations in Go.

Use reusable frontend components.

Comment complex implementation decisions.

## 15. Testing

Create a test plan covering:

- Application startup.
- Home screen rendering.
- Remote navigation.
- Focus management.
- Dialog interactions.
- Kodi launching.
- Chromium launching.
- Returning to HomeTV.
- Missing application handling.
- Settings persistence.
- Low-effects mode.
- Recovery after application failure.

Test the frontend at 1920 × 1080 and 1366 × 768.

Run Go formatting, tests and frontend build checks.

Fix build errors before declaring completion.

## 16. Documentation

Create:

- README.md
- INSTALLATION.md
- REMOTE_SETUP.md
- DEVELOPMENT.md
- TROUBLESHOOTING.md

Explain:
- Required Linux packages.
- Wails build instructions.
- Development mode.
- Production build.
- Automatic startup configuration.
- Bluetooth pairing.
- Remote key testing.
- Kodi and Chromium installation.
- Recovery and uninstall instructions.

## 17. Development workflow

Work in phases.

### Phase 1 — Inspect and plan
Read design.md, inspect the environment, and produce an implementation plan.

### Phase 2 — Foundation
Create the Wails application and verify it builds and runs.

### Phase 3 — Visual interface
Implement the complete Liquid Glass home screen and reusable components.

### Phase 4 — Remote navigation
Implement keyboard and remote navigation, focus management and key mapping.

### Phase 5 — Backend
Implement safe Go bindings, application launching and system status.

### Phase 6 — Integrations
Integrate Kodi, Chromium, Bluetooth and audio controls.

### Phase 7 — Deployment
Create Debian-compatible installation and automatic-start scripts.

### Phase 8 — Testing
Run tests, fix bugs and document limitations.

Do not skip phases.

Do not stop after generating a visually impressive mockup.

## 18. Final acceptance criteria

HomeTV is complete only when:

- It builds successfully.
- It opens as a full-screen application.
- The interface follows design.md.
- It works with keyboard navigation.
- It supports remote-style directional navigation.
- Kodi can be launched.
- Chromium can be launched with OTT services.
- The user can return to HomeTV.
- Settings are saved.
- Errors are handled.
- Installation and recovery instructions exist.
- It is optimized for the target hardware.

## Final instruction

Build HomeTV as a real, maintainable Smart TV launcher.

The visual quality must be premium, the architecture must be clean, and the remote-control experience must be excellent.

**Read design.md first. Follow it throughout development. Do not compromise the Liquid Glass design direction or replace the project with a generic desktop launcher.**