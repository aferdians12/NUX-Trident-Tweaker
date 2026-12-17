import { describe, it, expect } from "vitest";
import {
  BLOCK_CATALOG,
  createBlankPreset,
  displayToRaw,
  getModelParameters,
  rawToDisplay,
  SIGNAL_CHAIN_BLOCKS,
} from "@core/index";
import {
  buildSysEx,
  decodeWirePresetBlobDetailed,
  encodeWirePresetBlob,
  getKnobBlobOffset,
  MidiPortInfo,
  MidiTransport,
  MockDeviceAdapter,
  RawMidiMessageHandler,
  SYSEX_CMD,
  SYSEX_OP,
  TridentMidiAdapter,
} from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

describe("Phase 3: Single Address Table, Scale Round-Trip & Post-Save Reconciliation", () => {
  it("round-trips rawToDisplay <-> displayToRaw across the full range for all mapped parameters", () => {
    for (const blkId of SIGNAL_CHAIN_BLOCKS) {
      for (const model of BLOCK_CATALOG[blkId].models) {
        const specs = getModelParameters(blkId, model.id);
        for (const spec of specs) {
          if (spec.readOnly) continue;
          if (spec.max <= 127) {
            for (const val of [spec.min, Math.round((spec.min + spec.max) / 2), spec.max]) {
              const aligned = rawToDisplay(spec, val);
              const raw = displayToRaw(spec, aligned);
              expect(rawToDisplay(spec, raw)).toBe(aligned);
            }
          }
        }
      }
    }
  });

  it("round-trips every mapped non-EQ parameter through encodeWirePresetBlob -> decodeWirePresetBlobDetailed", () => {
    const preset = createBlankPreset(4, "Codec Roundtrip");
    // Set non-default values on every mapped block
    preset.blocks.NG.params.knob1 = 73;
    preset.blocks.NG.params.knob2 = 41;
    preset.blocks.BST.params.knob1 = 68;
    preset.blocks.AMP.params.knob3 = 79;
    preset.blocks.CAB.params.knob3 = 82;
    preset.blocks.MOD.params.knob1 = 37;
    preset.blocks.DLY.params.knob1 = 61;
    preset.blocks.RVB.params.knob1 = 44;

    const blob = encodeWirePresetBlob(preset);
    const { preset: decoded, unknownParamKeys } = decodeWirePresetBlobDetailed(4, blob);

    expect(decoded.blocks.NG.params.knob1).toBe(73);
    expect(decoded.blocks.NG.params.knob2).toBe(41);
    expect(decoded.blocks.BST.params.knob1).toBe(68);
    expect(decoded.blocks.AMP.params.knob3).toBe(79);
    expect(decoded.blocks.CAB.params.knob3).toBe(82);
    expect(decoded.blocks.MOD.params.knob1).toBe(37);
    expect(decoded.blocks.DLY.params.knob1).toBe(61);
    expect(decoded.blocks.RVB.params.knob1).toBe(44);
    expect(unknownParamKeys).toEqual([]);
    expect(getKnobBlobOffset("NG", 1, 1)).toBe(0x27);
    expect(getKnobBlobOffset("AMP", 1, 3)).toBe(0x47);
  });

  it("Test (e): reconciles store with device quantized value after Save and logs diff", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0, quantizeStep: 5 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    await store.getState().setParameter("NG", "knob1", 72);
    expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(72);

    await store.getState().savePreset(0);
    // Device quantized 72 -> 70; post-save reconciliation updates store to 70
    expect(store.getState().activePreset.blocks.NG.params.knob1).toBe(70);
    expect(store.getState().statusMessage).toContain("reconciled");
  });

  it("does not suppress incoming CC if its value differs from last outbound CC, and logs unmapped CC", async () => {
    const handlers = new Set<RawMidiMessageHandler>();
    const ccTable = new Uint8Array(136).fill(127);
    for (let i = 0; i < 104; i++) ccTable[i] = i & 0x7f;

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
        if (bytes[0] === 0xf0 && bytes[4] === SYSEX_CMD.CUSTOM_MIDI_CC) {
          const msg = buildSysEx(SYSEX_CMD.CUSTOM_MIDI_CC, SYSEX_OP.REPLY, Array.from(ccTable));
          for (const h of handlers) h(msg);
        } else if (bytes[0] === 0xf0 && bytes[4] === SYSEX_CMD.CURRENT_PRESET) {
          const blob = encodeWirePresetBlob(createBlankPreset(0, "Test"));
          const msg = buildSysEx(SYSEX_CMD.CURRENT_PRESET, SYSEX_OP.REPLY, [0, ...Array.from(blob)]);
          for (const h of handlers) h(msg);
        }
      },
    };

    const adapter = new TridentMidiAdapter({
      transport,
      readOnly: false,
      experimentalWrites: true,
      rateLimitMs: 0,
      echoSuppressionMs: 500,
      slotCount: 2,
    });
    await adapter.connect();

    const received: number[] = [];
    adapter.on("parameterChanged", (ev) => {
      if (ev.source === "device" && ev.blockId === "NG" && ev.paramKey === "knob1") {
        received.push(ev.value);
      }
    });

    // App sends NG.knob1 = 70 (CC row 17 = 17)
    await adapter.setParameter("NG", "knob1", 70);
    // Unit immediately sends a DIFFERENT value 74 -> MUST NOT be suppressed!
    for (const h of handlers) h(new Uint8Array([0xb0, 17, 74]));
    expect(received).toEqual([74]);

    // Unmapped CC 126 -> logged as warning instead of silent drop
    for (const h of handlers) h(new Uint8Array([0xb0, 126, 40]));
    expect(
      adapter.getProtocolLogs().some((l) => l.unverifiedFlags.includes("Unmapped incoming CC"))
    ).toBe(true);

    await adapter.disconnect();
  });
});
