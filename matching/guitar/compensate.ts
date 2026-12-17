import { clonePreset, getModelParameters, type Preset, type SignalBlockId } from "@core/index";
import { GUITAR_COMPENSATION_CONFIG } from "./config";
import {
  buildTraitTokens,
  deriveGuitarTraits,
  getCompensationRules,
  getNeutralTargetProfile,
  type CompensationAdjustment,
  type CompensationResult,
} from "./catalog";
import type { GuitarProfileInput } from "./traits";

const HINT_TO_LABEL_REGEX: Record<string, RegExp[]> = {
  gain: [/gain/i, /drive/i],
  bass: [/bass/i, /low/i],
  mid: [/mid/i],
  treble: [/treb/i, /tone/i],
  presence: [/pres/i, /bright/i],
  low_cut: [/low\s*cut/i, /hpf/i, /knob 2/i],
  high_cut: [/high\s*cut/i, /lpf/i, /knob 3/i],
  sens: [/sens/i, /thresh/i, /knob 1/i],
  level: [/level/i, /vol/i, /knob 1/i],
  low_mid_200_400: [/200/i, /400/i, /knob2/i, /knob 2/i],
};

function findSchemaParam(
  preset: Preset,
  blockId: SignalBlockId,
  hint: string
): { key: string; label: string; min: number; max: number; current: number } | null {
  const block = preset.blocks[blockId];
  if (!block || !block.enabled) return null;
  const defs = getModelParameters(blockId, block.modelId);
  const regexes = HINT_TO_LABEL_REGEX[hint] ?? [new RegExp(hint, "i")];
  for (const re of regexes) {
    const found = defs.find((d) => re.test(d.label) || re.test(d.key));
    if (found && typeof block.params[found.key] === "number") {
      return {
        key: found.key,
        label: found.label,
        min: found.min,
        max: found.max,
        current: block.params[found.key] as number,
      };
    }
  }
  return null;
}

/**
 * Compute conservative, capped frequency/gain compensation between `userProfile` and
 * `targetProfile` (falling back to neutral baseline "Generic humbucker electric" if unknown).
 * Never mutates the input preset; returns a compensated clone + detailed heuristic adjustments.
 */
export function applyGuitarCompensation(
  preset: Preset,
  userProfile: GuitarProfileInput,
  options?: {
    targetProfile?: GuitarProfileInput | null;
    targetGainLevel?: "clean" | "crunch" | "high" | "extreme" | null;
  }
): { preset: Preset; compensation: CompensationResult } {
  const targetProfile = options?.targetProfile ?? getNeutralTargetProfile();
  const baselineUsed = options?.targetProfile
    ? options.targetProfile.label
    : `${GUITAR_COMPENSATION_CONFIG.neutralBaseline.label} (neutral baseline — target guitar unknown)`;

  const userTraits = deriveGuitarTraits(userProfile);
  const targetTraits = deriveGuitarTraits(targetProfile);

  const userTokens = buildTraitTokens(userProfile, userTraits);
  const targetTokens = buildTraitTokens(targetProfile, targetTraits);
  if (options?.targetGainLevel === "high" || options?.targetGainLevel === "extreme") {
    targetTokens.add("gainLevel:high");
  }

  const rules = getCompensationRules();
  const next = clonePreset(preset);
  const totalDeltaByParam = new Map<string, number>();
  const adjustments: CompensationAdjustment[] = [];

  for (const rule of rules) {
    // Only fire if user has from_trait and target has to_trait (and they differ)
    if (!userTokens.has(rule.from_trait) || !targetTokens.has(rule.to_trait)) continue;
    if (rule.from_trait === rule.to_trait) continue;

    const blockId = rule.block as SignalBlockId;
    const param = findSchemaParam(next, blockId, rule.parameter_hint);
    if (!param) continue;

    const rawMag = GUITAR_COMPENSATION_CONFIG.magnitudeDeltas[rule.magnitude_class] ?? 4;
    const cappedMag = Math.min(rawMag, GUITAR_COMPENSATION_CONFIG.maxDeltaPerRule);
    const signedDelta = rule.direction === "down" ? -cappedMag : cappedMag;

    const paramKeyId = `${blockId}.${param.key}`;
    const prevAccum = totalDeltaByParam.get(paramKeyId) ?? 0;
    const maxTotal = GUITAR_COMPENSATION_CONFIG.maxTotalDeltaPerParam;
    let allowedDelta = signedDelta;
    if (Math.abs(prevAccum + allowedDelta) > maxTotal) {
      const remaining = Math.max(0, maxTotal - Math.abs(prevAccum));
      allowedDelta = signedDelta >= 0 ? remaining : -remaining;
    }
    if (allowedDelta === 0) continue;

    const oldVal = next.blocks[blockId].params[param.key] as number;
    const newVal = Math.max(param.min, Math.min(param.max, Math.round(oldVal + allowedDelta)));
    if (newVal === oldVal) continue;

    next.blocks[blockId].params[param.key] = newVal;
    totalDeltaByParam.set(paramKeyId, prevAccum + (newVal - oldVal));
    adjustments.push({
      ruleId: rule.id,
      block: blockId,
      paramKey: param.key,
      paramLabel: param.label,
      delta: newVal - oldVal,
      oldVal,
      newVal,
      reason: `[Heuristic] ${rule.rationale}`,
    });
  }

  return {
    preset: next,
    compensation: {
      applied: adjustments.length > 0,
      userTraits,
      targetTraits,
      baselineUsed,
      adjustments,
      disclaimer:
        "Heuristic frequency/gain compensation — an approximation for your guitar, never an exact hardware clone.",
    },
  };
}
