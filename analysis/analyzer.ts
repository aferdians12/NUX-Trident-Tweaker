import { computePowerSpectrum, fftRadix2, hannWindow, nextPowerOfTwo } from "./fft";
import { PassthroughStemSeparator, StemSeparator } from "./stem-separator";
import {
  AudioAnalysisReport,
  DelayAnalysis,
  GainAnalysis,
  GainCategory,
  ModulationAnalysis,
  ModulationType,
  OctaveBandPoint,
  ReverbAnalysis,
  SpectrumAnalysis,
} from "./types";

const THIRD_OCTAVE_CENTERS = [
  63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500,
];

function formatHz(hz: number): string {
  return hz >= 1000 ? `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)}k` : `${hz}`;
}

export interface AnalyzeOptions {
  fileName?: string;
  stemSeparator?: StemSeparator;
  onProgress?: (stage: string, percent: number) => void;
}

function extractWaveformPeaks(samples: Float32Array, numBars = 120): number[] {
  const peaks: number[] = [];
  if (samples.length === 0) return peaks;
  const blockSize = Math.max(1, Math.floor(samples.length / numBars));
  let maxPeak = 1e-6;
  for (let i = 0; i < numBars; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let p = 0;
    for (let j = start; j < end; j++) {
      const a = Math.abs(samples[j]);
      if (a > p) p = a;
    }
    peaks.push(p);
    if (p > maxPeak) maxPeak = p;
  }
  return peaks.map((p) => Number((p / maxPeak).toFixed(3)));
}

function analyzeSpectrum(samples: Float32Array, sampleRate: number): {
  spectrum: SpectrumAnalysis;
  lowEnergy: number;
  highHarmonicEnergy: number;
  frameCentroids: number[];
} {
  const fftSize = 2048;
  const hop = 1024;
  const win = hannWindow(fftSize);
  const half = fftSize >> 1;
  const avgPower = new Float64Array(half + 1);
  const frameCentroids: number[] = [];
  let frameCount = 0;

  // Cap analysis frames to keep large files well under 15s (max ~30s of audio sampled)
  const maxFrames = 600;
  const totalFrames = Math.max(1, Math.floor((samples.length - fftSize) / hop) + 1);
  const frameStride = Math.max(1, Math.floor(totalFrames / maxFrames));

  const frame = new Float32Array(fftSize);
  const binHz = sampleRate / fftSize;

  for (let f = 0; f < totalFrames; f += frameStride) {
    const start = f * hop;
    for (let i = 0; i < fftSize; i++) {
      frame[i] = start + i < samples.length ? samples[start + i] : 0;
    }
    const pwr = computePowerSpectrum(frame, win);
    let num = 0;
    let den = 0;
    for (let k = 1; k <= half; k++) {
      const p = pwr[k];
      avgPower[k] += p;
      const mag = Math.sqrt(p);
      num += k * binHz * mag;
      den += mag;
    }
    frameCentroids.push(den > 1e-9 ? num / den : 0);
    frameCount++;
  }

  for (let k = 0; k <= half; k++) {
    avgPower[k] /= Math.max(1, frameCount);
  }

  // Spectral centroid & 85% rolloff
  let totalMag = 0;
  let weightedFreq = 0;
  let totalEnergy = 0;
  let lowEnergy = 0;
  let highHarmonicEnergy = 0;

  for (let k = 1; k <= half; k++) {
    const hz = k * binHz;
    const p = avgPower[k];
    const mag = Math.sqrt(p);
    totalMag += mag;
    weightedFreq += hz * mag;
    totalEnergy += p;
    if (hz >= 80 && hz <= 1200) lowEnergy += p;
    if (hz >= 1800 && hz <= 7500) highHarmonicEnergy += p;
  }

  const spectralCentroidHz = totalMag > 1e-12 ? Math.round(weightedFreq / totalMag) : 0;

  let cumEnergy = 0;
  let spectralRolloffHz = Math.round(sampleRate / 2);
  const targetEnergy = totalEnergy * 0.85;
  for (let k = 1; k <= half; k++) {
    cumEnergy += avgPower[k];
    if (cumEnergy >= targetEnergy) {
      spectralRolloffHz = Math.round(k * binHz);
      break;
    }
  }

  // 1/3-octave band energies
  const bandFactor = Math.pow(2, 1 / 6);
  const rawBands: Array<{ centerHz: number; label: string; db: number }> = [];
  for (const fc of THIRD_OCTAVE_CENTERS) {
    const fLow = fc / bandFactor;
    const fHigh = fc * bandFactor;
    const kLow = Math.max(1, Math.floor(fLow / binHz));
    const kHigh = Math.min(half, Math.ceil(fHigh / binHz));
    let sum = 0;
    let cnt = 0;
    for (let k = kLow; k <= kHigh; k++) {
      sum += avgPower[k];
      cnt++;
    }
    const meanP = cnt > 0 ? sum / cnt : 0;
    const db = 10 * Math.log10(Math.max(meanP, 1e-12));
    rawBands.push({ centerHz: fc, label: formatHz(fc), db });
  }

  const meanDb = rawBands.reduce((acc, b) => acc + b.db, 0) / Math.max(1, rawBands.length);
  const thirdOctaveBands: OctaveBandPoint[] = rawBands.map((b) => ({
    centerHz: b.centerHz,
    label: b.label,
    db: Number(b.db.toFixed(1)),
    relativeDb: Number((b.db - meanDb).toFixed(1)),
  }));

  // Spectral tilt (dB/octave) via linear regression on log2(fc) vs db (100Hz..8kHz)
  const tiltBands = rawBands.filter((b) => b.centerHz >= 100 && b.centerHz <= 8000);
  const xs = tiltBands.map((b) => Math.log2(b.centerHz));
  const ys = tiltBands.map((b) => b.db);
  const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
  const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - meanX) * (ys[i] - meanY);
    sxx += (xs[i] - meanX) * (xs[i] - meanX);
  }
  const spectralTiltDbPerOct = sxx > 1e-9 ? Number((sxy / sxx).toFixed(2)) : 0;

  return {
    spectrum: {
      thirdOctaveBands,
      spectralCentroidHz,
      spectralRolloffHz,
      spectralTiltDbPerOct,
    },
    lowEnergy,
    highHarmonicEnergy,
    frameCentroids,
  };
}

