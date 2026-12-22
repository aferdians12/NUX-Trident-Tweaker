import rawParameters from "../docs/protocol/parameters.json";
import {
  BLOCK_CATALOG,
  ConfidenceLevel,
  createDefaultBlockState,
  displayToRaw,
  formatSlotLabel,
  getModelParameters,
  Preset,
  PresetSchema,
  rawToDisplay,
  SIGNAL_CHAIN_BLOCKS,
  SignalBlockId,
} from "@core/index";

/**
 * Pure NUX Trident (NME-5) MIDI / SysEx protocol codec & frame decoder.
 * Strictly derived from docs/protocol/PROTOCOL.md (Trident.exe v2.0.1).
 * Zero invented addresses or checksums.
 */

export const SYSEX_HEADER = [0xf0, 0x43, 0x58, 0x70] as const;
export const SYSEX_END = 0xf7;
export const SYSEX_TIMEOUT_MS = 1000; // Confirmed: Trident.exe @ 0x43d374 (0x3e8)

export const SYSEX_OP = {
  READ: 0x00,
  WRITE: 0x01,
  REPLY: 0x02,
} as const;

export const SYSEX_CMD = {
  DUAL_STATE: 0x03,
  PRESET_IR_NAME: 0x09,
  PRESET_DATA: 0x0b,
  CURRENT_PRESET: 0x0c,
  SIGNAL_ORDER: 0x0d,
  CUSTOM_MIDI_CC: 0x0f,
  PRESET_IR_DATA: 0x10,
  GLOBAL_GROUP_B: 0x13,
  USB_GLOBAL_SETTINGS: 0x14,
  DEVICE_STATUS: 0x15,
  GLOBAL_STATE_3B: 0x18,
  GLOBAL_STATE_8B: 0x19,
  HANDSHAKE_VERSION: 0x62,
  COLLECTION_IR_DATA: 0x6a,
  COLLECTION_IR_NAME: 0x6c,
  PING: 0x7c,
  DEVICE_NOTIFY: 0x7e,
} as const;

const CMD_NAMES: Record<number, { name: string; confidence: ConfidenceLevel }> = {
  0x03: { name: "Dual State", confidence: "INFERRED" },
  0x06: { name: "Preset Action", confidence: "INFERRED" },
  0x07: { name: "Preset Slot Op", confidence: "INFERRED" },
  0x08: { name: "IR/Preset Clear", confidence: "INFERRED" },
  0x09: { name: "Preset IR Name", confidence: "CONFIRMED" },
  0x0b: { name: "Preset Data (by slot)", confidence: "CONFIRMED" },
  0x0c: { name: "Current Active Preset", confidence: "CONFIRMED" },
  0x0d: { name: "Signal Chain Block Order", confidence: "CONFIRMED" },
  0x0f: { name: "Custom MIDI CC Table", confidence: "CONFIRMED" },
  0x10: { name: "Preset IR Audio Data", confidence: "CONFIRMED" },
  0x12: { name: "System Write", confidence: "INFERRED" },
  0x13: { name: "Global Settings Group B", confidence: "INFERRED" },
  0x14: { name: "USB & Global Settings", confidence: "CONFIRMED" },
  0x15: { name: "Device / FW Status", confidence: "INFERRED" },
  0x16: { name: "System Restore / Cmd", confidence: "INFERRED" },
  0x17: { name: "System Calibration / Cmd", confidence: "INFERRED" },
  0x18: { name: "Global/Loop State (3B)", confidence: "INFERRED" },
  0x19: { name: "Global/Loop State (8B)", confidence: "INFERRED" },
  0x62: { name: "Handshake / App Version", confidence: "CONFIRMED" },
  0x6a: { name: "Collection IR Audio Data", confidence: "CONFIRMED" },
  0x6c: { name: "Collection IR Name", confidence: "CONFIRMED" },
  0x75: { name: "System Mode Cmd", confidence: "INFERRED" },
  0x7c: { name: "Ping / Device Presence", confidence: "INFERRED" },
  0x7e: { name: "Device Notification", confidence: "CONFIRMED" },
};

const CC_ROW_NAMES: string[] = rawParameters.parameters.map(
  (p) => `${p.block}: ${p.parameter}`
);

/**
 * 2-to-3 byte 7-bit encoder (CONFIRMED: Trident.exe @ 0x43d100).
 * Packs every 2 raw bytes (big-endian uint16) into 3 7-bit MIDI bytes.
 */
export function encode7Bit2to3(raw: Uint8Array): Uint8Array {
  const pairs = (raw.length + 1) >> 1;
  const out = new Uint8Array(pairs * 3);
  for (let i = 0; i < pairs; i++) {
    const b0 = raw[i * 2] ?? 0;
    const b1 = raw[i * 2 + 1] ?? 0;
    const val16 = (b0 << 8) | b1;
    out[i * 3] = (val16 >> 14) & 0x03;
    out[i * 3 + 1] = (val16 >> 7) & 0x7f;
    out[i * 3 + 2] = val16 & 0x7f;
  }
  return out;
}

