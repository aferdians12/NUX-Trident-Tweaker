import {
  BLOCK_CATALOG,
  clampAndRoundParameterValue,
  createBlankPreset,
  createDefaultBlockState,
  displayToRaw,
  formatParameterDisplayValue,
  getModelParameters,
  rawToDisplay,
  type BlockState,
  type DlyRvbRouting,
  type Preset,
  PresetSchema,
  SIGNAL_CHAIN_BLOCKS,
  type SignalBlockId,
} from "../../core/index";

/**
 * Authoritative NUX Trident (NME-5) Hardware Adapter.
 * Guarantees every generated or transformed preset strictly conforms to:
 * - Single-slot block limits (exactly 10 unique blocks in SIGNAL_CHAIN_BLOCKS)
 * - Valid native model IDs per block
 * - Valid parameter keys and clamped/stepped ranges (0..100 or exact hardware enums)
 * - Valid Serial / Parallel routing for DLY/RVB
 */

export const TRIDENT_BLOCK_IDS = SIGNAL_CHAIN_BLOCKS;
export const TRIDENT_MAX_PRESET_NAME_LEN = 16;

export interface BlockDelta {
  enabled?: boolean;
  modelId?: number;
  /** Relative adjustments (added to current value) or absolute overrides depending on mode */
  params?: Record<string, number>;
  /** Absolute parameter overrides (applied before relative deltas) */
  setParams?: Record<string, number>;
}

export interface ToneDelta {
  genre?: string;
  patchLevel?: number;
  patchLevelDelta?: number;
  dlyRvbRouting?: DlyRvbRouting;
  signalOrder?: SignalBlockId[];
  blocks?: Partial<Record<SignalBlockId, BlockDelta>>;
  irName?: string;
  meta?: {
    guitar?: string;
    pickup?: string;
    songs?: string[];
  };
}

