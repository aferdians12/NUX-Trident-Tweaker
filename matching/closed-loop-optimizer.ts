import {
  applyValidatedParam,
  clonePreset,
  getModelParameters,
  Preset,
  PresetSchema,
  SignalBlockId,
} from "@core/index";
import {
  AudioIOAdapter,
  DeviceAdapter,
  PresetBackupRecord,
} from "@device/index";
import {
  AudioLevelMetrics,
  computeSpectralDistance,
  measureAudioLevels,
  SpectralComparisonResult,
} from "@analysis/index";

export type OptimizerStrategy = "bayesian" | "coordinate";

export interface SafeParameterGroups {
  ampTone: boolean;
  eq: boolean;
  cab: boolean;
  reverb: boolean;
}

export interface OptimizableParam {
  id: string;
  blockId: SignalBlockId;
  paramKey: string;
  label: string;
  min: number;
  max: number;
  initialValue: number;
}

export interface IterationRecord {
  iteration: number;
  strategyUsed: "init" | "bayesian" | "coordinate";
  lsdDb: number;
  mfccDistance: number;
  combinedDistance: number;
  matchPercent: number;
  isNewBest: boolean;
  levels: AudioLevelMetrics;
  comparison: SpectralComparisonResult;
  changedParams: Array<{ label: string; from: number; to: number }>;
  presetSnapshot: Preset;
}

export type ClosedLoopStatus =
  | "completed"
  | "converged"
  | "stopped-by-user"
  | "aborted-clipping"
  | "aborted-error";

export interface ClosedLoopOptions {
  adapter: DeviceAdapter;
  audioIO: AudioIOAdapter;
  initialPreset: Preset;
  targetAudio: Float32Array;
  testSignal: Float32Array;
  strategy?: OptimizerStrategy;
  maxIterations?: number;
  convergenceTolerance?: number;
  patience?: number;
  maxPatchLevel?: number;
  maxAmpOutput?: number;
  groups?: SafeParameterGroups;
  seed?: number;
  inputDeviceId?: string;
  outputDeviceId?: string;
  liveMode?: boolean;
  signal?: AbortSignal;
  onIteration?: (record: IterationRecord) => void;
}

export interface ClosedLoopResult {
  status: ClosedLoopStatus;
  reason: string;
  originalPreset: Preset;
  backupRecord: PresetBackupRecord | null;
  bestPreset: Preset;
  bestDistance: number;
  bestMatchPercent: number;
  initialDistance: number;
  initialMatchPercent: number;
  iterations: IterationRecord[];
  safeDimensions: OptimizableParam[];
  disclaimer: string;
}

export const HARD_MAX_PATCH_LEVEL = 80;
export const HARD_MAX_AMP_OUTPUT = 75;

/**
 * Enforce hard output-level limits on a preset so closed-loop optimization can never
 * drive ears/monitors/interface into dangerous output levels.
 */
export function enforceHardOutputLimits(
  preset: Preset,
  maxPatchLevel = HARD_MAX_PATCH_LEVEL,
  maxAmpOutput = HARD_MAX_AMP_OUTPUT
): Preset {
  const safe = clonePreset(preset);
  safe.patchLevel = Math.min(safe.patchLevel, Math.min(maxPatchLevel, HARD_MAX_PATCH_LEVEL));

  const ampSpecs = getModelParameters("AMP", safe.blocks.AMP.modelId);
  for (const spec of ampSpecs) {
    if (/^(level|master|volume)$/i.test(spec.label.trim())) {
      const current = safe.blocks.AMP.params[spec.key];
      if (typeof current === "number" && current > maxAmpOutput) {
        const applied = applyValidatedParam(
          safe.blocks.AMP,
          spec.key,
          Math.min(current, maxAmpOutput)
        );
        safe.blocks.AMP = applied.nextBlock;
      }
    }
  }
  return PresetSchema.parse(safe);
}

/**
 * Build the bounded, schema-derived safe parameter subset for closed-loop optimization
 * (AMP gain/tone stack, 7-band EQ, CAB low/high cut, RVB mix).
 */
