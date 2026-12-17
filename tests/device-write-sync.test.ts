import { describe, it, expect } from "vitest";
import {
  buildSysEx,
  CapabilityLockError,
  decodeWirePresetBlob,
  encode14BitEqWord,
  encodeWirePresetBlob,
  isTridentSysEx,
  MockDeviceAdapter,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";
import type { MidiPortInfo, MidiTransport } from "@device/midi-transport";
import { createEditorStore } from "@ui/store/useEditorStore";

/**
 * Fake hardware MIDI transport simulating a NUX Trident (NME-5) USB MIDI device.
 * Records every outbound frame and allows injecting hardware-initiated MIDI/SysEx messages.
 */
class FakeTridentTransport implements MidiTransport {
  readonly kind = "virtual" as const;
  sent: Uint8Array[] = [];
  private listeners = new Set<(bytes: Uint8Array) => void>();
  private ccTable: Uint8Array;
  private blobs = new Map<number, Uint8Array>();

  isSupported(): boolean {
    return true;
  }

  constructor(initialBlobs?: Map<number, Uint8Array>) {
    // 136-byte CC table where row i maps to CC (10 + i)
    this.ccTable = new Uint8Array(136);
    for (let i = 0; i < 104; i++) {
      this.ccTable[i] = 10 + i;
    }
    this.blobs = initialBlobs ?? new Map([[0, buildSampleWireBlob("LM Lead", 10, 10)]]);
  }

  async listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> {
    return {
      inputs: [{ id: "in-1", name: "NUX Trident MIDI", direction: "input" }],
      outputs: [{ id: "out-1", name: "NUX Trident MIDI", direction: "output" }],
    };
  }

  async open(): Promise<void> {}
  async close(): Promise<void> {}

  onMessage(cb: (bytes: Uint8Array) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  injectIncoming(bytes: Uint8Array): void {
    for (const cb of this.listeners) cb(bytes);
  }

  async send(bytes: Uint8Array): Promise<void> {
    this.sent.push(new Uint8Array(bytes));
    if (!isTridentSysEx(bytes)) return;
    const cmd = bytes[4];
    const op = bytes[5];

    if (cmd === SYSEX_CMD.HANDSHAKE_VERSION) {
      this.injectIncoming(buildSysEx(SYSEX_CMD.HANDSHAKE_VERSION, SYSEX_OP.REPLY, [2, 0, 1]));
    } else if (cmd === SYSEX_CMD.CUSTOM_MIDI_CC && op === SYSEX_OP.READ) {
      this.injectIncoming(buildSysEx(SYSEX_CMD.CUSTOM_MIDI_CC, SYSEX_OP.REPLY, Array.from(this.ccTable)));
    } else if (cmd === SYSEX_CMD.SIGNAL_ORDER && op === SYSEX_OP.READ) {
      this.injectIncoming(buildSysEx(SYSEX_CMD.SIGNAL_ORDER, SYSEX_OP.REPLY, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
    } else if (cmd === SYSEX_CMD.CURRENT_PRESET && op === SYSEX_OP.READ) {
      const blob = this.blobs.get(0) ?? buildSampleWireBlob("Slot 0", 1, 1);
      this.injectIncoming(buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.REPLY, [0, ...Array.from(blob)]));
    } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ) {
      const slot = bytes[6];
      const blob = this.blobs.get(slot) ?? buildSampleWireBlob(`Slot ${slot}`, 1, 1);
      this.injectIncoming(buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.REPLY, [slot, ...Array.from(blob)]));
    } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.WRITE) {
      const slot = bytes[6];
      this.blobs.set(slot, new Uint8Array(bytes.slice(7, 7 + 182)));
    }
  }
}

