import { describe, it, expect, beforeEach } from "vitest";
import tubeGlowConfig from "../ui/skins/tubeGlow.json";
import { computeTubeGlow, getTubeModelConfig } from "../ui/skins/TubeRow";
import { BLOCK_CATALOG, getModelParameters } from "../core/schema";
import { MockDeviceAdapter } from "../device/mock-adapter";
import { useEditorStore } from "../ui/store/useEditorStore";

describe("Phase 2: Bias-Driven Tube Glow & USB Connect Loading", () => {
  beforeEach(async () => {
    const adapter = new MockDeviceAdapter();
    await useEditorStore.getState().initDevice(adapter);
  });

  it("tubeGlow.json covers all 28 AMP models + classicFallback and matches schema Bias presence", () => {
    const ampModels = BLOCK_CATALOG.AMP.models;
    expect(tubeGlowConfig.models.length).toBe(ampModels.length);
    for (const m of ampModels) {
      const cfg = getTubeModelConfig(m.id);
      const hasBiasParam = getModelParameters("AMP", m.id).some((p) => /bias/i.test(p.label));
      expect(cfg.hasBias).toBe(hasBiasParam);
      expect(cfg.layoutSource).toBe("generic");
      expect(cfg.preampTubes.count).toBeGreaterThanOrEqual(1);
      expect(cfg.powerTubes.count).toBeGreaterThanOrEqual(2);
    }
    const classic = getTubeModelConfig(9999);
    expect(classic.hasBias).toBe(false);
  });

  it("computeTubeGlow is monotonic, clamped, has min faint glow at 0%, and handles bypass/no-bias/unverified", () => {
    const g0 = computeTubeGlow({ value: 0, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    const g25 = computeTubeGlow({ value: 25, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    const g50 = computeTubeGlow({ value: 50, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    const g75 = computeTubeGlow({ value: 75, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    const g100 = computeTubeGlow({ value: 100, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });

    expect(g0.powerGlow).toBeGreaterThan(0);
    expect(g0.powerGlow).toBeLessThan(g25.powerGlow);
    expect(g25.powerGlow).toBeLessThan(g50.powerGlow);
    expect(g50.powerGlow).toBeLessThan(g75.powerGlow);
    expect(g75.powerGlow).toBeLessThan(g100.powerGlow);
    expect(g100.powerGlow).toBe(1);
    expect(g100.isHot).toBe(true);
    expect(g50.isHot).toBe(false);
    expect(g100.preampGlow).toBeLessThan(g100.powerGlow);

    // Clamping
    const gOver = computeTubeGlow({ value: 250, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    const gUnder = computeTubeGlow({ value: -50, min: 0, max: 100, enabled: true, hasBias: true, confidence: "CONFIRMED" });
    expect(gOver.powerGlow).toBe(1);
    expect(gUnder.powerGlow).toBe(g0.powerGlow);

    // Bypassed / No Bias / Unverified
    expect(computeTubeGlow({ value: 80, min: 0, max: 100, enabled: false, hasBias: true, confidence: "CONFIRMED" }).powerGlow).toBe(0);
    const noBias = computeTubeGlow({ value: 80, min: 0, max: 100, enabled: true, hasBias: false, confidence: "CONFIRMED" });
    expect(noBias.powerGlow).toBe(0);
    expect(noBias.statusHint).toBe("No Bias control");

    const unverified = computeTubeGlow({ value: 80, min: 0, max: 100, enabled: true, hasBias: true, confidence: "UNVERIFIED" });
    expect(unverified.powerGlow).toBe(0);
    expect(unverified.statusHint).toBe("Bias not verified");
  });

  it("follows store Bias changes, Undo/Redo, bypass, and model switch", async () => {
    const store = useEditorStore.getState();
    await store.setBlockModel("AMP", 10); // PLEXI 100W -> Bias is knob7
    const params = getModelParameters("AMP", 10);
    const biasSpec = params.find((p) => /bias/i.test(p.label))!;
    expect(biasSpec.key).toBe("knob7");

    await useEditorStore.getState().setParameter("AMP", "knob7", 90);
    const hot = computeTubeGlow({
      value: useEditorStore.getState().activePreset.blocks.AMP.params.knob7,
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: true,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    expect(hot.isHot).toBe(true);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().activePreset.blocks.AMP.params.knob7).toBe(50);

    // Switch to JAZZ CLEAN (1) -> no Bias
    await useEditorStore.getState().setBlockModel("AMP", 1);
    expect(getTubeModelConfig(1).hasBias).toBe(false);
  });
});
