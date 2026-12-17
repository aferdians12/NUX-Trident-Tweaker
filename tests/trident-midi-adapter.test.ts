import { describe, it, expect, vi } from "vitest";
import {
  buildSysEx,
  encode7Bit2to3,
  isTridentSysEx,
  MidiPortInfo,
  MidiTransport,
  RawMidiMessageHandler,
  ReadOnlyPhaseError,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";

function makeWireBlob(name: string, ampId = 14): Uint8Array {
  const blob = new Uint8Array(182);
  blob.set([0x54, 0x52, 0x30, 0x32], 0); // "TR02"
  for (let i = 0; i < 10; i++) blob[0x04 + i] = i;
  blob[0x14] = ampId; // AMP ON (0x14 per Trident.exe 0x448a20)
  blob[0x15] = 14;    // CAB ON (0x15 per Trident.exe 0x448a20)
  for (let i = 0; i < Math.min(16, name.length); i++) {
    blob[0x9f + i] = name.charCodeAt(i);
  }
  return blob;
}

class FakeTridentTransport implements MidiTransport {
  readonly kind = "virtual" as const;
  private handlers = new Set<RawMidiMessageHandler>();
  public sent: Uint8Array[] = [];
  public ccTable: Uint8Array;
  private hasDevice: boolean;

  constructor(hasDevice = true) {
    this.hasDevice = hasDevice;
    this.ccTable = new Uint8Array(136);
    for (let i = 0; i < 136; i++) this.ccTable[i] = i & 0x7f;
  }

  isSupported(): boolean {
    return true;
  }

  async listPorts(): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> {
    if (!this.hasDevice) return { inputs: [], outputs: [] };
    return {
      inputs: [{ id: "in-1", name: "NUX Trident MIDI", direction: "input" }],
      outputs: [{ id: "out-1", name: "NUX Trident MIDI", direction: "output" }],
    };
  }

  async open(): Promise<void> {}
  async close(): Promise<void> {}

  onMessage(handler: RawMidiMessageHandler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  emitIncoming(bytes: Uint8Array): void {
    for (const h of this.handlers) h(bytes);
  }

  async send(bytes: Uint8Array): Promise<void> {
    this.sent.push(new Uint8Array(bytes));
    if (!isTridentSysEx(bytes)) return;

    const cmd = bytes[4];
    const op = bytes[5];

    // Simulate pedal replies asynchronously
    queueMicrotask(() => {
      if (cmd === SYSEX_CMD.HANDSHAKE_VERSION && op === SYSEX_OP.WRITE) {
        this.emitIncoming(buildSysEx(SYSEX_CMD.HANDSHAKE_VERSION, SYSEX_OP.REPLY, [2, 0, 1]));
      } else if (cmd === SYSEX_CMD.CUSTOM_MIDI_CC && op === SYSEX_OP.READ) {
        this.emitIncoming(buildSysEx(SYSEX_CMD.CUSTOM_MIDI_CC, SYSEX_OP.REPLY, Array.from(this.ccTable)));
      } else if (cmd === SYSEX_CMD.SIGNAL_ORDER && op === SYSEX_OP.READ) {
        this.emitIncoming(buildSysEx(SYSEX_CMD.SIGNAL_ORDER, SYSEX_OP.REPLY, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
      } else if (cmd === SYSEX_CMD.CURRENT_PRESET && op === SYSEX_OP.READ) {
        const blob = makeWireBlob("HW SLO Lead", 14);
        this.emitIncoming(buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.REPLY, [0, ...blob]));
      } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ) {
        const slot = bytes[6];
        const blob = makeWireBlob(`HW Slot ${slot + 1}`, slot === 1 ? 12 : 14);
        this.emitIncoming(buildSysEx(SYSEX_CMD.PRESET_DATA, SYSEX_OP.REPLY, [slot, ...blob]));
      } else if (cmd === SYSEX_CMD.PRESET_IR_NAME && op === SYSEX_OP.READ) {
        const slot = bytes[6];
        const raw = new Uint8Array(36);
        const packed = encode7Bit2to3(raw);
        this.emitIncoming(buildSysEx(SYSEX_CMD.PRESET_IR_NAME, SYSEX_OP.REPLY, [slot, ...packed]));
      }
    });
  }
}

describe("TridentMidiAdapter — Phase A (Read-Only)", () => {
  it("throws a clear error when no NUX Trident port is detected", async () => {
    const adapter = new TridentMidiAdapter({ transport: new FakeTridentTransport(false) });
    await expect(adapter.connect()).rejects.toThrow(/NUX Trident MIDI port not found/);
  });

  it("completes handshake, syncs 0x0F CC table, reads presets, and logs protocol frames", async () => {
    const transport = new FakeTridentTransport(true);
    const adapter = new TridentMidiAdapter({ transport, slotCount: 3, timeoutMs: 250 });

    await adapter.connect();
    expect(adapter.isConnected()).toBe(true);
    expect(adapter.readOnly).toBe(true);
    expect(adapter.getCcTable()?.length).toBe(136);

    const list = await adapter.listPresets();
    expect(list).toHaveLength(3);
    expect(list[0].name).toBe("HW Slot 1");
    expect(list[1].name).toBe("HW Slot 2");
    expect(list[1].ampModelId).toBe(12);

    const logs = adapter.getProtocolLogs();
    expect(logs.length).toBeGreaterThan(4);
    expect(logs.some((l) => l.direction === "TX" && l.summary.includes("Custom MIDI CC Table"))).toBe(true);
    expect(logs.some((l) => l.direction === "RX" && l.summary.includes("Current Active Preset"))).toBe(true);

    await adapter.disconnect();
  });

  it("echoes live hardware knob CC moves and block bypasses into adapter events", async () => {
    const transport = new FakeTridentTransport(true);
    const adapter = new TridentMidiAdapter({ transport, slotCount: 2, timeoutMs: 250 });
    await adapter.connect();

    const onParam = vi.fn();
    const onBypass = vi.fn();
    adapter.on("parameterChanged", onParam);
    adapter.on("blockBypassChanged", onBypass);

    // Row 37 = AMP Knob 1 (Gain), value 84
    transport.emitIncoming(new Uint8Array([0xb0, 37, 84]));
    expect(onParam).toHaveBeenCalledWith(
      expect.objectContaining({ blockId: "AMP", paramKey: "knob1", value: 84 })
    );

    // Row 4 = AMP Enable, value 0 -> bypassed
    transport.emitIncoming(new Uint8Array([0xb0, 4, 0]));
    expect(onBypass).toHaveBeenCalledWith(
      expect.objectContaining({ blockId: "AMP", enabled: false })
    );

    await adapter.disconnect();
  });

  it("blocks all Phase B write operations in Phase A with ReadOnlyPhaseError", async () => {
    const transport = new FakeTridentTransport(true);
    const adapter = new TridentMidiAdapter({ transport, slotCount: 2, timeoutMs: 250 });
    await adapter.connect();
    const current = await adapter.readPreset(0);
    const sentBefore = transport.sent.length;

    await expect(adapter.setParameter("AMP", "knob1", 50)).rejects.toThrow(ReadOnlyPhaseError);
    await expect(adapter.setBlockEnabled("AMP", false)).rejects.toThrow(ReadOnlyPhaseError);
    await expect(adapter.setBlockModel("AMP", 16)).rejects.toThrow(ReadOnlyPhaseError);
    await expect(adapter.writePreset(0, current)).rejects.toThrow(ReadOnlyPhaseError);

    // Confirm zero write bytes were transmitted
    expect(transport.sent.length).toBe(sentBefore);
    await adapter.disconnect();
  });
});
