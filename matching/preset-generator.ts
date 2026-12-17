import {
  applyValidatedParam,
  BLOCK_CATALOG,
  createBlankPreset,
  createDefaultBlockState,
  getModelParameters,
  Preset,
  PresetSchema,
  SignalBlockId,
} from "@core/index";
import { AudioAnalysisReport } from "@analysis/index";

export interface MatchReason {
  block: SignalBlockId | "ROUTING";
  parameter: string;
  value: string;
  reason: string;
  confidence: "high" | "medium" | "low";
}

export interface ToneMatchResult {
  preset: Preset;
  reasons: MatchReason[];
  confidenceScore: number; // 0..100
  warnings: string[];
  honestyDisclaimer: string;
}

const HONESTY_DISCLAIMER =
  "Tone matching is a DSP approximation based on spectral, dynamic, and time-domain features — never an exact clone. Pickup type, playing dynamics, and cabinet acoustics will require fine-tuning by ear.";

function setKnobByLabel(
  preset: Preset,
  blockId: SignalBlockId,
  labelMatch: string,
  value: number
): number | null {
  const blk = preset.blocks[blockId];
  const specs = getModelParameters(blockId, blk.modelId);
  const spec = specs.find((s) => s.label.toLowerCase() === labelMatch.toLowerCase());
  if (!spec) return null;
  const { nextBlock, normalizedValue } = applyValidatedParam(blk, spec.key, value);
  preset.blocks[blockId] = nextBlock;
  return normalizedValue;
}

/**
 * Rules + parameter mapping engine that converts an AudioAnalysisReport
 * into a Zod-validated NUX Trident Preset using real schema models & ranges.
 */
