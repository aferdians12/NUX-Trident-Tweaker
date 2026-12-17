# NUX Trident Preset File Format (`.tridentpatch`) & On-Device Blob Specification

> **Evidence**: Disassembly of `UserData::exportPresetFile` (`0x44a490`), `exportAllPresets` (`0x44a540`), `importSinglePreset` (`0x44a5f0`), `importAllPresets` (`0x44a870`), `migrateV1ToV2` (`0x44ab20`), `exportPresetBuilder` (`0x442f20`), `UserData::getPresetName` (`0x4499a0`), and `cb_0x0B_getPreset` (`0x43eb00`).

---

## 1. File Extensions & Exact Sizes (`CONFIRMED`)

| File Type | Extension / Name | Exact Size (v2.0.1) | Legacy v1 Size | Notes |
|---|---|---|---|---|
| **Single Preset** | `*.tridentpatch` | **`9,658` bytes (`0x25BA`)** | `9,656` bytes (`0x25B8`) | Auto-migrated from v1 (`0x25B8`) to v2 (`0x25BA`) on import via `0x44a5f0` + `0x44ab20`. |
| **Full Bank Backup** | `AllPatch.tridentpatch` | **`1,236,224` bytes (`0x12DD00`)** | `1,235,968` bytes (`0x12DC00`) | Exactly **`128` (`0x80`) contiguous preset records** (`128 × 9,658 = 1,236,224`). |

- **On-device user slot count**: `96` slots (`0x60`, from `UserData+0x50 = 0x60` at `0x44686e`) — 32 banks × 3 slots (A/B/C), formatted `"%01d%c"` (`VA=0x89dad0`). The bank file pads/stores `128` (`0x80`) records (`CONFIRMED`).

---

## 2. Single Preset Record Layout (`9,658` bytes / `0x25BA`) (`CONFIRMED`)

```
Offset (Hex)   Size    Field                     Confidence   Evidence
------------------------------------------------------------------------------------------
0x0000..0x0003   4 B   slot_id (uint32 LE)       CONFIRMED    0x443013, 0x44a72d
0x0004..0x00B9 182 B   preset_blob (0xB6 bytes)  CONFIRMED    0x44302a (0x2d*4 + 2 = 182 B)
                       - Starts with ASCII "TR02" (0x32305254 LE) at 0x0004
0x00BA..0x00BD   4 B   ir_flag_or_id (uint32 LE) CONFIRMED    0x443021, 0x44a735
0x00BE..0x00DD  32 B   ir_name (char[32], ASCII) CONFIRMED    0x443031 (memcpy 0x20 bytes)
0x00DE..0x0109  44 B   ir_wav_header (RIFF/WAVE) CONFIRMED    0x44a66c..0x44a6a4, 0x443048
                       - 0x00DE: "RIFF", 0x00E6: "WAVE", 0x00EA: "fmt "
                       - 0x00EE: 16 (PCM), 0x00F2: 1, 0x0102: "data"
0x010A..0x2109 8192 B  ir_pcm_data (0x2000 B)    CONFIRMED    0x44304f (memcpy 0x2000 bytes)
0x210A..0x25B9 1200 B  ir_extra_trailer (0x4B0)  CONFIRMED    0x443098 (memcpy 0x4b0 bytes)
------------------------------------------------------------------------------------------
Total:         9658 B  (0x25BA)
```

---

## 3. On-Device 182-Byte (`0xB6`) Preset Parameter Blob (`0x0004..0x00B9`)

The 182-byte blob is identical in `.tridentpatch` (at file offset `0x0004`) and in SysEx `0x0B` / `0x0C` replies (after decoding the 12 × 14-bit EQ words).

