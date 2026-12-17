# NUX Trident Protocol — Unknowns & Hardware Verification List

This document tracks every protocol detail that is currently **`INFERRED`** or **`UNVERIFIED`** from static analysis of `Trident.exe` v2.0.1 and must be verified on real NUX Trident hardware using the Capture-and-Diff Validation Kit (`capture-kit/`).

---

## Priority 1 — Essential for Read-Only & Live Editor

| # | Area | Status | What Is Unknown | How to Verify on Hardware |
|---|---|---|---|---|
| 1 | **USB VID / PID & Exact MIDI Port Name** | `UNVERIFIED` | Exact USB Vendor ID, Product ID, and exact Windows/macOS MIDI port strings (e.g., `"NUX Trident"`, `"Trident MIDI"`, `"NUX NME-5"`). | Check Windows Device Manager / `MIDI-OX` port list when Trident is connected via USB. |
| 2 | **Factory-Default 136-Byte MIDI CC Table (`0x0F 0x02`)** | `UNVERIFIED` | `Trident.exe` does not hardcode static CC numbers; it reads the 136-byte table from the device via `F0 43 58 70 0F 00 F7` at connect time. | Capture the `0F 00` → `0F 02` exchange during app startup; run `diff_capture.py` to populate `defaultMidiCC` in `parameters.json`. |
| 3 | **Initial Probe (`0x43d930`) & Handshake (`0x62 0x01`) Reply** | `INFERRED` | Exact payload bytes of the initial probe (`0x43d930`) and the device's reply to `62 01` (firmware version encoding). | Capture the first 2 seconds of USB MIDI traffic right after opening `Trident.exe`. |
| 4 | **Exact Padding Lengths of Read Requests (`0x0B 00`, `0x09 00`, `0x6C 00`)** | `INFERRED` | `0x43e970` (`0B 00`) and `0x440e20` (`09 00`) zero-pad several trailing bytes before `F7` (15-byte frame). Confirm exact byte count required by firmware. | Capture one `0B 00` and one `09 00` request/reply pair. |
| 5 | **Model ID Base (0-based vs 1-based) on Wire** | `INFERRED` | UI model names are 1-based (`1. JAZZ CLEAN` .. `28. STAGEMAN`), and `0x447c5a` (`dec al`) strongly suggests 1-based IDs (`1..28`) on wire. Confirm for all 10 blocks (especially `CAB` `USER` IR slots > 28). | Switch Amp `1 -> 2 -> 3`, Cab `1 -> 2 -> USER`, Boost `1 -> 2`, Mod `1 -> 2` while capturing MIDI CC. |

---

## Priority 2 — Complete Parameter & Preset Blob Mapping

| # | Area | Status | What Is Unknown | How to Verify on Hardware |
|---|---|---|---|---|
| 6 | **182-Byte `"TR02"` Blob Byte-to-Parameter Map** | `INFERRED` | Confirmed: `0x00..0x03` = `"TR02"`, `0x58..0x6F` = 12×16-bit EQ words, `0x9F..0xAE` = 16-char ASCII preset name, `bit 6` = bypass. Exact byte offsets for every knob in `0x0E..0x57` and `0x70..0x9E` need confirmation. | Export a baseline `.tridentpatch`, change one knob at a time (e.g., Amp Gain `0 -> 50 -> 100`), export again, and diff with `diff_capture.py`. |
| 7 | **Parameter Physical Units & Scaling Curves** | `UNVERIFIED` | Exact mapping from raw `0..100` (or 14-bit EQ `0..16383`) to physical units: Cab Low Cut (`20Hz..1kHz` log vs linear?), High Cut (`5kHz..20kHz`), Cab Level (`-12dB..+12dB`), Delay Time (`ms` / tempo sync subdivisions), Para EQ frequency/Q/gain. | Sweep each knob `0 -> 25 -> 50 -> 75 -> 100` and record the UI display value alongside the MIDI CC value. |
| 8 | **Amp Input Jack (`elementType=10`) & Special Controls** | `INFERRED` | `elementType=10` (`Input_Line_*` with 2 or 8 images on Plexi/Bassman/Hiwire/Twin) uses `knobIndex=1`, `parameter1=0, parameter2=0`. Exact enum values (`0..1` vs `0..7`) need capture. | Click through input jack positions on `10. PLEXI 100W` and `2. DELUXE RVB` while capturing CC. |
| 9 | **Cab Block Parameters (`Cab Knob 1..5`)** | `INFERRED` | `Cab Knob 1..5` are inferred from `NuxCabinetParameterPanel` strings (`Level`, `Low Cut`, `High Cut`, `Mic Type`, `Mic Position`). Confirm exact knob index order `1..5`. | Move Cab Level, Low Cut, High Cut, Mic Type, and Mic Position one at a time while capturing CC. |

---

## Priority 3 — Global Settings, Save/Write Commands & IR Transfer

| # | Area | Status | What Is Unknown | How to Verify on Hardware |
|---|---|---|---|---|
| 10 | **USB / Global Settings (`0x14`, 25 B) & Status (`0x15`, 3 B)** | `INFERRED` | Exact byte offsets for Recording Level, Playback Level, Routing Mode (Normal/Reamp/Dry Out), Cab Sim, Dry/Wet, Firmware version string (`CPU1`/`CPU2`). | Toggle one USB Setting at a time in Settings panel while capturing `14 01` SysEx. |
| 11 | **Secondary SysEx Commands (`0x03`, `0x06`, `0x07`, `0x08`, `0x12`, `0x13`, `0x16`, `0x17`, `0x18`, `0x19`, `0x75`)** | `INFERRED` | Exact semantic meaning and payload fields of each command (likely: Save, Save As, Delete IR, Drum/Loop state, Global EQ/Output, Factory Reset, Tuner/Mode). | Trigger each action (Save, Drum/Loop, Settings) once while capturing SysEx. |
| 12 | **IR Transfer Chunk Framing (`0x10` / `0x6A`) & 1,200-Byte Trailer** | `INFERRED` | Exact chunk header (4-byte struct passed to `0x43d100` at `0x442620`) and purpose of the `1,200`-byte (`0x4B0`) trailer at `.tridentpatch` offset `0x210A..0x25B9`. | Capture a single IR import/export or export a `.tridentpatch` with a known WAV IR and inspect with `parse_tridentpatch.py`. |
