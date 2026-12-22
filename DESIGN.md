# HomeTV — Design System
## Liquid Glass Edition

**Product:** HomeTV  
**Platform:** Linux Desktop / Smart TV  
**Framework:** Wails (Go + HTML + CSS + JavaScript)  
**Design Language:** Premium Liquid Glass, inspired by Apple's design philosophy  
**Primary Interaction:** Remote control (D-pad navigation)  
**Display Target:** Television screens, 16:9  
**Primary Resolution:** 1920 × 1080

---

# 1. Design Vision

HomeTV should feel like a premium, modern Smart TV operating system.

The interface should combine:
- The elegance of Apple's Liquid Glass design language.
- The simplicity of Google TV's content discovery.
- The convenience of a traditional Smart TV launcher.
- The responsiveness of a native desktop application.

The result must feel like a real operating system, not a website displayed on a television.

The interface should be immersive, minimal, cinematic and intuitive.

## Core principles

1. Content comes first.
2. Every interaction must work with a remote control.
3. Glass surfaces should feel layered and translucent.
4. Animations should be smooth and purposeful.
5. Avoid unnecessary visual clutter.
6. Maintain excellent readability from a distance.
7. Never sacrifice performance for visual effects.

---

# 2. Visual Identity

## Product identity

Name: HomeTV

Tagline: Your entertainment. Your home.

The HomeTV logo should be minimal, modern and recognizable.

Use a clean geometric symbol combined with a refined wordmark.

Avoid excessive gradients, complicated symbols or decorative typography.

## Color palette

### Background

- Primary background: #080A10
- Secondary background: #10131D
- Elevated background: #171B27
- Deep black: #05060A

### Glass surfaces

- Primary glass: rgba(255,255,255,0.10)
- Secondary glass: rgba(255,255,255,0.06)
- Strong glass: rgba(255,255,255,0.16)
- Glass border: rgba(255,255,255,0.20)
- Glass highlight: rgba(255,255,255,0.28)

### Typography

- Primary text: #FFFFFF
- Secondary text: rgba(255,255,255,0.72)
- Muted text: rgba(255,255,255,0.48)

### Accent

Use a subtle cool blue accent:
- Primary accent: #78AFFF
- Accent glow: rgba(90,150,255,0.25)

Accent colors may be used for focus indicators, active states and subtle highlights.

---

# 3. Liquid Glass Design Language

Glass is the defining visual feature of HomeTV.

Use translucent surfaces with:
- Background blur.
- Subtle transparency.
- Fine white borders.
- Soft internal highlights.
- Gentle shadows.
- Layered depth.
- Subtle light reflections.

Glass should appear to interact with the background rather than look like flat transparent rectangles.

## Glass surface specification

Use CSS backdrop-filter where supported.

Example:

```css
.glass {
  background: rgba(255, 255, 255, 0.09);
  backdrop-filter: blur(28px) saturate(160%);
  -webkit-backdrop-filter: blur(28px) saturate(160%);
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.12),
    0 12px 40px rgba(0, 0, 0, 0.24);
}
```

Do not apply expensive blur effects to every element.

Use blur selectively on:
- Navigation bars.
- App docks.
- Dialogs.
- Settings panels.
- Floating controls.
- Overlay menus.

Cards should use lighter glass treatment so their content remains prominent.

Provide graceful fallback styling if backdrop-filter is unavailable.

---

# 4. Main Home Screen

The home screen is the most important part of HomeTV.

It should feel like a premium television launcher.

## Layout

### Top navigation

A floating translucent navigation bar containing:

- HomeTV logo.
- Home.
- Movies.
- Shows.
- Apps.
- Library.
- Settings.

On the right:
- Current time.
- Wi-Fi status.
- Bluetooth status.
- Audio status.
- Profile icon.

The navigation bar should remain visually lightweight.

### Featured content

A large cinematic hero section should occupy the upper-middle portion of the screen.

Include:
- Large background artwork.
- Dark gradient overlay for readability.
- Content title.
- Short description.
- Content category.
- Primary action.
- Secondary information.

Example buttons:
- Watch Now
- More Info

Use placeholder artwork during development.

Do not invent real content metadata or copyrighted artwork.

### App launcher

Create a horizontal app row featuring:

- YouTube
- Netflix
- Prime Video
- Kodi
- Browser
- Settings

App cards should have:
- Rounded corners.
- Large recognizable icons or logos.
- Subtle glass backgrounds.
- Smooth hover and focus animations.

Apps must be configurable rather than hardcoded into the visual component.

### Continue Watching

A horizontal content row for recently watched local media or supported integrations.

Each card should include:
- Poster artwork.
- Title.
- Progress indicator.
- Resume action.

If no viewing history is available, display a clean empty state.

### Additional content rows

Prepare reusable components for:
- Recommended Movies.
- Recently Added.
- Popular Apps.
- My Library.

Do not display fabricated recommendations as real data.

---

# 5. Remote Control Interaction

HomeTV is primarily controlled by a television remote.

The entire application must be usable without a mouse or keyboard.

## Navigation rules

