# Trident Tweaker — Android PWA & Mobile Controller Guide

> **Update:** the app now ships as a native Tauri 2 Android app that talks to the Trident through the Android MIDI API. The PWA/Web MIDI notes below are kept for reference; Chrome on Android may block SysEx permission, which is why the native app exists.


## Overview
Trident Tweaker runs on Android as an **editor-first, installable Progressive Web App (PWA)** over Google Chrome + Web MIDI (USB OTG), reusing the exact same Zod parameter schema, `DeviceAdapter` / `TridentMidiAdapter` protocol codec, and `useEditorStore` (`loadPatchIntoEditor`) as the desktop app.

---

## Tested Environments & Status
| Device / Environment | OS / Browser | Status |
|---|---|---|
| **Xiaomi 14T Pro (`2407FPN8EG`)** | Android **16** · Native Tauri 2 APK | Native APK UI, portrait/landscape orientation lock, sticky bottom nav, and menus verified on device |
| **Lenovo Tab (`TB321FU`)** | Android **16** · Native Tauri 2 APK | USB OTG + NUX Trident hardware MIDI verified (read active preset, scan slots, live two-way edit) |
| **Desktop / CI (Playwright Chromium)** | Portrait `390×844` & Landscape `844×390` | Verified offline PWA, touch UI, reliability flows, and performance budgets in Mock Mode |

---

## Feature Tiers (`config/platform.android.ts`)
- **CORE (always enabled)**: connect/reconnect, read presets, preset list & switching, full block & model editing, live two-way sync, bypass, signal chain view, save to slot, rename, undo/redo, dirty state & "Unsaved changes", auto-backup before write, manual backup/restore, Mock Mode.
- **LIGHT (lazy-loaded, independently switchable in Settings)**:
  - **Tone Tweaker (Light)**: offline keyword mode / cloud proxy, quick chips, diff preview, Confirm & Apply, Undo (no local LLM, no embeddings).
  - **GuitarGate (Light)**: preloaded owner PRS SE guitars (`data/guitars/lite-guitars.json`), pickup positions, Skip, quick questionnaire, capped toggleable compensation.
  - **Match Tone (Light)**: lazy-fetched `public/tonedb-lite.json` (**44.6 KB**, 114 bands), typo-tolerant search (no embeddings/vectors).
  - **Patch Sharing**: export/import patch JSON via Android Share Sheet (`navigator.share`), validated with `PresetSchema`.
- **OFF on Android** (tree-shaken when `VITE_PLATFORM_TARGET=android`; shows `"Available on desktop"` if opened directly): Closed-Loop & USB audio capture, NAM runtime, web research/scraping, full SQLite database, local LLM.

---

## Install & Local Testing Steps (Android Chrome)
1. **Production / Hosted HTTPS**: Open the HTTPS URL in **Google Chrome for Android** → tap `⋮` → **Install app / Add to Home screen**.
2. **Local PC → Android via ADB Reverse** (required for `http://localhost:5173` secure context):
   ```bash
   npm run build
   npm run preview -- --port 5173 --host 127.0.0.1
   adb reverse tcp:5173 tcp:5173
   ```
   Open `http://localhost:5173` in Chrome on the Android device.
3. **Connect NUX Trident**:
   - Connect the Trident to your phone/tablet using a data-capable **USB OTG** cable/adapter and power the Trident on.
   - Open **Settings → Connection check** to verify `Web MIDI available: Yes`, `SysEx permission: granted`, Trident port detection, and `0x62` handshake reply (use **Export connection report** if troubleshooting).
   - Start with **Connect Read-Only (Step 1)**, then switch to **Connect Live Sync (Write)**.

---

## Performance & Quality Report (Phase 6)
Measured on Playwright mobile viewport (`390×844`) with 4× CPU throttling (mid-range phone simulation):
- **Cold start to usable editor (`01A` loaded)**: **`1,230 ms`** (budget: `< 2,500 ms`).
- **JS Bundle sizes (`vite build`)**:
  - Before lazy-splitting: `1,249.37 kB` (`293.35 kB` gzip)
  - After feature code-splitting: `944.55 kB` (`213.18 kB` gzip)
  - Android `CORE_ONLY` (`VITE_PLATFORM_TARGET=android VITE_CORE_ONLY=true`): **`880.26 kB`** (`192.23 kB` gzip, `1,685` modules; all `OFF` and `LIGHT` chunks absent).
- **Memory & Leak Check**:
  - Idle heap: **`38.1 MB`**
  - Before 200 patch switches: **`65.9 MB`** → After 200 switches: **`27.4 MB`** (no memory leak).
- **Battery & Accessibility**:
  - Hardware polling (`pollTimer`) and reconnect timers pause automatically when `document.visibilityState === "hidden"` (screen off / background).
  - Knobs include TalkBack `aria-label` + `aria-valuetext` (value + unit), `48 dp`+ touch targets, `-`/`+` nudges, tap-to-type, `6 px` drag activation threshold, and **Low power mode** (Classic skin, zero animations, lazy extras off).

---

## Known Limitations
- **USB OTG / Web MIDI on Android**: Physical NUX Trident behavior over Android Chrome Web MIDI is **UNVERIFIED** until tested on your phone/tablet + OTG cable. If Android Chrome shows Web MIDI or USB stability limits, Phase 4 (Capacitor/Kotlin `AndroidMidiAdapter` or Tauri 2 Android) can be enabled behind `DeviceAdapter`.
- **Browser requirement**: Web MIDI with SysEx requires **Google Chrome** on Android over HTTPS or `localhost` (Firefox/in-app browsers are unsupported).
