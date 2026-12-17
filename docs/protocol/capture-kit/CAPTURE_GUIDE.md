# NUX Trident Hardware Capture Guide (Windows)

This guide walks you through capturing real USB MIDI traffic between the official **NUX Trident Editor (v2.0.1)** and your **NUX Trident** hardware so we can confirm every `INFERRED` / `UNVERIFIED` item in `UNKNOWNS.md` and auto-update `parameters.json`.

> [!IMPORTANT]
> **Safety first:** Before starting, export a full backup of your presets (`AllPatch.tridentpatch`) using the official app's **Export All** feature so you can always restore your pedal.

---

## Method A: Wireshark + USBPcap (Recommended — Captures Full Bidirectional USB MIDI Without Port Conflicts)

Because Windows WinMM MIDI drivers (`WINMM.dll`) are exclusive per-application, **Wireshark + USBPcap** is the cleanest way to tap traffic between `Trident.exe` and the pedal without needing virtual MIDI loopback ports.

### 1. Setup
1. Install [Wireshark](https://www.wireshark.org/) for Windows and check **"Install USBPcap"** during setup (reboot if prompted).
2. Connect the NUX Trident via USB and power it on.
3. Open **Device Manager → Sound, video and game controllers** (or **Universal Serial Bus controllers**):
   - Note the exact device name (e.g., `NUX Trident` / `NUX NME-5`) and open **Properties → Details → Hardware Ids** to record `VID_xxxx&PID_xxxx`.
4. Launch Wireshark, select the **USBPcap** root hub that has the Trident attached, and start capturing.
5. Apply display filter: `usbmidi` (or `usb.transfer_type == 0x03` / `usb.data_len > 0`).

### 2. Exporting a Capture for `diff_capture.py`
1. Stop the capture.
2. Go to **File → Export Packet Dissections → As JSON...** (keep **Displayed** packets selected) and save as e.g. `01_startup_sync.json`.

---

## Method B: MIDI-OX + loopMIDI (Alternative — Direct MIDI Hex Logs)

If you prefer plain MIDI hex logs (`.txt`):
1. Install [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html) and [MIDI-OX](http://www.midiox.com/).
2. Create two virtual ports in loopMIDI: `Trident_To_App` and `App_To_Trident`.
3. In MIDI-OX (**Options → MIDI Devices**), bridge `NUX Trident` ↔ `Trident_To_App` / `App_To_Trident`, and open **View → Input Monitor** and **Output Monitor**.
4. In `Trident.exe` (**Settings → MIDI Device**), select the loopMIDI ports.
5. Copy/paste the Monitor log into a `.txt` file (e.g., `02_amp_gain.txt`).

---

## Single-Control Capture Procedures (Change ONE Control at a Time!)

For each capture below, **touch nothing else** between steps. Wait ~1 second between each value change so timestamps separate cleanly.

### Capture 1 — Startup Handshake & Sync (`01_startup_sync.json`)
1. Start Wireshark/MIDI-OX capture **before** opening `Trident.exe`.
2. Open `Trident.exe` and wait until synchronization reaches `100%` (`Finished!`).
3. Stop and save capture.
   - **Confirms:** USB VID/PID, initial probe (`0x43d930`), handshake (`0x62 0x01`), **factory-default 136-byte CC table (`0x0F 0x02`)**, `0x14`/`0x15`/`0x18`/`0x19` global settings, `0x0C` current preset, `0x0D` block order, and `0x0B`/`0x09` padding lengths.

### Capture 2 — Block Bypass Toggles (`02_block_bypasses.json`)
On any loaded preset, toggle each block **OFF → ON** one by one (pause 1s between each):
1. `NG` OFF → ON
2. `BST` OFF → ON
3. `FX` OFF → ON
4. `SR` OFF → ON
5. `AMP` OFF → ON
6. `CAB` OFF → ON
7. `EQ` OFF → ON
8. `MOD` OFF → ON
9. `DLY` OFF → ON
10. `RVB` OFF → ON

### Capture 3 — Amp Gain & Core Knobs (`03_amp_knobs.json`)
Select Amp `14. SLO 100` (or `16. DUAL RECT`) and move **one knob at a time**:
1. **Gain**: `0 → 50 → 100` (nothing else!)
2. **Bass**: `0 → 50 → 100`
3. **Middle**: `0 → 50 → 100`
4. **Treble**: `0 → 50 → 100`
5. **Master**: `0 → 50 → 100`
6. **Presence**: `0 → 50 → 100`
7. **Level**: `0 → 50 → 100`
8. **Bias**: `0 → 50 → 100`

### Capture 4 — Model Switching (`04_model_switch.json`)
Switch models one block at a time (pause 1s each):
1. **Amp**: `1. JAZZ CLEAN → 2. DELUXE RVB → 3. BASS MATE → 28. STAGEMAN`
2. **Cab**: `1. JAZZ 212 → 2. BLACK 112 → USER (slot 1)`
3. **BST**: `1. KATANA → 2. RC BST → 4. T SCREAMER`
4. **MOD**: `1. CE-1 → 2. ST CHORUS → 10. TREMOLO`
5. **DLY**: `1. ANALOG DELAY → 4. DIGI DELAY`
6. **RVB**: `1. SPRING → 5. HALL`

### Capture 5 — Cab Parameters & Mic (`05_cab_params.json`)
Select a built-in Cab (e.g. `13. V30 412`), then move one control at a time:
1. **Level**: `min (-12dB) → center (0dB) → max (+12dB)`
2. **Low Cut**: `min (20Hz) → mid → max (1kHz)` (note displayed Hz values)
3. **High Cut**: `min (5kHz) → mid → max (20kHz)` (note displayed Hz values)
4. **Mic Type**: `SM57 → E906 → U87 → C414`
5. **Mic Position**: `EDGE → MIDDLE → CENTER`

### Capture 6 — EQ 14-Bit Hi/Low & Preset File Diff (`06_eq_and_preset_diff/`)
1. Export current preset as `baseline.tridentpatch`.
2. Change **only Amp Gain** from `0` to `100` and export as `amp_gain_100.tridentpatch`.
3. Select `1. 7-BAND EQ`, move **Band 1** `0 → 50 → 100` while capturing MIDI CC (confirms 14-bit Hi/Low pair).
4. Export as `eq_band1_100.tridentpatch`.

---

## Running the Automated Diff & Confidence Updater

```bash
# 1. Extract factory-default 136-byte CC table from startup capture & update parameters.json:
python diff_capture.py --mode cc-table --input 01_startup_sync.json --params ../parameters.json --update

# 2. Diff a single-control MIDI CC capture and confirm a parameter:
python diff_capture.py --mode cc-diff --input 03_amp_knobs.json --params ../parameters.json --param-row 37 --update

# 3. Diff two .tridentpatch files to pinpoint exact byte offsets in the 182-byte TR02 blob:
python diff_capture.py --mode patch-diff --before baseline.tridentpatch --after amp_gain_100.tridentpatch
```
