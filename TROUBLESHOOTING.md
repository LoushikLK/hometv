# HomeTV Troubleshooting

## Kodi does not launch
- **Error: "Kodi is not installed on this system"**
  Install Kodi on Debian/Ubuntu: `sudo apt-get install kodi`.
- **Focus does not return after Kodi exits**
  Ensure a lightweight window manager (`openbox`) is running via `scripts/launch.sh`, and check `~/.local/state/hometv/hometv.log`.

## Chromium / OTT Streaming (Netflix, Prime Video, YouTube)
- **DRM / Widevine / HD playback**
  Chromium on Linux may not include Widevine CDM or hardware-accelerated H.264/HEVC codecs out of the box depending on your distribution. Netflix and Prime Video playback quality (SD vs HD) depends on your installed browser, Widevine support, and service policies.
- **Returning from Chromium**
  Close Chromium (`Alt+F4` or remote Back/Exit mapping) to return to HomeTV; `AppManager` detects the exit and restores HomeTV fullscreen focus.

## Bluetooth Remote Not Working
- Verify `bluetooth.service` is active: `systemctl status bluetooth`.
- Check paired & connected state in **Settings → Bluetooth** or `bluetoothctl info <MAC>`.
- Open **Settings → Remote Control** and test which keys arrive in the **Remote Key Tester**.

## Audio Controls Unavailable
- HomeTV checks `pactl` (PulseAudio / PipeWire-Pulse), `wpctl` (PipeWire), and `amixer` (ALSA).
- Install `pulseaudio-utils` or `wireplumber` if none are present.

## Sluggish UI on 4 GB RAM / Integrated Graphics
- Enable **Settings → Display → Low-Effects Mode** to disable CSS `backdrop-filter` blur and reduce transition durations.