function analyzeGain(
  samples: Float32Array,
  lowEnergy: number,
  highHarmonicEnergy: number
): GainAnalysis {
  let sumSq = 0;
  let peak = 1e-9;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    sumSq += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
  const rmsDb = Number((20 * Math.log10(Math.max(rms, 1e-9))).toFixed(1));
  const peakDb = Number((20 * Math.log10(peak)).toFixed(1));
  const crestFactorDb = Number((peakDb - rmsDb).toFixed(1));
  const harmonicRatio = Number((highHarmonicEnergy / Math.max(lowEnergy, 1e-12)).toFixed(3));

  // Lower crest factor + higher upper-harmonic ratio indicates compression / clipping saturation
  const crestNorm = Math.min(1, Math.max(0, (16 - crestFactorDb) / 11));
  const harmNorm = Math.min(1, Math.max(0, harmonicRatio / 0.85));
  const compressionIndex = Number((0.6 * crestNorm + 0.4 * harmNorm).toFixed(2));

  let category: GainCategory = "clean";
  if (compressionIndex >= 0.72) category = "high-gain";
  else if (compressionIndex >= 0.48) category = "crunch";
  else if (compressionIndex >= 0.28) category = "edge";

  const confidence = rms > 1e-4 ? 0.78 : 0.35;

  return {
    rmsDb,
    peakDb,
    crestFactorDb,
    harmonicRatio,
    compressionIndex,
    category,
    confidence,
  };
}

/**
 * Estimates Reverb RT60 using Schroeder backward energy integration
 * from the loudest transient peak to the noise floor.
 */
