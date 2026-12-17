import { describe, it, expect } from "vitest";
import {
  applyValidatedParam,
  BLOCK_CATALOG,
  buildBlockParamsSchema,
  clampAndRoundParameterValue,
  createBlankPreset,
  createDefaultBlockState,
  getModelParameters,
  PresetSchema,
  SIGNAL_CHAIN_BLOCKS,
} from "@core/index";

describe("Core protocol schema (single source of truth)", () => {
  it("loads all 10 signal chain blocks and expected model counts from protocol JSON", () => {
    expect(SIGNAL_CHAIN_BLOCKS).toHaveLength(10);
    expect(BLOCK_CATALOG.AMP.models).toHaveLength(28);
    expect(BLOCK_CATALOG.CAB.models).toHaveLength(29); // 28 + USER
    expect(BLOCK_CATALOG.BST.models).toHaveLength(7);
    expect(BLOCK_CATALOG.FX.models).toHaveLength(7);
    expect(BLOCK_CATALOG.MOD.models).toHaveLength(13);
    expect(BLOCK_CATALOG.DLY.models).toHaveLength(5);
    expect(BLOCK_CATALOG.RVB.models).toHaveLength(5);
    expect(BLOCK_CATALOG.EQ.models).toHaveLength(2);
  });

  it("derives model-specific controls from parameters.json (e.g. 14. SLO 100)", () => {
    const sloParams = getModelParameters("AMP", 14);
    const labels = sloParams.map((p) => p.label);
    expect(labels).toContain("Gain");
    expect(labels).toContain("Master");
    expect(labels).toContain("Bass");
    expect(labels).toContain("Middle");
    expect(labels).toContain("Treble");
    expect(labels).toContain("Presence");
    expect(labels).toContain("Deep");
    expect(labels).toContain("Bias");
  });

  it("clamps and rounds numeric values strictly within [min, max] and step", () => {
    const sloParams = getModelParameters("AMP", 14);
    const gain = sloParams.find((p) => p.label === "Gain")!;

    expect(clampAndRoundParameterValue(gain, -25)).toBe(0);
    expect(clampAndRoundParameterValue(gain, 150)).toBe(100);
    expect(clampAndRoundParameterValue(gain, 49.6)).toBe(50);
    expect(clampAndRoundParameterValue(gain, 49.2)).toBe(49);
    expect(clampAndRoundParameterValue(gain, 0)).toBe(0);
    expect(clampAndRoundParameterValue(gain, 100)).toBe(100);
  });

  it("rejects NaN, Infinity, and non-numeric values", () => {
    const sloParams = getModelParameters("AMP", 14);
    const gain = sloParams.find((p) => p.label === "Gain")!;

    expect(() => clampAndRoundParameterValue(gain, Number.NaN)).toThrow();
    expect(() => clampAndRoundParameterValue(gain, Number.POSITIVE_INFINITY)).toThrow();
    expect(() => clampAndRoundParameterValue(gain, "50")).toThrow();
    expect(() => clampAndRoundParameterValue(gain, null)).toThrow();
  });

  it("rejects out-of-range values in strict Zod schemas (LLM/import guard)", () => {
    const schema = buildBlockParamsSchema("NG", 1);
    expect(schema.safeParse({ knob1: 50, knob2: 50 }).success).toBe(true);
    expect(schema.safeParse({ knob1: 101, knob2: 50 }).success).toBe(false);
    expect(schema.safeParse({ knob1: -1, knob2: 50 }).success).toBe(false);
    expect(schema.safeParse({ knob1: 50, knob2: 50, unknownKey: 1 }).success).toBe(false);
  });

  it("rejects unknown parameter keys and invalid model IDs", () => {
    const amp = createDefaultBlockState("AMP", 14, true);
    expect(() => applyValidatedParam(amp, "nonexistent", 50)).toThrow(/Unknown parameter/);

    const preset = createBlankPreset(0, "Test");
    preset.blocks.AMP.modelId = 999;
    expect(PresetSchema.safeParse(preset).success).toBe(false);
  });

  it("rejects non-ASCII or overly long preset names", () => {
    const preset = createBlankPreset(0, "ValidName");
    expect(PresetSchema.safeParse({ ...preset, name: "12345678901234567" }).success).toBe(false);
    expect(PresetSchema.safeParse({ ...preset, name: "Café 🎸" }).success).toBe(false);
    expect(PresetSchema.safeParse({ ...preset, name: "" }).success).toBe(false);
  });
});
