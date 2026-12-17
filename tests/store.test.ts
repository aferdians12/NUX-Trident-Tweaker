import { describe, it, expect } from "vitest";
import { MockDeviceAdapter } from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

describe("Editor Zustand store (undo/redo, A/B compare, preset CRUD)", () => {
  it("supports undo and redo across parameter and bypass edits", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const initialGain = useStore.getState().activePreset.blocks.AMP.params.knob3;
    await useStore.getState().setParameter("AMP", "knob3", 88);
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(88);
    expect(useStore.getState().past).toHaveLength(1);

    await useStore.getState().toggleBlockEnabled("RVB");
    const rvbAfterToggle = useStore.getState().activePreset.blocks.RVB.enabled;
    expect(useStore.getState().past).toHaveLength(2);

    // Undo bypass
    useStore.getState().undo();
    expect(useStore.getState().activePreset.blocks.RVB.enabled).toBe(!rvbAfterToggle);
    expect(useStore.getState().future).toHaveLength(1);

    // Undo knob
    useStore.getState().undo();
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(initialGain);
    expect(useStore.getState().future).toHaveLength(2);

    // Redo knob
    useStore.getState().redo();
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(88);
  });

  it("supports A/B compare snapshots independently", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const initial = useStore.getState().activePreset.blocks.AMP.params.knob3;
    // Edit in A
    await useStore.getState().setParameter("AMP", "knob3", 91);
    expect(useStore.getState().abActive).toBe("A");
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(91);

    // Switch to B (should still have original snapshot)
    useStore.getState().switchAB();
    expect(useStore.getState().abActive).toBe("B");
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(initial);

    // Switch back to A (should have 91)
    useStore.getState().switchAB();
    expect(useStore.getState().abActive).toBe("A");
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(91);

    // Copy A -> B and switch to B
    useStore.getState().copyActiveToOtherAB();
    useStore.getState().switchAB();
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(91);
  });

  it("saves presets with automatic backup and duplicates to target slot", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    useStore.getState().renamePreset("My Clean");
    await useStore.getState().savePreset();
    expect(useStore.getState().dirty).toBe(false);
    expect(useStore.getState().backups).toHaveLength(1);

    await useStore.getState().duplicatePreset(10, "My Clean Copy");
    expect(useStore.getState().activeSlot).toBe(10);
    expect(useStore.getState().activePreset.name).toBe("My Clean Copy");
    expect(useStore.getState().backups).toHaveLength(2);
  });

  it("prevents invalid values from ever mutating state", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const before = useStore.getState().activePreset.blocks.AMP.params.knob3;
    await expect(useStore.getState().setParameter("AMP", "knob3", Number.NaN)).rejects.toThrow();
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(before);
  });
});
