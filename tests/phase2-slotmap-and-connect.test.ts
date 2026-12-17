import { describe, it, expect } from "vitest";
import {
  createBlankPreset,
  formatSlotLabel,
  labelToSlot,
  slotToInfo,
  TOTAL_SLOT_COUNT,
  USER_SLOT_COUNT,
} from "@core/index";
import { MockDeviceAdapter } from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

describe("Phase 2: slotMap.ts & Connect-Time Active Patch Sync", () => {
  it("maps every slot 0..127 in both directions and validates boundaries", () => {
    for (let slot = 0; slot < TOTAL_SLOT_COUNT; slot++) {
      const info = slotToInfo(slot);
      expect(info.slot).toBe(slot);
      expect(info.bankArea).toBe(slot < USER_SLOT_COUNT ? "user" : "factory");
      expect(labelToSlot(info.label)).toBe(slot);
      expect(labelToSlot(info.shortLabel)).toBe(slot);
      expect(formatSlotLabel(slot)).toBe(info.label);
    }

    expect(slotToInfo(0)).toMatchObject({ bankArea: "user", bankNumber: 1, slotLetter: "A", label: "01A", shortLabel: "1A" });
    expect(slotToInfo(1)).toMatchObject({ bankArea: "user", bankNumber: 1, slotLetter: "B", label: "01B" });
    expect(slotToInfo(2)).toMatchObject({ bankArea: "user", bankNumber: 1, slotLetter: "C", label: "01C" });
    expect(slotToInfo(3)).toMatchObject({ bankArea: "user", bankNumber: 2, slotLetter: "A", label: "02A" });
    expect(slotToInfo(95)).toMatchObject({ bankArea: "user", bankNumber: 32, slotLetter: "C", label: "32C" });
    expect(slotToInfo(96)).toMatchObject({ bankArea: "factory", bankNumber: 1, slotLetter: "A", label: "F01A", shortLabel: "F1A" });
    expect(slotToInfo(127)).toMatchObject({ bankArea: "factory", bankNumber: 11, slotLetter: "B", label: "F11B" });

    expect(() => slotToInfo(-1)).toThrow();
    expect(() => slotToInfo(128)).toThrow();
    expect(() => labelToSlot("33A")).toThrow();
    expect(() => labelToSlot("F12A")).toThrow();
  });

  it("Test (a): connects to 20 random active slots across user and factory banks accurately", async () => {
    const bank = Array.from({ length: TOTAL_SLOT_COUNT }, (_, s) => {
      const p = createBlankPreset(s, `Patch ${formatSlotLabel(s)}`);
      p.blocks.NG.params.knob1 = 10 + (s % 80);
      return p;
    });

    // Deterministic 20 slots spanning user (0..95) and factory (96..127)
    const sampleSlots = [
      0, 1, 2, 5, 11, 18, 28, 33, 44, 57,
      64, 79, 88, 95, 96, 99, 105, 112, 120, 127,
    ];

    for (const targetSlot of sampleSlots) {
      const adapter = new MockDeviceAdapter({
        latencyMs: 0,
        initialPresets: bank,
        initialSlot: targetSlot,
      });
      const store = createEditorStore(adapter);
      await store.getState().initDevice();

      expect(store.getState().activeSlot).toBe(targetSlot);
      expect(store.getState().activePreset.name).toBe(`Patch ${formatSlotLabel(targetSlot)}`);
      expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(10 + (targetSlot % 80));
      expect(store.getState().slotKnown).toBe(true);
    }
  });

  it("Test (b): ignores stale local edits on connect and preserves them as recoverableDraft", async () => {
    const adapter1 = new MockDeviceAdapter({ latencyMs: 0, initialSlot: 0 });
    const store = createEditorStore(adapter1);
    await store.getState().initDevice();

    // Create unsaved local edit on slot 0
    await store.getState().setParameter("NG", "knob1", 91);
    store.getState().renamePreset("Stale Local");
    expect(store.getState().dirty).toBe(true);

    // Connect to a device whose active preset is slot 14 (05C)
    const bank = Array.from({ length: 32 }, (_, s) => createBlankPreset(s, `Device ${formatSlotLabel(s)}`));
    const adapter2 = new MockDeviceAdapter({
      latencyMs: 0,
      initialPresets: bank,
      initialSlot: 14,
    });
    await store.getState().initDevice(adapter2);

    expect(store.getState().activeSlot).toBe(14);
    expect(store.getState().activePreset.name).toBe("Device 05C");
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().recoverableDraft?.draftName).toBe("Stale Local");

    // Dismissing clears recoverableDraft without touching device
    store.getState().dismissRecoverableDraft();
    expect(store.getState().recoverableDraft).toBeNull();
    expect(store.getState().activeSlot).toBe(14);
  });

  it("Test (f): distinguishes clean, modified edit buffer, and unknown_slot in edit mode + Re-check", async () => {
    const adapterMod = new MockDeviceAdapter({
      latencyMs: 0,
      initialSlot: 3,
      editBufferModified: true,
    });
    const store = createEditorStore(adapterMod);
    await store.getState().initDevice();
    expect(store.getState().slotKnown).toBe(true);
    expect(store.getState().editBufferStatus).toBe("modified");

    const adapterUnknown = new MockDeviceAdapter({
      latencyMs: 0,
      initialSlot: 3,
      slotUnknownInEditMode: true,
    });
    await store.getState().initDevice(adapterUnknown);
    expect(store.getState().slotKnown).toBe(false);
    expect(store.getState().editBufferStatus).toBe("unknown_slot");

    // Exit edit mode on unit and click Re-check
    adapterUnknown.setMockEditModeState({ slotKnown: true, modified: false });
    await store.getState().recheckActivePreset();
    expect(store.getState().slotKnown).toBe(true);
    expect(store.getState().editBufferStatus).toBe("clean");
    expect(store.getState().activeSlot).toBe(3);
  });
});
