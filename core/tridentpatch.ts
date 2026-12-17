import {
  BLOCK_CATALOG,
  createDefaultBlockState,
  Preset,
  PresetSchema,
  SIGNAL_CHAIN_BLOCKS,
  SignalBlockId,
} from "./schema";

/**
 * Native NUX Trident .tridentpatch v2 binary codec.
 * Evidence: docs/protocol/preset-format.md (Trident.exe v2.0.1 @ 0x44a490, 0x442f20, 0x4499a0).
 *
 * Exact single-preset v2 layout (9,658 bytes / 0x25BA):
 *   0x0000..0x0003 (4 B)    : uint32_le slot_id
 *   0x0004..0x00B9 (182 B)  : TR02 preset parameter blob
 *                             - +0x00..0x03: "TR02"
 *                             - +0x04..0x0D: 10-byte signal chain block order
 *                             - +0x0E..0x17: 10-byte block type + bit6(0x40) bypass flags
 *                             - +0x58..0x6F: 12 x uint16_le EQ values
 *                             - +0x9F..0xAE: 16-byte ASCII preset name
 *   0x00BA..0x00BD (4 B)    : uint32_le ir_flag_or_id
 *   0x00BE..0x00DD (32 B)   : char[32] ir_name
 *   0x00DE..0x0109 (44 B)   : RIFF/WAVE header
 *   0x010A..0x2109 (8192 B) : IR PCM audio payload
 *   0x210A..0x25B9 (1200 B) : IR trailer
 */

export const TRIDENTPATCH_V2_SIZE = 0x25ba; // 9,658 bytes
const BLOB_OFFSET = 0x0004;
const MAGIC = "TR02";

function writeAscii(view: Uint8Array, offset: number, maxLen: number, text: string) {
  for (let i = 0; i < maxLen; i++) {
    view[offset + i] = i < text.length ? text.charCodeAt(i) & 0x7f : 0;
  }
}

function readAscii(view: Uint8Array, offset: number, maxLen: number): string {
  let out = "";
  for (let i = 0; i < maxLen; i++) {
    const c = view[offset + i];
    if (c === 0) break;
    if (c >= 0x20 && c <= 0x7e) out += String.fromCharCode(c);
  }
  return out.trim();
}

export function serializePresetToJson(preset: Preset): string {
  const validated = PresetSchema.parse(preset);
  return JSON.stringify(validated, null, 2);
}

export function parsePresetFromJson(jsonText: string): Preset {
  const raw = JSON.parse(jsonText);
  return PresetSchema.parse(raw);
}

/**
 * Serializes a validated Preset to the 9,658-byte native .tridentpatch v2 container.
 * NOTE: Unverified internal knob offsets outside CONFIRMED regions (magic, order,
 * block type/bypass, EQ words, preset name, IR header) are zero-filled until
 * hardware capture confirms them (see docs/protocol/UNKNOWNS.md).
 */
