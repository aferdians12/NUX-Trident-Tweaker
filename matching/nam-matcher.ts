import {
  analyzeAudioBuffer,
  AudioAnalysisReport,
  computeSpectralDistance,
  NamRenderResult,
  renderNamOffline,
} from "@analysis/index";
import { clonePreset, Preset, PresetSchema } from "@core/index";
import {
  AudioIOAdapter,
  DeviceAdapter,
  simulateTridentPresetAudio,
} from "@device/index";
import { NamCatalogModel } from "@research/nam/catalog";
import {
  ClosedLoopResult,
  runClosedLoopToneMatch,
} from "./closed-loop-optimizer";
import { generatePresetFromAnalysis, MatchReason } from "./preset-generator";

export interface NamMatchResult {
  model: NamCatalogModel;
  render: NamRenderResult;
  analysis: AudioAnalysisReport;
  preset: Preset;
  tridentAudio: Float32Array;
  closedLoop: ClosedLoopResult | null;
  lsdDb: number;
  mfccDistance: number;
  matchPercent: number;
  initialDistance: number;
  bestDistance: number;
  reasons: MatchReason[];
  cabExplanation: string;
  disclaimer: string;
}

export interface NamMatchOptions {
  model: NamCatalogModel;
  adapter: DeviceAdapter;
  audioIO: AudioIOAdapter;
  targetSlot?: number;
  maxIterations?: number;
  signal?: AbortSignal;
  onProgress?: (stage: string, percent: number) => void;
}

/**
 * Full NAM-to-Trident pipeline:
 * 1. Offline-render the user's .nam file through the bundled royalty-free DI test suite
 *    and LUFS-normalize to -18 LUFS.
 * 2. Analyze the rendered reference audio and seed a Trident preset (choosing CAB/IR
 *    according to whether the NAM capture is a full amp+cab rig or amp-only).
 * 3. Run the closed-loop optimizer using the EXACT SAME DI test signal for fair comparison.
 * Never converts NAM neural weights directly; NAM is the audio target, Trident preset is the result.
 */
export async function matchNamModelToTrident(
  options: NamMatchOptions
): Promise<NamMatchResult> {
  const {
    model,
    adapter,
    audioIO,
    targetSlot = 0,
    maxIterations = 10,
    signal,
    onProgress,
  } = options;

  if (!model.localNamJson) {
    throw new Error(
      `Model "${model.name}" is metadata-only. Download the .nam file from its official source page and drag & drop it locally to render and match.`
    );
  }

  const disclaimer =
    "Closest achievable approximation: TridentAI uses the rendered NAM audio purely as a target reference and approximates it with native NUX Trident amp/cab/EQ models. NAM neural weights are never converted directly.";

  // 1. Offline NAM render + LUFS normalization
  onProgress?.("Rendering .nam model offline with DI test suite...", 15);
  const render = renderNamOffline(model.localNamJson, {
    fileName: `${model.name}.nam`,
    sampleRate: audioIO.sampleRate,
    targetLufs: -18,
  });

  // 2. Reference audio analysis + initial Trident preset seed
  onProgress?.("Analyzing rendered NAM reference tone...", 35);
  const analysis = await analyzeAudioBuffer(render.normalizedOutput, render.sampleRate, {
    fileName: `${model.name}.nam`,
  });
  const seedMatch = generatePresetFromAnalysis(analysis, targetSlot);
  const seedPreset = clonePreset(seedMatch.preset);
  seedPreset.name = `NAM:${model.name.replace(/[^\x20-\x7E]/g, "")}`.slice(0, 16).trim() || "NAM:Matched";
  seedPreset.blocks.EQ.enabled = true;

  // Explain CAB/IR handling based on NAM capture type (most NAM captures are full amp+cab rigs)
  let cabExplanation: string;
  if (model.gearType === "amp" || model.gearType === "preamp") {
    cabExplanation =
      "NAM metadata indicates an amp-only/preamp capture (no baked-in cabinet). Trident CAB block is kept active to provide realistic speaker roll-off; swap the Trident CAB/IR to taste for your live cab or FRFR.";
  } else {
    cabExplanation =
      "Most NAM captures are full amp+cab rigs with speaker resonance baked into the capture. Trident CAB block is enabled and its Low Cut / High Cut + 7-band EQ are tuned to approximate the NAM capture's speaker curve.";
  }

  const reasons: MatchReason[] = [
    {
      block: "CAB",
      parameter: "NAM Capture Rig Type",
      value: model.gearType === "amp" ? "Amp-Only → Trident CAB Active" : "Full Amp+Cab → Trident CAB + EQ Matched",
      reason: cabExplanation,
      confidence: model.gearType === "unknown" ? "medium" : "high",
    },
    ...seedMatch.reasons,
  ];

  // 3. Closed-loop optimization using the EXACT SAME DI test signal for fair comparison
  let closedLoop: ClosedLoopResult | null = null;
  let finalPreset: Preset = PresetSchema.parse(seedPreset);

  if (!adapter.readOnly) {
    onProgress?.("Running closed-loop optimization with identical DI signal...", 55);
    closedLoop = await runClosedLoopToneMatch({
      adapter,
      audioIO,
      initialPreset: seedPreset,
      targetAudio: render.normalizedOutput,
      testSignal: render.diSignal,
      strategy: "bayesian",
      maxIterations,
      groups: { ampTone: true, eq: true, cab: true, reverb: false },
      signal,
      onIteration: (rec) => {
        const pct = 55 + Math.round((rec.iteration / Math.max(1, maxIterations)) * 40);
        onProgress?.(`Closed-loop iteration ${rec.iteration}/${maxIterations} (${rec.matchPercent.toFixed(1)}% match)`, pct);
      },
    });
    finalPreset = PresetSchema.parse(clonePreset(closedLoop.bestPreset));
  }

  onProgress?.("Finalizing comparison & audition buffer...", 96);

  const tridentAudio =
    audioIO.mode === "mock"
      ? simulateTridentPresetAudio(render.diSignal, finalPreset, render.sampleRate)
      : await audioIO.captureWithSignal(render.diSignal, finalPreset).catch(() =>
          simulateTridentPresetAudio(render.diSignal, finalPreset, render.sampleRate)
        );

  const finalCmp = computeSpectralDistance(
    render.normalizedOutput,
    tridentAudio,
    render.sampleRate
  );

  onProgress?.("Complete", 100);

  return {
    model,
    render,
    analysis,
    preset: finalPreset,
    tridentAudio,
    closedLoop,
    lsdDb: finalCmp.lsdDb,
    mfccDistance: finalCmp.mfccDistance,
    matchPercent: finalCmp.matchPercent,
    initialDistance: closedLoop ? closedLoop.initialDistance : finalCmp.combinedDistance,
    bestDistance: closedLoop ? closedLoop.bestDistance : finalCmp.combinedDistance,
    reasons,
    cabExplanation,
    disclaimer,
  };
}
