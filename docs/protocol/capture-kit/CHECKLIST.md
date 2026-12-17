# Prioritized Hardware Capture Checklist

Check off each capture as you collect it on your NUX Trident and run `diff_capture.py`.

## P0 — Must-Have (Unblocks Read-Only Adapter & Full CC Map)
- [ ] **01. Device Identity**: Record USB `VID`/`PID` from Device Manager and exact Windows MIDI In/Out port name(s).
- [ ] **02. Startup Sync (`01_startup_sync.json`)**: Capture from before launching `Trident.exe` until `100% Finished!`. Confirms:
  - `0x0F 0x02` factory-default 136-byte MIDI CC table (populates all `defaultMidiCC` fields in `parameters.json`)
  - Initial probe (`0x43d930`) & handshake (`0x62 0x01`)
  - Exact padding length of `0x0B 00`, `0x09 00`, `0x0C 00`, `0x0D 00`
- [ ] **03. Baseline Preset Export (`baseline.tridentpatch`)**: Export one clean preset via `Trident.exe` and verify with `parse_tridentpatch.py`.

## P1 — High Priority (Confirms Live Editing & Parameter Blob Offsets)
- [ ] **04. Block Bypass Toggles (`02_block_bypasses.json`)**: Toggle all 10 blocks (`NG`..`RVB`) OFF → ON one by one.
- [ ] **05. Amp Core Knobs (`03_amp_knobs.json`)**: Sweep Gain, Bass, Mid, Treble, Master, Presence, Level, Bias (`0 → 50 → 100`).
- [ ] **06. Model Switching (`04_model_switch.json`)**: Switch Amp, Cab (incl. `USER`), BST, FX, EQ, MOD, DLY, RVB models (confirms 0-based vs 1-based wire IDs).
- [ ] **07. Single-Knob `.tridentpatch` Pair (`baseline.tridentpatch` vs `amp_gain_100.tridentpatch`)**: Confirms exact byte offsets inside the 182-byte `TR02` blob.

## P2 — Medium Priority (Cab, EQ, Scaling Curves)
- [ ] **08. Cab Parameters (`05_cab_params.json`)**: Sweep Level, Low Cut, High Cut, Mic Type (`SM57..C414`), Mic Position (`EDGE/MIDDLE/CENTER`) and note UI values.
- [ ] **09. EQ 14-Bit Hi/Low (`06_eq_7band.json`, `07_eq_para.json`)**: Move Band 1 (`0 → 50 → 100`) on 7-Band EQ and Freq/Gain/Q on Para EQ.
- [ ] **10. Delay Time & Routing (`08_delay_routing.json`)**: Sweep Delay Time (`0 → 50 → 100`, note ms) and toggle Serial ↔ Parallel routing.

## P3 — Optional / Advanced (Global Settings, Save, Custom IR)
- [ ] **11. USB / Global Settings (`09_usb_settings.json`)**: Change Recording Level, Playback Level, Routing Mode (`Normal`/`Reamp`/`Dry Out`) one at a time (`0x14 0x01`).
- [ ] **12. Preset Save & Rename (`10_save_rename.json`)**: Save a preset to a test slot and rename it (confirms `0x06`/`0x07`/`0x0B 01`).
- [ ] **13. Custom IR Upload (`11_ir_upload.json`)**: Import a small 48kHz WAV IR into a test slot (confirms `0x10 01` chunk header and 1,200-byte trailer).