function analyzeReverb(samples: Float32Array, sampleRate: number): ReverbAnalysis {
  if (samples.length < sampleRate * 0.2) {
    return { detected: false, rt60Sec: 0, wetness: 0, confidence: 0.2 };
  }

  // Find index of peak energy
  let peakIdx = 0;
  let peakAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peakAbs) {
      peakAbs = a;
      peakIdx = i;
    }
  }
  if (peakAbs < 1e-5) {
    return { detected: false, rt60Sec: 0, wetness: 0, confidence: 0.1 };
  }

  // Downsample squared energy into 10ms bins starting at peakIdx
  const binSamples = Math.max(1, Math.floor(sampleRate * 0.01));
  const tailLen = Math.min(samples.length - peakIdx, Math.floor(sampleRate * 5));
  const numBins = Math.floor(tailLen / binSamples);
  if (numBins < 10) {
    return { detected: false, rt60Sec: 0, wetness: 0, confidence: 0.2 };
  }

  const binEnergy = new Float64Array(numBins);
  for (let b = 0; b < numBins; b++) {
    let e = 0;
    const base = peakIdx + b * binSamples;
    for (let i = 0; i < binSamples; i++) {
      const s = samples[base + i];
      e += s * s;
    }
    binEnergy[b] = e;
  }

  // Schroeder backward cumulative integration
  const schroeder = new Float64Array(numBins);
  let acc = 0;
  for (let b = numBins - 1; b >= 0; b--) {
    acc += binEnergy[b];
    schroeder[b] = acc;
  }
  const e0 = Math.max(schroeder[0], 1e-18);
  const dbCurve = new Float64Array(numBins);
  for (let b = 0; b < numBins; b++) {
    dbCurve[b] = 10 * Math.log10(Math.max(schroeder[b] / e0, 1e-12));
  }

  const findCrossing = (targetDb: number): number | null => {
    for (let b = 0; b < numBins; b++) {
      if (dbCurve[b] <= targetDb) return b * 0.01;
    }
    return null;
  };

  const t5 = findCrossing(-5);
  const t35 = findCrossing(-35);
  const t25 = findCrossing(-25);

  let rt60Sec = 0;
  let confidence = 0.4;

  if (t5 !== null && t35 !== null && t35 > t5) {
    rt60Sec = Number((2 * (t35 - t5)).toFixed(2));
    confidence = 0.82;
  } else if (t5 !== null && t25 !== null && t25 > t5) {
    rt60Sec = Number((3 * (t25 - t5)).toFixed(2));
    confidence = 0.65;
  } else {
    // Sustained clip without a clean decay tail -> low confidence
    rt60Sec = 0.8;
    confidence = 0.3;
  }

  rt60Sec = Math.min(8, Math.max(0, rt60Sec));
  const detected = rt60Sec >= 0.25;
  const wetness = Number(Math.min(1, Math.max(0, (rt60Sec - 0.15) / 2.5)).toFixed(2));

  return { detected, rt60Sec, wetness, confidence };
}

/**
 * Estimates Delay tap time (ms) and feedback via normalized envelope autocorrelation.
 */
