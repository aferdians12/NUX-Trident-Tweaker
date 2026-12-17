import { describe, it, expect } from "vitest";
import {
  createBlankPreset,
  parsePresetFromJson,
  parseTridentPatch,
  serializePresetToJson,
  serializeTridentPatch,
  TRIDENTPATCH_V2_SIZE,
} from "@core/index";

describe("Preset codecs (JSON & native .tridentpatch v2)", () => {
  it("round-trips a preset through JSON with Zod validation", () => {
    const preset = createBlankPreset(4, "Studio Clean");
    preset.patchLevel = 72;
    preset.dlyRvbRouting = "parallel";

    const json = serializePresetToJson(preset);
    const parsed = parsePresetFromJson(json);
    expect(parsed).toEqual(preset);
  });

  it("rejects invalid JSON presets", () => {
    expect(() => parsePresetFromJson('{"slot": 999}')).toThrow();
  });

  it("serializes and parses native 9,658-byte .tridentpatch v2 binary format", () => {
    const preset = createBlankPreset(7, "Brit Crunch");
    preset.blocks.AMP.modelId = 12; // 12. BRIT 800
    preset.blocks.BST.enabled = true;
    preset.blocks.RVB.enabled = false;
    preset.blocks.EQ.params.knob1 = 65;
    preset.irName = "OwnHammer_V30";

    const bytes = serializeTridentPatch(preset);
    expect(bytes.byteLength).toBe(TRIDENTPATCH_V2_SIZE);

    const parsed = parseTridentPatch(bytes);
    expect(parsed.slot).toBe(7);
    expect(parsed.name).toBe("Brit Crunch");
    expect(parsed.blocks.AMP.modelId).toBe(12);
    expect(parsed.blocks.BST.enabled).toBe(true);
    expect(parsed.blocks.RVB.enabled).toBe(false);
    expect(parsed.blocks.EQ.params.knob1).toBe(65);
    expect(parsed.irName).toBe("OwnHammer_V30");
  });

  it("rejects wrong file size or corrupted magic in .tridentpatch", () => {
    expect(() => parseTridentPatch(new Uint8Array(100))).toThrow(/Invalid \.tridentpatch size/);

    const bad = new Uint8Array(TRIDENTPATCH_V2_SIZE);
    bad[4] = 0x58; // 'X' instead of "TR02"
    expect(() => parseTridentPatch(bad)).toThrow(/Invalid \.tridentpatch magic/);
  });
});
