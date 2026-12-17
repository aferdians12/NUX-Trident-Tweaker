import { describe, it, expect, vi } from "vitest";
import { clonePreset, createDefaultBlockState } from "@core/index";
import { CapabilityLockError, MockDeviceAdapter } from "@device/index";
import {
  createEditorStore,
  normalizeDevicePresetName,
} from "@ui/store/useEditorStore";

describe("Phase 2: Visual Sync, Immutability & Draft Name Lifecycle", () => {
  it("keeps store updates immutable and increments patchRevision on load/undo/redo", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const initialRev = useStore.getState().patchRevision;
    const initialPresetRef = useStore.getState().activePreset;
    const initialAmpRef = initialPresetRef.blocks.AMP;

    const generated = clonePreset(initialPresetRef);
    generated.name = "Tremonti Heavy";
    generated.blocks.AMP = createDefaultBlockState("AMP", 10, true);
    generated.blocks.AMP.params.knob3 = 82;

    await useStore.getState().applyGeneratedPreset(generated, false, true);

    expect(useStore.getState().patchRevision).toBe(initialRev + 1);
    expect(useStore.getState().activePreset).not.toBe(initialPresetRef);
    expect(useStore.getState().activePreset.blocks.AMP).not.toBe(initialAmpRef);
    // Original snapshot in past remains untouched
    expect(useStore.getState().past[0].name).toBe(initialPresetRef.name);
    expect(useStore.getState().past[0].blocks.AMP.modelId).toBe(initialAmpRef.modelId);

    useStore.getState().undo();
    expect(useStore.getState().patchRevision).toBe(initialRev + 2);
    expect(useStore.getState().activePreset.name).toBe(initialPresetRef.name);

    useStore.getState().redo();
    expect(useStore.getState().patchRevision).toBe(initialRev + 3);
    expect(useStore.getState().activePreset.name).toBe("Tremonti Heavy");
  });

  it("sets draftName on applyGeneratedPreset without persisting until Save, and live sync never writes name", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const writeSpy = vi.spyOn(adapter, "writePreset");
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const originalSlotName = useStore.getState().savedName;
    const generated = clonePreset(useStore.getState().activePreset);
    generated.name = "Mark Tremonti";
    generated.blocks.AMP = createDefaultBlockState("AMP", 10, true);
    generated.blocks.AMP.params.knob3 = 85;

    // Apply with live sync ON
    await useStore.getState().applyGeneratedPreset(generated, true, true);

    // UI store shows draft name & dirty, but adapter.writePreset & presetList are untouched
    // (any pre-write backup created by live parameter streaming holds the original savedName, never the draft)
    expect(useStore.getState().draftName).toBe("Mark Tremonti");
    expect(useStore.getState().savedName).toBe(originalSlotName);
    expect(useStore.getState().dirty).toBe(true);
    expect(writeSpy).not.toHaveBeenCalled();
    expect(useStore.getState().presetList[0].name).toBe(originalSlotName);
    for (const b of useStore.getState().backups) {
      expect(b.preset.name).toBe(originalSlotName);
    }

    // Save persists name + params together with backup
    await useStore.getState().savePreset();
    expect(writeSpy).toHaveBeenCalledTimes(1);
    expect(useStore.getState().backups.length).toBeGreaterThanOrEqual(1);
    expect(useStore.getState().savedName).toBe("Mark Tremonti");
    expect(useStore.getState().draftName).toBeNull();
    expect(useStore.getState().dirty).toBe(false);
    expect(useStore.getState().presetList[0].name).toBe("Mark Tremonti");
  });

  it("prompts Save/Discard/Cancel when switching patch with unsaved draft name, and Discard restores savedName", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    const slot0Saved = useStore.getState().savedName;
    const generated = clonePreset(useStore.getState().activePreset);
    generated.name = "Draft Metal";
    await useStore.getState().applyGeneratedPreset(generated, false, true);

    // Attempt to switch to slot 1 while dirty -> blocked by pendingSwitchSlot
    await useStore.getState().selectPreset(1);
    expect(useStore.getState().pendingSwitchSlot).toBe(1);
    expect(useStore.getState().activeSlot).toBe(0);

    // Cancel keeps draft
    await useStore.getState().resolveSwitchConflict("cancel");
    expect(useStore.getState().pendingSwitchSlot).toBeNull();
    expect(useStore.getState().activeSlot).toBe(0);
    expect(useStore.getState().draftName).toBe("Draft Metal");

    // Switch again and Discard -> loads slot 1, slot 0 still has original savedName
    await useStore.getState().selectPreset(1);
    await useStore.getState().resolveSwitchConflict("discard");
    expect(useStore.getState().activeSlot).toBe(1);
    expect(useStore.getState().dirty).toBe(false);
    expect(useStore.getState().draftName).toBeNull();
    const slot0Again = await adapter.readPreset(0);
    expect(slot0Again.name).toBe(slot0Saved);
  });

  it("lets manual renamePreset win over subsequent generated names", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    useStore.getState().renamePreset("My Custom Rig");
    expect(useStore.getState().manualNameEdited).toBe(true);
    expect(useStore.getState().draftName).toBe("My Custom Rig");

    const generated = clonePreset(useStore.getState().activePreset);
    generated.name = "Auto Generated";
    generated.blocks.AMP.params.knob3 = 77;
    await useStore.getState().applyGeneratedPreset(generated, false, true);

    expect(useStore.getState().activePreset.name).toBe("My Custom Rig");
    expect(useStore.getState().draftName).toBe("My Custom Rig");
    expect(useStore.getState().activePreset.blocks.AMP.params.knob3).toBe(77);
  });

  it("normalizes long/non-ASCII names and resolves collisions with suffix", () => {
    const list = [
      { slot: 0, name: "Glassy Twin", ampModelId: 1, cabModelId: 1 },
      { slot: 1, name: "Mark Tremonti", ampModelId: 10, cabModelId: 10 },
    ];
    const collision = normalizeDevicePresetName("Mark Tremonti", list, 0);
    expect(collision.deviceName).toBe("Mark Tremonti 2");

    const tooLong = normalizeDevicePresetName("  Very Long Tone Name ✨ 2026  ", list, 0);
    expect(tooLong.deviceName.length).toBeLessThanOrEqual(16);
    expect(tooLong.fullTitle).toBe("Very Long Tone Name ✨ 2026");
  });

  it("falls back to app-only name notice when hardware writePreset is capability-locked", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const useStore = createEditorStore(adapter);
    await useStore.getState().initDevice();

    vi.spyOn(adapter, "writePreset").mockRejectedValueOnce(
      new CapabilityLockError("writePreset", "INFERRED", "locked")
    );

    const generated = clonePreset(useStore.getState().activePreset);
    generated.name = "App Only Tone";
    await useStore.getState().applyGeneratedPreset(generated, false, true);

    await useStore.getState().savePreset();
    expect(useStore.getState().nameSavedInAppOnly).toBe(true);
    expect(useStore.getState().statusMessage).toBe("Name saved in app only");
    expect(useStore.getState().dirty).toBe(false);
    expect(useStore.getState().savedName).toBe("App Only Tone");
  });
});