export function serializeTridentPatch(preset: Preset): Uint8Array {
  const p = PresetSchema.parse(preset);
  const buf = new Uint8Array(TRIDENTPATCH_V2_SIZE);
  const dv = new DataView(buf.buffer);

  // 0x0000: slot_id (uint32 LE)
  dv.setUint32(0x0000, p.slot, true);

  // 0x0004: "TR02" magic
  writeAscii(buf, BLOB_OFFSET + 0x00, 4, MAGIC);

  // 0x0004 + 0x04..0x0D: signal chain order (10 bytes)
  p.signalOrder.forEach((blk, i) => {
    buf[BLOB_OFFSET + 0x04 + i] = SIGNAL_CHAIN_BLOCKS.indexOf(blk);
  });

  // 0x0004 + 0x0E..0x17: block modelId (bits 0..5) + bypass flag (bit 6 = 0x40 when OFF)
  SIGNAL_CHAIN_BLOCKS.forEach((blkId, i) => {
    const blk = p.blocks[blkId];
    const bypassBit = blk.enabled ? 0x00 : 0x40;
    buf[BLOB_OFFSET + 0x0e + i] = (blk.modelId & 0x3f) | bypassBit;
  });

  // 0x0004 + 0x58..0x6F: 12 x uint16 EQ words
  for (let i = 0; i < 12; i++) {
    const val = p.blocks.EQ.params[`knob${i + 1}`] ?? 50;
    dv.setUint16(BLOB_OFFSET + 0x58 + i * 2, val, true);
  }

  // 0x0004 + 0x9F..0xAE: 16-byte ASCII preset name
  writeAscii(buf, BLOB_OFFSET + 0x9f, 16, p.name);

  // 0x00BA: IR flag + 0x00BE: 32-byte IR name
  dv.setUint32(0x00ba, p.irName ? 1 : 0, true);
  writeAscii(buf, 0x00be, 32, p.irName);

  // 0x00DE: Standard 44-byte RIFF/WAVE header (matching Trident.exe @ 0x44a66c)
  writeAscii(buf, 0x00de, 4, "RIFF");
  dv.setUint32(0x00e2, 36 + 0x2000, true);
  writeAscii(buf, 0x00e6, 4, "WAVE");
  writeAscii(buf, 0x00ea, 4, "fmt ");
  dv.setUint32(0x00ee, 16, true);
  dv.setUint16(0x00f2, 1, true); // PCM
  dv.setUint16(0x00f4, 1, true); // Mono
  dv.setUint32(0x00f6, 48000, true);
  dv.setUint32(0x00fa, 48000 * 3, true);
  dv.setUint16(0x00fe, 3, true);
  dv.setUint16(0x0100, 24, true);
  writeAscii(buf, 0x0102, 4, "data");
  dv.setUint32(0x0106, 0x2000, true);

  return buf;
}

/**
 * Parses a 9,658-byte native .tridentpatch v2 file into a validated Preset object.
 */
export function parseTridentPatch(bytes: Uint8Array): Preset {
  if (bytes.byteLength !== TRIDENTPATCH_V2_SIZE) {
    throw new Error(
      `Invalid .tridentpatch size: expected ${TRIDENTPATCH_V2_SIZE} bytes (v2), got ${bytes.byteLength}`
    );
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const slotRaw = dv.getUint32(0x0000, true);
  const slot = Math.min(95, Math.max(0, slotRaw));

  const magic = readAscii(bytes, BLOB_OFFSET, 4);
  if (magic !== MAGIC) {
    throw new Error(`Invalid .tridentpatch magic: expected "${MAGIC}", got "${magic}"`);
  }

  const name = readAscii(bytes, BLOB_OFFSET + 0x9f, 16) || `Preset ${slot + 1}`;
  const irName = readAscii(bytes, 0x00be, 32);

  // Parse signal order if valid permutation of 0..9, else default order
  const orderBytes = Array.from(bytes.slice(BLOB_OFFSET + 0x04, BLOB_OFFSET + 0x0e));
  const isValidOrder =
    orderBytes.every((b) => b >= 0 && b < 10) && new Set(orderBytes).size === 10;
  const signalOrder: SignalBlockId[] = isValidOrder
    ? orderBytes.map((i) => SIGNAL_CHAIN_BLOCKS[i])
    : [...SIGNAL_CHAIN_BLOCKS];

  const blocks = {} as Preset["blocks"];
  SIGNAL_CHAIN_BLOCKS.forEach((blkId, i) => {
    const rawByte = bytes[BLOB_OFFSET + 0x0e + i];
    const enabled = (rawByte & 0x40) === 0;
    const rawModelId = rawByte & 0x3f;
    const validModel = BLOCK_CATALOG[blkId].models.find((m) => m.id === rawModelId);
    const modelId = validModel ? validModel.id : BLOCK_CATALOG[blkId].models[0].id;
    blocks[blkId] = createDefaultBlockState(blkId, modelId, enabled);
  });

  // Restore EQ values from +0x58..0x6F (clamped to 0..100 for UI compatibility)
  const eqCount = blocks.EQ.modelId === 2 ? 12 : 8;
  for (let i = 0; i < eqCount; i++) {
    const v = dv.getUint16(BLOB_OFFSET + 0x58 + i * 2, true);
    blocks.EQ.params[`knob${i + 1}`] = Math.min(100, Math.max(0, v));
  }

  return PresetSchema.parse({
    schemaVersion: 1,
    slot,
    name,
    signalOrder,
    blocks,
    patchLevel: 50,
    dlyRvbRouting: "serial",
    irName,
  });
}
