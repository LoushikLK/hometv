# HomeTV OS — Smart TV Operating System Design System

**Product:** HomeTV OS  
**Platform:** Linux Desktop / Smart TV  
**Framework:** Wails v3 (Go + TypeScript + Vite)  
**Design Language:** Dark-first Cinematic TV OS (subtle surfaces, restrained glass)  
**Primary Interaction:** Remote control (D-pad, OK, Back, Home, Play/Pause)  
**Display Targets:** 1920 × 1080 (Full HD) & 3840 × 2160 (4K UHD)

---

## 1. Product Vision

HomeTV OS is a unified Linux-based Smart TV operating system combining the power of Kodi, Plex, and Jellyfin with the calm polish of a commercial living-room OS.

Unified access to:
- Local movies, TV shows, music, and photos.
- USB and external hard drive media.
- Network media servers (SMB, NFS, NAS, Jellyfin, Plex).
- Streaming applications and web services (launched via allowlisted Go backend).
- Personalized media libraries and universal search.

---

## 2. Visual Identity & Color System

Dark-first, deep charcoal and midnight navy with restrained glass surfaces and minimal borders.

### Core Palette
- **Background:** `#0B0E14`
- **Secondary Background:** `#141923`
- **Card Background:** `#1B2330`
- **Card Elevated:** `#222C3C`
- **Primary Accent:** `#6C8CFF`
- **Secondary Accent:** `#21C8A8`
- **Primary Text:** `#FFFFFF`
- **Secondary Text:** `#A4ADBC`
- **Muted Text:** `#6E788A`
- **Hairline Border:** `rgba(255, 255, 255, 0.08)`
- **Focus Border:** `rgba(108, 140, 255, 0.85)`

### Surface Usage
- Glass/blur is used **sparingly** (top status bar overlay, expanded sidebar drawer, dialogs, and player HUD).
- Content cards use solid layered dark surfaces (`#1B2330`) with soft elevation shadows to keep 4 GB RAM / integrated GPU performance crisp.

---

## 3. Navigation Architecture

### Collapsible Vertical Sidebar (9 Primary Destinations)
Expands smoothly on D-pad Left / focus; collapses cleanly to an icon rail when browsing content.
1. Home
2. Movies
3. TV Shows
4. Music
5. Photos
6. Sources
7. Applications
8. Search
9. Settings

### Minimal Top Status Bar
- Brand logo (`HomeTV`)
- Current date and time
- Weather placeholder
- Network status
- Settings shortcut
- User profile avatar (Profile selection & Power menu)

### Remote Control Focus Rules
- Clearly visible focus states with subtle scale (`1.04`), `#6C8CFF` hairline ring, soft elevation shadow, and `#21C8A8` live/active badges.
- D-pad Left from the first item in a content row focuses the vertical sidebar; D-pad Right returns to the content viewport.
- Pressing Back closes overlays/players first, then returns to Home.
- Smooth `cubic-bezier(0.22, 1, 0.36, 1)` transitions (180–240ms) with `low-effects` and `prefers-reduced-motion` support.
- Focus is never lost and always restores when closing a modal, player, or returning from an external app.

---

## 4. Screens & Modules

1. **Home Screen** — Hero Banner Carousel + Continue Watching, Recently Added Movies, Recently Added TV Shows, Recommended For You, Recently Played Music, Connected Media Sources.
2. **Movies Library** — Featured movie banner, genre/year filters, sort toggle, Poster Grid / Landscape view switch, watched indicators, and rich **Movie Details** sheet.
3. **TV Shows Library** — Series poster grid, featured series, **Series Details** with Season selector & episode list, and **Episode Details** view.
4. **Music** — Albums, artists, playlists, recently played, favorites, and dedicated **Now Playing** screen.
5. **Photos** — Curated gallery grid and full-screen photo viewer.
6. **Media Sources** — USB, Internal, SMB, NFS, NAS, Jellyfin, and Plex status cards with storage bars, scan progress, last scanned time, and Add Source flow.
7. **Applications** — Real allowlisted app launcher (Kodi, YouTube, Netflix, Prime Video, Browser, Settings) plus categories and plugin manager section.
8. **Universal Search** — Large remote-friendly search input across movies, TV shows, music, apps, and sources.
9. **Settings** — General, Display, Audio, Network, Media, System (plus Remote Tester & About info).
10. **Universal Media Player** — Play/pause, seek, timeline, audio/subtitle selectors, playback speed, next episode, and auto-hiding HUD.
11. **User Profiles & Setup Wizard** — Profile switcher dialog and first-time setup walkthrough preview.

---

## 5. Typography & Safe Areas

- Font stack: `Inter`, `-apple-system`, `SF Pro Display`, `Segoe UI`, `Roboto`, sans-serif.
- 10-foot TV-safe margins (`clamp(24px, 3vw, 72px)`).
- Hero Title: `clamp(34px, 3.1vw, 64px)`
- Section Heading: `clamp(20px, 1.5vw, 30px)`
- Card Title: `clamp(15px, 1.0vw, 20px)`
- Body: `clamp(14px, 0.96vw, 19px)`
- Metadata: `clamp(12px, 0.78vw, 15px)`

---

## 6. Performance & Reliability

- Built with vanilla TypeScript + Vite (zero heavy UI framework overhead).
- Local inline SVG cinematic artwork prevents broken external images and keeps offline boot instant.
- Hardware-accelerated transforms & opacity transitions only.
- Graceful `low-effects` mode for older laptops / 4 GB RAM targets.
- All external app launches, power commands, and system queries go strictly through the allowlisted Go/Wails backend.
