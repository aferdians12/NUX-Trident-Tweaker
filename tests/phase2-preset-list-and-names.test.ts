import { describe, it, expect } from "vitest";
import { createBlankPreset, formatSlotLabel } from "@core/index";
import {
  buildSysEx,
  decodePresetName,
  encodeWirePresetBlob,
  MidiPortInfo,
  MidiTransport,
  RawMidiMessageHandler,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

describe("Phase 2: Preset List Slot Order, Active Isolation & decodePresetName", () => {
  it("decodePresetName handles empty, short, max-length, padded, and non-ASCII names", () => {
    const mkBlob = (bytes: number[]) => {
      const b = new Uint8Array(182);
      b.set([0x54, 0x52, 0x30, 0x32], 0);
      b.set(bytes, 0x9f);
      return b;
    };

    expect(decodePresetName(mkBlob([0x00, 0x00]), 0)).toMatchObject({
      name: "Slot 01A (unreadable name)",
      unreadable: true,
    });
    expect(decodePresetName(mkBlob([0x41, 0x42, 0x00, 0xff]), 0)).toMatchObject({
      name: "AB",
      unreadable: false,
    });
    expect(decodePresetName(mkBlob(Array.from("1234567890123456").map((c) => c.charCodeAt(0))), 5)).toMatchObject({
      name: "1234567890123456",
      unreadable: false,
    });
    expect(decodePresetName(mkBlob([0x41, 0x9b, 0x42, 0x00]), 0)).toMatchObject({
      name: "Slot 01A (unreadable name)",
      unreadable: true,
    });
  });

  it("keeps slot 0 (01A) intact and retries unreadable slot names on hardware connect", async () => {
    const handlers = new Set<RawMidiMessageHandler>();
    const ccTable = new Uint8Array(136).fill(0x7f);
    for (let i = 0; i < 104; i++) ccTable[i] = i;

    const stored = new Map<number, Uint8Array>();
    for (let s = 0; s < 10; s++) {
      stored.set(s, encodeWirePresetBlob(createBlankPreset(s, `Stored ${formatSlotLabel(s)}`)));
    }
    // Corrupt slot 0 name on initial read, then repair on retry
    const badSlot0 = new Uint8Array(stored.get(0)!);
    badSlot0[0x9f] = 0x9c;
    badSlot0[0xa0] = 0x00;
    let slot0Reads = 0;

    const transport: MidiTransport = {
      kind: "virtual",
      isSupported: () => true,
      listPorts: async (): Promise<{ inputs: MidiPortInfo[]; outputs: MidiPortInfo[] }> => ({
        inputs: [{ id: "in", name: "NUX Trident MIDI", direction: "input" }],
        outputs: [{ id: "out", name: "NUX Trident MIDI", direction: "output" }],
      }),
      open: async () => {},
      close: async () => {},
      onMessage: (h) => {
        handlers.add(h);
        return () => handlers.delete(h);
      },
      send: async (bytes) => {
        if (bytes[0] !== 0xf0) return;
        const cmd = bytes[4];
        const op = bytes[5];
        if (cmd === SYSEX_CMD.HANDSHAKE_VERSION) {
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, [2, 0, 1, 0]));
        } else if (cmd === SYSEX_CMD.CUSTOM_MIDI_CC) {
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, Array.from(ccTable)));
        } else if (cmd === SYSEX_CMD.SIGNAL_ORDER) {
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
        } else if (cmd === SYSEX_CMD.CURRENT_PRESET) {
          // Hardware is on slot 7 (03B) while 0x0C replies rawSlot = 0
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, [0, ...Array.from(stored.get(7)!)]));
        } else if (cmd === SYSEX_CMD.PRESET_DATA && op === SYSEX_OP.READ) {
          const slot = bytes[6];
          const blob = slot === 0 && slot0Reads++ === 0 ? badSlot0 : stored.get(slot)!;
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, [slot, ...Array.from(blob)]));
        } else if (cmd === SYSEX_CMD.PRESET_IR_NAME) {
          for (const h of handlers) h(buildSysEx(cmd, SYSEX_OP.REPLY, [bytes[6], ...new Array(54).fill(0)]));
        }
      },
    };

    const adapter = new TridentMidiAdapter({ transport, readOnly: true, slotCount: 10 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    // Active slot resolved to 7 (03B), while slot 0 (01A) is NOT overwritten by 03B
    expect(store.getState().activeSlot).toBe(7);
    expect(store.getState().presetList.map((p) => p.slot)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(store.getState().presetList[0].name).toBe("Slot 01A (unreadable name)");
    expect(store.getState().presetList[0].unreadableName).toBe(true);

    // Retry re-reads slot 0 and repairs its name
    await store.getState().retryReadPresetSlot(0);
    expect(store.getState().presetList[0].name).toBe("Stored 01A");
    expect(store.getState().presetList[0].unreadableName).toBe(false);
  });
});
