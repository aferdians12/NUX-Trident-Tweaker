import { z } from "zod";
import rawParameters from "../docs/protocol/parameters.json";
import rawModels from "../docs/protocol/models.json";

export const SIGNAL_CHAIN_BLOCKS = [
  "NG",
  "BST",
  "FX",
  "SR",
  "AMP",
  "CAB",
  "EQ",
  "MOD",
  "DLY",
  "RVB",
] as const;

export type SignalBlockId = (typeof SIGNAL_CHAIN_BLOCKS)[number];

export const ConfidenceSchema = z.enum(["CONFIRMED", "INFERRED", "UNVERIFIED"]);
export type ConfidenceLevel = z.infer<typeof ConfidenceSchema>;

export const ControlKindSchema = z.enum(["knob", "fader", "toggle", "select"]);
export type ControlKind = z.infer<typeof ControlKindSchema>;

export interface ModelDefinition {
  id: number;
  name: string;
  configKey?: string;
  confidence: ConfidenceLevel;
  evidence: string;
}

export interface ParameterSpec {
  /** Stable parameter key inside a block, e.g. "knob1", "knob2", "sendLevel" */
  key: string;
  /** Human-readable label shown in UI */
  label: string;
  /** 1-based knob index within block (maps to <Block> Knob N in parameters.json) */
  knobIndex: number;
  /** Row index in the 104-entry Custom MIDI table (SysEx 0x0F) if known */
  ccTableRow: number | null;
  /** Default MIDI CC byte if confirmed from hardware capture, else null */
  defaultMidiCC: number | null;
  kind: ControlKind;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultValue: number;
  enumValues?: string[];
  /** True for decorative/non-MIDI hardware indicators (e.g. elementType 10 with min=0, max=0) */
  readOnly?: boolean;
  confidence: ConfidenceLevel;
  evidence: string;
}

export interface BlockMetadata {
  id: SignalBlockId;
  shortName: string;
  fullName: string;
  accent: "amber" | "cyan" | "emerald" | "violet" | "rose" | "slate";
  bypassConfigId: number;
  ccTableRowEnable: number;
  ccTableRowType: number;
  models: ModelDefinition[];
}

// Human-friendly labels derived from languageKey tokens in Trident.exe (VA 0x3715a90)
const LANG_KEY_LABELS: Record<string, string> = {
  GATE_SENS: "Sensitivity",
  GATE_DECAY: "Decay",
  CMP_SENSITIVITY: "Sensitivity",
  CMP_OUTPUT: "Output",
  CMP_SUSTAIN: "Sustain",
  CMP_LEVEL: "Level",
  CMP_CLIPPING: "Clipping",
  CMP_THR: "Threshold",
  CMP_RATIO: "Ratio",
  CMP_GAIN: "Gain",
  CMP_ATTACK: "Attack",
  CMP_RELEASE: "Release",
  FX_SENS: "Sensitivity",
  FX_LEVEL: "Level",
  FX_TRIM: "Trim",
  FX_SWEEP: "Sweep",
  FX_HARMO: "Harmony",
  EFX_LEVEL: "Level",
  EFX_GAIN: "Gain",
  EFX_DRIVE: "Drive",
  EFX_TONE: "Tone",
  EFX_BASS: "Bass",
  EFX_TREBLE: "Treble",
  EFX_VOLUME: "Volume",
  EFX_BOOST: "Boost",
  AMP_GAIN: "Gain",
  AMP_MASTER: "Master",
  AMP_LEVEL: "Level",
  AMP_BASS: "Bass",
  AMP_MIDDLE: "Middle",
  AMP_TREB: "Treble",
  AMP_PRES: "Presence",
  AMP_DEEP: "Deep",
  AMP_BIAS: "Bias",
  AMP_BRIGHT: "Bright",
  AMP_NORMAL: "Normal",
  AMP_CUT: "Cut",
  AMP_TONE: "Tone",
  AMP_INST: "Instrument",
  AMP_MIC: "Mic",
  AMP_DRIVE: "Drive",
  AMP_VOL1: "Vol 1",
  AMP_VOL2: "Vol 2",
  MOD_RATE: "Rate",
  MOD_DEPTH: "Depth",
  MOD_LEVEL: "Level",
  MOD_BASS: "Bass",
  MOD_TREBLE: "Treble",
  MOD_HPF: "HPF",
  MOD_SPEED: "Speed",
  MOD_INTENSITY: "Intensity",
  MOD_VOLUME: "Volume",
  MOD_TONE: "Tone",
  "MOD_F.BACK": "Feedback",
  "MOD_SHIFT-L": "Shift L",
  "MOD_SHIFT-R": "Shift R",
  MOD_MIX: "Mix",
  MOD_BALANCE: "Balance",
  DLY_LEVEL: "Level",
  "DLY_D.LEVEL": "Delay Level",
  DLY_TIME: "Time",
  DLY_REPEAT: "Repeat",
  DLY_MOD: "Mod",
  RVB_LEVEL: "Level",
  RVB_DECAY: "Decay",
  RVB_TONE: "Tone",
  RVB_MIX: "Mix",
  RVB_SHIM: "Shimmer",
  "RVB_PRE.D": "Pre-Delay",
  RVB_LIVELINESS: "Liveliness",
};