function analyzeDelay(samples: Float32Array, sampleRate: number): DelayAnalysis {
  const envRate = 200; // 5 ms resolution
  const hop = Math.max(1, Math.floor(sampleRate / envRate));
  const numEnv = Math.min(Math.floor(samples.length / hop), envRate * 15);
  if (numEnv < 60) {
    return {
      detected: false,
      tapTimeMs: null,
      bpmEstimate: null,
      subdivision: null,
      feedbackEstimate: 0,
      confidence: 0.2,
    };
  }

  const env = new Float64Array(numEnv);
  let mean = 0;
  for (let i = 0; i < numEnv; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop && base + j < samples.length; j++) {
      sum += Math.abs(samples[base + j]);
    }
    env[i] = sum / hop;
    mean += env[i];
  }
  mean /= numEnv;

  let denom = 0;
  for (let i = 0; i < numEnv; i++) {
    env[i] -= mean;
    denom += env[i] * env[i];
  }
  if (denom < 1e-12) {
    return {
      detected: false,
      tapTimeMs: null,
      bpmEstimate: null,
      subdivision: null,
      feedbackEstimate: 0,
      confidence: 0.2,
    };
  }

  // Search lags from 80ms (16 bins) to 950ms (190 bins)
  const minLag = Math.round(0.08 * envRate);
  const maxLag = Math.min(numEnv - 10, Math.round(0.95 * envRate));
  let bestLag = -1;
  let bestCorr = 0;

  const corrs = new Float64Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    for (let i = 0; i < numEnv - lag; i++) {
      num += env[i] * env[i + lag];
    }
    corrs[lag] = num / denom;
  }

  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (corrs[lag] > corrs[lag - 1] && corrs[lag] >= corrs[lag + 1] && corrs[lag] > bestCorr) {
      bestCorr = corrs[lag];
      bestLag = lag;
    }
  }

  if (bestLag === -1 || bestCorr < 0.22) {
    return {
      detected: false,
      tapTimeMs: null,
      bpmEstimate: null,
      subdivision: null,
      feedbackEstimate: 0,
      confidence: 0.35,
    };
  }

  const tapTimeMs = Math.round((bestLag / envRate) * 1000);
  // Estimate BPM normalized into 75..155 BPM
  let bpm = 60000 / tapTimeMs;
  let subdivision = "1/4";
  while (bpm > 155) {
    bpm /= 2;
    subdivision = "1/8";
  }
  while (bpm < 75) {
    bpm *= 2;
    subdivision = "1/2";
  }

  return {
    detected: true,
    tapTimeMs,
    bpmEstimate: Math.round(bpm),
    subdivision,
    feedbackEstimate: Number(Math.min(0.95, bestCorr * 1.15).toFixed(2)),
    confidence: Number(Math.min(0.92, 0.4 + bestCorr * 0.7).toFixed(2)),
  };
}

/**
 * Detects modulation (Tremolo via amplitude LFO; Chorus/Phaser via spectral centroid LFO).
 */
function analyzeModulation(
  samples: Float32Array,
  sampleRate: number,
  frameCentroids: number[]
): ModulationAnalysis {
  const envRate = 50; // 20 ms hop -> Nyquist 25 Hz (covers 0.4..10 Hz LFO)
  const hop = Math.max(1, Math.floor(sampleRate / envRate));
  const rawLen = Math.min(Math.floor(samples.length / hop), 512);
  if (rawLen < 32) {
    return { detected: false, type: "none", lfoRateHz: null, lfoDepth: 0, confidence: 0.2 };
  }

  const env = new Float64Array(rawLen);
  let mean = 0;
  for (let i = 0; i < rawLen; i++) {
    let sum = 0;
    const base = i * hop;
    for (let j = 0; j < hop && base + j < samples.length; j++) {
      sum += Math.abs(samples[base + j]);
    }
    env[i] = sum / hop;
    mean += env[i];
  }
  mean /= rawLen;

  const fftN = nextPowerOfTwo(rawLen);
  const re = new Float32Array(fftN);
  const im = new Float32Array(fftN);
  for (let i = 0; i < rawLen; i++) {
    re[i] = env[i] - mean;
  }
  fftRadix2(re, im);

  const binHz = envRate / fftN;
  const kMin = Math.max(1, Math.ceil(0.5 / binHz));
  const kMax = Math.min((fftN >> 1) - 1, Math.floor(10 / binHz));

  let peakMag = 0;
  let peakK = -1;
  let magSum = 0;
  let magCnt = 0;
  for (let k = kMin; k <= kMax; k++) {
    const m = Math.hypot(re[k], im[k]);
    magSum += m;
    magCnt++;
    if (m > peakMag) {
      peakMag = m;
      peakK = k;
    }
  }
  const avgMag = magSum / Math.max(1, magCnt);
  const prominence = avgMag > 1e-9 ? peakMag / avgMag : 0;
  const ampDepth = mean > 1e-6 ? Math.min(1, (2 * peakMag) / (rawLen * mean)) : 0;

  if (peakK > 0 && prominence >= 4.2 && ampDepth >= 0.18) {
    return {
      detected: true,
      type: "tremolo",
      lfoRateHz: Number((peakK * binHz).toFixed(2)),
      lfoDepth: Number(ampDepth.toFixed(2)),
      confidence: Number(Math.min(0.9, 0.45 + prominence * 0.05).toFixed(2)),
    };
  }

  // Secondary check: spectral centroid oscillation -> chorus / phaser
  if (frameCentroids.length >= 32) {
    const valid = frameCentroids.filter((c) => c > 50);
    if (valid.length >= 32) {
      const cMean = valid.reduce((a, b) => a + b, 0) / valid.length;
      const variance = valid.reduce((a, b) => a + (b - cMean) ** 2, 0) / valid.length;
      const cv = Math.sqrt(variance) / Math.max(1, cMean);
      if (cv > 0.22 && cv < 0.55) {
        const modType: ModulationType = cv > 0.36 ? "phaser" : "chorus";
        return {
          detected: true,
          type: modType,
          lfoRateHz: 1.2,
          lfoDepth: Number(Math.min(1, cv).toFixed(2)),
          confidence: 0.45,
        };
      }
    }
  }

  return { detected: false, type: "none", lfoRateHz: null, lfoDepth: 0, confidence: 0.5 };
}