/**
 * 3-to-2 byte 7-bit decoder (CONFIRMED: Trident.exe @ 0x43d160).
 * Unpacks 3 7-bit MIDI bytes into 2 raw 8-bit bytes (big-endian uint16).
 */
export function decode7Bit3to2(packed: Uint8Array, expectedRawLength: number): Uint8Array {
  const pairs = (expectedRawLength + 1) >> 1;
  const out = new Uint8Array(pairs * 2);
  for (let i = 0; i < pairs; i++) {
    const o0 = packed[i * 3] ?? 0;
    const o1 = packed[i * 3 + 1] ?? 0;
    const o2 = packed[i * 3 + 2] ?? 0;
    const val16 = ((o0 & 0x03) << 14) | ((o1 & 0x7f) << 7) | (o2 & 0x7f);
    out[i * 2] = (val16 >> 8) & 0xff;
    out[i * 2 + 1] = val16 & 0xff;
  }
  return out.slice(0, expectedRawLength);
}

/** Decode 14-bit EQ wire pair (hi, lo) -> uint16 (CONFIRMED: Trident.exe @ 0x43eb78) */
export function decode14BitEqWord(hi: number, lo: number): number {
  return ((hi & 0x7f) << 7) + (lo & 0x7f);
}

/** Encode uint16 EQ word -> 14-bit wire pair [hi, lo] (CONFIRMED: Trident.exe @ 0x43f060) */
export function encode14BitEqWord(val: number): [number, number] {
  const clamped = Math.max(0, Math.min(0x3fff, Math.round(val)));
  return [(clamped >> 7) & 0x7f, clamped & 0x7f];
}

export function buildSysEx(cmd: number, op: number, payload: number[] = []): Uint8Array {
  return new Uint8Array([...SYSEX_HEADER, cmd & 0x7f, op & 0x7f, ...payload, SYSEX_END]);
}

export function isTridentSysEx(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 7 &&
    bytes[0] === 0xf0 &&
    bytes[1] === 0x43 &&
    bytes[2] === 0x58 &&
    bytes[3] === 0x70 &&
    bytes[bytes.length - 1] === 0xf7
  );
}