const BLOCK_UI_META: Record<
  SignalBlockId,
  { shortName: string; fullName: string; accent: BlockMetadata["accent"]; ccKnobBase: number }
> = {
  NG: { shortName: "NG", fullName: "Noise Gate", accent: "slate", ccKnobBase: 17 },
  BST: { shortName: "BST", fullName: "Boost / Drive", accent: "amber", ccKnobBase: 20 },
  FX: { shortName: "FX", fullName: "Comp / FX", accent: "emerald", ccKnobBase: 25 },
  SR: { shortName: "S/R", fullName: "Send / Return", accent: "slate", ccKnobBase: 32 },
  AMP: { shortName: "AMP", fullName: "Amplifier", accent: "amber", ccKnobBase: 37 },
  CAB: { shortName: "CAB", fullName: "Cabinet / IR", accent: "rose", ccKnobBase: 49 },
  EQ: { shortName: "EQ", fullName: "Equalizer", accent: "emerald", ccKnobBase: 56 },
  MOD: { shortName: "MOD", fullName: "Modulation", accent: "cyan", ccKnobBase: 81 },
  DLY: { shortName: "DLY", fullName: "Delay", accent: "cyan", ccKnobBase: 88 },
  RVB: { shortName: "RVB", fullName: "Reverb", accent: "violet", ccKnobBase: 94 },
};

// Index raw parameters.json rows by ccTableRow
type RawParamRow = (typeof rawParameters.parameters)[number];
const RAW_PARAM_BY_ROW = new Map<number, RawParamRow>();
for (const row of rawParameters.parameters) {
  RAW_PARAM_BY_ROW.set(row.address.ccTableRow, row);
}

// Build BLOCK_CATALOG directly from docs/protocol/models.json
type RawBlocksMap = typeof rawModels.blocks;
export const BLOCK_CATALOG: Record<SignalBlockId, BlockMetadata> = Object.fromEntries(
  SIGNAL_CHAIN_BLOCKS.map((blockId, idx) => {
    const rawBlock = rawModels.blocks[blockId as keyof RawBlocksMap] as {
      bypassConfigId?: number;
      ccTableRowType?: number;
      models: Array<{
        id: number;
        name: string;
        configKey?: string;
        confidence: string;
        evidence: string;
      }>;
    };
    const meta = BLOCK_UI_META[blockId];
    return [
      blockId,
      {
        id: blockId,
        shortName: meta.shortName,
        fullName: meta.fullName,
        accent: meta.accent,
        bypassConfigId: rawBlock.bypassConfigId ?? 50 + idx,
        ccTableRowEnable: idx,
        ccTableRowType: rawBlock.ccTableRowType ?? 16,
        models: rawBlock.models.map((m) => ({
          id: m.id,
          name: m.name,
          configKey: m.configKey,
          confidence: ConfidenceSchema.parse(m.confidence),
          evidence: m.evidence,
        })),
      },
    ];
  })
) as Record<SignalBlockId, BlockMetadata>;

export const MIC_MODELS: ModelDefinition[] = rawModels.blocks.MIC.models.map((m) => ({
  id: m.id,
  name: m.name,
  confidence: ConfidenceSchema.parse(m.confidence),
  evidence: m.evidence,
}));

