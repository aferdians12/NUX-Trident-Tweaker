# NUX Trident (NME-5) Communication Protocol Specification

> **Status**: Evidence-backed static analysis of `Trident.exe` v2.0.1 (Cherub Technology Co., Ltd., compiled `2024-06-27T08:26:36Z`, 32-bit x86 native JUCE/C++ PE).
> Every protocol fact below is tagged with its confidence level (`CONFIRMED`, `INFERRED`, or `UNVERIFIED`) and exact binary evidence.
> **Read-only scope**: This document specifies the wire protocol so a read-only `DeviceAdapter` can be implemented without extra research. Do not send write commands (`op = 0x01`) until hardware captures confirm all field offsets.

---

## 1. Transport Layer

| Property | Value | Confidence | Evidence |
|---|---|---|---|
| **Transport** | Standard **USB MIDI** via Windows Multimedia API (`WINMM.dll`: `midiInOpen`, `midiOutOpen`, `midiOutShortMsg`, `midiOutLongMsg`, `midiInAddBuffer`) | `CONFIRMED` | `Trident.exe` PE Import Directory (`WINMM.dll`, 25 imports; no `hid.dll` or `setupapi.dll`) |
| **USB VID / PID** | *Not hardcoded in `Trident.exe`* (OS enumerates class-compliant USB MIDI port) | `UNVERIFIED` | Enumerated via `midiInGetDevCapsW` / `midiOutGetDevCapsW` (`0x531444`, `0x5321b9`) |
| **Port Name Matching** | Matches MIDI port name containing `"Trident"` / internal model string `"NUX NME-5"` | `CONFIRMED` | `Trident.exe:VA=0x89dff0` (`MidiIO` init struct: `"Trident\0"`), `VA=0x89d4a0` (`"NUX NME-5"`) |
| **SysEx Timeout** | `1000 ms` (`0x3E8`) per request-reply transaction (retry/init timeouts `2000 ms`, `10000 ms`) | `CONFIRMED` | `0x43d374` (`push 0x3e8`), `0x89dff0` (`0x03e8`, `0x07d0`, `0x2710`) |
| **WinUsb / libusb Strings** | Present in `.rdata` (13 / 43 occurrences) but not imported by `NuxMidi`; likely static JUCE/DFU remnants | `INFERRED` | PE Import Directory has no `winusb.dll` or `libusb` imports |

---

## 2. Message Framing

The NUX Trident uses **three** standard MIDI message classes over USB MIDI:

1. **Vendor SysEx (`F0 43 58 70 ... F7`)** — Configuration, preset dump/write, IR transfer, global settings, and device event notifications.
2. **Control Change (`Bn <cc> <val>`)** — Live parameter edits and block bypass toggles (3 bytes).
3. **Program Change (`C0 <slot>`)** — Live preset slot selection (2 bytes).

### 2.1 SysEx Message Structure (`CONFIRMED`)

Evidence: `NuxMidiTransmission` (`0x43d250..0x444b5c`) and `sendSysExWithReply` (`0x798510`).

```
+------+------+------+------+------+------+--------------------+------+
| 0xF0 | 0x43 | 0x58 | 0x70 | CMD  |  OP  |  PAYLOAD (0..N B)  | 0xF7 |
+------+------+------+------+------+------+--------------------+------+
  byte0  byte1  byte2  byte3  byte4  byte5  byte6 .. byte(5+N)   last
```

| Byte | Value | Meaning | Confidence | Evidence |
|---|---|---|---|---|
| `0` | `0xF0` | MIDI SysEx Start | `CONFIRMED` | `0x43d2e7` (`0x705843f0` LE), `0x798549` |
| `1..2` | `0x43 0x58` | Cherub / NUX Manufacturer Header | `CONFIRMED` | 42 occurrences of `0x705843f0` in `.text` |
| `3` | `0x70` | **NUX Trident (NME-5) Device ID** | `CONFIRMED` | `0x43d2e7` (`0x705843f0` LE) |
| `4` | `CMD` | Command ID (see Section 4) | `CONFIRMED` | `0x43d2f1`, `0x43eb38`, etc. |
| `5` | `OP` | Operation / Direction:<br>• `0x00` = Host Read/Get Request<br>• `0x01` = Host Write/Set Request<br>• `0x02` = Device Reply / Unsolicited Notification | `CONFIRMED` | `0x43eb42`, `0x43f03f`, `0x43d2c8` |
| `6..` | `PAYLOAD` | 7-bit clean payload bytes (`0x00..0x7F`) | `CONFIRMED` | `0x798510` |
| `last` | `0xF7` | MIDI SysEx End | `CONFIRMED` | `0x43d2fa`, `0x798551` |