export function buildSafeOptimizationSpace(
  preset: Preset,
  groups: SafeParameterGroups = { ampTone: true, eq: true, cab: true, reverb: true }
): OptimizableParam[] {
  const dims: OptimizableParam[] = [];

  if (groups.ampTone) {
    const ampBlock = preset.blocks.AMP;
    const specs = getModelParameters("AMP", ampBlock.modelId);
    const toneRegex = /^(gain|drive|normal|bass|middle|mid|treble|tone|presence|bright|cut)$/i;
    for (const s of specs) {
      if (s.kind !== "toggle" && s.kind !== "select" && toneRegex.test(s.label.trim())) {
        dims.push({
          id: `AMP.${s.key}`,
          blockId: "AMP",
          paramKey: s.key,
          label: `AMP ${s.label}`,
          min: s.min,
          max: s.max,
          initialValue: ampBlock.params[s.key] ?? s.defaultValue,
        });
      }
    }
  }

  if (groups.eq) {
    const eqBlock = preset.blocks.EQ;
    const specs = getModelParameters("EQ", eqBlock.modelId);
    for (const s of specs.slice(0, 7)) {
      if (s.kind !== "toggle" && s.kind !== "select") {
        dims.push({
          id: `EQ.${s.key}`,
          blockId: "EQ",
          paramKey: s.key,
          label: `EQ ${s.label}`,
          min: s.min,
          max: s.max,
          initialValue: eqBlock.params[s.key] ?? s.defaultValue,
        });
      }
    }
  }

  if (groups.cab) {
    const cabBlock = preset.blocks.CAB;
    const specs = getModelParameters("CAB", cabBlock.modelId);
    for (const s of specs) {
      if (
        s.kind !== "toggle" &&
        s.kind !== "select" &&
        (/low\s*cut|high\s*cut|hpf|lpf/i.test(s.label) || s.key === "knob2" || s.key === "knob3")
      ) {
        if (!dims.some((d) => d.id === `CAB.${s.key}`)) {
          dims.push({
            id: `CAB.${s.key}`,
            blockId: "CAB",
            paramKey: s.key,
            label: `CAB ${s.label}`,
            min: s.min,
            max: s.max,
            initialValue: cabBlock.params[s.key] ?? s.defaultValue,
          });
        }
      }
    }
  }

  if (groups.reverb) {
    const rvbBlock = preset.blocks.RVB;
    const specs = getModelParameters("RVB", rvbBlock.modelId);
    const mixSpec = specs.find((s) => /mix|level/i.test(s.label)) ?? specs[0];
    if (mixSpec && mixSpec.kind !== "toggle" && mixSpec.kind !== "select") {
      dims.push({
        id: `RVB.${mixSpec.key}`,
        blockId: "RVB",
        paramKey: mixSpec.key,
        label: `RVB ${mixSpec.label}`,
        min: mixSpec.min,
        max: mixSpec.max,
        initialValue: rvbBlock.params[mixSpec.key] ?? mixSpec.defaultValue,
      });
    }
  }

  return dims;
}

// Deterministic mulberry32 PRNG for repeatable Bayesian candidate sampling
function createPrng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normToVec(dims: OptimizableParam[], preset: Preset): number[] {
  return dims.map((d) => {
    const val = preset.blocks[d.blockId].params[d.paramKey] ?? d.initialValue;
    const span = Math.max(1e-6, d.max - d.min);
    return Math.max(0, Math.min(1, (val - d.min) / span));
  });
}

function applyVecToPreset(
  basePreset: Preset,
  dims: OptimizableParam[],
  vec: number[],
  maxPatchLevel: number,
  maxAmpOutput: number
): Preset {
  const next = clonePreset(basePreset);
  for (let i = 0; i < dims.length; i++) {
    const d = dims[i];
    const clamped01 = Math.max(0, Math.min(1, vec[i]));
    const rawVal = Math.round(d.min + clamped01 * (d.max - d.min));
    if (d.blockId === "EQ" && !next.blocks.EQ.enabled) {
      next.blocks.EQ.enabled = true;
    }
    const applied = applyValidatedParam(next.blocks[d.blockId], d.paramKey, rawVal);
    next.blocks[d.blockId] = applied.nextBlock;
  }
  return enforceHardOutputLimits(next, maxPatchLevel, maxAmpOutput);
}

function diffChangedParams(
  prev: Preset,
  next: Preset,
  dims: OptimizableParam[]
): Array<{ label: string; from: number; to: number }> {
  const changes: Array<{ label: string; from: number; to: number }> = [];
  for (const d of dims) {
    const a = prev.blocks[d.blockId].params[d.paramKey] ?? d.initialValue;
    const b = next.blocks[d.blockId].params[d.paramKey] ?? d.initialValue;
    if (a !== b) {
      changes.push({ label: d.label, from: a, to: b });
    }
  }
  return changes;
}

