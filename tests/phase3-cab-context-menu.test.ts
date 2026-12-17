import { describe, it, expect, beforeEach } from "vitest";
import {
  validateCabClipboard,
  buildCabPasteDiff,
  isCabIrLoaded,
} from "../ui/components/CabContextMenu";
import { MockDeviceAdapter } from "../device/mock-adapter";
import { useEditorStore } from "../ui/store/useEditorStore";
import { getModelParameters } from "../core/schema";

describe("Phase 3: Cabinet Context Menu, Clipboard Diff & Settings Drawer", () => {
  beforeEach(async () => {
    const adapter = new MockDeviceAdapter();
    await useEditorStore.getState().initDevice(adapter);
  });

  it("validates cab clipboard schema and rejects malformed payloads", () => {
    expect(
      validateCabClipboard({
        modelId: 5,
        enabled: true,
        params: { knob1: 2, knob2: 1, knob3: 60 },
      }),
    ).not.toBeNull();

    expect(
      validateCabClipboard({
        modelId: 99,
        enabled: true,
        params: {},
      }),
    ).toBeNull();
  });

  it("computes cross-model paste diff with enum labels and clamped values", () => {
    const clip = validateCabClipboard({
      modelId: 5,
      enabled: false,
      params: { knob1: 2, knob2: 2, knob3: 150, knob4: 25 },
    })!;
    const diff = buildCabPasteDiff(clip, 10, true, {
      knob1: 0,
      knob2: 1,
      knob3: 50,
      knob4: 15,
      knob5: 75,
    });
    expect(diff).toEqual([
      { key: "enabled", label: "Cab Enable", oldValue: "ON", newValue: "BYPASSED" },
      { key: "knob1", label: "Mic Type", oldValue: "SM57", newValue: "U87" },
      { key: "knob2", label: "Mic Position", oldValue: "MIC MIDDLE", newValue: "MIC CENTER" },
      { key: "knob3", label: "Level", oldValue: 50, newValue: 100 },
      { key: "knob4", label: "Low (Low Cut)", oldValue: 15, newValue: 25 },
    ]);
  });

  it("detects IR loaded state only for USER (modelId 29) or non-empty irName", () => {
    expect(isCabIrLoaded(1, "")).toBe(false);
    expect(isCabIrLoaded(28, undefined)).toBe(false);
    expect(isCabIrLoaded(29, "")).toBe(true);
    expect(isCabIrLoaded(1, "Custom_IR.wav")).toBe(true);
  });

  it("applies reset-to-defaults, bypass toggle, mic type/reset via store and supports Undo", async () => {
    const store = useEditorStore.getState();
    await store.setParameter("CAB", "knob1", 3); // C414
    await useEditorStore.getState().setParameter("CAB", "knob2", 2); // MIC CENTER
    await useEditorStore.getState().setParameter("CAB", "knob3", 82);

    const cabSpecs = getModelParameters("CAB", useEditorStore.getState().activePreset.blocks.CAB.modelId);
    for (const s of cabSpecs) {
      await useEditorStore.getState().setParameter("CAB", s.key, s.defaultValue);
    }
    expect(useEditorStore.getState().activePreset.blocks.CAB.params.knob1).toBe(0);
    expect(useEditorStore.getState().activePreset.blocks.CAB.params.knob2).toBe(1);
    expect(useEditorStore.getState().activePreset.blocks.CAB.params.knob3).toBe(50);

    // Undo steps back through knob5, knob4, knob3 resets -> restores knob3 = 82
    useEditorStore.getState().undo();
    useEditorStore.getState().undo();
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().activePreset.blocks.CAB.params.knob3).toBe(82);
  });
});