function buildSampleWireBlob(name: string, ampModelId: number, cabModelId: number): Uint8Array {
  const blob = new Uint8Array(182);
  // Deterministic non-zero unverified bytes to prove byte-exact preservation on round-trip
  blob[0] = 0x54;
  blob[1] = 0x52;
  blob[2] = 0x02;
  blob[3] = 0x11;
  blob[0x30] = 0x2a;
  blob[0x45] = 0x3c;
  blob[0x7f] = 0x44;

  // Signal order at +0x04..+0x0D
  for (let i = 0; i < 10; i++) blob[0x04 + i] = i;

  // Block model IDs + bypass flags via Trident.exe 0x448a20 offset table (bit 6 = 0x40 means bypassed)
  blob[0x0e] = 1; // NG enabled, model 1
  blob[0x0f] = 4; // BST enabled, model 4
  blob[0x2e] = 0; // FX sub-group 0 (model 1)
  blob[0x10] = 0x40 | 1; // FX bypassed, model 1
  blob[0x13] = 0x40 | 1; // SR bypassed, model 1
  blob[0x14] = ampModelId & 0x3f; // AMP enabled
  blob[0x15] = cabModelId & 0x3f; // CAB enabled
  blob[0x16] = 1; // EQ enabled, model 1 (6-band -> 8 words)
  blob[0x70] = 0; // MOD sub-group 0 (model 1)
  blob[0x17] = 1; // MOD enabled, model 1
  blob[0x80] = 1; // DLY sub-group 1 (model 3)
  blob[0x1b] = 3; // DLY enabled, model 3
  blob[0x91] = 1; // RVB sub-group 1 (model 2)
  blob[0x1e] = 2; // RVB enabled, model 2
  blob[0xb4] = 50; // Patch level 50

  // 8 x 14-bit EQ wire words at +0x58..+0x67
  for (let i = 0; i < 8; i++) {
    const [hi, lo] = encode14BitEqWord(45 + i * 3);
    blob[0x58 + i * 2] = hi;
    blob[0x58 + i * 2 + 1] = lo;
  }

  // ASCII name at +0x9F..+0xAE
  for (let i = 0; i < Math.min(16, name.length); i++) {
    blob[0x9f + i] = name.charCodeAt(i);
  }
  return blob;
}