// --- Lightweight RBF Gaussian Process Surrogate + Expected Improvement ---
function rbfKernel(a: number[], b: number[], lengthScale = 0.45): number {
  let sqDist = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sqDist += d * d;
  }
  return Math.exp(-sqDist / (2 * lengthScale * lengthScale));
}

function solveLinearSystem(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    if (pivot !== col) {
      const tmp = M[col];
      M[col] = M[pivot];
      M[pivot] = tmp;
    }
    const div = M[col][col];
    for (let c = col; c <= n; c++) M[col][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let c = col; c <= n; c++) M[r][c] -= factor * M[col][c];
    }
  }
  return M.map((row) => row[n]);
}

function normalPdf(z: number): number {
  return Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
}

function normalCdf(z: number): number {
  // Abramowitz & Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

function proposeBayesianCandidate(
  observedX: number[][],
  observedY: number[],
  bestX: number[],
  bestY: number,
  dimCount: number,
  rand: () => number
): number[] | null {
  const n = observedX.length;
  if (n < 2) return null;

  const noise = 1e-3;
  const K: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => rbfKernel(observedX[i], observedX[j]) + (i === j ? noise : 0))
  );
  const meanY = observedY.reduce((a, b) => a + b, 0) / n;
  const centeredY = observedY.map((y) => y - meanY);
  const alpha = solveLinearSystem(K, centeredY);
  if (!alpha) return null;

  // Generate bounded candidates: local perturbations around bestX + single-coord steps + global samples
  const candidates: number[][] = [];
  for (let i = 0; i < 45; i++) {
    const scale = i < 25 ? 0.18 : 0.35;
    const c = bestX.map((v) => Math.max(0, Math.min(1, v + (rand() * 2 - 1) * scale)));
    candidates.push(c);
  }
  for (let d = 0; d < dimCount; d++) {
    for (const delta of [-0.22, -0.1, 0.1, 0.22]) {
      const c = [...bestX];
      c[d] = Math.max(0, Math.min(1, c[d] + delta));
      candidates.push(c);
    }
  }
  for (let i = 0; i < 15; i++) {
    candidates.push(Array.from({ length: dimCount }, () => rand()));
  }

  let bestCand = candidates[0];
  let bestEi = -Infinity;

  for (const cand of candidates) {
    const kVec = observedX.map((x) => rbfKernel(cand, x));
    let predMean = meanY;
    for (let i = 0; i < n; i++) predMean += kVec[i] * alpha[i];

    const vVec = solveLinearSystem(K, kVec);
    let variance = 1.0;
    if (vVec) {
      let quad = 0;
      for (let i = 0; i < n; i++) quad += kVec[i] * vVec[i];
      variance = Math.max(1e-6, 1.0 - quad);
    }
    const sigma = Math.sqrt(variance);
    // Minimize y -> improvement = bestY - predMean
    const improvement = bestY - predMean - 0.01;
    const z = improvement / sigma;
    const ei = improvement * normalCdf(z) + sigma * normalPdf(z);

    if (ei > bestEi) {
      bestEi = ei;
      bestCand = cand;
    }
  }

  return bestCand;
}

/**
 * Run a safe, bounded closed-loop tone optimization against a DeviceAdapter and AudioIOAdapter.
 */
