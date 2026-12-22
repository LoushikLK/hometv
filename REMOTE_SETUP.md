# Remote Control Setup (Samsung Bluetooth Smart Remote & HID)

HomeTV uses standard Linux HID keyboard/consumer-control events delivered through WebKitGTK/Wails rather than proprietary pairing protocols.

## 1. Supported Navigation Keys

| Action | Default Keys |
| :--- | :--- |
| Move Focus | `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight` |
| Select / OK | `Enter`, `NumpadEnter`, `Select` |
| Back | `Escape`, `Backspace`, `BrowserBack`, `GoBack` |
| Home | `Home`, `BrowserHome` |
| Playback | `MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack` |
| Volume | `AudioVolumeUp`, `AudioVolumeDown`, `AudioVolumeMute` |

## 2. Pairing a Samsung Bluetooth Remote with BlueZ

1. Put your Samsung Smart Remote into pairing mode (typically holding **Return + Play/Pause** for 3–5 seconds; check your remote model).
2. Run `bluetoothctl` on your Linux machine:

```bash
bluetoothctl
power on
agent on
default-agent
scan on
```

3. When your remote appears (e.g., `AA:BB:CC:DD:EE:FF Samsung Smart Control`):

```bash
pair AA:BB:CC:DD:EE:FF
trust AA:BB:CC:DD:EE:FF
connect AA:BB:CC:DD:EE:FF
scan off
quit
```

## 3. Testing Remote Keys in HomeTV

1. Open **Settings → Remote Control** in HomeTV.
2. Focus **Remote Key Tester** and press buttons on your remote.
3. The exact `key` and `code` received by HomeTV will appear on screen, along with any `/dev/input/event*` devices detected in `/proc/bus/input/devices`.

> Note: Not every Samsung Smart Remote model exposes all media or volume keys over standard Bluetooth HID without model-specific udev/hwdb keymaps. Use the Remote Key Tester to verify which keys your remote sends.