- Up: Move focus to the previous row or navigation section.
- Down: Move focus to the next row or section.
- Left: Focus the previous item.
- Right: Focus the next item.
- OK / Enter: Activate the focused item.
- Back / Escape: Close the current dialog or return to the previous view.
- Home: Return to the HomeTV home screen.
- Play/Pause: Control the active media player when possible.
- Volume Up/Down: Control system volume when supported.

## Focus appearance

Focused elements must be immediately recognizable.

Use:
- Slight scale increase.
- Brightened glass surface.
- More visible border.
- Soft blue glow.
- Smooth transition.

Example:

```css
.focused {
  transform: scale(1.045);
  border-color: rgba(255,255,255,0.65);
  box-shadow:
    0 0 0 2px rgba(120,175,255,0.45),
    0 12px 32px rgba(0,0,0,0.30);
  z-index: 5;
}
```

Avoid excessive movement or animations during navigation.

Focus must never disappear.

Maintain logical focus order when switching between views.

---

# 6. App Launching Experience

Applications should open with a smooth transition.

Supported launch targets:

- Kodi: Launch the installed Kodi application.
- Chromium: Launch Chromium in kiosk/full-screen mode.
- YouTube: Open YouTube in Chromium.
- Netflix: Open Netflix in Chromium.
- Prime Video: Open Prime Video in Chromium.

App launch commands must be implemented through the Go backend.

Do not execute arbitrary shell commands from frontend input.

Use an allowlisted application registry.

Provide:
- Launching state.
- Error feedback.
- Return-to-HomeTV behavior.
- Safe handling when an application is missing.

---

# 7. Dialogs and Overlays

All overlays should use the Liquid Glass design language.

Examples:
- Quick settings.
- Wi-Fi information.
- Bluetooth devices.
- Audio controls.
- Shutdown menu.
- Application information.
- Confirmation dialogs.

Dialogs should appear centered or anchored near the relevant control.

Use:
- Dark translucent surfaces.
- Background blur.
- Rounded corners.
- Clear typography.
- Smooth entrance and exit animations.

Avoid conventional desktop window styling.

---

# 8. Settings Interface

Create a visually elegant settings application.

Categories:

1. Network
2. Bluetooth
3. Display
4. Sound
5. Remote Control
6. Applications
7. Personalization
8. System
9. About HomeTV

Settings should use a left-side navigation panel and a right-side content panel.

The selected category should be clearly highlighted.

All controls must be remote-friendly.

---

# 9. Animation Guidelines

Animations should feel fluid and refined.

Suggested timings:

- Focus change: 160–220ms.
- Button press: 120–160ms.
- Dialog entrance: 220–300ms.
- Page transition: 200–260ms.
- App launch transition: 250–350ms.

Use easing such as:

```css
cubic-bezier(0.22, 1, 0.36, 1)
```

Avoid:
- Excessive bouncing.
- Constant motion.
- Flashing effects.
- Unnecessary parallax.
- Long transitions.

Respect reduced-motion preferences.

---

# 10. Typography

Use a clean sans-serif font.

Preferred options:
- Inter.
- SF Pro-like system typography where legally available.
- System UI font fallback.

Typography must be readable from a television viewing distance.

Suggested sizes at 1920 × 1080:

- Main heading: 48–64px.
- Section heading: 28–36px.
- App title: 20–24px.
- Body: 18–22px.
- Secondary labels: 14–18px.

Avoid small desktop-style text.

---

# 11. Responsive Design

Primary target: 1920 × 1080.

Also support:
- 1366 × 768.
- 1600 × 900.
- 3840 × 2160.

Use flexible layouts.

Keep important elements inside television safe areas.

Avoid scrollbars unless they are intentionally part of a content view.

Use horizontal scrolling for content rows.

---

# 12. Performance Requirements

HomeTV will run on an older HP laptop with 4 GB RAM and an HDD.

Performance is critical.

Requirements:
- Keep animations lightweight.
- Avoid unnecessary background processes.
- Lazy-load artwork.
- Avoid excessive DOM elements.
- Avoid unnecessary blur layers.
- Avoid memory-heavy libraries.
- Keep frontend dependencies minimal.
- Use efficient image sizes.
- Avoid constant polling.
- Clean up event listeners and timers.

Provide a reduced-effects mode for weaker hardware.

---

# 13. Accessibility and Reliability

- Maintain high text contrast.
- Support keyboard navigation.
- Support remote navigation.
- Make focus states visible.
- Provide loading indicators.
- Provide useful error messages.
- Handle missing applications.
- Handle unexpected backend errors.
- Never leave the user trapped in a dialog.
- Always provide a way back to HomeTV.

---

# 14. Final Design Standard

HomeTV must feel like a polished consumer Smart TV operating system.

It should not look like:
- A generic website.
- A desktop application with a television skin.
- A collection of rectangular buttons.
- A basic Kodi theme.

It should feel like a unified entertainment environment.

The Liquid Glass effect should be elegant and restrained.

Prioritize cinematic content, intuitive remote navigation, clear focus states, smooth transitions and excellent performance.

**The final experience should make the user feel that HomeTV is a purpose-built Smart TV operating system.**