export const MIC_POSITIONS = rawModels.blocks.MIC.micPositions.map((p) => p.name);

const EQ_7BAND_LABELS = ["100 Hz", "200 Hz", "400 Hz", "800 Hz", "1.6 kHz", "3.2 kHz", "6.4 kHz", "Level"];

function controlKindFromElementType(elementType: number, min: number, max: number): ControlKind {
  if (elementType === 98 || elementType === 3) return "fader";
  if (elementType === 6 || elementType === 7 || elementType === 4 || (min === 0 && max === 1)) {
    return "toggle";
  }
  if (elementType === 10 || elementType === 5) return "select";
  return "knob";
}

function buildCabParameters(modelId = 1): ParameterSpec[] {
  // Custom / User IR (modelId >= 29): hardware exposes 3 IR controls on rows 49..51 (blob[0x51..0x53])
  if (modelId >= 29) {
    const irRows = [49, 50, 51];
    const irLabels = ["Level", "Low (Low Cut)", "High (High Cut)"];
    const irUnits = ["dB (-12..+12dB)", "Hz (20Hz..1kHz)", "Hz (5kHz..20kHz)"];
    const irDefaults = [50, 15, 75];
    return irRows.map((rowIdx, i) => {
      const r = RAW_PARAM_BY_ROW.get(rowIdx)!;
      return {
        key: `knob${i + 1}`,
        label: irLabels[i],
        knobIndex: i + 1,
        ccTableRow: rowIdx,
        defaultMidiCC: r.address.defaultMidiCC,
        kind: "knob" as ControlKind,
        min: 0,
        max: 100,
        step: 1,
        unit: irUnits[i],
        defaultValue: irDefaults[i],
        confidence: "INFERRED" as ConfidenceLevel,
        evidence: "Custom/User IR (modelId >= 29) 3-knob layout (Level, Low Cut, High Cut) on rows 49..51",
      };
    });
  }

  // Stock Cabs (1..28): derived directly from docs/protocol/parameters.json rows 49..53
  const rows = [49, 50, 51, 52, 53];
  const labels = ["Mic Type", "Mic Position", "Level", "Low (Low Cut)", "High (High Cut)"];
  const kinds: ControlKind[] = ["select", "select", "knob", "knob", "knob"];
  const defaults = [0, 1, 50, 15, 75];
  return rows.map((rowIdx, i) => {
    const r = RAW_PARAM_BY_ROW.get(rowIdx)!;
    return {
      key: `knob${i + 1}`,
      label: labels[i],
      knobIndex: i + 1,
      ccTableRow: rowIdx,
      defaultMidiCC: r.address.defaultMidiCC,
      kind: kinds[i],
      min: r.min,
      max: r.max,
      step: r.step,
      unit: r.unit,
      defaultValue: defaults[i],
      enumValues: "enumValues" in r ? (r.enumValues as string[]) : undefined,
      confidence: ConfidenceSchema.parse(r.confidence),
      evidence: r.evidence,
    };
  });
}

function buildSrParameters(): ParameterSpec[] {
  // Derived directly from docs/protocol/parameters.json rows 32..35
  const specs: Array<{ row: number; key: string; label: string; kind: ControlKind; def: number }> = [
    { row: 32, key: "knob1", label: "Send Level", kind: "knob", def: 50 },
    { row: 33, key: "knob2", label: "Return Level", kind: "knob", def: 50 },
    { row: 35, key: "knob3", label: "Mode", kind: "select", def: 0 },
  ];
  return specs.map((s, i) => {
    const r = RAW_PARAM_BY_ROW.get(s.row)!;
    return {
      key: s.key,
      label: s.label,
      knobIndex: i + 1,
      ccTableRow: s.row,
      defaultMidiCC: r.address.defaultMidiCC,
      kind: s.kind,
      min: r.min,
      max: r.max,
      step: r.step,
      unit: r.unit,
      defaultValue: s.def,
      enumValues: "enumValues" in r ? (r.enumValues as string[]) : undefined,
      confidence: ConfidenceSchema.parse(r.confidence),
      evidence: r.evidence,
    };
  });
}