- **Checksum**: **None.** `sendSysExWithReply` (`0x798510`) passes the buffer directly to JUCE `MidiMessage::createSysExMessage` (`0x50da10`) without appending any checksum byte (`CONFIRMED`).
- **Universal Device Inquiry (`F0 7E 7F 06 01 F7`)**: Not used (`0` hits in `.text`). Instead, the app uses NUX's proprietary handshake (`0x43d930` + `0x62 0x01`) (`CONFIRMED`).

---

## 3. Data Packing & Encoding Rules

### 3.1 2-to-3 Byte 7-Bit Packing Codec (`CONFIRMED`)

Used for binary payloads that may contain 8-bit values (IR names, IR WAV data, USB/global settings `0x14`).
Evidence: Encoder at `0x43d100`, Decoder at `0x43d160`.

- Every **2 raw 8-bit bytes** `(b0, b1)` are packed as a **big-endian 16-bit integer** into **3 7-bit MIDI bytes** `(o0, o1, o2)`:
  ```text
  Encode (0x43d100):
    val16 = (b0 << 8) | b1
    o0    = (val16 >> 14) & 0x03     // top 2 bits
    o1    = (val16 >> 7)  & 0x7F     // middle 7 bits
    o2    =  val16        & 0x7F     // bottom 7 bits
    output_len = ((input_len + 1) >> 1) * 3

  Decode (0x43d160):
    val16 = (o0 << 14) | (o1 << 7) | o2
    b0    = (val16 >> 8) & 0xFF
    b1    =  val16       & 0xFF
  ```
- Example: A 36-byte (`0x24`) IR header+name struct (`4` byte flags + `32` byte name) encodes to `((36 + 1) >> 1) * 3 = 54` 7-bit wire bytes.

### 3.2 14-Bit EQ Parameter Packing (`CONFIRMED`)

Used inside the 182-byte preset blob at offsets `0x58..0x6F` (12 × 2-byte EQ parameters) and in EQ Hi/Low MIDI CC pairs.
Evidence: `cb_0x0B_getPreset` (`0x43eb78..0x43ebc0`), `cb_0x0C_getCurrentSlot` (`0x43edb8..0x43ee00`), and `setPreset` (`0x43f060..0x43f06c`).

```text
Wire -> Internal 16-bit (decode):
  val16 = (byte_hi << 7) + byte_lo     // byte_hi = MSB 7-bit, byte_lo = LSB 7-bit

Internal 16-bit -> Wire (encode):
  byte_hi = (val16 >> 7) & 0x7F
  byte_lo =  val16       & 0x7F
```

### 3.3 Block Type & Bypass Flag Bit Packing (`CONFIRMED`)

Evidence: `UserData::applyMidiCC` (`0x447c50`), `NuxMidi` incoming CC handler (`0x44523e`), and `UserData` preset migrator (`0x44ab36`).

```text
Bit 7: 0 (always 0 for 7-bit MIDI safety)
Bit 6 (0x40): Bypass flag (0 = Block ON / Enabled, 1 = Block OFF / Bypassed)
Bits 5..0 (0x3F): Model ID (0..63)
```

---

## 4. Complete SysEx Command Table

All commands share the prefix `F0 43 58 70`.

