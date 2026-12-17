#!/usr/bin/env python3
"""Capture-and-Diff Validation Tool for NUX Trident (NME-5) Protocol.

Supports:
  1. --mode cc-table   : Parses a SysEx log (MIDI-OX .txt, raw .syx, or Wireshark JSON)
                         to find F0 43 58 70 0F 02 <136 bytes> F7 and populates
                         defaultMidiCC + CONFIRMED status in parameters.json.
  2. --mode cc-diff    : Parses a MIDI-OX .txt or Wireshark JSON capture of a single
                         control sweep (e.g. Gain 0->50->100), isolates the changing CC
                         or SysEx byte, and optionally updates parameters.json.
  3. --mode patch-diff : Diffs two .tridentpatch files (9,658 B) to pinpoint exact
                         changed byte offsets inside the 182-byte TR02 preset blob.

Read-only with respect to hardware (never opens any MIDI or USB device).
"""

import argparse
import json
import os
import re
import sys
from typing import List, Tuple

SYSEX_PREFIX = bytes([0xF0, 0x43, 0x58, 0x70])


def parse_hex_bytes(s: str) -> bytes:
    cleaned = re.sub(r"[^0-9A-Fa-f]", " ", s)
    toks = [t for t in cleaned.split() if len(t) == 2]
    return bytes(int(t, 16) for t in toks)


def extract_messages_from_file(path: str) -> Tuple[List[bytes], List[Tuple[int, int, int]]]:
    """Return (sysex_messages, cc_messages[(status, cc, val)]) from .syx, .txt, or Wireshark .json."""
    sysex_msgs: List[bytes] = []
    cc_msgs: List[Tuple[int, int, int]] = []

    ext = os.path.splitext(path)[1].lower()
    if ext == ".syx":
        raw = open(path, "rb").read()
        pos = 0
        while True:
            s = raw.find(b"\xf0", pos)
            if s == -1:
                break
            e = raw.find(b"\xf7", s + 1)
            if e == -1:
                break
            sysex_msgs.append(raw[s : e + 1])
            pos = e + 1
        return sysex_msgs, cc_msgs

    if ext == ".json":
        # Wireshark JSON export: scan recursively for usb.capdata / midi hex payloads
        data = json.load(open(path, "r", encoding="utf-8"))
        hex_blobs: List[str] = []

        def walk(obj):
            if isinstance(obj, dict):
                for k, v in obj.items():
                    if k in ("usb.capdata", "usbaudio.sysex_reassembled", "midi.data", "data.data") and isinstance(v, str):
                        hex_blobs.append(v)
                    else:
                        walk(v)
            elif isinstance(obj, list):
                for item in obj:
                    walk(item)

        walk(data)
        # Reassemble USB-MIDI 4-byte Event Packets (CIN + 3 MIDI bytes)
        sysex_buf = bytearray()
        for blob in hex_blobs:
            b = parse_hex_bytes(blob)
            # If raw MIDI stream starts with F0 or B0 directly (non-USB-MIDI-packetized)
            if b.startswith(b"\xf0") and b.endswith(b"\xf7"):
                sysex_msgs.append(b)
                continue
            # Standard USB-MIDI 4-byte packets
            for i in range(0, len(b) - 3, 4):
                cin = b[i] & 0x0F
                m0, m1, m2 = b[i + 1], b[i + 2], b[i + 3]
                if cin == 0x0B and (m0 & 0xF0) == 0xB0:
                    cc_msgs.append((m0, m1, m2))
                elif cin == 0x04:  # SysEx starts or continues (3 bytes)
                    sysex_buf.extend((m0, m1, m2))
                elif cin == 0x05:  # SysEx ends with 1 byte
                    sysex_buf.append(m0)
                    if sysex_buf.startswith(b"\xf0") and sysex_buf.endswith(b"\xf7"):
                        sysex_msgs.append(bytes(sysex_buf))
                    sysex_buf.clear()
                elif cin == 0x06:  # SysEx ends with 2 bytes
                    sysex_buf.extend((m0, m1))
                    if sysex_buf.startswith(b"\xf0") and sysex_buf.endswith(b"\xf7"):
                        sysex_msgs.append(bytes(sysex_buf))
                    sysex_buf.clear()
                elif cin == 0x07:  # SysEx ends with 3 bytes
                    sysex_buf.extend((m0, m1, m2))
                    if sysex_buf.startswith(b"\xf0") and sysex_buf.endswith(b"\xf7"):
                        sysex_msgs.append(bytes(sysex_buf))
                    sysex_buf.clear()
        return sysex_msgs, cc_msgs

    # Plain text log (e.g. MIDI-OX monitor dump or hex lines)
    text = open(path, "r", encoding="utf-8", errors="ignore").read()
    # Find SysEx hex sequences F0 ... F7
    for m in re.finditer(r"\bF0(?:\s+[0-9A-Fa-f]{2})+\s+F7\b", text, re.IGNORECASE):
        sysex_msgs.append(parse_hex_bytes(m.group(0)))
    # Find 3-byte CC lines (e.g. "B0 25 32" or MIDI-OX columns)
    for line in text.splitlines():
        m = re.search(r"\b(B[0-9A-Fa-f])\s+([0-9A-Fa-f]{2})\s+([0-9A-Fa-f]{2})\b", line)
        if m:
            cc_msgs.append((int(m.group(1), 16), int(m.group(2), 16), int(m.group(3), 16)))
    return sysex_msgs, cc_msgs


