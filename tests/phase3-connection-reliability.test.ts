import { describe, it, expect, afterEach } from "vitest";
import { classifyConnectionError, MockDeviceAdapter } from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

function installMockLocalStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
    key: (i: number) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  return map;
}

afterEach(() => {
  if (originalLocalStorage) {
    Object.defineProperty(globalThis, "localStorage", originalLocalStorage);
  }
});

describe("Phase 3: Connection Reliability, Reconnect Diff, Draft Recovery & Mid-Op Rollback", () => {
  it("classifies all 5 hardware/browser error categories with clear messages", () => {
    expect(classifyConnectionError(new Error("Device is in use by another app")).kind).toBe("in_use");
    expect(classifyConnectionError(new Error("NotAllowedError: SysEx permission denied")).kind).toBe(
      "permission_denied"
    );
    expect(classifyConnectionError(new Error("Web MIDI API is not available")).kind).toBe(
      "unsupported_browser"
    );
    expect(classifyConnectionError(new Error("NUX Trident MIDI port not found")).kind).toBe(
      "cable_or_power"
    );
    expect(classifyConnectionError(new Error("Firmware version mismatch")).kind).toBe(
      "firmware_mismatch"
    );
  });

  it("pauses live sync on disconnect, reconnects with full re-read diff, and never auto-writes", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 5 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    // Edit locally while connected (knob3 is Gain 0..100 on Twin Reverb)
    await store.getState().setParameter("AMP", "knob3", 72);
    expect(store.getState().activePreset.blocks.AMP.params.knob3).toBe(72);

    // Simulate cable unplug
    adapter.simulateDisconnect();
    expect(store.getState().connected).toBe(false);
    expect(store.getState().reconnecting).toBe(true);
    expect(store.getState().syncStatus).toBe("reconnecting");

    // Local edits while reconnecting are preserved without throwing or writing
    await store.getState().setParameter("AMP", "knob4", 88);
    expect(store.getState().activePreset.blocks.AMP.params.knob4).toBe(88);
    expect(store.getState().dirty).toBe(true);

    // Device changes while disconnected (e.g., user turned a knob on the Trident)
    adapter.simulateReconnect(); // bring mock hardware back online to simulate device-side change
    adapter.simulateDeviceKnobMove("AMP", "knob3", 35);
    // Drop back to disconnected before store triggers attemptReconnect()
    adapter.simulateDisconnect();

    await store.getState().attemptReconnect();
    const s = store.getState();
    expect(s.connected).toBe(true);
    expect(s.reconnecting).toBe(false);
    expect(s.pendingReconnectDiff).not.toBeNull();
    expect(s.pendingReconnectDiff?.changes.some((c) => c.blockId === "AMP")).toBe(true);
    // Device was NOT overwritten automatically
    const devSnap = await adapter.getActiveSnapshot();
    expect(devSnap.preset.blocks.AMP.params.knob3).toBe(35);

    // Choose to load device state
    store.getState().resolveReconnectDiff("load_device");
    expect(store.getState().pendingReconnectDiff).toBeNull();
    expect(store.getState().activePreset.blocks.AMP.params.knob3).toBe(35);
  });

  it("handles slow responses and duplicate device echoes cleanly", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 60 });
    adapter.setDuplicateEchoCount(3);
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    await store.getState().setParameter("DLY", "knob1", 64);
    expect(store.getState().activePreset.blocks.DLY.params.knob1).toBe(64);
    expect(store.getState().syncStatus).toBe("synced");
  });

  it("autosaves drafts locally and recovers them after simulated app kill without writing to device", async () => {
    installMockLocalStorage();
    const adapter1 = new MockDeviceAdapter({ latencyMs: 0 });
    const store1 = createEditorStore(adapter1);
    await store1.getState().initDevice();

    await store1.getState().setParameter("RVB", "knob1", 81);
    store1.getState().renamePreset("KillTestDraft");

    // Simulate app kill -> brand new store & adapter
    const adapter2 = new MockDeviceAdapter({ latencyMs: 0 });
    const store2 = createEditorStore(adapter2);
    await store2.getState().initDevice();

    // Recoverable draft is surfaced, NOT auto-written to adapter2
    const draft = store2.getState().recoverableDraft;
    expect(draft).not.toBeNull();
    expect(draft?.draftName).toBe("KillTestDraft");
    expect(draft?.preset.blocks.RVB.params.knob1).toBe(81);
    const devicePreset = await adapter2.readPreset(0);
    expect(devicePreset.name).not.toBe("KillTestDraft");

    // User restores draft into editor
    store2.getState().restoreRecoverableDraft();
    expect(store2.getState().activePreset.blocks.RVB.params.knob1).toBe(81);
    expect(store2.getState().draftName).toBe("KillTestDraft");
    expect(store2.getState().recoverableDraft).toBeNull();
  });

  it("aborts cleanly on mid-save disconnect, reports completed steps, and offers one-click rollback", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    const originalGain = store.getState().activePreset.blocks.AMP.params.knob3;
    await store.getState().setParameter("AMP", "knob3", 91);
    adapter.setFailNextWrite("USB cable disconnected mid-save");

    await expect(store.getState().savePreset()).rejects.toThrow(/disconnected/i);

    const aborted = store.getState().midOperationAbort;
    expect(aborted).not.toBeNull();
    expect(aborted?.operation).toBe("save");
    expect(aborted?.completedSteps.some((step) => /backup/i.test(step))).toBe(true);

    // One-click rollback restores pre-save state cleanly
    store.getState().rollbackAbortedOperation();
    expect(store.getState().midOperationAbort).toBeNull();
    expect(store.getState().activePreset.blocks.AMP.params.knob3).toBe(91);
    expect(originalGain).not.toBe(91);
  });
});