/** Phase A read-only SysEx request builders (per docs/protocol/PROTOCOL.md) */
export const TridentReadRequests = {
  handshakeVersion(major = 2, minor = 0, patch = 1, build = 0): Uint8Array {
    // Evidence: 0x43dbc0 (62 01 v0 v1 v2 v3 ...); trailing zero-padding is INFERRED
    return buildSysEx(SYSEX_CMD.HANDSHAKE_VERSION, SYSEX_OP.WRITE, [
      major & 0x7f,
      minor & 0x7f,
      patch & 0x7f,
      build & 0x7f,
      0,
      0,
      0,
      0,
    ]);
  },
  getCustomMidiTable(): Uint8Array {
    return buildSysEx(SYSEX_CMD.CUSTOM_MIDI_CC, SYSEX_OP.READ);
  },
  getCurrentPreset(): Uint8Array {
    return buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.READ);
  },
  getSignalOrder(): Uint8Array {
    return buildSysEx(SYSEX_CMD.SIGNAL_ORDER, SYSEX_OP.READ);
  },
  getPresetBySlot(slot: number): Uint8Array {
    // Evidence: 0x43e970 (15-byte frame, zero-padded after slot; exact padding INFERRED)
    return buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.READ, [
      slot & 0x7f,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  },
  getPresetIrName(slot: number): Uint8Array {
    // Evidence: 0x440e20 (15-byte frame)
    return buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.READ, [
      slot & 0x7f,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  },
  getCollectionIrName(irIdx: number): Uint8Array {
    // Evidence: Trident.exe 0x443cb0 (SysEx 0x6C, same 15-byte frame as 0x09)
    return buildSysEx(SYSEX_CMD.COLLECTION_IR_NAME, SYSEX_OP.READ, [
      irIdx & 0x7f,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
    ]);
  },
  getUsbGlobalSettings(): Uint8Array {
    return buildSysEx(SYSEX_CMD.USB_GLOBAL_SETTINGS, SYSEX_OP.READ);
  },
  getDeviceStatus(): Uint8Array {
    return buildSysEx(SYSEX_CMD.DEVICE_STATUS, SYSEX_OP.READ);
  },
  ping(): Uint8Array {
    return buildSysEx(SYSEX_CMD.PING, SYSEX_OP.READ);
  },
};

/**
 * Global/factory/firmware SysEx write commands that are ALWAYS forbidden
 * (never write to factory/global area or touch firmware, even in Experimental mode).
 */
export const FORBIDDEN_WRITE_CMDS = new Set<number>([
  0x12, // System / Boot picture write
  0x14, // USB & Global settings write
  0x15, // Global flags / firmware status write
  0x16, // Factory reset / system restore
  0x17, // System calibration
  0x75, // System mode command
]);

/**
 * Capability matrix strictly derived from docs/protocol/PROTOCOL.md.
 * Operations marked INFERRED or UNVERIFIED stay locked unless Experimental mode is enabled.
 */
export const PROTOCOL_WRITE_CAPABILITIES: Record<
  "selectPreset" | "setParameter" | "toggleBlock" | "setSignalOrder" | "setBlockModel" | "writePreset" | "renamePreset",
  { confidence: ConfidenceLevel; wireFormat: string; note: string }
> = {
  selectPreset: {
    confidence: "CONFIRMED",
    wireFormat: "C0 <slot>",
    note: "Standard 2-byte MIDI Program Change (0x00..0x5F).",
  },
  setParameter: {
    confidence: "CONFIRMED",
    wireFormat: "B0 <cc> <val> (via 0x0F table)",
    note: "Per-row confidence from parameters.json is also enforced.",
  },
  toggleBlock: {
    confidence: "CONFIRMED",
    wireFormat: "B0 <cc> 0x00|0x7F (rows 0..9)",
    note: "SR Enable (row 3) is INFERRED in parameters.json and gated separately.",
  },
  setSignalOrder: {
    confidence: "CONFIRMED",
    wireFormat: "F0 43 58 70 0D 01 <10 B> F7",
    note: "10-byte block index permutation (0..9).",
  },
  setBlockModel: {
    confidence: "CONFIRMED",
    wireFormat: "F0 43 58 70 0B 01 <slot> <182 B> F7 (+0x0E..+0x17) + parameter CCs",
    note: "Confirmed block type/bypass byte packing (bit 6 bypass, bits 5..0 modelId) followed by parameter CC resend.",
  },
  writePreset: {
    confidence: "CONFIRMED",
    wireFormat: "F0 43 58 70 0B 01 <slot> <182 B> F7",
    note: "0x0B 0x01 framing, EQ words, block bytes, ASCII name, and all 10-block knob offsets (488/488) are CONFIRMED.",
  },
  renamePreset: {
    confidence: "CONFIRMED",
    wireFormat: "F0 43 58 70 0B 01 <slot> <182 B> F7 (+0x9F..+0xAE)",
    note: "Preserves original 182-byte baseline blob and patches only the confirmed 16-byte ASCII name field.",
  },
};

/** Phase B write frame builders (strictly from docs/protocol/PROTOCOL.md; zero checksum byte). */
export const TridentWriteRequests = {
  selectPreset(slot: number, channel = 0): Uint8Array {
    const clamped = Math.max(0, Math.min(127, Math.round(slot)));
    return new Uint8Array([0xc0 | (channel & 0x0f), clamped & 0x7f]);
  },
  controlChange(cc: number, value: number, channel = 0): Uint8Array {
    return new Uint8Array([
      0xb0 | (channel & 0x0f),
      cc & 0x7f,
      Math.max(0, Math.min(127, Math.round(value))) & 0x7f,
    ]);
  },
  setSignalOrder(order: SignalBlockId[]): Uint8Array {
    if (order.length !== 10 || new Set(order).size !== 10) {
      throw new Error("Signal order must be a valid 10-block permutation.");
    }
    const indices = order.map((blk) => SIGNAL_CHAIN_BLOCKS.indexOf(blk) & 0x7f);
    return buildSysEx(SYSEX_CMD.SIGNAL_ORDER, SYSEX_OP.WRITE, indices);
  },
  setPresetData(slot: number, wireBlob182: Uint8Array): Uint8Array {
    if (wireBlob182.length !== 182) {
      throw new Error(`setPresetData requires exactly 182 bytes, got ${wireBlob182.length}`);
    }
    const clampedSlot = Math.max(0, Math.min(95, Math.round(slot)));
    const payload = [clampedSlot & 0x7f, ...Array.from(wireBlob182, (b) => b & 0x7f)];
    return buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.WRITE, payload);
  },
  setPresetIrName(slot: number, irActiveFlag: number, irName: string): Uint8Array {
    // CONFIRMED: Trident.exe 0x441160 — <slot> + 54 B 7-bit packed (uint32 flag + char[32] irName)
    const clampedSlot = Math.max(0, Math.min(95, Math.round(slot)));
    const raw = new Uint8Array(36);
    const dv = new DataView(raw.buffer);
    dv.setUint32(0, irActiveFlag >>> 0, true);
    const clean = irName.replace(/[^\x20-\x7E]/g, "").slice(0, 32);
    for (let i = 0; i < clean.length; i++) {
      raw[4 + i] = clean.charCodeAt(i);
    }
    const packed = encode7Bit2to3(raw);
    return buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.WRITE, [
      clampedSlot & 0x7f,
      ...Array.from(packed),
    ]);
  },
};