def cmd_cc_table(args) -> int:
    sysex_msgs, _ = extract_messages_from_file(args.input)
    found = None
    for msg in sysex_msgs:
        if msg.startswith(SYSEX_PREFIX + bytes([0x0F, 0x02])) and len(msg) >= 6 + 104 + 1:
            found = msg[6:-1]
            break

    if found is None:
        print("No SysEx 0x0F 0x02 (Custom MIDI CC table) reply found in capture.", file=sys.stderr)
        return 1

    print(f"Found 0x0F 0x02 Custom MIDI CC table ({len(found)} bytes):")
    for row in range(min(104, len(found))):
        print(f"  Row {row:3d}: CC {found[row]:3d} (0x{found[row]:02X})")

    if args.update and args.params:
        with open(args.params, "r", encoding="utf-8") as f:
            pdata = json.load(f)
        updated = 0
        for p in pdata.get("parameters", []):
            row = p.get("address", {}).get("ccTableRow")
            if isinstance(row, int) and 0 <= row < len(found):
                p["address"]["defaultMidiCC"] = int(found[row])
                p["confidence"] = "CONFIRMED"
                p["evidence"] = p.get("evidence", "") + f" + hardware capture ({os.path.basename(args.input)} 0x0F 0x02)"
                updated += 1
        with open(args.params, "w", encoding="utf-8") as f:
            json.dump(pdata, f, indent=2)
        print(f"\nUpdated {updated} entries in {args.params} to CONFIRMED.")
    return 0


def cmd_cc_diff(args) -> int:
    sysex_msgs, cc_msgs = extract_messages_from_file(args.input)
    print(f"Parsed {len(cc_msgs)} CC messages and {len(sysex_msgs)} SysEx messages.")

    by_cc = {}
    for st, cc, val in cc_msgs:
        by_cc.setdefault(cc, []).append(val)

    print("\nActive MIDI CCs in capture:")
    for cc, vals in sorted(by_cc.items()):
        print(f"  CC {cc:3d} (0x{cc:02X}): count={len(vals)}, min={min(vals)}, max={max(vals)}, sequence={vals[:12]}")

    if len(sysex_msgs) >= 2:
        print("\nSysEx diffs (same-length consecutive messages):")
        for a, b in zip(sysex_msgs, sysex_msgs[1:]):
            if len(a) == len(b) and a != b:
                diffs = [(i, a[i], b[i]) for i in range(len(a)) if a[i] != b[i]]
                print(f"  len={len(a)} changed offsets: {[(i, hex(x), hex(y)) for i, x, y in diffs]}")

    if args.update and args.params and args.param_row is not None and len(by_cc) == 1:
        cc_num = next(iter(by_cc.keys()))
        vals = by_cc[cc_num]
        with open(args.params, "r", encoding="utf-8") as f:
            pdata = json.load(f)
        for p in pdata.get("parameters", []):
            if p.get("address", {}).get("ccTableRow") == args.param_row:
                p["address"]["defaultMidiCC"] = cc_num
                p["confidence"] = "CONFIRMED"
                p["evidence"] = p.get("evidence", "") + f" + hardware capture ({os.path.basename(args.input)} CC {cc_num}, observed {min(vals)}..{max(vals)})"
                break
        with open(args.params, "w", encoding="utf-8") as f:
            json.dump(pdata, f, indent=2)
        print(f"\nUpdated param row {args.param_row} -> CC {cc_num} (CONFIRMED) in {args.params}.")
    return 0


def cmd_patch_diff(args) -> int:
    a = open(args.before, "rb").read()
    b = open(args.after, "rb").read()
    if len(a) != len(b):
        print(f"File sizes differ: {len(a)} vs {len(b)}", file=sys.stderr)
        return 1
    diffs = [(i, a[i], b[i]) for i in range(len(a)) if a[i] != b[i]]
    print(f"Total changed bytes: {len(diffs)} (file size {len(a)} bytes)")
    for off, va, vb in diffs:
        region = "slot_id" if off < 4 else ("TR02_blob" if off < 0xBA else "ir_section")
        blob_off = f" (blob+0x{off - 4:02X})" if 4 <= off < 0xBA else ""
        print(f"  file+0x{off:04X}{blob_off} [{region}]: 0x{va:02X} ({va:3d}) -> 0x{vb:02X} ({vb:3d})")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="NUX Trident capture parser & diff validation tool")
    ap.add_argument("--mode", required=True, choices=["cc-table", "cc-diff", "patch-diff"])
    ap.add_argument("--input", help="Capture file (.txt, .syx, or Wireshark .json)")
    ap.add_argument("--before", help="Baseline .tridentpatch file (for patch-diff)")
    ap.add_argument("--after", help="Modified .tridentpatch file (for patch-diff)")
    ap.add_argument("--params", help="Path to parameters.json")
    ap.add_argument("--param-row", type=int, default=None, help="ccTableRow to update in cc-diff mode")
    ap.add_argument("--update", action="store_true", help="Auto-update parameters.json confidence & CC")
    args = ap.parse_args()

    if args.mode == "cc-table":
        return cmd_cc_table(args)
    if args.mode == "cc-diff":
        return cmd_cc_diff(args)
    if args.mode == "patch-diff":
        return cmd_patch_diff(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
