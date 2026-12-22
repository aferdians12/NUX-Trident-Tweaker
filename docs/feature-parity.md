# NUX Trident Tweaker — Feature & Hardware Parity Matrix

## Read-Only Firmware Archive Audit
- **Inspected archive:** `NUX_Trident_Firmware_V2.0.1_Windows.zip` (read-only listing; **no proprietary binaries copied into this repo**).
- **Archive contents:**
  - `Firmware_NUX_Trident_Windows_V2.0.1/NUX Device Updater.exe` (4,625,000 bytes)
  - `Firmware_NUX_Trident_Windows_V2.0.1/TRIDENT_V2.0.1.bin` (52,535,827 bytes, firmware image — requires live USB-C capture for unconfirmed offsets)
- **Authoritative protocol references in repo:** `docs/protocol/PROTOCOL.md`, `docs/protocol/parameters.json`, `docs/protocol/models.json`, `docs/protocol/UNKNOWNS.md`.

## Parity Matrix

| Feature / Parameter | Status | Details & Evidence |
|---|---|---|
| 10-Block Signal Chain (`NG`, `BST`, `FX`, `SR`, `AMP`, `CAB`, `EQ`, `MOD`, `DLY`, `RVB`) | **Done** | Single-slot permutation enforced by `PresetSchema` & `tridentHardwareAdapter.ts`. SysEx `0x0D`. |
| Patch Level (`PL` slider, `0..100%`) | **Done** | Fixed: `useEditorStore.setPatchLevel` now sends live MIDI CC row `99` (`CONFIRMED`) via `TridentMidiAdapter.setPatchLevel`, handles incoming CC row `99`, and encodes `blob[0xB4]` on preset save. |
| DLY/RVB Routing (`Serial` / `Parallel`) | **Partial** | Wired to MIDI CC row `98` (`INFERRED` in `parameters.json`; requires Experimental Writes until live USB-C capture confirms). |
| Stock CAB (`1..28`) | **Done** | `knob1` Mic Type (`0..3`), `knob2` Mic Position (`0..2`), `knob3` Level (`0..100` → `-12.0..+12.0 dB`), `knob4` Low Cut (`0..100` → `20 Hz..1 kHz`), `knob5` High Cut (`0..100` → `5.0..20.0 kHz`). |
| Custom / User IR (`CAB modelId >= 29`) | **Done** | Fixed: `decodeWirePresetBlobDetailed` & incoming CC row `48` now normalize `rawModelId >= 29` to `modelId = 29` (`USER`) instead of resetting to `JAZZ 212`; `Mic Type`/`Mic Position` UI & CC writes are skipped for `modelId === 29`. |
| Live Block Bypass (`CC rows 0..9`) | **Done** | `CONFIRMED` (`SR` Enable row `3` is `INFERRED`). |
| EQ (`7-BAND` / `PARA EQ` 14-bit words) | **Done** | Confirmed `0x58..0x6F` wire encoding/decoding. |
| Preset Name (`16 B ASCII @ +0x9F..+0xAE`) | **Done** | Confirmed read/write in `protocol-codec.ts`. |
| Smart Tone Hardware Validation | **Done** | Passes through `tridentHardwareAdapter.ts` (`validatePreset`, `clampBlockParams`, `applyToneDelta`). |
| Live USB-C Capture Confirmations | **Missing** | Items tracked in `docs/protocol/UNKNOWNS.md`: factory default `0x0F` CC table bytes, exact `0x14` global settings offsets, `0x10`/`0x6A` IR audio chunk header. |

---

## Non-Effect Firmware Function Inventory Matrix

Tags:
- **`firmware-confirmed`** — Verified from static analysis of official `Trident.exe v2.0.1` (`docs/protocol/PROTOCOL.md`).
- **`codebase-matched`** — Implemented and wired in `device/` / `ui/` of this repository.
- **`needs-USB-capture`** — Byte offsets, enums, or reply formats not fully determined statically; require live USB-C MIDI capture (`docs/protocol/capture-kit/`).

