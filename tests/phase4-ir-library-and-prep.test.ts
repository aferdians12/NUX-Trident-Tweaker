import { describe, it, expect } from "vitest";
import {
  parseWavBuffer,
  prepareIrForDevice,
  sanitizeIrName,
  encodeWav24BitMono,
  TARGET_IR_MAX_SAMPLES,
  TARGET_IR_SAMPLE_RATE,
} from "../core/ir/irProcessor";
import {
  addLocalIrEntry,
  deleteLocalIrEntry,
  getIrRightsNoticeAccepted,
  loadLocalIrLibrary,
  renameLocalIrEntry,
  saveLocalIrLibrary,
  setIrRightsNoticeAccepted,
  uint8ToBase64,
} from "../data/irLibrary";
import {
  TridentReadRequests,
  TridentWriteRequests,
  decodeCollectionIrNameReply,
  decodePresetIrNameReply,
  encode7Bit2to3,
  buildSysEx,
  SYSEX_CMD,
  SYSEX_OP,
} from "../device/protocol-codec";
import { MockDeviceAdapter } from "../device/mock-adapter";
import { useEditorStore } from "../ui/store/useEditorStore";

function buildTestWav(opts: {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  frames: number;
}): Uint8Array {
  const bytesPerSample = opts.bitsPerSample / 8;
  const dataSize = opts.frames * opts.channels * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) u8[off + i] = s.charCodeAt(i);
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, opts.channels, true);
  view.setUint32(24, opts.sampleRate, true);
  view.setUint32(28, opts.sampleRate * opts.channels * bytesPerSample, true);
  view.setUint16(32, opts.channels * bytesPerSample, true);
  view.setUint16(34, opts.bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < opts.frames; i++) {
    const val = Math.exp(-i / 120) * Math.sin((2 * Math.PI * 440 * i) / opts.sampleRate) * 0.5;
    for (let ch = 0; ch < opts.channels; ch++) {
      const p = 44 + (i * opts.channels + ch) * bytesPerSample;
      if (opts.bitsPerSample === 16) {
        view.setInt16(p, Math.round(val * 32767), true);
      } else if (opts.bitsPerSample === 24) {
        const iv = Math.round(val * 8388607);
        u8[p] = iv & 0xff;
        u8[p + 1] = (iv >> 8) & 0xff;
        u8[p + 2] = (iv >> 16) & 0xff;
      }
    }
  }
  return u8;
}