| CMD | Read (`OP=0x00`) | Write (`OP=0x01`) | Reply (`OP=0x02`) Payload | Purpose | Confidence | Evidence |
|---|---|---|---|---|---|---|
| `0x03` | `03 00` (7 B) | `03 01 <b0> <b1> ...` | 2 bytes (`[6]`, `[7]`) | Device/routing/tuner or dual-byte state (`0x447f30`) | `INFERRED` | `0x43f760`, `0x43f5f0`, `cb@0x43f880` |
| `0x06` | — | `06 01 <p0> <p1> ...` | Ack | Preset action (e.g., Save/Store/Copy slot) | `INFERRED` | `0x4401a0`, `cb@0x4402e0` |
| `0x07` | — | `07 01 <p0> ...` | Ack | Preset/Slot operation (e.g., Save/Rename/Select) | `INFERRED` | `0x43f1c0`, `cb@0x43f300` |
| `0x08` | — | `08 01 <p0> ...` | Ack | IR/Preset delete or clear operation | `INFERRED` | `0x4415e0`, `cb@0x441720` |
| `0x09` | `09 00 <slot> 00...` | `09 01 <slot> <packed>` | `<slot>` + 54 B 7-bit packed → 36 B (`uint32 flag + char[32] irName`) | **Get / Set Preset IR Name & Active Flag** | `CONFIRMED` | `0x440e20`, `0x441160`, `cb@0x440f50` (`"ir id:"`, `" ir name:"`) |
| `0x0B` | `0B 00 <slot> 00...` | `0B 01 <slot> <182 B>` | `<slot>` + **182 B** (`0xB6`) preset blob (12×14-bit EQ words at `+0x58`) | **Get / Set Preset Parameter Data (by slot `0..95`)** | `CONFIRMED` | `0x43e970`, `0x43efe0`, `0x43f330`, `cb@0x43eb00` |
| `0x0C` | `0C 00` (7 B) | — | `<slot>` + **182 B** (`0xB6`) current edit buffer | **Get Current Active Preset Buffer** | `CONFIRMED` | `0x43ec40`, `cb@0x43ed40` |
| `0x0D` | `0D 00` (7 B) | `0D 01 <10 B>` | **10 bytes** (block indices `0..9`, count `UserData+0x80 = 10`) | **Get / Set Signal Chain Block Order** | `CONFIRMED` | `0x43fa80`, `0x43f8f0`, `cb@0x43fba0`, `UserData_ctor@0x4468c2` |
| `0x0F` | `0F 00` (7 B) | `0F 01 <136 B>` | **136 bytes** (`0x88`) | **Get / Set Custom MIDI CC Mapping Table** | `CONFIRMED` | `0x43e7d0`, `0x43e650`, `cb@0x43e8f0`, `0x4ab990` |
| `0x10` | `10 00 <packed 4B>` | `10 01 <chunk>` | Chunked 7-bit packed IR data (`0x800` = 2048 samples/bytes) | **Get / Set Preset Custom IR Audio Data** | `CONFIRMED` | `0x442590`, `0x441f10` |
| `0x12` | — | `12 01 <payload>` | Ack | Global/System write (e.g. Custom Boot Picture / Settings) | `INFERRED` | `0x43ff70` |
| `0x13` | `13 00` (7 B) | `13 01 <payload>` | Device state/settings | **Global / System Settings Group B** | `INFERRED` | `0x43fe10`, `0x43fc90`, `cb@0x43ff30` |
| `0x14` | `14 00` (7 B) | `14 01 <packed>` | 7-bit packed → **25 bytes** (`0x19`) | **Get / Set USB & Global Settings** | `CONFIRMED` | `0x43e4b0`, `0x43e2d0`, `cb@0x43e5d0` |
| `0x15` | `15 00` (7 B) | `15 01 <b0> <b1> ...` | 3 bytes (`[6]`, `[7]`, `[8]`) | **Get / Set Global Flags / Firmware Status** | `INFERRED` | `0x43df90`, `0x43e120`, `cb@0x43e0b0` |
| `0x16` | — | `16 01 <b0> ...` | Ack | Factory Reset / Restore or System Command | `INFERRED` | `0x4413b0`, `cb@0x4414e0` |
| `0x17` | — | `17 01 <payload>` | Ack | System / Calibration / Setting Command | `INFERRED` | `0x4409b0` |
| `0x18` | `18 00` (7 B) | `18 01 <3 B>` | **3 bytes** (`[6..8]`) | **Get / Set Drum/Loop or Routing State (3 B)** | `INFERRED` | `0x4404e0`, `0x440330`, `cb@0x440600` |
| `0x19` | `19 00` (7 B) | `19 01 <8 B>` | **8 bytes** (`[6..13]`) | **Get / Set Drum/Loop or Global State (8 B)** | `INFERRED` | `0x440820`, `0x440650`, `cb@0x440940` |
| `0x62` | — | `62 01 <v0> <v1> <v2> <v3> ...` | Ack / Firmware info | **Handshake / Host App Version Announcement** (splits version on `"."`) | `CONFIRMED` | `0x43dbc0` |
| `0x6A` | `6A 00 <packed 4B>` | `6A 01 <chunk>` | Chunked 7-bit packed IR data (`0x800`) | **Get / Set IR Collection Audio Data** | `CONFIRMED` | `0x444630`, `0x443940` |
| `0x6C` | `6C 00 <irIdx> 00...` | `6C 01 <irIdx> <packed>` | `<irIdx>` + 54 B 7-bit packed → 36 B (`flag + char[32] irName`) | **Get / Set IR Collection Slot Name** | `CONFIRMED` | `0x443cb0`, `0x443e40`, `0x444160`, `cb@0x443f70` |
| `0x75` | — | `75 01 <b0> ...` | Ack | System / Mode / Special Command | `INFERRED` | `0x440b00`, `cb@0x440c30` |
| `0x7C` | `7C 00` (7 B) | — | Reply (`7C 02 ...`) | **Keepalive / Ping / Device Presence Check** | `INFERRED` | `0x440c60`, `cb@0x440d60` |
| `0x7E` | — | — | 15-byte unsolicited notification (`7E 02 <event> <subcmd> <args...> F7`) | **Device-Initiated Change Notification** (see Section 4.1) | `CONFIRMED` | `handleIncomingMidiMessage@0x43d250` |

