import { describe, expect, it } from "vitest";
import { createBlankPreset } from "../core/index";
import {
  clampBlockParams,
  CUSTOM_IR_CAB_MODEL_ID,
  displayToRawValue,
  hasSingleDriveSlot,
  isCustomIrModel,
  isSupportedAmp,
  isSupportedRouting,
  rawToDisplayValue,
  validatePreset,
} from "../src/lib/tridentHardwareAdapter";

describe("tridentHardwareAdapter", () => {
  it("exposes hardware capability checks", () => {
    expect(hasSingleDriveSlot()).toBe(true);
    expect(isSupportedAmp(1)).toBe(true);
    expect(isSupportedAmp(28)).toBe(true);
    expect(isSupportedAmp(99)).toBe(false);
    expect(isSupportedRouting("serial")).toBe(true);
    expect(isSupportedRouting("parallel")).toBe(true);
    expect(isSupportedRouting("wet-dry-wet")).toBe(false);
    expect(isCustomIrModel("CAB", 29)).toBe(true);
    expect(isCustomIrModel("CAB", 35)).toBe(true);
    expect(isCustomIrModel("CAB", 10)).toBe(false);
  });

  it("clamps out-of-range block params and normalizes Custom IR model IDs", () => {
    const clamped = clampBlockParams("CAB", 32, {
      knob3: 150,
      knob4: -10,
      knob5: 80,
    });
    expect(clamped.knob3).toBe(100);
    expect(clamped.knob4).toBe(0);
    expect(clamped.knob5).toBe(80);
  });

  it("formats Custom IR physical units accurately (dB / Hz / kHz)", () => {
    expect(rawToDisplayValue("CAB", 29, "knob3", 0)?.formatted).toBe("-12.0 dB");
    expect(rawToDisplayValue("CAB", 29, "knob3", 50)?.formatted).toBe("0.0 dB");
    expect(rawToDisplayValue("CAB", 29, "knob3", 100)?.formatted).toBe("+12.0 dB");
    expect(rawToDisplayValue("CAB", 29, "knob4", 0)?.formatted).toBe("20 Hz");
    expect(rawToDisplayValue("CAB", 29, "knob5", 0)?.formatted).toBe("5.0 kHz");
    expect(rawToDisplayValue("CAB", 29, "knob5", 100)?.formatted).toBe("20.0 kHz");
    expect(displayToRawValue("CAB", 29, "knob3", 75)).toBe(75);
  });

  it("validates presets and sanitizes invalid patchLevel & duplicate blocks", () => {
    const base = createBlankPreset(0);
    const bad = {
      ...base,
      patchLevel: 140,
      blocks: {
        ...base.blocks,
        CAB: { ...base.blocks.CAB, modelId: 33 },
      },
      signalOrder: ["NG", "NG", "FX", "SR", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB"] as typeof base.signalOrder,
    };
    const report = validatePreset(bad);
    expect(report.valid).toBe(false);
    expect(report.sanitized.patchLevel).toBe(100);
    expect(report.sanitized.blocks.CAB.modelId).toBe(CUSTOM_IR_CAB_MODEL_ID);
    expect(new Set(report.sanitized.signalOrder).size).toBe(10);
    expect(report.warnings.some((w) => w.includes("normalized"))).toBe(true);
  });
});
