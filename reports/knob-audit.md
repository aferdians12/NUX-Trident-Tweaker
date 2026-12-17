# NUX Trident Knob Audit Report

- Generated: 2026-12-17T04:31:03.122Z
- Total Parameters Audited: **488**
- OK (Store + Mock + Blob Codec): **488**
- Unknown Hardware Blob Offsets (flagged explicitly in UI): **0**
- Mismatches: **0**

## Mismatches
None — 0 mismatches across all audited parameters.

## Hardware Blob Offsets Pending Capture (`unknown`)
All `AMP` non-EQ knob values work live via MIDI CC and in Mock mode, but their 182-byte `0x0B`/`0x0C` blob offsets (`0x45..0x50`) are flagged `Unknown` on blob read-back until verified with a single-knob `.tridentpatch` diff:



## Guided Hardware Mode Verification Checklist (Backed-Up Slot Only)
1. Back up the target slot first (automatic pre-write backup in Trident Tweaker).
2. Open **Protocol Decode Log** -> **Sync Trace**.
3. For each parameter below, verify **(a) change in app -> unit matches** and **(b) change on unit -> app matches**:
   - `NG` (`NR`): Threshold (`knob1`) = `70` -> Save -> switch slot and back -> verify `70`
   - `AMP`: Gain, Master (via MIDI CC)
   - `EQ`: 7-Band / 10-Band / Para EQ bands (14-bit `0x58..0x6F`)
   - `RVB`: Mix
   - `DLY`: Time
   - One parameter each from `BST`, `FX`, `SR`, `CAB`, `MOD`
4. Export the trace with **Export Trace** if any parameter diverges.