### 4.1 Device-Initiated Notifications (`CMD = 0x7E`, 15 Bytes) (`CONFIRMED`)

When hardware knobs/footswitches change on the pedal, the Trident sends a **15-byte (`0x0F`)** SysEx:
`F0 43 58 70 7E 02 <event> <subcmd> <arg0> <arg1> <arg2> <arg3> <arg4> <arg5> F7`

| `<event>` (`[6]`) | `<subcmd>` (`[7]`) | App Action | Evidence |
|---|---|---|---|
| `0x03` | `0x00` | App queries `03 00` to refresh dual-byte state | `0x43d2d2..0x43d2fa` |
| `0x0B` | `0x00` | Preset slot changed to `arg0` (`[8]`); app queries `0C 00` and `09 00 <slot>` | `0x43d542..0x43d5d6` |
| `0x0C` | `0x00` | Preset state changed (`arg0`=slot, `arg1`=IR dirty flag, `arg2`=flag); app queries `0C 00`, and if `arg1 != 0`, refreshes IR (`09 00` + `10 00`) | `0x43d5db..0x43d6cf` |
| `0x0D` | `0x00` | Block order changed on pedal; app queries `0D 00` | `0x43d3d4..0x43d3e9` |
| `0x13` | `0x00` | Global group B changed; app queries `13 00` | `0x43d3ee..0x43d413` |
| `0x14` | `0x00` | USB/Global settings changed; app queries `14 00` | `0x43d498..0x43d4bd` |
| `0x18` | `0x03` | Inline 3-byte update (`[8..10]`) written directly to `UserData+0x20` | `0x43d767..0x43d7a3` |
| `0x19` | `0x03` | Inline 5-byte update (`[8..12]`) written to `UserData+0x1C + 3` | `0x43d717..0x43d762` |
| `0x6C` | `0x00` | Collection IR `arg0` (`[8]`) copied/updated into current preset | `0x43d7a8..0x43d85d` |
| `0x7B` | `0x00` | Hardware UI mode/event (`arg0 == 1` or `arg0 == 2`) | `0x43d6d4..0x43d712` |

---

## 5. Live Parameter & Preset Control (Short MIDI Messages)

Evidence: `handleIncomingMidiMessage` (`0x43d85f..0x43d8a9`) and `NuxMidi` CC dispatcher (`0x445160..0x4452a7`).