describe("Phase 4: IR Validation, Preparation & Local Library", () => {
  it("parses, resamples (44.1kHz stereo -> 48kHz mono 24-bit), trims, and normalizes IR without mutating original", () => {
    const raw = buildTestWav({ sampleRate: 44100, channels: 2, bitsPerSample: 16, frames: 4096 });
    const rawCopy = raw.slice();
    const parsed = parseWavBuffer(raw);
    expect(parsed.sampleRate).toBe(44100);
    expect(parsed.channels).toBe(2);
    expect(parsed.bitDepth).toBe(16);

    const prepared = prepareIrForDevice(parsed, { normalize: true });
    expect(prepared.sampleRate).toBe(TARGET_IR_SAMPLE_RATE);
    expect(prepared.channels).toBe(1);
    expect(prepared.bitDepth).toBe(24);
    expect(prepared.samples.length).toBe(TARGET_IR_MAX_SAMPLES);
    expect(prepared.peakDb).toBeCloseTo(-1.0, 0);
    expect(prepared.spectrumBins.length).toBe(16);
    expect(raw).toEqual(rawCopy);

    // Prepared WAV bytes re-parse cleanly as 48kHz 24-bit mono
    const reparsed = parseWavBuffer(prepared.wavBytes);
    expect(reparsed.sampleRate).toBe(48000);
    expect(reparsed.bitDepth).toBe(24);
    expect(reparsed.channels).toBe(1);
  });

  it("rejects corrupt, truncated, non-WAV, and >2ch WAV files with clear error messages", () => {
    expect(() => parseWavBuffer(new Uint8Array([1, 2, 3]))).toThrow(/too small/i);
    expect(() => parseWavBuffer(new Uint8Array(64))).toThrow(/RIFF\/WAVE/i);
    const quad = buildTestWav({ sampleRate: 48000, channels: 4, bitsPerSample: 16, frames: 64 });
    expect(() => parseWavBuffer(quad)).toThrow(/channel count/i);
  });

  it("sanitizes IR names to ASCII max 32 chars and manages local IR library CRUD", () => {
    expect(sanitizeIrName("My_Custom_Cab_4x12_V30_VeryLongNameHere.wav").length).toBe(32);
    expect(sanitizeIrName("🎸RockCab.wav")).toBe("RockCab");

    saveLocalIrLibrary([]);
    setIrRightsNoticeAccepted(false);
    expect(getIrRightsNoticeAccepted()).toBe(false);
    setIrRightsNoticeAccepted(true);
    expect(getIrRightsNoticeAccepted()).toBe(true);

    const wav = encodeWav24BitMono(new Float32Array(256), 48000);
    addLocalIrEntry({
      id: "ir-1",
      name: "Test_Cab",
      fileHash: "abc123",
      originalFormat: { sampleRate: 48000, bitDepth: 24, channels: 1, samples: 256, durationMs: 5.3, peakDb: -1 },
      preparedFormat: { sampleRate: 48000, bitDepth: 24, channels: 1, samples: 256, durationMs: 5.3, peakDb: -1, spectrumBins: [0.5], hash: "abc123" },
      preparedWavBase64: uint8ToBase64(wav),
      tags: [],
      notes: "",
      createdAt: "2026-12-16T00:00:00Z",
    });
    expect(loadLocalIrLibrary().length).toBe(1);
    renameLocalIrEntry("ir-1", "Renamed_V30.wav");
    expect(loadLocalIrLibrary()[0].name).toBe("Renamed_V30");
    deleteLocalIrEntry("ir-1");
    expect(loadLocalIrLibrary().length).toBe(0);
  });

  it("encodes 0x6C collection IR read, decodes 0x6C 0x02 reply, and populates unitIrSlots on connect", async () => {
    const req = TridentReadRequests.getCollectionIrName(2);
    expect(req[4]).toBe(SYSEX_CMD.COLLECTION_IR_NAME);
    expect(req[5]).toBe(SYSEX_OP.READ);
    expect(req[6]).toBe(2);

    // Build a 36-byte raw struct (flag=1, name="OwnHammer_V30") -> 54 packed bytes
    const raw = new Uint8Array(36);
    new DataView(raw.buffer).setUint32(0, 1, true);
    const name = "OwnHammer_V30";
    for (let i = 0; i < name.length; i++) raw[4 + i] = name.charCodeAt(i);
    const packed = encode7Bit2to3(raw);
    const reply = buildSysEx(SYSEX_CMD.COLLECTION_IR_NAME, SYSEX_OP.REPLY, [2, ...Array.from(packed)]);

    const decoded = decodeCollectionIrNameReply(reply);
    expect(decoded.irIdx).toBe(2);
    expect(decoded.irActiveFlag).toBe(1);
    expect(decoded.irName).toBe("OwnHammer_V30");

    const adapter = new MockDeviceAdapter();
    await useEditorStore.getState().initDevice(adapter);
    const slots = useEditorStore.getState().unitIrSlots;
    expect(slots.some((s) => s.irName === "Mock_V30_4x12")).toBe(true);
    expect(slots.some((s) => s.irName === "Mock_Greenback")).toBe(true);

    // Selecting User IR updates CAB model to 29 and activePreset.irName
    await useEditorStore.getState().selectUserIr(0, "Mock_V30_4x12");
    expect(useEditorStore.getState().activePreset.blocks.CAB.modelId).toBe(29);
    expect(useEditorStore.getState().activePreset.irName).toBe("Mock_V30_4x12");

    // Verify 0x09 0x01 setPresetIrName wire encoding
    const irWrite = TridentWriteRequests.setPresetIrName(3, 1, "OwnHammer_V30");
    expect(irWrite[4]).toBe(SYSEX_CMD.PRESET_IR_NAME);
    expect(irWrite[5]).toBe(SYSEX_OP.WRITE);
    const asReply = new Uint8Array(irWrite);
    asReply[5] = SYSEX_OP.REPLY;
    const irDec = decodePresetIrNameReply(asReply);
    expect(irDec.slot).toBe(3);
    expect(irDec.irActiveFlag).toBe(1);
    expect(irDec.irName).toBe("OwnHammer_V30");
  });

  it("marks Cab Type (row 48) as CONFIRMED so setBlockModel/selectUserIrSlot does not lock", async () => {
    const rawParams = await import("../docs/protocol/parameters.json");
    const cabType = rawParams.parameters.find(
      (p: { block: string; parameter: string }) => p.block === "CAB" && p.parameter === "Cab Type",
    );
    expect(cabType?.confidence).toBe("CONFIRMED");
  });
});