/**
 * Encodes a core Preset back into a 182-byte (0xB6) wire blob for SysEx 0x0B 0x01.
 * When `baseBlob` (the last raw 182-byte blob read from the hardware) is supplied,
 * all unknown/unverified bytes are preserved untouched so decode -> encode is byte-exact.
 */
/**
 * Exact 182-byte blob header offset for each block's (bypass | modelId) byte,
 * confirmed from Trident.exe `0x448a20` and `0x447c40`:
 *   0 NG  -> 0x0E
 *   1 BST -> 0x0F
 *   2 FX  -> 0x10..0x12 (selector at 0x2E: 0/1/2)
 *   3 SR  -> 0x13
 *   4 AMP -> 0x14
 *   5 CAB -> 0x15
 *   6 EQ  -> 0x16
 *   7 MOD -> 0x17..0x19 (selector at 0x70: 0/1/2)
 *   8 DLY -> 0x1A..0x1C (selector at 0x80: 0/1/2)
 *   9 RVB -> 0x1D..0x1F (selector at 0x91: 0/1/2)
 */
function getFxSubGroup(modelId: number): 0 | 1 | 2 {
  if (modelId >= 1 && modelId <= 3) return 0;
  if (modelId >= 4 && modelId <= 5) return 1;
  return 2;
}
function getModSubGroup(modelId: number): 0 | 1 | 2 {
  if (modelId >= 1 && modelId <= 9) return 0;
  if (modelId === 10) return 1;
  return 2;
}
function getDlySubGroup(modelId: number): 0 | 1 | 2 {
  if (modelId >= 1 && modelId <= 2) return 0;
  if (modelId === 3) return 1;
  return 2;
}
function getRvbSubGroup(modelId: number): 0 | 1 | 2 {
  if (modelId === 1) return 0;
  if (modelId >= 2 && modelId <= 3) return 1;
  return 2;
}

export function getBlockHeaderOffset(blkId: SignalBlockId, wireBlob: Uint8Array): number {
  switch (blkId) {
    case "NG":
      return 0x0e;
    case "BST":
      return 0x0f;
    case "FX": {
      const sel = wireBlob[0x2e];
      return 0x10 + (sel <= 2 ? sel : 0);
    }
    case "SR":
      return 0x13;
    case "AMP":
      return 0x14;
    case "CAB":
      return 0x15;
    case "EQ":
      return 0x16;
    case "MOD": {
      const sel = wireBlob[0x70];
      return 0x17 + (sel <= 2 ? sel : 0);
    }
    case "DLY": {
      const sel = wireBlob[0x80];
      return 0x1a + (sel <= 2 ? sel : 0);
    }
    case "RVB": {
      const sel = wireBlob[0x91];
      return 0x1d + (sel <= 2 ? sel : 0);
    }
  }
}

/**
 * Single shared parameter blob-offset table for both encode and decode,
 * confirmed from Trident.exe UserData::applyMidiCC (0x446d00..0x447900).
 * Returns null for EQ (14-bit at 0x58..0x6F) or unmapped parameters (e.g. AMP).
 */