/** Ensures signalOrder is always a valid 10-block permutation with zero duplicates. */
export function enforceSignalOrder(order?: readonly string[]): SignalBlockId[] {
  const validSet = new Set<SignalBlockId>(SIGNAL_CHAIN_BLOCKS);
  const out: SignalBlockId[] = [];
  const seen = new Set<SignalBlockId>();

  if (order) {
    for (const raw of order) {
      const id = raw as SignalBlockId;
      if (validSet.has(id) && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
  }
  for (const id of SIGNAL_CHAIN_BLOCKS) {
    if (!seen.has(id)) {
      out.push(id);
    }
  }
  return out;
}

/** Resolves a modelId to a guaranteed valid native model ID for that block. */
export function resolveNativeModelId(blockId: SignalBlockId, candidateId?: number | null): number {
  const models = BLOCK_CATALOG[blockId].models;
  if (typeof candidateId === "number" && Number.isFinite(candidateId)) {
    const rounded = Math.round(candidateId);
    if (blockId === "CAB" && rounded >= 29) {
      return 29;
    }
    const exact = models.find((m) => m.id === rounded);
    if (exact) return exact.id;
    // Nearest valid model ID fallback
    let nearest = models[0];
    let bestDiff = Math.abs(models[0].id - rounded);
    for (const m of models) {
      const diff = Math.abs(m.id - rounded);
      if (diff < bestDiff) {
        bestDiff = diff;
        nearest = m;
      }
    }
    return nearest.id;
  }
  return models[0].id;
}

/** Resolves a model ID by fuzzy name matching against the authoritative catalog. */
export function findModelIdByName(blockId: SignalBlockId, name: string): number | null {
  const q = name.trim().toLowerCase();
  if (!q) return null;
  const models = BLOCK_CATALOG[blockId].models;
  const exact = models.find((m) => m.name.toLowerCase() === q);
  if (exact) return exact.id;
  const partial = models.find(
    (m) => m.name.toLowerCase().includes(q) || q.includes(m.name.toLowerCase()),
  );
  return partial ? partial.id : null;
}

/** Clamps a single parameter value strictly to the block/model's hardware range and step. */
export function clampBlockParam(
  blockId: SignalBlockId,
  modelId: number,
  paramKey: string,
  rawValue: number,
): number | null {
  const specs = getModelParameters(blockId, modelId);
  const spec = specs.find((s) => s.key === paramKey);
  if (!spec) return null;
  if (!Number.isFinite(rawValue)) return spec.defaultValue;
  return clampAndRoundParameterValue(spec, rawValue);
}

/** Sanitizes a single BlockState so modelId, param keys, and ranges are 100% hardware-safe. */
export function sanitizeBlockState(blockId: SignalBlockId, input: Partial<BlockState>): BlockState {
  const modelId = resolveNativeModelId(blockId, input.modelId);
  const enabled = typeof input.enabled === "boolean" ? input.enabled : false;
  const base = createDefaultBlockState(blockId, modelId, enabled);
  const specs = getModelParameters(blockId, modelId);
  const incoming = input.params ?? {};

  for (const spec of specs) {
    const raw = incoming[spec.key];
    if (typeof raw === "number" && Number.isFinite(raw)) {
      base.params[spec.key] = clampAndRoundParameterValue(spec, raw);
    }
  }
  return base;
}

/** Applies a ToneDelta onto a preset with optional intensity scaling (for relative deltas only). */
export function applyToneDelta(
  basePreset: Preset,
  delta: ToneDelta,
  intensity = 1.0,
): Preset {
  const safeIntensity = Number.isFinite(intensity) ? Math.max(0.25, Math.min(2.0, intensity)) : 1.0;
  const nextBlocks = {} as Preset["blocks"];

  for (const blockId of SIGNAL_CHAIN_BLOCKS) {
    const current = basePreset.blocks[blockId];
    const bd = delta.blocks?.[blockId];
    if (!bd) {
      nextBlocks[blockId] = sanitizeBlockState(blockId, current);
      continue;
    }

    const nextModelId =
      bd.modelId !== undefined ? resolveNativeModelId(blockId, bd.modelId) : current.modelId;
    const modelChanged = nextModelId !== current.modelId;
    const nextEnabled = bd.enabled !== undefined ? bd.enabled : current.enabled;
    const working = createDefaultBlockState(blockId, nextModelId, nextEnabled);

    // Keep existing valid params if model did not change
    if (!modelChanged) {
      const specs = getModelParameters(blockId, nextModelId);
      for (const spec of specs) {
        if (typeof current.params[spec.key] === "number" && Number.isFinite(current.params[spec.key])) {
          working.params[spec.key] = clampAndRoundParameterValue(spec, current.params[spec.key]);
        }
      }
    }

    const specs = getModelParameters(blockId, nextModelId);
    const specMap = new Map(specs.map((s) => [s.key, s]));

    // 1. Absolute overrides
    if (bd.setParams) {
      for (const [k, v] of Object.entries(bd.setParams)) {
        const spec = specMap.get(k);
        if (!spec || !Number.isFinite(v)) continue;
        working.params[k] = clampAndRoundParameterValue(spec, v);
      }
    }

    // 2. Relative deltas (scaled by intensity)
    if (bd.params) {
      for (const [k, dv] of Object.entries(bd.params)) {
        const spec = specMap.get(k);
        if (!spec || !Number.isFinite(dv)) continue;
        if (spec.kind === "select" || spec.kind === "toggle") {
          // For discrete enums/toggles, treat values inside range as direct selection
          working.params[k] = clampAndRoundParameterValue(spec, dv);
        } else {
          const cur = working.params[k] ?? spec.defaultValue;
          const next = cur + dv * safeIntensity;
          working.params[k] = clampAndRoundParameterValue(spec, next);
        }
      }
    }

    nextBlocks[blockId] = working;
  }

  const rawPatchLevel =
    typeof delta.patchLevel === "number"
      ? delta.patchLevel
      : basePreset.patchLevel + (delta.patchLevelDelta ?? 0) * safeIntensity;

  const dlyRvbRouting: DlyRvbRouting =
    delta.dlyRvbRouting === "parallel" || delta.dlyRvbRouting === "serial"
      ? delta.dlyRvbRouting
      : basePreset.dlyRvbRouting;

  return sanitizePreset({
    ...basePreset,
    signalOrder: enforceSignalOrder(delta.signalOrder ?? basePreset.signalOrder),
    blocks: nextBlocks,
    patchLevel: rawPatchLevel,
    dlyRvbRouting,
    irName: typeof delta.irName === "string" ? delta.irName : basePreset.irName,
  });
}

/**
 * Normalizes and validates any preset object against the exact NUX Trident schema.
 * Never throws for out-of-range knobs or unknown model IDs — always returns a
 * 100% hardware-safe Preset passing PresetSchema.parse.
 */
export function sanitizePreset(input: Partial<Preset>, fallbackSlot = 0): Preset {
  const blank = createBlankPreset(fallbackSlot);
  const slot =
    typeof input.slot === "number" && Number.isFinite(input.slot)
      ? Math.max(0, Math.min(95, Math.round(input.slot)))
      : blank.slot;
  const cleanName = (typeof input.name === "string" ? input.name : blank.name)
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, TRIDENT_MAX_PRESET_NAME_LEN) || "Smart Tone";

  const blocks = {} as Preset["blocks"];
  for (const blockId of SIGNAL_CHAIN_BLOCKS) {
    blocks[blockId] = sanitizeBlockState(blockId, input.blocks?.[blockId] ?? blank.blocks[blockId]);
  }

  const patchLevel =
    typeof input.patchLevel === "number" && Number.isFinite(input.patchLevel)
      ? Math.max(0, Math.min(100, Math.round(input.patchLevel)))
      : 50;

  const dlyRvbRouting: DlyRvbRouting =
    input.dlyRvbRouting === "parallel" ? "parallel" : "serial";

  const irName =
    typeof input.irName === "string"
      ? input.irName.replace(/[^\x20-\x7E]/g, "").trim().slice(0, 32)
      : "";

  return PresetSchema.parse({
    schemaVersion: 1,
    slot,
    name: cleanName,
    signalOrder: enforceSignalOrder(input.signalOrder),
    blocks,
    patchLevel,
    dlyRvbRouting,
    irName,
  });
}

/** Returns a concise human-readable hardware capability summary for a preset. */
export function describeSignalChain(preset: Preset): string[] {
  return preset.signalOrder
    .filter((id) => preset.blocks[id]?.enabled)
    .map((id) => {
      const blk = preset.blocks[id];
      const model = BLOCK_CATALOG[id].models.find((m) => m.id === blk.modelId);
      const label = id === "NG" ? "NR" : id === "SR" ? "S/R" : id;
      return `${label}: ${model?.name ?? `#${blk.modelId}`}`;
    });
}

// ===== Unified Capability, Validation & Bidirectional Conversion Helpers =====

export const CUSTOM_IR_CAB_MODEL_ID = 29;
export const PATCH_LEVEL_CC_ROW = 99;
export const DLY_RVB_ROUTING_CC_ROW = 98;
export const CAB_TYPE_CC_ROW = 48;

export function hasSingleDriveSlot(): boolean {
  return true; // NUX Trident exposes exactly one BST slot
}

export function isSupportedAmp(modelId: number): boolean {
  return BLOCK_CATALOG.AMP.models.some((m) => m.id === Math.round(modelId));
}

export function isSupportedRouting(routing: string): routing is DlyRvbRouting {
  return routing === "serial" || routing === "parallel";
}

export function isCustomIrModel(blockId: SignalBlockId, modelId: number): boolean {
  return blockId === "CAB" && Math.round(modelId) >= CUSTOM_IR_CAB_MODEL_ID;
}

/** Clamps a full parameter map for a block/model strictly to valid hardware bounds. */
export function clampBlockParams(
  blockId: SignalBlockId,
  modelId: number,
  params: Record<string, number>,
): Record<string, number> {
  const safeModelId = resolveNativeModelId(blockId, modelId);
  const specs = getModelParameters(blockId, safeModelId);
  const out: Record<string, number> = {};
  for (const spec of specs) {
    const raw = params[spec.key];
    out[spec.key] =
      typeof raw === "number" && Number.isFinite(raw)
        ? clampAndRoundParameterValue(spec, raw)
        : spec.defaultValue;
  }
  return out;
}

/** Bidirectional raw wire integer <-> display conversion helpers. */
export function rawToDisplayValue(
  blockId: SignalBlockId,
  modelId: number,
  paramKey: string,
  rawByte: number,
): { value: number; formatted: string } | null {
  const safeModelId = resolveNativeModelId(blockId, modelId);
  const spec = getModelParameters(blockId, safeModelId).find((s) => s.key === paramKey);
  if (!spec) return null;
  const value = rawToDisplay(spec, rawByte);
  return { value, formatted: formatParameterDisplayValue(spec, value) };
}

export function displayToRawValue(
  blockId: SignalBlockId,
  modelId: number,
  paramKey: string,
  displayVal: number,
): number | null {
  const safeModelId = resolveNativeModelId(blockId, modelId);
  const spec = getModelParameters(blockId, safeModelId).find((s) => s.key === paramKey);
  if (!spec) return null;
  return displayToRaw(spec, displayVal);
}

export interface PresetValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  sanitized: Preset;
}