describe("Milestone 2 Phase B: Device Write, Capability Gating & Bidirectional Sync", () => {
  it("performs byte-exact 182-byte preset round-trip (decode -> encode === original)", () => {
    const original = buildSampleWireBlob("4A LM Lead", 10, 10);
    const decoded = decodeWirePresetBlob(9, original);
    const reencoded = encodeWirePresetBlob(decoded, original);

    expect(reencoded.length).toBe(182);
    expect(Array.from(reencoded)).toEqual(Array.from(original));
  });

  it("enforces setModel ordering: sends live Type MIDI CC strictly BEFORE parameter CCs", async () => {
    const transport = new FakeTridentTransport();
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      rateLimitMs: 0,
      slotCount: 2,
    });
    await adapter.connect();
    await adapter.readPreset(0);
    transport.sent = [];

    await adapter.setBlockModel("AMP", 16); // Swap to Dual Rect (model 16)

    expect(transport.sent.length).toBeGreaterThanOrEqual(2);
    // First outbound frame MUST be the AMP Type MIDI CC (row 36 -> CC 46 in FakeTridentTransport, value 16)
    const first = transport.sent[0];
    expect(first.length).toBe(3);
    expect(first[0] & 0xf0).toBe(0xb0);
    expect(first[1]).toBe(46);
    expect(first[2]).toBe(16);

    // Subsequent frames MUST be CC parameter resends (0xB0)
    const ccFrames = transport.sent.slice(1);
    expect(ccFrames.length).toBeGreaterThan(0);
    expect(ccFrames.every((f) => f.length === 3 && (f[0] & 0xf0) === 0xb0)).toBe(true);

    // Mandatory session auto-backup was created before the first write
    expect(adapter.getBackups().length).toBe(1);
    await adapter.disconnect();
  });

  it("suppresses app-originated MIDI echoes while propagating genuine hardware knob moves", async () => {
    const transport = new FakeTridentTransport();
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      rateLimitMs: 0,
      echoSuppressionMs: 300,
      slotCount: 2,
    });
    await adapter.connect();

    const deviceEvents: Array<{ blockId: string; paramKey: string; value: number }> = [];
    adapter.on("parameterChanged", (ev) => {
      if (ev.source === "device") deviceEvents.push(ev);
    });

    // Decorative Input jack (knob1, elementType 10, min=0, max=0) MUST NOT transmit MIDI CC
    const beforeCount = transport.sent.length;
    await adapter.setParameter("AMP", "knob1", 1);
    expect(transport.sent.length).toBe(beforeCount);

    // App sends AMP knob3 (Gain) = 64
    await adapter.setParameter("AMP", "knob3", 64);
    const sentCc = transport.sent[transport.sent.length - 1];
    expect(sentCc[0]).toBe(0xb0);

    // Device echoes exact same CC back -> MUST be suppressed
    transport.injectIncoming(new Uint8Array(sentCc));
    expect(deviceEvents.length).toBe(0);

    // User turns physical knob to 82 -> MUST propagate as source: "device"
    transport.injectIncoming(new Uint8Array([0xb0, sentCc[1], 82]));
    expect(deviceEvents.length).toBe(1);
    expect(deviceEvents[0]).toMatchObject({ blockId: "AMP", paramKey: "knob3", value: 82 });

    await adapter.disconnect();
  });

  it("rate-limits and coalesces rapid knob drags while guaranteeing the final value is sent", async () => {
    const transport = new FakeTridentTransport();
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      rateLimitMs: 25,
      slotCount: 2,
    });
    await adapter.connect();
    await adapter.readPreset(0);
    transport.sent = [];

    const promises: Array<Promise<number>> = [];
    for (let v = 10; v <= 95; v += 5) {
      promises.push(adapter.setParameter("AMP", "knob3", v));
    }
    await Promise.all(promises);

    const ccFrames = transport.sent.filter((f) => f.length === 3 && (f[0] & 0xf0) === 0xb0);
    // 18 rapid updates coalesced into <= 2 frames, final value MUST be 95
    expect(ccFrames.length).toBeLessThanOrEqual(2);
    expect(ccFrames[ccFrames.length - 1][2]).toBe(95);

    await adapter.disconnect();
  });

  it("enforces capability gating (locks INFERRED/UNVERIFIED ops until Experimental ON, and permanently blocks factory/global writes)", async () => {
    const transport = new FakeTridentTransport();
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      experimentalWrites: false,
      rateLimitMs: 0,
      slotCount: 2,
    });
    await adapter.connect();
    await adapter.readPreset(0);
    transport.sent = [];

    // SR Enable (row 3) is INFERRED in parameters.json -> locked!
    await expect(adapter.setBlockEnabled("SR", true)).rejects.toBeInstanceOf(CapabilityLockError);
    expect(transport.sent.length).toBe(0);

    // Full writePreset (0x0B 0x01) is CONFIRMED -> succeeds without Experimental toggle and creates backup
    const current = await adapter.readPreset(0);
    transport.sent = [];
    const backup = await adapter.writePreset(0, current);
    expect(backup.slot).toBe(0);
    expect(transport.sent.some((f) => f[4] === 0x0b && f[5] === 0x01)).toBe(true);

    // Enable Experimental toggle -> INFERRED SR Enable succeeds and logs [EXPERIMENTAL] flag
    adapter.setExperimentalWrites(true);
    await adapter.setBlockEnabled("SR", true);
    expect(
      adapter.getProtocolLogs().some((l) => l.unverifiedFlags.some((f) => f.includes("[EXPERIMENTAL]")))
    ).toBe(true);

    // Factory/global/firmware SysEx writes are ALWAYS forbidden even when Experimental is ON
    await expect(adapter.sendRawSysExWriteGuard(0x16)).rejects.toBeInstanceOf(CapabilityLockError);
    await expect(adapter.sendRawSysExWriteGuard(0x14)).rejects.toBeInstanceOf(CapabilityLockError);

    await adapter.disconnect();
  });

  it("reconciles MockDeviceAdapter hardware events and asks before discarding unsaved edits on preset conflict", async () => {
    const mock = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(mock);
    await store.getState().initDevice();

    // Hardware knob move updates store without retriggering dirty conflict
    mock.simulateDeviceKnobMove("AMP", "knob3", 73);
    expect(store.getState().activePreset.blocks.AMP.params.knob3).toBe(73);

    // Hardware model change updates store & skin modelId
    mock.simulateDeviceModelChange("AMP", 16);
    expect(store.getState().activePreset.blocks.AMP.modelId).toBe(16);

    // Make an unsaved local edit (dirty = true), then hardware switches to slot 2
    await store.getState().setParameter("AMP", "knob3", 88);
    expect(store.getState().dirty).toBe(true);

    mock.simulateDevicePresetSwitch(2);
    expect(store.getState().pendingDeviceConflict).not.toBeNull();
    expect(store.getState().pendingDeviceConflict?.slot).toBe(2);
    expect(store.getState().syncStatus).toBe("out_of_sync");
    // Unsaved edits are NOT discarded yet
    expect(store.getState().activeSlot).toBe(0);

    // User resolves by loading device preset
    store.getState().resolveDeviceConflict("load_device");
    expect(store.getState().activeSlot).toBe(2);
    expect(store.getState().dirty).toBe(false);
    expect(store.getState().pendingDeviceConflict).toBeNull();
    expect(store.getState().syncStatus).toBe("synced");

    await mock.disconnect();
  });
});