| Relative Offset | Size | Field / Meaning | Confidence | Evidence |
|---|---|---|---|---|
| `0x00..0x03` | 4 B | Magic / Version: `"TR02"` (`54 52 30 32`) | `CONFIRMED` | `0x44ab2b` (`mov dword ptr [edx], 0x32305254`) |
| `0x04..0x0D` | 10 B | Signal chain block order / block header bytes | `INFERRED` | `0x44abd5..0x44ac24` (copied byte-by-byte in v1→v2 migrator) |
| `0x0E..0x1F` | 18 B | Block type & bypass bytes (`bit 6 = 0x40` bypass, `bits 0..5 = modelId`) — `0x10..0x12` linked to FX sub-blocks; `0x15` Amp/Cab type; `0x18..0x1F` effect types | `CONFIRMED` (structure) / `INFERRED` (exact byte-per-block) | `0x447d5f` (`[eax+ecx+0xe]`), `0x44ab31..0x44abd2` |
| `0x20..0x57` | 56 B | Block knob parameters (NG, BST, FX, SR, AMP, CAB; `0x2E` = FX sub-group, `0x51` = Exp Volume / CC `0x64`) | `INFERRED` | `0x447c63`, `0x4483c1` |
| `0x58..0x6F` | 24 B | **12 × uint16 EQ parameters** (on wire: 14-bit `(hi << 7) + lo`, decoded in-memory to 16-bit) | `CONFIRMED` | `0x43eb78..0x43ebc0` (`-0xc8` to `-0x70` = `+0x58`, 12 words) |
| `0x70..0x9E` | 47 B | Post-EQ parameters (`0x70` = Mod sub-group, `0x80` = Delay sub-group, `0x91` = Reverb sub-group) | `INFERRED` | `0x447ca8`, `0x447ce8`, `0x447d25` |
| `0x9F..0xAE` | 16 B | **Preset Name** (16-char ASCII string) | `CONFIRMED` | `UserData::getPresetName@0x449a05` (`[ecx + 0x9f]`, length `UserData+0x54 = 16`) |
| `0xAF..0xB5` | 7 B | Trailing preset flags / reserved bytes | `UNVERIFIED` | Remainder of `0xB6` (182 B) buffer |

> **Note**: Exact byte-by-byte offsets for every single knob inside `0x0E..0x9E` are mapped via `UserData::applyMidiCC` (`0x447c40`) / `0x448a20` and will be 100% confirmed with a real `.tridentpatch` export + single-knob hardware diff (see `capture-kit/CAPTURE_GUIDE.md`).

---

## 4. Zod Schema Draft (TypeScript)

```ts
import { z } from "zod";

export const TridentPresetHeaderSchema = z.object({
  slotId: z.number().int().min(0).max(127),
  magic: z.literal("TR02"),
  presetName: z.string().max(16),
});

export const TridentIrBlockSchema = z.object({
  irFlagOrId: z.number().int().min(0),
  irName: z.string().max(32),
  hasValidWavHeader: z.boolean(),
  wavSampleRate: z.number().int().optional(),
  wavBitsPerSample: z.number().int().optional(),
  wavChannels: z.number().int().optional(),
  pcmByteLength: z.literal(8192),
  trailerByteLength: z.literal(1200),
});

export const TridentPresetFileSchema = z.object({
  formatVersion: z.enum(["v2", "v1-legacy"]),
  fileSizeBytes: z.union([z.literal(9658), z.literal(9656)]),
  header: TridentPresetHeaderSchema,
  eqValues14Bit: z.array(z.number().int().min(0).max(16383)).length(12),
  rawParameterBlobBase64: z.string(), // 182 bytes (0xB6)
  ir: TridentIrBlockSchema,
});

export type TridentPresetFile = z.infer<typeof TridentPresetFileSchema>;
```

---

## 5. Read-Only Parser Script

A standalone Python read-only parser is provided at [`parse_tridentpatch.py`](file:///c:/Users/ahmad/OneDrive/Documents/Jongos%20AI/NUX%20Trident/docs/protocol/parse_tridentpatch.py). It supports both single `.tridentpatch` (`9,658` B) and `AllPatch.tridentpatch` (`1,236,224` B) files and prints JSON metadata without modifying any files.
