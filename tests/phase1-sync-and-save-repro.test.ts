import { describe, it, expect } from "vitest";
import {
  clonePreset,
  createBlankPreset,
  formatSlotLabel,
} from "@core/index";
import {
  buildSysEx,
  decodeWirePresetBlob,
  encodeWirePresetBlob,
  MidiPortInfo,
  MidiTransport,
  MockDeviceAdapter,
  RawMidiMessageHandler,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

class ReproTridentTransport implements MidiTransport {
  readonly kind = "virtual" as const;
  private handlers = new Set<RawMidiMessageHandler>();
  public sent: Uint8Array[] = [];
  public ccTable = new Uint8Array(136);
  public storedBlobs = new Map<number, Uint8Array>();
  public currentEditBlob: Uint8Array;
  public currentActiveSlot = 0;

  constructor(initialActiveSlot = 5) {
    this.currentActiveSlot = initialActiveSlot;
    for (let i = 0; i < 136; i++) this.ccTable[i] = i & 0x7f;
    for (let s = 0; s < 36; s++) {
      const p = createBlankPreset(s, `User ${formatSlotLabel(s)}`);
      p.blocks.NG.params.knob1 = 30 + (s % 40);
      this.storedBlobs.set(s, encodeWirePresetBlob(p));
    }
    this.currentEditBlob = new Uint8Array(this.storedBlobs.get(initialActiveSlot)!);
  }

  isSupported() {
    return true;
  }
  async listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> {
    return {
      inputs: [{ id: "in", name: "NUX Trident MIDI", direction: "input" }],
      outputs: [{ id: "out", name: "NUX Trident MIDI", direction: "output" }],
    };
  }
  async open() {}
  async close() {}
  onMessage(handler: RawMidiMessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }
  emit(bytes: Uint8Array) {
    for (const h of this.handlers) h(bytes);
  }
  async send(bytes: Uint8Array) {
    this.sent.push(new Uint8Array(bytes));
    if (bytes.length === 3 && (bytes[0] & 0xf0) === 0xb0) {
      const cc = bytes[1];
      const val = bytes[2];
      if (cc === 17) this.currentEditBlob[0x27] = val;
      return;
    }
    if (bytes.length >= 6 && bytes[0] === 0xf0 && bytes[1] === 0x43 && bytes[2] === 0x58 && bytes[3] === 0x70) {
      const cmd = bytes[4];
      const op = bytes[5];
      if (cmd === SYSEX_CMD.HANDSHAKE_VERSION) {
        this.emit(buildSysEx(SYSEX_CMD.HANDSHAKE_VERSION, SYSEX_OP.REPLY, [2, 0, 1, 0]));
      } else if (cmd === SYSEX_CMD.CUSTOM_MIDI_CC && op === SYSEX_OP.READ) {
        this.emit(buildSysEx(SYSEX_CMD.CUSTOM_MIDI_CC, SYSEX_OP.REPLY, Array.from(this.ccTable)));
      } else if (cmd === SYSEX_CMD.SIGNAL_ORDER && op === SYSEX_OP.READ) {
        this.emit(buildSysEx(SYSEX_CMD.SIGNAL_ORDER, SYSEX_OP.REPLY, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
      } else if (cmd === SYSEX_CMD.CURRENT_PRESET && op === SYSEX_OP.READ) {
        // Real Trident hardware returns slot byte = 0x00 on 0x0C edit-buffer reply
        this.emit(buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.REPLY, [0x00, ...Array.from(this.currentEditBlob)]));
      } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ) {
        const slot = bytes[6];
        const blob = this.storedBlobs.get(slot) ?? encodeWirePresetBlob(createBlankPreset(slot));
        this.emit(buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.REPLY, [slot, ...Array.from(blob)]));
      } else if (cmd === SYSEX_CMD.PRESET_IR_NAME && op === SYSEX_OP.READ) {
        const slot = bytes[6];
        this.emit(buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.REPLY, [slot, ...new Array(54).fill(0)]));
      } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.WRITE) {
        const slot = bytes[6];
        const blob = new Uint8Array(bytes.slice(7, 7 + 182));
        this.storedBlobs.set(slot, blob);
        this.currentEditBlob = new Uint8Array(blob);
      }
    }
  }
}

describe("Phase 1 Repro: Active Patch on Connect & NR Knob Reset After Save", () => {
  it("Repro (a)/(b): MockDeviceAdapter active slot 5 (2C) is overwritten to slot 0 on initDevice", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    await adapter.connect();
    await adapter.selectPreset(5); // 2C
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    // Expect app to stay on device's active slot 5 (2C), not reset to slot 0 (1A)
    expect(store.getState().activeSlot).toBe(5);
  });

  it("Repro (c): Edit NR (NG.knob1) to 70 -> Save -> switch away and back -> NR falls back to 50", async () => {
    const transport = new ReproTridentTransport(0);
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      experimentalWrites: true,
      rateLimitMs: 0,
      slotCount: 10,
    });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    await store.getState().setParameter("NG", "knob1", 70);
    expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(70);

    await store.getState().savePreset(0);
    // Switch to slot 1 and back to slot 0 (forces readPreset from device)
    await store.getState().selectPreset(1);
    await store.getState().selectPreset(0);

    // FAILS in Phase 1: decodeWirePresetBlob does not decode NG.knob1, so it falls back to 50!
    expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(70);
  });

  it("Repro (d): Device sends 0x7E 0x02 0x0C after physical knob move -> app loses NR value (resets to 50)", async () => {
    const transport = new ReproTridentTransport(0);
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      experimentalWrites: true,
      rateLimitMs: 0,
      slotCount: 10,
    });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    await store.getState().setParameter("NG", "knob1", 75);
    // Simulate unit sending 0x7E 0x02 0x0C 0x00 (preset state changed)
    transport.emit(buildSysEx(SYSEX_CMD.DEVICE_NOTIFY, SYSEX_OP.REPLY, [SYSEX_CMD.CURRENT_PRESET, 0x00, 0x00]));
    await new Promise((r) => setTimeout(r, 30));

    // FAILS in Phase 1: 0x0C re-read resets NG.knob1 to default 50
    expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(75);
  });

  it("Repro (e)/(f): Slot 96+ (Factory bank) and edit-buffer modified vs stored slot distinction", () => {
    // Factory bank slots vs user slots: formatSlotLabel(96) currently produces "33A" instead of factory bank label
    const stored = createBlankPreset(5, "User 02C");
    const editBuf = clonePreset(stored);
    editBuf.blocks.NG.params.knob1 = 88;

    const blob = encodeWirePresetBlob(editBuf);
    const decoded = decodeWirePresetBlob(5, blob);
    // FAILS in Phase 1: NG.knob1 is not encoded/decoded in the 182-byte blob
    expect(decoded.blocks.NG.params.knob1).toBe(88);
    expect(formatSlotLabel(0)).toBe("01A");
  });
});
