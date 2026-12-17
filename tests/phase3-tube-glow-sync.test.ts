import { describe, it, expect, beforeEach } from "vitest";
import { BLOCK_CATALOG, getModelParameters } from "../core/schema";
import { MockDeviceAdapter } from "../device/mock-adapter";
import { createEditorStore } from "../ui/store/useEditorStore";
import { computeTubeGlow, getTubeModelConfig } from "../ui/skins/TubeRow";

describe("Phase 3: Tube Glow Live Sync, Read-Back & Audit", () => {
  let adapter: MockDeviceAdapter;
  let store: ReturnType<typeof createEditorStore>;

  beforeEach(async () => {
    adapter = new MockDeviceAdapter({ latencyMs: 0 });
    store = createEditorStore(adapter);
    await store.getState().initDevice();
  });

  it("syncs Bias two ways (app -> unit, unit -> app) and matches device read-back after Save", async () => {
    // Select PLEXI 100W (modelId 10) where Bias is knob7
    await store.getState().setBlockModel("AMP", 10);
    const biasSpec = getModelParameters("AMP", 10).find((p) => /bias/i.test(p.label))!;
    expect(biasSpec).toBeDefined();

    // 1. App -> Unit: set Bias to 85 (updates unit's live edit buffer)
    await store.getState().setParameter("AMP", biasSpec.key, 85);
    const liveSnap = await adapter.getActiveSnapshot();
    expect(liveSnap.preset.blocks.AMP.params[biasSpec.key]).toBe(85);

    const appGlow = computeTubeGlow({
      value: store.getState().activePreset.blocks.AMP.params[biasSpec.key],
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: store.getState().activePreset.blocks.AMP.enabled,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    expect(appGlow.active).toBe(true);
    expect(appGlow.isHot).toBe(true);

    // 2. Unit -> App: simulate physical Bias knob movement on unit to 20
    adapter.simulateDeviceKnobMove("AMP", biasSpec.key, 20);
    expect(store.getState().activePreset.blocks.AMP.params[biasSpec.key]).toBe(20);

    const unitEchoGlow = computeTubeGlow({
      value: store.getState().activePreset.blocks.AMP.params[biasSpec.key],
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: store.getState().activePreset.blocks.AMP.enabled,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    expect(unitEchoGlow.powerGlow).toBeLessThan(appGlow.powerGlow);
    expect(unitEchoGlow.isHot).toBe(false);

    // 3. Edit in app -> Save -> store & glow equal device read-back
    await store.getState().setParameter("AMP", biasSpec.key, 72);
    await store.getState().savePreset(store.getState().activeSlot);

    const readBack = await adapter.readPreset(store.getState().activeSlot);
    const storeBias = store.getState().activePreset.blocks.AMP.params[biasSpec.key];
    expect(storeBias).toBe(readBack.blocks.AMP.params[biasSpec.key]);
    expect(storeBias).toBe(72);

    const postSaveGlow = computeTubeGlow({
      value: storeBias,
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: store.getState().activePreset.blocks.AMP.enabled,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    const readBackGlow = computeTubeGlow({
      value: readBack.blocks.AMP.params[biasSpec.key],
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: readBack.blocks.AMP.enabled,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    expect(postSaveGlow.powerGlow).toBe(readBackGlow.powerGlow);
  });

  it("dims tubes to 0 on AMP bypass and stays neutral when Bias is unknown", async () => {
    await store.getState().setBlockModel("AMP", 10);
    const biasSpec = getModelParameters("AMP", 10).find((p) => /bias/i.test(p.label))!;
    await store.getState().setParameter("AMP", biasSpec.key, 90);

    if (store.getState().activePreset.blocks.AMP.enabled) {
      await store.getState().toggleBlockEnabled("AMP");
    }
    const bypassedGlow = computeTubeGlow({
      value: store.getState().activePreset.blocks.AMP.params[biasSpec.key],
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: store.getState().activePreset.blocks.AMP.enabled,
      hasBias: true,
      confidence: biasSpec.confidence,
    });
    expect(bypassedGlow.active).toBe(false);
    expect(bypassedGlow.powerGlow).toBe(0);
    expect(bypassedGlow.statusHint).toBe("Bypassed");

    const unknownGlow = computeTubeGlow({
      value: 50,
      min: biasSpec.min,
      max: biasSpec.max,
      enabled: true,
      hasBias: true,
      confidence: biasSpec.confidence,
      unknown: true,
    });
    expect(unknownGlow.active).toBe(false);
    expect(unknownGlow.powerGlow).toBe(0);
    expect(unknownGlow.statusHint).toBe("Bias unknown");
  });

  it("audits Bias -> TubeGlow across all 19 Bias-equipped AMP models (min/mid/max + echo + save)", async () => {
    const ampModels = BLOCK_CATALOG.AMP.models;
    let biasModelCount = 0;

    for (const model of ampModels) {
      const biasSpec = getModelParameters("AMP", model.id).find((p) => /bias/i.test(p.label));
      const tubeCfg = getTubeModelConfig(model.id);

      if (!biasSpec) {
        expect(tubeCfg.hasBias).toBe(false);
        continue;
      }

      biasModelCount += 1;
      expect(tubeCfg.hasBias).toBe(true);

      await store.getState().setBlockModel("AMP", model.id);
      if (!store.getState().activePreset.blocks.AMP.enabled) {
        await store.getState().toggleBlockEnabled("AMP");
      }

      const mid = Math.round((biasSpec.min + biasSpec.max) / 2);
      const minGlow = computeTubeGlow({
        value: biasSpec.min,
        min: biasSpec.min,
        max: biasSpec.max,
        enabled: true,
        hasBias: true,
        confidence: biasSpec.confidence,
      });
      const midGlow = computeTubeGlow({
        value: mid,
        min: biasSpec.min,
        max: biasSpec.max,
        enabled: true,
        hasBias: true,
        confidence: biasSpec.confidence,
      });
      const maxGlow = computeTubeGlow({
        value: biasSpec.max,
        min: biasSpec.min,
        max: biasSpec.max,
        enabled: true,
        hasBias: true,
        confidence: biasSpec.confidence,
      });

      expect(minGlow.powerGlow).toBeGreaterThan(0);
      expect(minGlow.powerGlow).toBeLessThan(midGlow.powerGlow);
      expect(midGlow.powerGlow).toBeLessThan(maxGlow.powerGlow);

      // Live echo + save reconciliation
      adapter.simulateDeviceKnobMove("AMP", biasSpec.key, maxGlow.isHot ? 88 : 75);
      await store.getState().savePreset(0);
      const readBack = await adapter.readPreset(0);
      expect(store.getState().activePreset.blocks.AMP.params[biasSpec.key]).toBe(
        readBack.blocks.AMP.params[biasSpec.key],
      );
    }

    expect(biasModelCount).toBe(19);
  });
});
