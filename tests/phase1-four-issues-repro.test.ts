import { describe, it, expect } from "vitest";
import { createBlankPreset, formatSlotLabel } from "@core/index";
import {
  buildSysEx,
  encodeWirePresetBlob,
  MidiPortInfo,
  MidiTransport,
  RawMidiMessageHandler,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

class FourIssuesTransport implements MidiTransport {
  readonly kind = "virtual" as const;
  private handlers = new Set<RawMidiMessageHandler>();
  public sent: Uint8Array[] = [];
  public ccTable = new Uint8Array(136);
  public storedBlobs = new Map<number, Uint8Array>();
  public currentEditBlob: Uint8Array;

  constructor(activeSlot = 5) {
    for (let i = 0; i < 136; i++) this.ccTable[i] = i & 0x7f;
    for (let s = 0; s < 10; s++) {
      const p = createBlankPreset(s, `Slot ${formatSlotLabel(s)} Name`);
      p.blocks.CAB.modelId = 1 + (s % 5);
      this.storedBlobs.set(s, encodeWirePresetBlob(p));
    }
    this.currentEditBlob = new Uint8Array(this.storedBlobs.get(activeSlot)!);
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
  onMessage(h: RawMidiMessageHandler): () => void {
    this.handlers.add(h);
    return () => this.handlers.delete(h);
  }
  emit(bytes: Uint8Array) {
    for (const h of this.handlers) h(bytes);
  }
  async send(bytes: Uint8Array) {
    this.sent.push(new Uint8Array(bytes));
    if (bytes.length === 3 && (bytes[0] & 0xf0) === 0xb0) {
      const cc = bytes[1];
      const val = bytes[2];
      if (cc === 5) {
        this.currentEditBlob[0x15] = (this.currentEditBlob[0x15] & 0x3f) | (val > 0 ? 0x00 : 0x40);
      } else if (cc === 48) {
        this.currentEditBlob[0x15] = (this.currentEditBlob[0x15] & 0x40) | (val & 0x3f);
      } else if (cc >= 49 && cc <= 53) {
        this.currentEditBlob[0x51 + (cc - 49)] = val;
      }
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
        // Real Trident 0x0C reply always sets slot byte [6] = 0x00
        this.emit(buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.REPLY, [0x00, ...Array.from(this.currentEditBlob)]));
      } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ) {
        const slot = bytes[6];
        const blob = this.storedBlobs.get(slot) ?? encodeWirePresetBlob(createBlankPreset(slot));
        this.emit(buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.REPLY, [slot, ...Array.from(blob)]));
      } else if (cmd === SYSEX_CMD.PRESET_IR_NAME && op === SYSEX_OP.READ) {
        this.emit(buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.REPLY, [bytes[6], ...new Array(54).fill(0)]));
      }
    }
  }
}

describe("Phase 1 Repro: Cab, Amp Knobs, Active Patch Order & Slot 1 Name", () => {
  it("Repro (3): 0x0C active-preset read overwrites slot 0 (1A) in presetCache before listPresets()", async () => {
    // Hardware is on slot 5 ("Slot 02C Name"), NOT slot 0 ("Slot 01A Name")
    const transport = new FourIssuesTransport(5);
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: true,
      slotCount: 10,
    });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    // FAILS in Phase 1: presetCache[0] was overwritten by 0x0C ("Slot 02C Name") during connect()!
    expect(store.getState().presetList[0].name).toBe("Slot 01A Name");
    expect(store.getState().activeSlot).toBe(5);
  });

  it("Repro (1): Cab changes (model, params, bypass) are NOT read back from device to confirm", async () => {
    const transport = new FourIssuesTransport(0);
    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      experimentalWrites: true,
      rateLimitMs: 0,
      slotCount: 4,
    });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    const beforeReads = transport.sent.filter((f) => f[0] === 0xf0 && f[4] === SYSEX_CMD.CURRENT_PRESET).length;
    await store.getState().setBlockModel("CAB", 10);
    await store.getState().setParameter("CAB", "knob3", 77);
    await store.getState().toggleBlockEnabled("CAB");
    const afterReads = transport.sent.filter((f) => f[0] === 0xf0 && f[4] === SYSEX_CMD.CURRENT_PRESET).length;

    // FAILS in Phase 1: app assumes cab writes succeeded without reading back from device
    expect(afterReads).toBeGreaterThan(beforeReads);
  });
});