- **Select Preset (Program Change)**:
  `C0 <slot>` (2 bytes, `<slot>` in `0x00..0x5F` for 96 user slots).
- **Live Parameter Change (Control Change)**:
  `B0 <cc> <value>` (3 bytes, any MIDI channel `(status & 0xF0) == 0xB0`).
  - `<cc>` is looked up dynamically in the **136-byte Custom MIDI table** retrieved via SysEx `0x0F 0x00` (104 active parameter rows, see `parameters.json`).
  - For Block Enable rows (`0..9`), `<value> == 0` bypasses the block (sets bit 6 `0x40`); `<value> > 0` enables the block (clears bit 6).
  - For standard knobs, `<value>` is `0..100` (`0x00..0x64`) or enum index `0..N`.
  - For EQ parameters, two CCs (`EQ Knob k Hi` and `EQ Knob k Low`) carry a 14-bit value `(hi << 7) | lo`.

---

## 6. Connect & Synchronization Flow (`CONFIRMED`)

Evidence: `connect_sync_func` (`0x4efb50..0x4efd42`) and `NuxMidiTransmission` callbacks.

```mermaid
sequenceDiagram
    participant App as Editor App (Host)
    participant Pedal as NUX Trident (NME-5)

    App->>Pedal: Open USB MIDI In/Out ("Trident")
    App->>Pedal: Initial Probe (0x43d930: F0 43 58 ...)
    Pedal-->>App: Probe Reply
    App->>Pedal: Handshake / App Version (F0 43 58 70 62 01 v0 v1 v2 v3 ... F7)
    Pedal-->>App: Handshake Reply
    App->>Pedal: Get USB/Global Settings (F0 43 58 70 14 00 F7)
    Pedal-->>App: 14 02 <7-bit packed -> 25 B>
    App->>Pedal: Get Device/FW Status (F0 43 58 70 15 00 F7)
    Pedal-->>App: 15 02 <3 B>
    App->>Pedal: Get Custom MIDI CC Map (F0 43 58 70 0F 00 F7)
    Pedal-->>App: 0F 02 <136 B CC table>
    App->>Pedal: Get Global State 0x18 / 0x19 (18 00 / 19 00)
    Pedal-->>App: 18 02 <3 B> / 19 02 <8 B>
    App->>Pedal: Get Current Active Preset (F0 43 58 70 0C 00 F7)
    Pedal-->>App: 0C 02 <slot> <182 B preset blob>
    App->>Pedal: Get Signal Chain Order (F0 43 58 70 0D 00 F7)
    Pedal-->>App: 0D 02 <10 B block order>
    loop For each slot 0..95
        App->>Pedal: Get Preset Data (F0 43 58 70 0B 00 <slot> ... F7)
        Pedal-->>App: 0B 02 <slot> <182 B preset blob>
        App->>Pedal: Get Preset IR Name (F0 43 58 70 09 00 <slot> ... F7)
        Pedal-->>App: 09 02 <slot> <54 B packed -> 36 B IR header+name>
    end
    Note over App,Pedal: Live Editing Mode: App <-> Pedal exchange 3-byte MIDI CC (Bn cc val), 2-byte PC (C0 slot), and 15-byte 7E 02 notifications.
```

### Implementing a Read-Only `DeviceAdapter`
To read the entire state of the Trident safely without ever writing to hardware:
1. Open the USB MIDI input/output port whose name matches `"Trident"` (or `"NUX NME-5"`).
2. Send `F0 43 58 70 0F 00 F7` to obtain the device's live 136-byte CC table (so you know the exact CC# for every parameter row `0..103`).
3. Send `F0 43 58 70 0C 00 F7` to read the active 182-byte preset buffer, and `F0 43 58 70 0D 00 F7` to read the 10-byte signal chain block order.
4. Optionally iterate `slot = 0..95` sending `F0 43 58 70 0B 00 <slot> 00 00 00 00 00 00 F7` (confirm exact padding length via hardware capture — see `UNKNOWNS.md`) and `09 00 <slot>` to cache all presets and their custom IR names.
5. Listen for incoming `Bn <cc> <val>`, `C0 <slot>`, and 15-byte `7E 02` notifications to keep UI state synced in real time.