function buildParaEqParameters(): ParameterSpec[] {
  // 4-band Parametric EQ (12 EQ parameters in parameters.json rows 56..79)
  const labels = [
    "Band 1 Freq", "Band 1 Gain", "Band 1 Q",
    "Band 2 Freq", "Band 2 Gain", "Band 2 Q",
    "Band 3 Freq", "Band 3 Gain", "Band 3 Q",
    "Band 4 Freq", "Band 4 Gain", "Band 4 Q",
  ];
  return labels.map((label, i) => {
    const rowIdx = 56 + i * 2;
    const r = RAW_PARAM_BY_ROW.get(rowIdx)!;
    return {
      key: `knob${i + 1}`,
      label,
      knobIndex: i + 1,
      ccTableRow: rowIdx,
      defaultMidiCC: r.address.defaultMidiCC,
      kind: "knob",
      min: 0,
      max: 100,
      step: 1,
      unit: i % 3 === 0 ? "Hz" : i % 3 === 1 ? "dB" : "Q",
      defaultValue: 50,
      confidence: "INFERRED",
      evidence: `${r.evidence} (2. PARA EQ 12-param layout)`,
    };
  });
}

type RawModelConfigMap = Record<
  string,
  {
    block: string;
    controls: Array<{
      knobIndex: number;
      elementType: number;
      languageKey: string;
      min: number;
      max: number;
      parameter3: number;
      confidence: string;
      evidence: string;
    }>;
  }
>;

const MODEL_CONFIGS = rawParameters.modelConfigs as RawModelConfigMap;

/**
 * Returns the authoritative ParameterSpec[] for a given block and model ID,
 * derived directly from docs/protocol/parameters.json and docs/protocol/models.json.
 */
export function getModelParameters(blockId: SignalBlockId, modelId: number): ParameterSpec[] {
  if (blockId === "CAB") return buildCabParameters(modelId);
  if (blockId === "SR") return buildSrParameters();

  const blockMeta = BLOCK_CATALOG[blockId];
  const model = blockMeta.models.find((m) => m.id === modelId) ?? blockMeta.models[0];
  if (blockId === "EQ" && model.id === 2) {
    return buildParaEqParameters();
  }

  const cfg = model.configKey ? MODEL_CONFIGS[model.configKey] : undefined;
  if (!cfg) return [];

  const ccBase = BLOCK_UI_META[blockId].ccKnobBase;
  const seen = new Set<number>();
  const result: ParameterSpec[] = [];

  for (const ctrl of cfg.controls) {
    // Skip block bypass controls (50..59) — handled at block level
    if (ctrl.knobIndex >= 50) continue;
    if (seen.has(ctrl.knobIndex)) continue;
    seen.add(ctrl.knobIndex);

    const isInputLine = ctrl.elementType === 10;
    const min = isInputLine ? 0 : ctrl.min;
    const max = isInputLine ? 1 : Math.max(ctrl.min, ctrl.max);
    const kind = controlKindFromElementType(ctrl.elementType, min, max);

    let label =
      (ctrl.languageKey && LANG_KEY_LABELS[ctrl.languageKey]) ||
      (blockId === "EQ" ? EQ_7BAND_LABELS[ctrl.knobIndex - 1] : undefined) ||
      (ctrl.elementType === 99 ? "Time" : undefined) ||
      (isInputLine ? "Input" : undefined) ||
      `Knob ${ctrl.knobIndex}`;

    if (ctrl.languageKey === "" && ctrl.elementType === 6) {
      label = `Switch ${ctrl.knobIndex}`;
    }

    const rowIdx = blockId === "EQ" ? 56 + (ctrl.knobIndex - 1) * 2 : ccBase + (ctrl.knobIndex - 1);
    const rawRow = RAW_PARAM_BY_ROW.get(rowIdx);

    const spec: ParameterSpec = {
      key: `knob${ctrl.knobIndex}`,
      label,
      knobIndex: ctrl.knobIndex,
      ccTableRow: rawRow ? rowIdx : null,
      defaultMidiCC: rawRow ? rawRow.address.defaultMidiCC : null,
      kind,
      min,
      max,
      step: 1,
      unit:
        kind === "toggle"
          ? "bool"
          : isInputLine
          ? "enum"
          : ctrl.elementType === 99
          ? "ms/sync"
          : "%",
      defaultValue: kind === "toggle" ? 0 : Math.round((min + max) / 2),
      enumValues: isInputLine
        ? ["Normal", "Bright"]
        : kind === "toggle"
        ? ["Off", "On"]
        : undefined,
      readOnly: isInputLine && ctrl.min === 0 && ctrl.max === 0 ? true : undefined,
      confidence: ConfidenceSchema.parse(ctrl.confidence),
      evidence: ctrl.evidence,
    };
    result.push(spec);
  }

  return result.sort((a, b) => a.knobIndex - b.knobIndex);
}

