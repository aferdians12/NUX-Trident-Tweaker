# Changelog

## 1.0.1
- **UI enhancement**
- **Minor fix**
- **Signal chain order bug fix**
- **Security & performance:** Android WebView/updater hardening, Supabase RLS tightening, lazy-loaded Tone KB (`-448 kB` startup bundle), Community pagination, and IR orphan cleanup.

## 1.0.0
### Highlights
- **Smart Tone (Beta)**: Built-in tone assistant powered by a 162-entry English & Indonesian Knowledge Base (auto-refreshed in the background), Push-to-Talk voice input on Android, KB auto-correction, Siri-style animated loading, and artist backdrop visuals.
- **Studio Theme & Landscape Layout**: Modern red-on-top + deep blue studio gradient across the app and Connect screen. Landscape mode displays a vertical signal chain sidebar with an inline Studio editor.
- **Custom IR & Patch Level Sync**: Fixed Custom IR (`USER` / `CAB model 29`) 3-knob layout (`Level`, `Low Cut`, `High Cut`) on rows `49–51`, and wired two-way MIDI CC sync for Patch Level (`PL`), Expression Volume, Bank Mode, Tap Tempo, and hardware ping.
- **Community Presets Grid**: Compact Grid/List view toggle, sorting (`Recent`, `A–Z`, `Rating`), genre filter, and pagination with Load More & Back to Top.
- **Cross-Device Haptics**: Native Android `Vibrator` / `VibrationEffect` haptic feedback fix for Samsung Galaxy Z Flip and other devices.
- **Unified Hardware Adapter**: Single authoritative schema & clamping layer guaranteeing valid NUX Trident presets across Studio and Smart Tone.

### Improvements
- Reordered top bar controls: Connection → Notifications Bell → Settings.
- Formatted in-app Update Notification changelog with clean headings, bullets, and highlights.
- Added standalone MCP bridge (`scripts/tone-kb-mcp/`) and automated weekly Knowledge Base sync workflow.

## 0.1.3-beta
- Responsive Library layout & system font scaling fix: fluid containers, wrapping toolbars and card action bars, full-width `Saved Presets` | `Community` tab bar, `90dvh` scrollable modals, and clamped Android WebView `textZoom` (`85–115`) for narrow phones (`320px+`) and enlarged system fonts.

## 0.1.2-beta
- Clean 96-slot Preset Manager cards (`01A–32C`) with `Amp → Cab` subtitles.
- Streamlined English-only Settings (removed Simple View and Language selector).

## 0.1.1-beta
- Community Presets (Beta): share & load presets + custom IRs (`.wav` auto-trimmed & SHA-256 deduplicated), Google OAuth & Email login, 1–5 star ratings, emoji reactions, threaded comment replies, Notifications Bell, and custom IR copyright agreement/reporting.
- Live hardware sync when loading Community presets to Trident, Replace Patch confirmation + auto-return to Editor.
- In-app update checker with direct Android APK download & install.
- Android Back button navigation & exit confirmation, conditional Power Amp tube graphic.

## 0.1.0-beta
- First public beta: native Android app (Tauri 2) with USB OTG MIDI, live two-way sync, preset editing, backup/restore.
- Connect popup with automatic reconnect prompt when the cable is unplugged.
- AI Chat and Tone Match (beta); guitar is chosen once and remembered.
- Settings: About section with beta notice, open-source and no-association disclaimers.
- Removed the unused BPM field.