<div align="center">

# TRIDENT TWEAKER

**Edit your NUX Trident (NME-5) from an Android phone or tablet. No PC needed.**

[![Download APK](https://img.shields.io/badge/Download-Android%20APK%20v1.0.0-3DDC84?logo=android&logoColor=white)](../../releases/latest)
![Version](https://img.shields.io/badge/version-1.0.0-3B82F6)
![License](https://img.shields.io/badge/license-MIT-blue)

<img src="docs/screenshots/00-hero-trident-phone.webp" alt="NUX Trident connected to Trident Tweaker on Android phone" width="860">

</div>

> **Not affiliated with NUX.** This is an independent, open-source community project. It is not made, endorsed or sponsored by NUX or Cherub Technology Co., Ltd. See the [disclaimer](#disclaimer).

## Why this exists

Editing a NUX Trident normally needs a computer. Trident Tweaker lets guitarists edit presets, amps, cabinets and effects straight from a phone or tablet over a USB OTG cable, at home, at rehearsal or on stage.

## Features

- Live two-way sync over USB: turn a knob in the app and the unit changes, and the other way round.
- Full block and model editing: NR, BST, FX, S/R, AMP, CAB (including Custom IR `Level`, `Low Cut`, `High Cut`), EQ, MOD, DLY, RVB.
- Global controls synced over MIDI CC: Patch Level (`PL`), Expression Volume, Bank Mode, Tap Tempo, and hardware ping.
- **Smart Tone (Beta)**: natural-language tone generator (English & Indonesian prompts, English output) with 162-entry Knowledge Base, Push-to-Talk voice input on Android, KB auto-correction, and artist backdrops.
- **Community Presets**: responsive Grid/List browser with search, sort, genre filter, pagination, custom IR sharing (`.wav` auto-trimmed & deduplicated), Google OAuth / Email sign-in, ratings, reactions, threaded comments, and reporting.
- Automatic backup before every write, plus manual backup and restore.
- Reconnect handling: unplug the cable and a popup tells you; unsaved edits are kept as a local draft and never written to the device until you press Save.
- Touch-first studio UI: red-on-top + deep blue studio theme, vertical signal chain in landscape mode, large knobs, fine-adjust by long press, cross-device Android haptic feedback.

## Screenshots

| Connect | Model picker |
|---|---|
| <img src="docs/screenshots/01-connect.png" width="300"> | <img src="docs/screenshots/03-model-picker.png" width="300"> |

| Phone portrait | Smart Tone (Artist Backdrop) | Community Presets | Phone landscape |
|---|---|---|---|
| <img src="docs/screenshots/05-editor-phone.png" width="200"> | <img src="docs/screenshots/09-smart-tone-phone.png" width="200"> | <img src="docs/screenshots/08-community-phone.png" width="200"> | <img src="docs/screenshots/07-editor-phone-landscape.png" width="300"> |

## Install (Android)

1. Download the APK from the [latest release](../../releases/latest):
   - **Universal (Recommended for most users):** [`TridentTweaker-1.0.0-universal.apk`](../../releases/latest/download/TridentTweaker-1.0.0-universal.apk)
   - **Slim ABI-specific builds:** `arm64-v8a` (most modern phones), `armeabi-v7a`, `x86`, `x86_64`
2. Open it on your device and allow "Install unknown apps" for your browser or file manager when asked.
3. Plug the Trident into your phone or tablet with a USB-C OTG cable, power the unit on, and open the app.

Requires Android 7.0 (API 24) or newer with USB host support. The APK is **debug-signed** for sideloading; it is not a Play Store build. Verify the download with the SHA-256 in the release notes.

### Tested hardware

- **Lenovo Tab TB321FU** (Android 16) with a real NUX Trident over USB OTG: connect, read presets, and live editing.
- **Xiaomi 14T Pro** (`2407FPN8EG`, Android 16): native APK UI, portrait/landscape orientation lock, bottom navigation, and menus verified on device.

Other phones, tablets and firmware versions are untested. Reports are welcome via issues.

## Build from source

Prerequisites: Node.js 20+, Rust, Android SDK + NDK (for the APK). Details in [docs/android.md](docs/android.md).

```bash
npm install
npm run dev          # web dev server
npm run typecheck
npm test             # unit tests
```

Android debug APK (PowerShell):

```powershell
$env:VITE_PLATFORM_TARGET = "android"
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\<your-ndk-version>"
npx tauri android build --debug --target aarch64
```

The APK is written to `src-tauri/gen/android/app/build/outputs/apk/universal/debug/`.

## Project layout

| Path | What it is |
|---|---|
| `ui/` | React + Tailwind interface |
| `device/` | MIDI adapters (Android native, Web MIDI, mock) and protocol codec |
| `core/` | Parameter schema and validation |
| `matching/` | Tone matching and tweak planner |
| `src-tauri/` | Tauri 2 shell and the Kotlin Android bridge |
| `docs/` | Protocol notes, Android guide, progress log |

## Safety

- Writes to the device only happen when you press Save, after a backup.
- Parameter values are clamped to the schema ranges.
- Device facts come from `docs/protocol/`. Anything not verified on hardware is marked as such.
- API keys are never stored in client code and are never committed.

## Contributing

Issues and pull requests are welcome. Please run `npm run typecheck` and `npm test` first.

## License

Dual-licensed under [MIT](LICENSE) or [Apache 2.0](LICENSE-APACHE).

## Disclaimer

This is an unofficial, independent, community-developed project created strictly for interoperability (enabling mobile control and extra utility features for the NUX Trident hardware).

It is **not** affiliated with, endorsed by, or sponsored by NUX or Cherub Technology Co., Ltd. All trademarks, product names, and brand names mentioned belong to their respective owners.

No proprietary binaries, firmware, or copyrighted visual assets from the official NUX software are distributed in this repository. Use at your own risk.