/**
 * Strictly validates, rounds to step, and clamps a numeric parameter value.
 * Throws a ZodError / RangeError on non-numeric, NaN, or non-finite inputs.
 */
export function clampAndRoundParameterValue(spec: ParameterSpec, rawValue: unknown): number {
  const numSchema = z.number().finite();
  const parsed = numSchema.parse(rawValue);
  const clamped = Math.min(spec.max, Math.max(spec.min, parsed));
  const stepped = Math.round((clamped - spec.min) / spec.step) * spec.step + spec.min;
  // Re-clamp in case rounding pushed past max
  return Math.min(spec.max, Math.max(spec.min, Number(stepped.toFixed(6))));
}

/**
 * Single raw <-> display conversion pair for a ParameterSpec.
 * Converts wire byte / raw integer into the schema's stepped [min, max] display value.
 */
export function rawToDisplay(spec: ParameterSpec, rawValue: number): number {
  if (!Number.isFinite(rawValue)) return spec.defaultValue;
  return clampAndRoundParameterValue(spec, rawValue);
}

export function displayToRaw(spec: ParameterSpec, displayValue: number): number {
  const clamped = clampAndRoundParameterValue(spec, displayValue);
  return Math.max(0, Math.min(127, Math.round(clamped)));
}

/**
 * Formats a schema parameter's raw wire integer [min..max] into a human-readable
 * physical display string matching the NUX Trident unit UI (e.g. CAB/IR Level
 * in dB, Low Cut in Hz, High Cut in kHz).
 */