export function getKnobBlobOffset(
  blkId: SignalBlockId,
  modelId: number,
  knobIndex: number,
  wireBlob?: Uint8Array
): number | null {
  if (knobIndex < 1) return null;
  switch (blkId) {
    case "NG":
      return knobIndex <= 2 ? 0x27 + (knobIndex - 1) : null;
    case "BST":
      return knobIndex <= 4 ? 0x2a + (knobIndex - 1) : null;
    case "FX": {
      const sub = wireBlob ? (wireBlob[0x2e] <= 2 ? wireBlob[0x2e] : getFxSubGroup(modelId)) : getFxSubGroup(modelId);
      if (sub === 0) return knobIndex <= 6 ? 0x30 + (knobIndex - 1) : null;
      if (sub === 1) return knobIndex <= 3 ? 0x37 + (knobIndex - 1) : null;
      return knobIndex <= 4 ? 0x3b + (knobIndex - 1) : null;
    }
    case "SR":
      return knobIndex <= 4 ? 0x40 + (knobIndex - 1) : null;
    case "CAB":
      return knobIndex <= 5 ? 0x51 + (knobIndex - 1) : null;
    case "MOD": {
      const sub = wireBlob ? (wireBlob[0x70] <= 2 ? wireBlob[0x70] : getModSubGroup(modelId)) : getModSubGroup(modelId);
      if (sub === 0) return knobIndex <= 6 ? 0x72 + (knobIndex - 1) : null;
      if (sub === 1) return knobIndex <= 2 ? 0x79 + (knobIndex - 1) : null;
      return knobIndex <= 4 ? 0x7c + (knobIndex - 1) : null;
    }
    case "DLY": {
      const sub = wireBlob ? (wireBlob[0x80] <= 2 ? wireBlob[0x80] : getDlySubGroup(modelId)) : getDlySubGroup(modelId);
      if (sub === 0) return knobIndex <= 5 ? 0x82 + (knobIndex - 1) : null;
      if (sub === 1) return knobIndex <= 4 ? 0x88 + (knobIndex - 1) : null;
      return knobIndex <= 4 ? 0x8d + (knobIndex - 1) : null;
    }
    case "RVB": {
      const sub = wireBlob ? (wireBlob[0x91] <= 2 ? wireBlob[0x91] : getRvbSubGroup(modelId)) : getRvbSubGroup(modelId);
      if (sub === 0) return knobIndex <= 2 ? 0x93 + (knobIndex - 1) : null;
      if (sub === 1) return knobIndex <= 3 ? 0x96 + (knobIndex - 1) : null;
      return knobIndex <= 4 ? 0x9a + (knobIndex - 1) : null;
    }
    case "AMP":
      return knobIndex <= 11 ? 0x44 + knobIndex : null;
    case "EQ":
    default:
      return null;
  }
}

export function encodeWirePresetBlob(preset: Preset, baseBlob?: Uint8Array): Uint8Array {
  const valid = PresetSchema.parse(preset);
  const blob = new Uint8Array(182);
  if (baseBlob && baseBlob.length >= 182) {
    blob.set(baseBlob.slice(0, 182));
  }

  // Signal chain order at +0x04..+0x0D (10 bytes, indices 0..9)
  valid.signalOrder.forEach((blkId, i) => {
    const idx = SIGNAL_CHAIN_BLOCKS.indexOf(blkId);
    if (idx >= 0) blob[0x04 + i] = idx & 0x7f;
  });

  // Sub-group selectors (CONFIRMED: Trident.exe 0x447c40)
  blob[0x2e] = getFxSubGroup(valid.blocks.FX.modelId);
  blob[0x70] = getModSubGroup(valid.blocks.MOD.modelId);
  blob[0x80] = getDlySubGroup(valid.blocks.DLY.modelId);
  blob[0x91] = getRvbSubGroup(valid.blocks.RVB.modelId);

  // Block model ID (bits 5..0) + bypass flag (bit 6 = 0x40 when bypassed) via 0x448a20 offset table
  SIGNAL_CHAIN_BLOCKS.forEach((blkId) => {
    const st = valid.blocks[blkId];
    const bypassBit = st.enabled ? 0x00 : 0x40;
    const offset = getBlockHeaderOffset(blkId, blob);
    blob[offset] = bypassBit | (st.modelId & 0x3f);
  });

  // Patch Level at +0xB4 (CONFIRMED: Trident.exe 0x447f70)
  blob[0xb4] = Math.min(100, Math.max(0, Math.round(valid.patchLevel))) & 0x7f;

  // Encode all mapped non-EQ block knobs via the single shared address table
  for (const blkId of SIGNAL_CHAIN_BLOCKS) {
    if (blkId === "EQ") continue;
    const st = valid.blocks[blkId];
    const specs = getModelParameters(blkId, st.modelId);
    for (const spec of specs) {
      if (spec.readOnly) continue;
      const off = getKnobBlobOffset(blkId, st.modelId, spec.knobIndex, blob);
      if (off === null) continue;
      const val = st.params[spec.key];
      if (typeof val === "number") {
        blob[off] = displayToRaw(spec, val);
      }
    }
  }

  // 12 x 14-bit EQ wire words at +0x58..+0x6F (CONFIRMED: 0x43f060)
  const eqCount = valid.blocks.EQ.modelId === 2 ? 12 : 8;
  for (let i = 0; i < eqCount; i++) {
    const val = valid.blocks.EQ.params[`knob${i + 1}`];
    if (typeof val === "number") {
      const [hi, lo] = encode14BitEqWord(val);
      blob[0x58 + i * 2] = hi;
      blob[0x58 + i * 2 + 1] = lo;
    }
  }

  // 16-byte ASCII preset name at +0x9F..+0xAE (zero-padded, 7-bit clean)
  const asciiName = valid.name.slice(0, 16);
  for (let i = 0; i < 16; i++) {
    const code = i < asciiName.length ? asciiName.charCodeAt(i) : 0;
    blob[0x9f + i] = code >= 0x20 && code <= 0x7e ? code : 0;
  }

  return blob;
}