export function generatePresetFromAnalysis(
  report: AudioAnalysisReport,
  targetSlot = 0
): ToneMatchResult {
  const cleanName = report.fileName
    .replace(/\.[^.]+$/, "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, 12);
  const presetName = `M:${cleanName || "Match"}`.slice(0, 16);
  const preset = createBlankPreset(targetSlot, presetName);
  const reasons: MatchReason[] = [];
  const warnings = [...report.warnings];

  const { gain, spectrum, reverb, delay, modulation } = report;

  // 1. AMP & CAB SELECTION (from gain category + spectral brightness/tilt)
  let ampId = 5; // 5. TWIN RVB
  let cabId = 5; // 5. TWIN 212
  let ampReason = "";

  if (gain.category === "clean") {
    if (spectrum.spectralCentroidHz > 1800) {
      ampId = 1; // 1. JAZZ CLEAN
      cabId = 1; // 1. JAZZ 212
      ampReason = `Clean dynamics (crest ${gain.crestFactorDb} dB) with bright centroid (${spectrum.spectralCentroidHz} Hz) → 1. JAZZ CLEAN + 1. JAZZ 212.`;
    } else {
      ampId = 5; // 5. TWIN RVB
      cabId = 5; // 5. TWIN 212
      ampReason = `Clean dynamics (crest ${gain.crestFactorDb} dB) with warm body → 5. TWIN RVB + 5. TWIN 212.`;
    }
  } else if (gain.category === "edge") {
    ampId = 9; // 9. CLASS A 30
    cabId = 9; // 9. BLUE 212
    ampReason = `Light breakup (compression index ${gain.compressionIndex}, harmonic ratio ${gain.harmonicRatio}) → 9. CLASS A 30 + 9. BLUE 212.`;
  } else if (gain.category === "crunch") {
    ampId = 12; // 12. BRIT 800
    cabId = 10; // 10. GREEN 412
    ampReason = `Mid-gain crunch (crest ${gain.crestFactorDb} dB, harmonic ratio ${gain.harmonicRatio}) → 12. BRIT 800 + 10. GREEN 412.`;
  } else {
    if (spectrum.spectralTiltDbPerOct > -5.5) {
      ampId = 16; // 16. DUAL RECT
      cabId = 16; // 16. RECT 412
      ampReason = `High-gain saturation (crest ${gain.crestFactorDb} dB, aggressive upper harmonics) → 16. DUAL RECT + 16. RECT 412.`;
    } else {
      ampId = 14; // 14. SLO 100
      cabId = 14; // 14. SLO 412
      ampReason = `Smooth high-gain lead saturation (compression ${gain.compressionIndex}) → 14. SLO 100 + 14. SLO 412.`;
    }
  }

  preset.blocks.AMP = createDefaultBlockState("AMP", ampId, true);
  preset.blocks.CAB = createDefaultBlockState("CAB", cabId, true);

  const ampName = BLOCK_CATALOG.AMP.models.find((m) => m.id === ampId)?.name ?? `Amp ${ampId}`;
  const cabName = BLOCK_CATALOG.CAB.models.find((m) => m.id === cabId)?.name ?? `Cab ${cabId}`;

  reasons.push({
    block: "AMP",
    parameter: "Model",
    value: ampName,
    reason: ampReason,
    confidence: gain.confidence >= 0.7 ? "high" : "medium",
  });

  // Set Amp Gain & Tone Stack from spectral tilt + band averages
  const targetGain = Math.round(20 + gain.compressionIndex * 68);
  const actualGain = setKnobByLabel(preset, "AMP", "Gain", targetGain);
  if (actualGain !== null) {
    reasons.push({
      block: "AMP",
      parameter: "Gain",
      value: `${actualGain}%`,
      reason: `Mapped from compression index (${gain.compressionIndex}) and crest factor (${gain.crestFactorDb} dB).`,
      confidence: gain.confidence >= 0.7 ? "high" : "medium",
    });
  }

  const bandAvg = (lo: number, hi: number) => {
    const sub = spectrum.thirdOctaveBands.filter((b) => b.centerHz >= lo && b.centerHz <= hi);
    return sub.length ? sub.reduce((a, b) => a + b.relativeDb, 0) / sub.length : 0;
  };
  const bassRel = bandAvg(80, 250);
  const midRel = bandAvg(400, 1600);
  const trebRel = bandAvg(2000, 6300);

  const bassVal = setKnobByLabel(preset, "AMP", "Bass", Math.round(50 + bassRel * 1.8));
  const midVal = setKnobByLabel(preset, "AMP", "Middle", Math.round(50 + midRel * 1.8));
  const trebVal = setKnobByLabel(preset, "AMP", "Treble", Math.round(50 + trebRel * 1.8));
  reasons.push({
    block: "AMP",
    parameter: "Tone Stack (B/M/T)",
    value: `${bassVal ?? 50} / ${midVal ?? 50} / ${trebVal ?? 50}`,
    reason: `Shaped from 1/3-octave relative energy (Bass ${bassRel.toFixed(1)} dB, Mid ${midRel.toFixed(1)} dB, Treble ${trebRel.toFixed(1)} dB).`,
    confidence: "medium",
  });

  // Cab Low Cut / High Cut from rolloff & mic choice
  const highCutVal = Math.round(Math.min(100, Math.max(20, (spectrum.spectralRolloffHz / 8500) * 100)));
  const lowCutVal = gain.category === "high-gain" ? 28 : 16;
  const micIdx = gain.category === "clean" ? 2 : 0; // U87 for clean, SM57 for rock/metal
  setKnobByLabel(preset, "CAB", "Low Cut", lowCutVal);
  setKnobByLabel(preset, "CAB", "High Cut", highCutVal);
  setKnobByLabel(preset, "CAB", "Mic Type", micIdx);
  reasons.push({
    block: "CAB",
    parameter: "Model & Cuts",
    value: `${cabName}, LC ${lowCutVal}%, HC ${highCutVal}%, ${micIdx === 2 ? "U87" : "SM57"}`,
    reason: `85% spectral rolloff at ${spectrum.spectralRolloffHz} Hz sets Cab High Cut; ${micIdx === 2 ? "condenser U87" : "dynamic SM57"} matches ${gain.category} profile.`,
    confidence: "medium",
  });

  // 2. NOISE GATE & BOOST
  if (gain.category === "high-gain" || gain.category === "crunch") {
    preset.blocks.NG = createDefaultBlockState("NG", 1, true);
    const ngSens = gain.category === "high-gain" ? 42 : 29;
    setKnobByLabel(preset, "NG", "Sensitivity", ngSens);
    setKnobByLabel(preset, "NG", "Decay", 38);
    reasons.push({
      block: "NG",
      parameter: "Noise Gate",
      value: `Active (Sens ${ngSens}%)`,
      reason: `Enabled to tighten noise floor for ${gain.category} saturation.`,
      confidence: "high",
    });

    const bstId = gain.category === "high-gain" ? 4 : 5; // 4. T SCREAMER or 5. BLUES DRIVE
    preset.blocks.BST = createDefaultBlockState("BST", bstId, true);
    setKnobByLabel(preset, "BST", "Drive", gain.category === "high-gain" ? 18 : 35);
    setKnobByLabel(preset, "BST", "Level", 72);
    reasons.push({
      block: "BST",
      parameter: "Boost / Drive",
      value: bstId === 4 ? "4. T SCREAMER (Tight Boost)" : "5. BLUES DRIVE",
      reason: `Pre-amp mid push to match harmonic density (${gain.harmonicRatio}) without muddying low end.`,
      confidence: "medium",
    });
  } else {
    preset.blocks.NG = createDefaultBlockState("NG", 1, false);
    preset.blocks.BST = createDefaultBlockState("BST", 4, false);
  }

  // 3. COMPRESSOR (FX block) for clean compressed tones
  if (gain.category === "clean" && gain.crestFactorDb < 13) {
    preset.blocks.FX = createDefaultBlockState("FX", 1, true); // 1. RED COMP
    setKnobByLabel(preset, "FX", "Sensitivity", 48);
    reasons.push({
      block: "FX",
      parameter: "1. RED COMP",
      value: "Active (Sens 48%)",
      reason: `Clean tone with controlled dynamics (crest ${gain.crestFactorDb} dB) suggests front-end compression.`,
      confidence: "medium",
    });
  } else {
    preset.blocks.FX = createDefaultBlockState("FX", 1, false);
  }

  // 4. 7-BAND EQ fine spectral matching
  const eqCenters = [100, 200, 400, 800, 1600, 3200, 6400];
  preset.blocks.EQ = createDefaultBlockState("EQ", 1, true);
  eqCenters.forEach((fc, i) => {
    const nearest = spectrum.thirdOctaveBands.reduce((best, b) =>
      Math.abs(b.centerHz - fc) < Math.abs(best.centerHz - fc) ? b : best
    );
    const faderVal = Math.round(50 + Math.max(-20, Math.min(20, nearest.relativeDb * 1.4)));
    const { nextBlock } = applyValidatedParam(preset.blocks.EQ, `knob${i + 1}`, faderVal);
    preset.blocks.EQ = nextBlock;
  });
  reasons.push({
    block: "EQ",
    parameter: "1. 7-BAND EQ",
    value: "Active (7-band LTAS match)",
    reason: `Mapped 1/3-octave LTAS deviations at 100 Hz–6.4 kHz to gentle post-cab EQ fader offsets.`,
    confidence: "high",
  });

  // 5. MODULATION
  if (modulation.detected && modulation.type !== "none") {
    const modMap: Record<string, number> = {
      tremolo: 10, // 10. TREMOLO
      chorus: 2,   // 2. ST CHORUS
      phaser: 11,  // 11. PHASE 90
      flanger: 3,  // 3. FLANGER
    };
    const modId = modMap[modulation.type] ?? 2;
    preset.blocks.MOD = createDefaultBlockState("MOD", modId, true);
    const rateVal = Math.round(Math.min(100, Math.max(5, ((modulation.lfoRateHz ?? 1.5) / 8) * 100)));
    const depthVal = Math.round(Math.min(100, Math.max(15, modulation.lfoDepth * 100)));
    setKnobByLabel(preset, "MOD", "Rate", rateVal);
    setKnobByLabel(preset, "MOD", "Speed", rateVal);
    setKnobByLabel(preset, "MOD", "Depth", depthVal);
    setKnobByLabel(preset, "MOD", "Intensity", depthVal);
    const modName = BLOCK_CATALOG.MOD.models.find((m) => m.id === modId)?.name ?? modulation.type;
    reasons.push({
      block: "MOD",
      parameter: modName,
      value: `Rate ${rateVal}%, Depth ${depthVal}%`,
      reason: `Detected ${modulation.type} LFO (~${modulation.lfoRateHz ?? "?"} Hz, depth ${Math.round(modulation.lfoDepth * 100)}%).`,
      confidence: modulation.confidence >= 0.65 ? "high" : "low",
    });
  } else {
    preset.blocks.MOD = createDefaultBlockState("MOD", 1, false);
  }

  // 6. DELAY
  if (delay.detected && delay.tapTimeMs !== null) {
    const dlyId = gain.category === "clean" ? 4 : 3; // 4. DIGI DELAY or 3. TAPE ECHO
    preset.blocks.DLY = createDefaultBlockState("DLY", dlyId, true);
    const timeKnob = Math.round(Math.min(100, Math.max(5, (delay.tapTimeMs / 1000) * 100)));
    const repeatKnob = Math.round(Math.min(85, Math.max(15, delay.feedbackEstimate * 75)));
    const levelKnob = Math.round(Math.min(70, Math.max(20, delay.feedbackEstimate * 65)));
    setKnobByLabel(preset, "DLY", "Time", timeKnob);
    setKnobByLabel(preset, "DLY", "Repeat", repeatKnob);
    setKnobByLabel(preset, "DLY", "Level", levelKnob);
    reasons.push({
      block: "DLY",
      parameter: dlyId === 4 ? "4. DIGI DELAY" : "3. TAPE ECHO",
      value: `Time ${timeKnob}% (~${delay.tapTimeMs} ms), Repeat ${repeatKnob}%`,
      reason: `Autocorrelation peak at ${delay.tapTimeMs} ms (~${delay.bpmEstimate ?? "?"} BPM ${delay.subdivision ?? ""}).`,
      confidence: delay.confidence >= 0.65 ? "high" : "medium",
    });
  } else {
    preset.blocks.DLY = createDefaultBlockState("DLY", 1, false);
  }

  // 7. REVERB & ROUTING
  if (reverb.detected) {
    let rvbId = 4; // 4. ROOM
    if (reverb.rt60Sec >= 2.2) rvbId = 5; // 5. HALL
    else if (reverb.rt60Sec >= 1.2) rvbId = 2; // 2. PLATE
    else if (gain.category === "clean") rvbId = 1; // 1. SPRING

    preset.blocks.RVB = createDefaultBlockState("RVB", rvbId, true);
    const decayVal = Math.round(Math.min(92, Math.max(18, (reverb.rt60Sec / 3.5) * 100)));
    const levelVal = Math.round(Math.min(75, Math.max(18, reverb.wetness * 70)));
    setKnobByLabel(preset, "RVB", "Decay", decayVal);
    setKnobByLabel(preset, "RVB", "Level", levelVal);
    const rvbName = BLOCK_CATALOG.RVB.models.find((m) => m.id === rvbId)?.name ?? "Reverb";
    reasons.push({
      block: "RVB",
      parameter: rvbName,
      value: `Decay ${decayVal}%, Level ${levelVal}%`,
      reason: `Estimated RT60 decay of ${reverb.rt60Sec} s (wetness ${Math.round(reverb.wetness * 100)}%).`,
      confidence: reverb.confidence >= 0.65 ? "high" : "low",
    });
  } else {
    preset.blocks.RVB = createDefaultBlockState("RVB", 4, false);
  }

  preset.dlyRvbRouting = delay.detected && reverb.detected && reverb.rt60Sec > 1.2 ? "parallel" : "serial";
  if (preset.dlyRvbRouting === "parallel") {
    reasons.push({
      block: "ROUTING",
      parameter: "DLY / RVB Routing",
      value: "Parallel",
      reason: "Parallel routing keeps delay repeats crisp alongside a longer reverb tail.",
      confidence: "high",
    });
  }

  const validated = PresetSchema.parse(preset);
  const confidenceScore = Math.round(report.overallConfidence * 100);
  if (confidenceScore < 60) {
    warnings.push(
      `Overall match confidence is ${confidenceScore}% — treat this preset as a starting point and refine Gain/EQ by ear.`
    );
  }

  return {
    preset: validated,
    reasons,
    confidenceScore,
    warnings,
    honestyDisclaimer: HONESTY_DISCLAIMER,
  };
}