export function formatParameterDisplayValue(spec: ParameterSpec, value: number): string {
  if (spec.enumValues) {
    const idx = Math.round(value) - spec.min;
    return spec.enumValues[idx] ?? String(value);
  }
  const u = spec.unit || "";
  if (u.includes("-12..+12dB")) {
    const db = (value / 100) * 24 - 12;
    const rounded = Math.round(db * 10) / 10;
    const sign = rounded > 0 ? "+" : "";
    return `${sign}${rounded.toFixed(1)} dB`;
  }
  if (u.includes("20Hz..1kHz")) {
    const hz = Math.round(20 * Math.pow(1000 / 20, Math.max(0, Math.min(100, value)) / 100));
    return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz} Hz`;
  }
  if (u.includes("5kHz..20kHz")) {
    const hz = Math.round(5000 * Math.pow(20000 / 5000, Math.max(0, Math.min(100, value)) / 100));
    return `${(hz / 1000).toFixed(1)} kHz`;
  }
  if (u === "bool") return value > spec.min ? "On" : "Off";
  if (u === "ms/sync" || u === "dynamic" || u === "enum") return String(value);
  return `${value}${u}`;
}

/**
 * Strict validation (no silent clamping) — rejects out-of-range values.
 * Used when validating external/LLM/imported payloads where invalid values must be rejected.
 */
export function buildParameterValueSchema(spec: ParameterSpec) {
  return z
    .number()
    .finite()
    .min(spec.min, `${spec.label} must be >= ${spec.min}`)
    .max(spec.max, `${spec.label} must be <= ${spec.max}`)
    .refine(
      (v) => Math.abs(((v - spec.min) / spec.step) - Math.round((v - spec.min) / spec.step)) < 1e-6,
      `${spec.label} must align with step ${spec.step}`
    );
}

export function buildBlockParamsSchema(blockId: SignalBlockId, modelId: number) {
  const specs = getModelParameters(blockId, modelId);
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const spec of specs) {
    shape[spec.key] = buildParameterValueSchema(spec);
  }
  return z.object(shape).strict();
}

export const BlockStateSchema = z.object({
  id: z.enum(SIGNAL_CHAIN_BLOCKS),
  enabled: z.boolean(),
  modelId: z.number().int().min(1),
  params: z.record(z.string(), z.number().finite()),
}).superRefine((block, ctx) => {
  const meta = BLOCK_CATALOG[block.id];
  const model = meta.models.find((m) => m.id === block.modelId);
  if (!model) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["modelId"],
      message: `Unknown modelId ${block.modelId} for block ${block.id}`,
    });
    return;
  }
  const specs = getModelParameters(block.id, block.modelId);
  const specMap = new Map(specs.map((s) => [s.key, s]));
  for (const [k, v] of Object.entries(block.params)) {
    const spec = specMap.get(k);
    if (!spec) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["params", k],
        message: `Unknown parameter "${k}" for ${block.id} model ${model.name}`,
      });
      continue;
    }
    if (v < spec.min || v > spec.max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["params", k],
        message: `Value ${v} out of range [${spec.min}, ${spec.max}] for ${spec.label}`,
      });
    }
  }
});

export type BlockState = z.infer<typeof BlockStateSchema>;

export const DlyRvbRoutingSchema = z.enum(["serial", "parallel"]);
export type DlyRvbRouting = z.infer<typeof DlyRvbRoutingSchema>;

export const PresetSchema = z.object({
  schemaVersion: z.literal(1),
  slot: z.number().int().min(0).max(127),
  name: z
    .string()
    .min(1, "Preset name cannot be empty")
    .max(16, "Preset name max 16 ASCII characters")
    .regex(/^[\x20-\x7E]+$/, "Preset name must be printable ASCII"),
  signalOrder: z
    .array(z.enum(SIGNAL_CHAIN_BLOCKS))
    .length(10)
    .refine((arr) => new Set(arr).size === 10, "signalOrder must contain all 10 unique blocks"),
  blocks: z.object({
    NG: BlockStateSchema,
    BST: BlockStateSchema,
    FX: BlockStateSchema,
    SR: BlockStateSchema,
    AMP: BlockStateSchema,
    CAB: BlockStateSchema,
    EQ: BlockStateSchema,
    MOD: BlockStateSchema,
    DLY: BlockStateSchema,
    RVB: BlockStateSchema,
  }),
  patchLevel: z.number().int().min(0).max(100),
  dlyRvbRouting: DlyRvbRoutingSchema,
  irName: z.string().max(32).default(""),
});

export type Preset = z.infer<typeof PresetSchema>;

export const ParameterChangeRequestSchema = z.object({
  blockId: z.enum(SIGNAL_CHAIN_BLOCKS),
  paramKey: z.string().min(1),
  value: z.number().finite(),
});

export type ParameterChangeRequest = z.infer<typeof ParameterChangeRequestSchema>;

export function createDefaultBlockState(blockId: SignalBlockId, modelId?: number, enabled = true): BlockState {
  const meta = BLOCK_CATALOG[blockId];
  const resolvedModelId = modelId ?? meta.models[0].id;
  const specs = getModelParameters(blockId, resolvedModelId);
  const params: Record<string, number> = {};
  for (const s of specs) {
    params[s.key] = s.defaultValue;
  }
  return {
    id: blockId,
    enabled,
    modelId: resolvedModelId,
    params,
  };
}

/**
 * Validates and applies a parameter change against a BlockState, clamping/rounding
 * numeric values to the schema spec. Throws if the block, parameter key, or type is invalid.
 */
export function applyValidatedParam(
  block: BlockState,
  paramKey: string,
  rawValue: unknown
): { nextBlock: BlockState; normalizedValue: number; spec: ParameterSpec } {
  const specs = getModelParameters(block.id, block.modelId);
  const spec = specs.find((s) => s.key === paramKey);
  if (!spec) {
    throw new Error(`Unknown parameter "${paramKey}" for block ${block.id} (model ${block.modelId})`);
  }
  const normalizedValue = clampAndRoundParameterValue(spec, rawValue);
  const nextBlock: BlockState = {
    ...block,
    params: {
      ...block.params,
      [paramKey]: normalizedValue,
    },
  };
  BlockStateSchema.parse(nextBlock);
  return { nextBlock, normalizedValue, spec };
}
