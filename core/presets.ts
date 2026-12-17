import {
  createDefaultBlockState,
  Preset,
  PresetSchema,
  SIGNAL_CHAIN_BLOCKS,
} from "./schema";
import { formatSlotLabel } from "./slotMap";

export function clonePreset(preset: Preset): Preset {
  return structuredClone(preset);
}

export function createBlankPreset(slot: number, name?: string): Preset {
  return PresetSchema.parse({
    schemaVersion: 1,
    slot,
    name: name ?? `User ${formatSlotLabel(slot)}`,
    signalOrder: [...SIGNAL_CHAIN_BLOCKS],
    blocks: {
      NG: createDefaultBlockState("NG", 1, true),
      BST: createDefaultBlockState("BST", 4, false), // 4. T SCREAMER
      FX: createDefaultBlockState("FX", 1, false),   // 1. RED COMP
      SR: createDefaultBlockState("SR", 1, false),
      AMP: createDefaultBlockState("AMP", 2, true),  // 2. DELUXE RVB
      CAB: createDefaultBlockState("CAB", 2, true),  // 2. BLACK 112
      EQ: createDefaultBlockState("EQ", 1, false),   // 1. 7-BAND EQ
      MOD: createDefaultBlockState("MOD", 1, false), // 1. CE-1
      DLY: createDefaultBlockState("DLY", 1, false), // 1. ANALOG DELAY
      RVB: createDefaultBlockState("RVB", 1, true),  // 1. SPRING
    },
    patchLevel: 50,
    dlyRvbRouting: "serial",
    irName: "",
  });
}

/**
 * Generates a realistic initial 96-slot mock bank with curated tones in slots 0..7
 * using real NUX Trident amp/cab/effect models from docs/protocol/models.json.
 */