| Domain | Function / Command | Wire Format / Details | Confidence Tag | Codebase Status |
|---|---|---|---|---|
| **SysEx Handshake** | Host version announcement (`0x62`) | `F0 43 58 70 62 01 v0 v1 v2 v3 00 00 00 00 F7` | `firmware-confirmed` + `codebase-matched` | Implemented in `TridentReadRequests.handshakeVersion()`; reply bytes `needs-USB-capture`. |
| **Keep-Alive / Ping** | Presence check (`0x7C`) | `F0 43 58 70 7C 00 F7` → `7C 02 ...` | `needs-USB-capture` | Defined in `TridentReadRequests.ping()`; reply payload unconfirmed. |
| **Device Notifications** | Unsolicited pedal events (`0x7E 02`) | 15 B: `7E 02 <event> <subcmd> <arg0..5> F7` (`0x03`, `0x0B`, `0x0C`, `0x0D`, `0x13`, `0x14`, `0x18`, `0x19`, `0x6C`, `0x7B`) | `firmware-confirmed` + `codebase-matched` | Parsed in `protocol-codec.ts` & `trident-midi-adapter.ts`. |
| **Preset / Bank Management** | Select preset (`PC`) | `C0 <slot>` (`0x00..0x5F`, 96 slots: Banks `01A..32C`) | `firmware-confirmed` + `codebase-matched` | Done (`selectPreset`). |
| **Preset / Bank Management** | Read / Write preset by slot (`0x0B`) | `0B 00 <slot> ...` / `0B 01 <slot> <182 B blob>` | `firmware-confirmed` + `codebase-matched` | Done (`readPreset`, `writePreset` with auto-backup). |
| **Preset / Bank Management** | Read active edit buffer (`0x0C`) | `0C 00` → `0C 02 <slot> <182 B blob>` | `firmware-confirmed` + `codebase-matched` | Done (`getActiveSnapshot`). |
| **Preset / Bank Management** | Preset slot actions (`0x06`, `0x07`, `0x08`) | Save/Copy/Store (`0x06`), Rename/Op (`0x07`), Clear/Delete (`0x08`) | `needs-USB-capture` | Listed in `CMD_NAMES`; not sent by app. |
| **Preset / Bank Management** | User vs Factory selector (`CC row 103`) | `0 = Factory`, `1 = User` | `needs-USB-capture` | Enum defined in `parameters.json`; live CC toggle not wired. |
| **Signal Chain Order** | Read / Write block permutation (`0x0D`) | `0D 00` / `0D 01 <10 B indices 0..9>` | `firmware-confirmed` + `codebase-matched` | Done (`setSignalOrder`). |
| **MIDI CC Table** | Custom MIDI CC map (`0x0F`) | `0F 00` / `0F 01 <136 B>` (104 active rows) | `firmware-confirmed` + `codebase-matched` | Read synced on connect (`ccTable`). Factory-default bytes `needs-USB-capture`. |
| **Patch Level** | Master preset volume (`CC row 99`) | `0..100` (`%`), also `blob[0xB4]` | `firmware-confirmed` + `codebase-matched` | Fixed: wired two-way via `setPatchLevel` + inbound CC row `99`. |
| **Scene / Snapshot / Routing** | DLY/RVB Routing (`CC row 98`) | `0 = Serial`, `1 = Parallel` | `needs-USB-capture` + `codebase-matched` | Wired via `setDlyRvbRouting` (gated by `experimentalWrites`). |
| **Scene / Snapshot / Routing** | Dual-byte / routing state (`0x03`) | `03 00` / `03 01 <b0> <b1>` | `needs-USB-capture` | Defined in `SYSEX_CMD.DUAL_STATE`; UI not exposed. |
| **Expression Pedal** | Exp Volume (`CC row 100`) | `0..100` (`%`) | `needs-USB-capture` | Row present in `parameters.json`; no dedicated UI control yet. |
| **Footswitch & Drum / Looper** | Drum/Loop state (`0x18` 3 B, `0x19` 8 B) | `18 00/01`, `19 00/01` + `7E 02 18/19 03` inline updates | `needs-USB-capture` | Command IDs defined in `SYSEX_CMD`; byte layout unverified. |
| **Footswitch & Edit State** | Current Edit Block (`CC row 101`), Para Follow (`CC row 102`) | `0..9` block enum; `0 = OFF`, `1 = ON` | `needs-USB-capture` | Defined in `parameters.json`; not exposed in UI. |
| **Global I/O & USB Audio Routing** | USB & Global Settings (`0x14`, 25 B 7-bit packed) | Recording/Playback level, Normal/Reamp/Dry Out, Cab Sim, Dry/Wet | `firmware-confirmed` (framing) / `needs-USB-capture` (offsets) | Read-only forbidden-write guard (`FORBIDDEN_WRITE_CMDS`); exact byte offsets unverified. |
| **Global Settings Group B & Status** | Group B (`0x13`), FW/Global Status (`0x15`, 3 B) | `13 00` / `15 00` | `needs-USB-capture` | `getDeviceStatus()` defined; `0x15` writes blocked by `FORBIDDEN_WRITE_CMDS`. |
| **System / Factory / Calibration** | Boot pic (`0x12`), Factory Reset (`0x16`), Calibration (`0x17`), Mode (`0x75`) | System-level writes | `needs-USB-capture` | Permanently blocked in `FORBIDDEN_WRITE_CMDS` for hardware safety. |
| **Tuner** | Hardware Tuner mode entry/exit & pitch readout | Suspected under `0x03` / `0x75` / `7E 02 7B 00` | `needs-USB-capture` | No verified MIDI/SysEx command yet; not exposed in app. |
| **Tap Tempo** | Global / Delay BPM Tap Tempo | Delay Time (`DLY Knob 2`, `CC row 89`, `ms/sync`); no dedicated global Tap CC confirmed | `needs-USB-capture` | Not exposed as global button; controlled via Delay Time parameter. |
| **Custom IR Transfer** | Preset IR Name (`0x09`), Collection IR Name (`0x6C`), IR Audio Data (`0x10`, `0x6A`) | `0x09`/`0x6C`: 54 B 7-bit packed → 36 B (`flag + char[32]`). `0x10`/`0x6A`: 2048 B chunks. | `firmware-confirmed` (`0x09`/`0x6C`) / `needs-USB-capture` (`0x10`/`0x6A` header) | Name read/write implemented; audio chunk upload kept export-only for official NUX editor until capture confirms chunk header. |