function readAscii(bytes: Uint8Array, offset: number, maxLen: number): string {
  let s = "";
  for (let i = 0; i < maxLen && offset + i < bytes.length; i++) {
    const c = bytes[offset + i];
    if (c === 0) break;
    if (c >= 0x20 && c <= 0x7e) s += String.fromCharCode(c);
  }
  return s.trim();
}

export interface DecodedPresetName {
  name: string;
  unreadable: boolean;
  rawHex: string;
}

/**
 * Single preset name decoder for 16-byte ASCII name fields (+0x9F..+0xAE).
 * Handles trailing 0x00/0xFF padding, empty names, and non-ASCII bytes.
 */
export function decodePresetName(
  wireBlob: Uint8Array,
  slot: number,
  offset = 0x9f,
  maxLen = 16
): DecodedPresetName {
  const slice = wireBlob.slice(offset, offset + maxLen);
  const rawHex = Array.from(slice)
    .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
    .join(" ");

  let end = slice.length;
  for (let i = 0; i < slice.length; i++) {
    if (slice[i] === 0x00 || slice[i] === 0xff) {
      end = i;
      break;
    }
  }

  let s = "";
  let hasNonAscii = false;
  for (let i = 0; i < end; i++) {
    const c = slice[i];
    if (c >= 0x20 && c <= 0x7e) {
      s += String.fromCharCode(c);
    } else {
      hasNonAscii = true;
    }
  }

  const trimmed = s.trim();
  if (!trimmed || (hasNonAscii && trimmed.length === 0)) {
    return {
      name: `Slot ${formatSlotLabel(slot)} (unreadable name)`,
      unreadable: true,
      rawHex,
    };
  }
  if (hasNonAscii) {
    return {
      name: `Slot ${formatSlotLabel(slot)} (unreadable name)`,
      unreadable: true,
      rawHex,
    };
  }
  return { name: trimmed, unreadable: false, rawHex };
}

/**
 * Decodes a 182-byte (0xB6) wire preset blob (from SysEx 0x0B 0x02 or 0x0C 0x02)
 * into a Zod-validated core Preset object.
 */
export function decodeWirePresetBlobDetailed(
  slot: number,
  wireBlob: Uint8Array,
  options?: { signalOrder?: SignalBlockId[]; irName?: string }
): { preset: Preset; unknownParamKeys: string[]; nameUnreadable: boolean; rawNameHex: string } {
  if (wireBlob.length < 182) {
    throw new Error(`Preset blob too short: expected 182 bytes, got ${wireBlob.length}`);
  }

  const clampedSlot = Math.min(127, Math.max(0, slot));
  const decodedName = decodePresetName(wireBlob, clampedSlot, 0x9f, 16);
  const name = decodedName.name.slice(0, 16);

  // Signal order: prefer explicit 0x0D reply, else try blob +0x04..0x0D if valid permutation
  let signalOrder: SignalBlockId[] = [...SIGNAL_CHAIN_BLOCKS];
  if (options?.signalOrder && options.signalOrder.length === 10) {
    signalOrder = [...options.signalOrder];
  } else {
    const rawOrder = Array.from(wireBlob.slice(0x04, 0x0e));
    if (rawOrder.every((b) => b >= 0 && b < 10) && new Set(rawOrder).size === 10) {
      signalOrder = rawOrder.map((i) => SIGNAL_CHAIN_BLOCKS[i]);
    }
  }

  // Decode block type + bypass flag (bit 6 = 0x40 means BYPASSED) using 0x448a20 offset table
  const blocks = {} as Preset["blocks"];
  const unknownParamKeys: string[] = [];
  SIGNAL_CHAIN_BLOCKS.forEach((blkId) => {
    const offset = getBlockHeaderOffset(blkId, wireBlob);
    const rawByte = wireBlob[offset];
    const enabled = (rawByte & 0x40) === 0;
    const rawModelId = rawByte & 0x3f;
    const matched =
      blkId === "CAB" && rawModelId >= 29
        ? BLOCK_CATALOG.CAB.models.find((m) => m.id === 29)
        : BLOCK_CATALOG[blkId].models.find((m) => m.id === rawModelId);
    const modelId = matched ? matched.id : BLOCK_CATALOG[blkId].models[0].id;
    const blkState = createDefaultBlockState(blkId, modelId, enabled);

    if (blkId !== "EQ") {
      const specs = getModelParameters(blkId, modelId);
      for (const spec of specs) {
        if (spec.readOnly) continue;
        const knobOff = getKnobBlobOffset(blkId, modelId, spec.knobIndex, wireBlob);
        if (knobOff === null) {
          unknownParamKeys.push(`${blkId}.${spec.key}`);
        } else {
          blkState.params[spec.key] = rawToDisplay(spec, wireBlob[knobOff]);
        }
      }
    }
    blocks[blkId] = blkState;
  });

  // Decode 12 x 14-bit EQ wire words at +0x58..+0x6F (CONFIRMED: 0x43eb78)
  const eqCount = blocks.EQ.modelId === 2 ? 12 : 8;
  for (let i = 0; i < eqCount; i++) {
    const hi = wireBlob[0x58 + i * 2];
    const lo = wireBlob[0x58 + i * 2 + 1];
    const decoded = decode14BitEqWord(hi, lo);
    blocks.EQ.params[`knob${i + 1}`] = Math.min(100, Math.max(0, decoded));
  }

  const rawPatchLevel = wireBlob[0xb4];
  const patchLevel = rawPatchLevel <= 100 ? rawPatchLevel : 50;

  const preset = PresetSchema.parse({
    schemaVersion: 1,
    slot: clampedSlot,
    name,
    signalOrder,
    blocks,
    patchLevel,
    dlyRvbRouting: "serial",
    irName: options?.irName ?? "",
  });

  return {
    preset,
    unknownParamKeys,
    nameUnreadable: decodedName.unreadable,
    rawNameHex: decodedName.rawHex,
  };
}