export async function runClosedLoopToneMatch(
  options: ClosedLoopOptions
): Promise<ClosedLoopResult> {
  const {
    adapter,
    audioIO,
    targetAudio,
    testSignal,
    strategy = "bayesian",
    maxIterations = 14,
    convergenceTolerance = 0.04,
    patience = 5,
    maxPatchLevel = HARD_MAX_PATCH_LEVEL,
    maxAmpOutput = HARD_MAX_AMP_OUTPUT,
    groups = { ampTone: true, eq: true, cab: true, reverb: true },
    seed = 42,
    inputDeviceId,
    outputDeviceId,
    liveMode = false,
    signal,
    onIteration,
  } = options;

  const disclaimer =
    "Closed-loop tone matching iteratively minimizes LUFS-normalized spectral & MFCC distance using safe Trident parameters. Results are an approximation — never an exact studio clone.";

  const originalPreset = clonePreset(options.initialPreset);
  const safeStartPreset = enforceHardOutputLimits(originalPreset, maxPatchLevel, maxAmpOutput);
  const safeDimensions = buildSafeOptimizationSpace(safeStartPreset, groups);

  // Safety Gate 1: Never attempt writes on a read-only adapter (e.g., Phase A hardware)
  if (adapter.readOnly) {
    return {
      status: "aborted-error",
      reason:
        "Device adapter is in Phase A Read-Only mode. Closed-loop optimization requires write access (switch to Mock Mode or confirm Phase B hardware writes).",
      originalPreset,
      backupRecord: null,
      bestPreset: originalPreset,
      bestDistance: Number.POSITIVE_INFINITY,
      bestMatchPercent: 0,
      initialDistance: Number.POSITIVE_INFINITY,
      initialMatchPercent: 0,
      iterations: [],
      safeDimensions,
      disclaimer,
    };
  }

  if (safeDimensions.length === 0) {
    return {
      status: "aborted-error",
      reason: "No optimizable parameters selected. Enable at least one safe parameter group.",
      originalPreset,
      backupRecord: null,
      bestPreset: originalPreset,
      bestDistance: Number.POSITIVE_INFINITY,
      bestMatchPercent: 0,
      initialDistance: Number.POSITIVE_INFINITY,
      initialMatchPercent: 0,
      iterations: [],
      safeDimensions,
      disclaimer,
    };
  }

  // Safety Gate 2: Mandatory pre-loop auto-backup before any parameter change
  let backupRecord: PresetBackupRecord | null = null;
  try {
    backupRecord = await adapter.writePreset(originalPreset.slot, clonePreset(originalPreset));
  } catch (err) {
    return {
      status: "aborted-error",
      reason: `Pre-loop auto-backup failed: ${err instanceof Error ? err.message : String(err)}`,
      originalPreset,
      backupRecord: null,
      bestPreset: originalPreset,
      bestDistance: Number.POSITIVE_INFINITY,
      bestMatchPercent: 0,
      initialDistance: Number.POSITIVE_INFINITY,
      initialMatchPercent: 0,
      iterations: [],
      safeDimensions,
      disclaimer,
    };
  }

  const rand = createPrng(seed);
  const iterations: IterationRecord[] = [];
  const observedX: number[][] = [];
  const observedY: number[] = [];

  let bestPreset = clonePreset(safeStartPreset);
  let bestX = normToVec(safeDimensions, safeStartPreset);
  let bestDistance = Number.POSITIVE_INFINITY;
  let bestMatchPercent = 0;
  let initialDistance = Number.POSITIVE_INFINITY;
  let initialMatchPercent = 0;
  let lastPreset = clonePreset(safeStartPreset);
  let noImproveCount = 0;
  let coordIndex = 0;
  let coordStep = 0.24;
  let coordDir = 1;

  const evaluateCandidate = async (
    iterIndex: number,
    candidatePreset: Preset,
    strategyUsed: "init" | "bayesian" | "coordinate"
  ): Promise<
    | { ok: true; record: IterationRecord }
    | { ok: false; status: ClosedLoopStatus; reason: string }
  > => {
    if (signal?.aborted) {
      return { ok: false, status: "stopped-by-user", reason: "Stopped by user." };
    }

    try {
      const validated = enforceHardOutputLimits(candidatePreset, maxPatchLevel, maxAmpOutput);
      await adapter.writePreset(validated.slot, validated);
      const captured = await audioIO.captureWithSignal(testSignal, validated, {
        inputDeviceId,
        outputDeviceId,
        liveMode,
      });

      const levels = measureAudioLevels(captured, audioIO.sampleRate);
      if (levels.isClipping) {
        return {
          ok: false,
          status: "aborted-clipping",
          reason: `Aborted on iteration ${iterIndex}: audio clipping detected (${levels.peakDbfs} dBFS).`,
        };
      }

      const comparison = computeSpectralDistance(targetAudio, captured, audioIO.sampleRate);
      const isNewBest = comparison.combinedDistance < bestDistance;
      const changedParams =
        iterIndex === 0 ? [] : diffChangedParams(lastPreset, validated, safeDimensions);

      const record: IterationRecord = {
        iteration: iterIndex,
        strategyUsed,
        lsdDb: comparison.lsdDb,
        mfccDistance: comparison.mfccDistance,
        combinedDistance: comparison.combinedDistance,
        matchPercent: comparison.matchPercent,
        isNewBest,
        levels,
        comparison,
        changedParams,
        presetSnapshot: clonePreset(validated),
      };

      const xVec = normToVec(safeDimensions, validated);
      observedX.push(xVec);
      observedY.push(comparison.combinedDistance);

      if (iterIndex === 0) {
        initialDistance = comparison.combinedDistance;
        initialMatchPercent = comparison.matchPercent;
      }

      if (isNewBest) {
        const gain = bestDistance - comparison.combinedDistance;
        bestDistance = comparison.combinedDistance;
        bestMatchPercent = comparison.matchPercent;
        bestPreset = clonePreset(validated);
        bestX = xVec;
        noImproveCount = gain >= convergenceTolerance ? 0 : noImproveCount + 1;
      } else {
        noImproveCount++;
      }

      lastPreset = clonePreset(validated);
      iterations.push(record);
      onIteration?.(record);

      return { ok: true, record };
    } catch (err) {
      return {
        ok: false,
        status: "aborted-error",
        reason: `Closed-loop error on iteration ${iterIndex}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      };
    }
  };

  // Iteration 0: Baseline measurement
  const initRes = await evaluateCandidate(0, safeStartPreset, "init");
  if (!initRes.ok) {
    // Restore original preset on failure
    try {
      await adapter.writePreset(originalPreset.slot, originalPreset);
    } catch {
      // Ignore secondary restore failure
    }
    return {
      status: initRes.status,
      reason: initRes.reason,
      originalPreset,
      backupRecord,
      bestPreset,
      bestDistance,
      bestMatchPercent,
      initialDistance,
      initialMatchPercent,
      iterations,
      safeDimensions,
      disclaimer,
    };
  }

  let finalStatus: ClosedLoopStatus = "completed";
  let finalReason = `Completed ${maxIterations} optimization iterations.`;

  for (let iter = 1; iter <= maxIterations; iter++) {
    if (signal?.aborted) {
      finalStatus = "stopped-by-user";
      finalReason = `Stopped by user after ${iter - 1} iterations.`;
      break;
    }

    if (bestDistance <= 0.25) {
      finalStatus = "converged";
      finalReason = `Converged to target (distance ${bestDistance.toFixed(2)} dB, ${bestMatchPercent}% match) at iteration ${iter - 1}.`;
      break;
    }

    if (noImproveCount >= patience && iter > Math.min(6, safeDimensions.length)) {
      finalStatus = "converged";
      finalReason = `Early stop: converged after ${patience} iterations without >= ${convergenceTolerance} improvement.`;
      break;
    }

    let nextVec: number[] | null = null;
    let stepStrategy: "bayesian" | "coordinate" = strategy;

    if (strategy === "bayesian" && iter >= 3) {
      // Alternate Bayesian EI proposals with coordinate polish when stuck
      if (noImproveCount >= 2) {
        stepStrategy = "coordinate";
      } else {
        nextVec = proposeBayesianCandidate(
          observedX,
          observedY,
          bestX,
          bestDistance,
          safeDimensions.length,
          rand
        );
        if (!nextVec) stepStrategy = "coordinate";
      }
    } else if (strategy === "bayesian" && iter < 3) {
      // Initial bounded exploration around baseline for surrogate diversity
      nextVec = bestX.map((v) => Math.max(0, Math.min(1, v + (rand() * 2 - 1) * 0.28)));
      stepStrategy = "bayesian";
    }

    if (stepStrategy === "coordinate" || !nextVec) {
      const c = [...bestX];
      c[coordIndex] = Math.max(0, Math.min(1, c[coordIndex] + coordDir * coordStep));
      nextVec = c;
      if (coordDir === 1) {
        coordDir = -1;
      } else {
        coordDir = 1;
        coordIndex = (coordIndex + 1) % safeDimensions.length;
        if (coordIndex === 0) coordStep = Math.max(0.06, coordStep * 0.65);
      }
      stepStrategy = "coordinate";
    }

    const candidatePreset = applyVecToPreset(
      bestPreset,
      safeDimensions,
      nextVec,
      maxPatchLevel,
      maxAmpOutput
    );
    const stepRes = await evaluateCandidate(iter, candidatePreset, stepStrategy);
    if (!stepRes.ok) {
      finalStatus = stepRes.status;
      finalReason = stepRes.reason;
      break;
    }
  }

  // Always leave the device on the best safe preset (or original on abort-clipping)
  try {
    const presetToRestore =
      finalStatus === "aborted-clipping" ? originalPreset : bestPreset;
    await adapter.writePreset(presetToRestore.slot, presetToRestore);
  } catch {
    // Best-effort restore
  }

  return {
    status: finalStatus,
    reason: finalReason,
    originalPreset,
    backupRecord,
    bestPreset,
    bestDistance,
    bestMatchPercent,
    initialDistance,
    initialMatchPercent,
    iterations,
    safeDimensions,
    disclaimer,
  };
}