export function createMockPresetBank(): Preset[] {
  const bank: Preset[] = [];

  // 01A: Glassy Twin Clean
  const p0 = createBlankPreset(0, "Glassy Twin");
  p0.blocks.FX = { ...createDefaultBlockState("FX", 1, true), params: { knob1: 42, knob2: 58 } };
  p0.blocks.AMP = {
    ...createDefaultBlockState("AMP", 5, true), // 5. TWIN RVB
    params: { knob1: 0, knob2: 1, knob3: 32, knob4: 54, knob5: 48, knob6: 64, knob7: 58, knob8: 50 },
  };
  p0.blocks.CAB = { ...createDefaultBlockState("CAB", 5, true), params: { knob1: 2, knob2: 1, knob3: 52, knob4: 18, knob5: 78 } };
  p0.blocks.RVB = { ...createDefaultBlockState("RVB", 1, true), params: { knob1: 36, knob2: 44 } };
  bank.push(PresetSchema.parse(p0));

  // 01B: Brit 800 Crunch
  const p1 = createBlankPreset(1, "Brit 800 Crunch");
  p1.blocks.BST = { ...createDefaultBlockState("BST", 4, true), params: { knob1: 68, knob2: 55, knob3: 24 } }; // T SCREAMER
  p1.blocks.AMP = {
    ...createDefaultBlockState("AMP", 12, true), // 12. BRIT 800
    params: { knob1: 0, knob2: 66, knob3: 58, knob4: 52, knob5: 62, knob6: 58, knob7: 55, knob8: 54, knob9: 50 },
  };
  p1.blocks.CAB = { ...createDefaultBlockState("CAB", 10, true), params: { knob1: 0, knob2: 1, knob3: 50, knob4: 22, knob5: 68 } }; // GREEN 412
  p1.blocks.RVB = { ...createDefaultBlockState("RVB", 4, true), params: { knob1: 24, knob2: 32, knob3: 50 } }; // ROOM
  bank.push(PresetSchema.parse(p1));

  // 01C: SLO 100 Lead
  const p2 = createBlankPreset(2, "SLO 100 Lead");
  p2.blocks.NG = { ...createDefaultBlockState("NG", 1, true), params: { knob1: 48, knob2: 35 } };
  p2.blocks.BST = { ...createDefaultBlockState("BST", 7, true), params: { knob1: 62, knob2: 52, knob3: 30 } }; // RED DIRT
  p2.blocks.AMP = {
    ...createDefaultBlockState("AMP", 14, true), // 14. SLO 100
    params: { knob1: 76, knob2: 56, knob3: 58, knob4: 50, knob5: 60, knob6: 62, knob7: 58, knob8: 46, knob9: 54 },
  };
  p2.blocks.CAB = { ...createDefaultBlockState("CAB", 14, true), params: { knob1: 0, knob2: 2, knob3: 54, knob4: 25, knob5: 66 } }; // SLO 412
  p2.blocks.DLY = { ...createDefaultBlockState("DLY", 3, true), params: { knob1: 34, knob2: 46, knob3: 38 } }; // TAPE ECHO
  p2.blocks.RVB = { ...createDefaultBlockState("RVB", 2, true), params: { knob1: 28, knob2: 42 } }; // PLATE
  p2.dlyRvbRouting = "parallel";
  bank.push(PresetSchema.parse(p2));

  // 02A: Ambient Shimmer
  const p3 = createBlankPreset(3, "Ambient Shimmer");
  p3.blocks.AMP = {
    ...createDefaultBlockState("AMP", 1, true), // 1. JAZZ CLEAN
    params: { knob1: 0, knob2: 1, knob3: 28, knob4: 50, knob5: 45, knob6: 62, knob7: 55 },
  };
  p3.blocks.CAB = { ...createDefaultBlockState("CAB", 1, true), params: { knob1: 2, knob2: 1, knob3: 50, knob4: 12, knob5: 85 } }; // JAZZ 212
  p3.blocks.MOD = { ...createDefaultBlockState("MOD", 2, true), params: { knob1: 32, knob2: 56, knob3: 52, knob4: 50, knob5: 55, knob6: 0 } }; // ST CHORUS
  p3.blocks.DLY = { ...createDefaultBlockState("DLY", 2, true), params: { knob1: 45, knob2: 58, knob3: 52, knob4: 48 } }; // MODULATION
  p3.blocks.RVB = { ...createDefaultBlockState("RVB", 3, true), params: { knob1: 54, knob2: 72, knob3: 48 } }; // SHIMMER
  p3.dlyRvbRouting = "parallel";
  bank.push(PresetSchema.parse(p3));

  // 02B: Recto Modern Metal
  const p4 = createBlankPreset(4, "Recto HighGain");
  p4.blocks.NG = { ...createDefaultBlockState("NG", 1, true), params: { knob1: 62, knob2: 28 } };
  p4.blocks.BST = { ...createDefaultBlockState("BST", 4, true), params: { knob1: 80, knob2: 60, knob3: 10 } }; // T SCREAMER boost
  p4.blocks.AMP = {
    ...createDefaultBlockState("AMP", 16, true), // 16. DUAL RECT
    params: { knob1: 82, knob2: 55, knob3: 54, knob4: 60, knob5: 44, knob6: 66, knob7: 60, knob8: 50 },
  };
  p4.blocks.CAB = { ...createDefaultBlockState("CAB", 16, true), params: { knob1: 0, knob2: 2, knob3: 52, knob4: 28, knob5: 62 } }; // RECT 412
  p4.blocks.EQ = {
    ...createDefaultBlockState("EQ", 1, true),
    params: { knob1: 46, knob2: 54, knob3: 45, knob4: 48, knob5: 56, knob6: 58, knob7: 50, knob8: 52 },
  };
  p4.blocks.RVB = createDefaultBlockState("RVB", 4, false);
  bank.push(PresetSchema.parse(p4));

  // 02C: Blues Breaker Edge
  const p5 = createBlankPreset(5, "Blues Edge");
  p5.blocks.BST = { ...createDefaultBlockState("BST", 5, true), params: { knob1: 58, knob2: 54, knob3: 44 } }; // BLUES DRIVE
  p5.blocks.AMP = {
    ...createDefaultBlockState("AMP", 9, true), // 9. CLASS A 30
    params: { knob1: 0, knob2: 56, knob3: 60, knob4: 52, knob5: 58, knob6: 46, knob7: 54 },
  };
  p5.blocks.CAB = { ...createDefaultBlockState("CAB", 9, true), params: { knob1: 1, knob2: 1, knob3: 50, knob4: 18, knob5: 72 } }; // BLUE 212
  p5.blocks.RVB = { ...createDefaultBlockState("RVB", 1, true), params: { knob1: 32, knob2: 40 } };
  bank.push(PresetSchema.parse(p5));

  // Fill remaining slots 6..95
  for (let slot = 6; slot < 96; slot++) {
    bank.push(createBlankPreset(slot));
  }

  return bank;
}