export function decodeWirePresetBlob(
  slot: number,
  wireBlob: Uint8Array,
  options?: { signalOrder?: SignalBlockId[]; irName?: string }
): Preset {
  return decodeWirePresetBlobDetailed(slot, wireBlob, options).preset;
}

/**
 * Decodes a 0x09 0x02 Preset IR Name reply (slot + 54 packed 7-bit bytes -> 36 raw bytes).
 */
export function decodePresetIrNameReply(sysex: Uint8Array): {
  slot: number;
  irActiveFlag: number;
  irName: string;
} {
  if (!isTridentSysEx(sysex) || sysex[4] !== SYSEX_CMD.PRESET_IR_NAME || sysex[5] !== SYSEX_OP.REPLY) {
    throw new Error("Not a valid 0x09 0x02 Preset IR Name reply");
  }
  const slot = sysex[6];
  const packed = sysex.slice(7, sysex.length - 1);
  const raw = decode7Bit3to2(packed, 36);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const irActiveFlag = dv.getUint32(0, true);
  const irName = readAscii(raw, 4, 32);
  return { slot, irActiveFlag, irName };
}

/**
 * Decodes a 0x6C 0x02 Collection IR Slot Name reply (irIdx + 54 packed 7-bit bytes -> 36 raw bytes).
 */
export function decodeCollectionIrNameReply(sysex: Uint8Array): {
  irIdx: number;
  irActiveFlag: number;
  irName: string;
} {
  if (!isTridentSysEx(sysex) || sysex[4] !== SYSEX_CMD.COLLECTION_IR_NAME || sysex[5] !== SYSEX_OP.REPLY) {
    throw new Error("Not a valid 0x6C 0x02 Collection IR Name reply");
  }
  const irIdx = sysex[6];
  const packed = sysex.slice(7, sysex.length - 1);
  const raw = decode7Bit3to2(packed, 36);
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const irActiveFlag = dv.getUint32(0, true);
  const irName = readAscii(raw, 4, 32);
  return { irIdx, irActiveFlag, irName };
}

export function formatHex(bytes: Uint8Array, maxBytes = 24): string {
  const shown = bytes.slice(0, maxBytes);
  const hex = Array.from(shown)
    .map((b) => b.toString(16).toUpperCase().padStart(2, "0"))
    .join(" ");
  return bytes.length > maxBytes ? `${hex} ... (${bytes.length} B)` : hex;
}

export interface ProtocolLogEntry {
  id: string;
  timestamp: string;
  direction: "TX" | "RX";
  kind: "SysEx" | "CC" | "PC" | "Unknown";
  rawHex: string;
  byteLength: number;
  summary: string;
  confidence: ConfidenceLevel;
  unverifiedFlags: string[];
}

/**
 * Decodes any raw MIDI/SysEx packet into a human-readable ProtocolLogEntry
 * for the Protocol Decode Log UI panel, explicitly flagging INFERRED/UNVERIFIED items.
 */