/**
 * Validates any preset against the authoritative NUX Trident hardware schema
 * and always returns a hardware-safe sanitized copy.
 */
export function validatePreset(preset: Partial<Preset>, fallbackSlot = 0): PresetValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (Array.isArray(preset.signalOrder)) {
    const seen = new Set<string>();
    if (preset.signalOrder.length !== SIGNAL_CHAIN_BLOCKS.length) {
      errors.push(`Expected ${SIGNAL_CHAIN_BLOCKS.length} unique signal blocks, got ${preset.signalOrder.length}.`);
    }
    for (const blk of preset.signalOrder) {
      if (!(SIGNAL_CHAIN_BLOCKS as readonly string[]).includes(blk)) {
        errors.push(`Unsupported block "${blk}".`);
      }
      if (seen.has(blk)) {
        errors.push(`Duplicate block "${blk}" violates single-slot hardware limit.`);
      }
      seen.add(blk);
    }
  }

  if (preset.dlyRvbRouting !== undefined && !isSupportedRouting(preset.dlyRvbRouting)) {
    errors.push(`Unsupported dlyRvbRouting "${String(preset.dlyRvbRouting)}".`);
  }

  if (
    preset.patchLevel !== undefined &&
    (typeof preset.patchLevel !== "number" ||
      !Number.isFinite(preset.patchLevel) ||
      preset.patchLevel < 0 ||
      preset.patchLevel > 100)
  ) {
    errors.push(`patchLevel must be 0..100 (got ${String(preset.patchLevel)}).`);
  }

  if (preset.blocks) {
    for (const blockId of SIGNAL_CHAIN_BLOCKS) {
      const blk = preset.blocks[blockId];
      if (!blk) continue;
      if (typeof blk.modelId === "number") {
        const models = BLOCK_CATALOG[blockId].models;
        const isIr = isCustomIrModel(blockId, blk.modelId);
        if (!isIr && !models.some((m) => m.id === blk.modelId)) {
          errors.push(`Unsupported modelId ${blk.modelId} for block ${blockId}.`);
        }
        if (isIr && blk.modelId > CUSTOM_IR_CAB_MODEL_ID) {
          warnings.push(`CAB modelId ${blk.modelId} normalized to USER IR slot ${CUSTOM_IR_CAB_MODEL_ID}.`);
        }
      }
    }
  }

  const sanitized = sanitizePreset(preset, fallbackSlot);
  return { valid: errors.length === 0, errors, warnings, sanitized };
}