export async function analyzeAudioBuffer(
  samples: Float32Array,
  sampleRate: number,
  options: AnalyzeOptions = {}
): Promise<AudioAnalysisReport> {
  const t0 = performance.now();
  const reportProgress = options.onProgress ?? (() => {});
  const separator = options.stemSeparator ?? new PassthroughStemSeparator();

  reportProgress("Stem separation", 15);
  const stemRes = await separator.separateGuitar(samples, sampleRate);
  const audio = stemRes.guitarSamples;

  reportProgress("Computing LTAS & 1/3-octave EQ", 35);
  const waveformPeaks = extractWaveformPeaks(audio, 120);
  const { spectrum, lowEnergy, highHarmonicEnergy, frameCentroids } = analyzeSpectrum(
    audio,
    sampleRate
  );

  reportProgress("Estimating gain & dynamics", 55);
  const gain = analyzeGain(audio, lowEnergy, highHarmonicEnergy);

  reportProgress("Estimating reverb RT60 & delay", 75);
  const reverb = analyzeReverb(audio, sampleRate);
  const delay = analyzeDelay(audio, sampleRate);

  reportProgress("Detecting modulation LFO", 90);
  const modulation = analyzeModulation(audio, sampleRate, frameCentroids);

  const warnings: string[] = [];
  if (!stemRes.applied) {
    warnings.push(
      "Stem separation is currently a stub (full mix analyzed). Isolated guitar stems give more accurate amp/EQ matching."
    );
  }
  if (audio.length / sampleRate < 1.5) {
    warnings.push("Short audio clip (< 1.5s): reverb RT60 and modulation estimates have lower confidence.");
  }
  if (reverb.confidence < 0.5) {
    warnings.push("Reverb RT60 confidence is low (no clean decay tail isolated in clip).");
  }
  if (modulation.detected && modulation.confidence < 0.55) {
    warnings.push("Modulation detection is tentative — verify Chorus/Phaser amount by ear.");
  }

  const overallConfidence = Number(
    (
      0.35 * gain.confidence +
      0.25 * reverb.confidence +
      0.2 * delay.confidence +
      0.2 * modulation.confidence
    ).toFixed(2)
  );

  reportProgress("Complete", 100);

  return {
    fileName: options.fileName ?? "untitled.wav",
    durationSec: Number((audio.length / sampleRate).toFixed(2)),
    sampleRate,
    analysisTimeMs: Math.round(performance.now() - t0),
    waveformPeaks,
    spectrum,
    gain,
    reverb,
    delay,
    modulation,
    stemSeparation: {
      applied: stemRes.applied,
      provider: stemRes.provider,
      note: stemRes.note,
    },
    overallConfidence,
    warnings,
  };
}