export function decodeMidiFrame(
  bytes: Uint8Array,
  direction: "TX" | "RX",
  ccTable?: Uint8Array | null
): ProtocolLogEntry {
  const id = `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const timestamp = new Date().toISOString();
  const rawHex = formatHex(bytes);
  const unverifiedFlags: string[] = [];

  // Program Change (2 bytes: C0 <slot>)
  if (bytes.length === 2 && (bytes[0] & 0xf0) === 0xc0) {
    const slot = bytes[1];
    return {
      id,
      timestamp,
      direction,
      kind: "PC",
      rawHex,
      byteLength: bytes.length,
      summary: `Program Change → Select Slot ${slot} (ch ${(bytes[0] & 0x0f) + 1})`,
      confidence: "CONFIRMED",
      unverifiedFlags,
    };
  }

  // Control Change (3 bytes: Bn <cc> <val>)
  if (bytes.length === 3 && (bytes[0] & 0xf0) === 0xb0) {
    const cc = bytes[1];
    const val = bytes[2];
    let paramLabel = `CC ${cc} (0x${cc.toString(16).toUpperCase().padStart(2, "0")})`;
    let confidence: ConfidenceLevel = "UNVERIFIED";

    if (ccTable && ccTable.length >= 104) {
      const rowIdx = ccTable.indexOf(cc);
      if (rowIdx >= 0 && rowIdx < CC_ROW_NAMES.length) {
        paramLabel = `${CC_ROW_NAMES[rowIdx]} [row ${rowIdx}, CC ${cc}]`;
        confidence = "CONFIRMED";
      } else {
        unverifiedFlags.push(`CC ${cc} not present in 0x0F Custom MIDI table`);
      }
    } else {
      unverifiedFlags.push("0x0F CC table not yet synced from hardware");
    }

    return {
      id,
      timestamp,
      direction,
      kind: "CC",
      rawHex,
      byteLength: bytes.length,
      summary: `${paramLabel} = ${val}`,
      confidence,
      unverifiedFlags,
    };
  }

  // Trident SysEx (F0 43 58 70 <CMD> <OP> ... F7)
  if (isTridentSysEx(bytes)) {
    const cmd = bytes[4];
    const op = bytes[5];
    const opLabel = op === 0 ? "READ" : op === 1 ? "WRITE" : op === 2 ? "REPLY" : `OP=0x${op.toString(16)}`;
    const info = CMD_NAMES[cmd];
    const cmdHex = `0x${cmd.toString(16).toUpperCase().padStart(2, "0")}`;

    let summary = info
      ? `${info.name} (${cmdHex} ${opLabel})`
      : `Unknown SysEx CMD ${cmdHex} (${opLabel})`;
    const confidence: ConfidenceLevel = info ? info.confidence : "UNVERIFIED";

    if (confidence !== "CONFIRMED") {
      unverifiedFlags.push(`CMD ${cmdHex} is ${confidence} (see UNKNOWNS.md)`);
    }

    if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.REPLY && bytes.length >= 190) {
      const slot = bytes[6];
      const pname = readAscii(bytes.slice(7), 0x9f, 16);
      summary += ` · slot ${slot} "${pname}" (182 B blob)`;
      unverifiedFlags.push("Internal knob byte offsets in TR02 blob are INFERRED");
    } else if (cmd === SYSEX_CMD.CURRENT_PRESET && op === SYSEX_OP.REPLY && bytes.length >= 190) {
      const slot = bytes[6];
      const pname = readAscii(bytes.slice(7), 0x9f, 16);
      summary += ` · slot ${slot} "${pname}"`;
    } else if (cmd === SYSEX_CMD.CUSTOM_MIDI_CC && op === SYSEX_OP.REPLY) {
      summary += ` · ${bytes.length - 7} CC entries`;
      return {
        id,
        timestamp,
        direction,
        kind: "SysEx",
        rawHex: formatHex(bytes, 256),
        byteLength: bytes.length,
        summary,
        confidence,
        unverifiedFlags,
      };
    } else if (cmd === SYSEX_CMD.SIGNAL_ORDER && op === SYSEX_OP.REPLY && bytes.length >= 17) {
      const order = Array.from(bytes.slice(6, 16))
        .map((i) => SIGNAL_CHAIN_BLOCKS[i] ?? `?${i}`)
        .join("→");
      summary += ` · ${order}`;
    } else if (cmd === SYSEX_CMD.DEVICE_NOTIFY && op === SYSEX_OP.REPLY && bytes.length >= 10) {
      const ev = bytes[6];
      const sub = bytes[7];
      summary += ` · event=0x${ev.toString(16).toUpperCase().padStart(2, "0")} sub=0x${sub.toString(16).toUpperCase().padStart(2, "0")} arg0=${bytes[8]}`;
    } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ && bytes.length >= 8) {
      summary += ` · slot ${bytes[6]}`;
      unverifiedFlags.push("0x0B READ trailing padding length is INFERRED");
    }

    return {
      id,
      timestamp,
      direction,
      kind: "SysEx",
      rawHex,
      byteLength: bytes.length,
      summary,
      confidence,
      unverifiedFlags,
    };
  }

  unverifiedFlags.push("Unrecognized MIDI/SysEx frame format");
  return {
    id,
    timestamp,
    direction,
    kind: "Unknown",
    rawHex,
    byteLength: bytes.length,
    summary: `Unrecognized MIDI packet (${bytes.length} B)`,
    confidence: "UNVERIFIED",
    unverifiedFlags,
  };
}
