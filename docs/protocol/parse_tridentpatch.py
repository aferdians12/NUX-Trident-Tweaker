#!/usr/bin/env python3
"""Read-only parser for NUX Trident .tridentpatch files (single preset or AllPatch bank).

Evidence: Trident.exe v2.0.1 (0x44a490, 0x44a540, 0x44a5f0, 0x44a870, 0x442f20).
Single preset v2: 9,658 bytes (0x25BA); v1 legacy: 9,656 bytes (0x25B8).
Bank file v2: 1,236,224 bytes (128 * 9,658); v1 legacy: 1,235,968 bytes (128 * 9,656).
"""

import argparse
import base64
import json
import os
import struct
import sys

SINGLE_V2_SIZE = 0x25BA  # 9,658 bytes
SINGLE_V1_SIZE = 0x25B8  # 9,656 bytes
BANK_SLOTS = 128
BANK_V2_SIZE = SINGLE_V2_SIZE * BANK_SLOTS  # 1,236,224 bytes
BANK_V1_SIZE = SINGLE_V1_SIZE * BANK_SLOTS  # 1,235,968 bytes


def parse_single_v2(buf: bytes) -> dict:
    if len(buf) != SINGLE_V2_SIZE:
        raise ValueError(f"Expected {SINGLE_V2_SIZE} bytes for v2 record, got {len(buf)}")

    slot_id = struct.unpack_from("<I", buf, 0x0000)[0]
    blob = buf[0x0004:0x00BA]  # 182 bytes (0xB6)
    magic = blob[0:4].decode("ascii", errors="replace")
    preset_name = blob[0x9F:0xAF].split(b"\x00", 1)[0].decode("ascii", errors="replace").strip()

    # 12 x uint16 EQ parameters at blob offset 0x58..0x6F
    eq_words = list(struct.unpack_from("<12H", blob, 0x58))

    ir_flag = struct.unpack_from("<I", buf, 0x00BA)[0]
    ir_name = buf[0x00BE:0x00DE].split(b"\x00", 1)[0].decode("ascii", errors="replace").strip()

    wav_hdr = buf[0x00DE:0x010A]
    has_wav = wav_hdr[0:4] == b"RIFF" and wav_hdr[8:12] == b"WAVE"
    wav_info = {"hasValidWavHeader": has_wav}
    if has_wav:
        channels, sample_rate, _, _, bits_per_sample = struct.unpack_from("<HHIIH", wav_hdr, 22)
        data_size = struct.unpack_from("<I", wav_hdr, 40)[0]
        wav_info.update({
            "wavChannels": channels,
            "wavSampleRate": sample_rate,
            "wavBitsPerSample": bits_per_sample,
            "wavDataSize": data_size,
        })

    return {
        "formatVersion": "v2",
        "fileSizeBytes": len(buf),
        "header": {
            "slotId": slot_id,
            "magic": magic,
            "presetName": preset_name,
        },
        "eqValues14Bit": eq_words,
        "rawParameterBlobBase64": base64.b64encode(blob).decode("ascii"),
        "ir": {
            "irFlagOrId": ir_flag,
            "irName": ir_name,
            **wav_info,
            "pcmByteLength": 0x2000,
            "trailerByteLength": 0x4B0,
        },
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Read-only parser for NUX Trident .tridentpatch files")
    ap.add_argument("file", help="Path to .tridentpatch or AllPatch.tridentpatch")
    ap.add_argument("--slot", type=int, default=None, help="For bank files, show only this slot (0..127)")
    args = ap.parse_args()

    size = os.path.getsize(args.file)
    with open(args.file, "rb") as f:
        data = f.read()

    if size == SINGLE_V2_SIZE:
        res = parse_single_v2(data)
    elif size == BANK_V2_SIZE:
        slots = []
        for i in range(BANK_SLOTS):
            if args.slot is not None and i != args.slot:
                continue
            rec = parse_single_v2(data[i * SINGLE_V2_SIZE : (i + 1) * SINGLE_V2_SIZE])
            slots.append(rec)
        res = {"formatVersion": "v2-bank", "totalSlots": BANK_SLOTS, "presets": slots}
    elif size in (SINGLE_V1_SIZE, BANK_V1_SIZE):
        res = {
            "formatVersion": "v1-legacy",
            "fileSizeBytes": size,
            "note": "Legacy v1 format (0x25B8 per preset). Re-export with Trident v2.0.1 or add v1 migrator (0x44ab20).",
        }
    else:
        print(f"Unrecognized file size: {size} bytes (expected 9658, 9656, 1236224, or 1235968)", file=sys.stderr)
        return 1

    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
