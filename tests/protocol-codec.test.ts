import { describe, it, expect } from "vitest";
import {
  buildSysEx,
  decode14BitEqWord,
  decode7Bit3to2,
  decodeMidiFrame,
  decodePresetIrNameReply,
  decodeWirePresetBlob,
  encode14BitEqWord,
  encode7Bit2to3,
  SYSEX_CMD,
  SYSEX_OP,
  TridentReadRequests,
} from "@device/protocol-codec";

describe("NUX Trident protocol codec (PROTOCOL.md)", () => {
  it("round-trips 2-to-3 byte 7-bit packing (Trident.exe 0x43d100 / 0x43d160)", () => {
    const raw = new Uint8Array([0x00, 0x00, 0xff, 0xff, 0x80, 0x7f, 0x12, 0x34, 0xab, 0xcd]);
    const packed = encode7Bit2to3(raw);
    expect(packed.length).toBe(15);
    // Every wire byte MUST be 7-bit clean (< 0x80)
    expect(Array.from(packed).every((b) => b < 0x80)).toBe(true);

    const unpacked = decode7Bit3to2(packed, raw.length);
    expect(Array.from(unpacked)).toEqual(Array.from(raw));
  });

  it("round-trips 36-byte IR name struct -> 54 wire bytes -> 0x09 0x02 reply decode", () => {
    const raw = new Uint8Array(36);
    new DataView(raw.buffer).setUint32(0, 1, true);
    const irText = "OwnHammer_412_V30";
    for (let i = 0; i < irText.length; i++) raw[4 + i] = irText.charCodeAt(i);

    const packed = encode7Bit2to3(raw);
    expect(packed.length).toBe(54);

    const reply = buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.REPLY, [3, ...packed]);
    const decoded = decodePresetIrNameReply(reply);
    expect(decoded.slot).toBe(3);
    expect(decoded.irActiveFlag).toBe(1);
    expect(decoded.irName).toBe("OwnHammer_412_V30");
  });

  it("round-trips 14-bit EQ words (hi << 7 | lo)", () => {
    for (const v of [0, 50, 100, 127, 128, 4096, 16383]) {
      const [hi, lo] = encode14BitEqWord(v);
      expect(hi).toBeLessThan(128);
      expect(lo).toBeLessThan(128);
      expect(decode14BitEqWord(hi, lo)).toBe(v);
    }
  });

  it("decodes a 182-byte TR02 wire preset blob into core Preset schema", () => {
    const blob = new Uint8Array(182);
    // "TR02"
    blob.set([0x54, 0x52, 0x30, 0x32], 0);
    // Signal order 0..9
    for (let i = 0; i < 10; i++) blob[0x04 + i] = i;
    // Block types + bypass via Trident.exe 0x448a20 offset table:
    // NG (0x0E) ON (1), BST (0x0F) OFF (0x40 | 4), AMP (0x14) ON (14 = SLO 100), CAB (0x15) ON (14), EQ (0x16) ON (1)
    blob[0x0e] = 1;
    blob[0x0f] = 0x40 | 4;
    blob[0x14] = 14;
    blob[0x15] = 14;
    blob[0x16] = 1; // 7-BAND EQ ON
    // EQ Band 1 at +0x58: value 72 -> [0, 72]
    const [hi, lo] = encode14BitEqWord(72);
    blob[0x58] = hi;
    blob[0x59] = lo;
    // Preset name at +0x9F
    const name = "SLO Wire Test";
    for (let i = 0; i < name.length; i++) blob[0x9f + i] = name.charCodeAt(i);

    const preset = decodeWirePresetBlob(2, blob, { irName: "Celestion_V30" });
    expect(preset.slot).toBe(2);
    expect(preset.name).toBe("SLO Wire Test");
    expect(preset.blocks.BST.enabled).toBe(false);
    expect(preset.blocks.BST.modelId).toBe(4);
    expect(preset.blocks.AMP.enabled).toBe(true);
    expect(preset.blocks.AMP.modelId).toBe(14);
    expect(preset.blocks.EQ.params.knob1).toBe(72);
    expect(preset.irName).toBe("Celestion_V30");
  });

  it("decodes frames and flags UNVERIFIED/INFERRED items accurately", () => {
    // 1. Confirmed PC
    const pc = decodeMidiFrame(new Uint8Array([0xc0, 5]), "RX");
    expect(pc.kind).toBe("PC");
    expect(pc.confidence).toBe("CONFIRMED");
    expect(pc.unverifiedFlags).toHaveLength(0);

    // 2. CC without 0x0F table -> flagged UNVERIFIED
    const ccNoTable = decodeMidiFrame(new Uint8Array([0xb0, 37, 80]), "RX", null);
    expect(ccNoTable.confidence).toBe("UNVERIFIED");
    expect(ccNoTable.unverifiedFlags.length).toBeGreaterThan(0);

    // 3. CC with 0x0F table -> CONFIRMED
    const table = new Uint8Array(136);
    for (let i = 0; i < 136; i++) table[i] = i & 0x7f;
    const ccWithTable = decodeMidiFrame(new Uint8Array([0xb0, 37, 80]), "RX", table);
    expect(ccWithTable.confidence).toBe("CONFIRMED");
    expect(ccWithTable.summary).toContain("AMP: Amp Knob 1");

    // 4. 0x0B READ request -> flags INFERRED padding
    const readReq = decodeMidiFrame(TridentReadRequests.getPresetBySlot(0), "TX");
    expect(readReq.kind).toBe("SysEx");
    expect(readReq.unverifiedFlags.some((f) => f.includes("INFERRED"))).toBe(true);
  });
});
