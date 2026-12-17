import { computePowerSpectrum, hannWindow } from "./fft";

export const CLOSED_LOOP_BANDS_HZ = [
  63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000,
] as const;

export interface AudioLevelMetrics {
  peakLinear: number;
  peakDbfs: number;
  rmsDbfs: number;
  lufs: number;
  isClipping: boolean;
  isTooQuiet: boolean;
  status: "ok" | "too-quiet" | "clipping";
}

export interface SpectralComparisonResult {
  bandsHz: number[];
  targetBandsDb: number[];
  currentBandsDb: number[];
  lsdDb: number;
  mfccDistance: number;
  combinedDistance: number;
  matchPercent: number;
  targetLufs: number;
  currentLufs: number;
  targetMfcc: number[];
  currentMfcc: number[];
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designHighShelf(
  sampleRate: number,
  freqHz: number,
  gainDb: number,
  q: number
): BiquadCoeffs {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * q);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;

  const b0 = A * (A + 1 + (A - 1) * cosW + twoSqrtAAlpha);
  const b1 = -2 * A * (A - 1 + (A + 1) * cosW);
  const b2 = A * (A + 1 + (A - 1) * cosW - twoSqrtAAlpha);
  const a0 = A + 1 - (A - 1) * cosW + twoSqrtAAlpha;
  const a1 = 2 * (A - 1 - (A + 1) * cosW);
  const a2 = A + 1 - (A - 1) * cosW - twoSqrtAAlpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function designHighPass(sampleRate: number, freqHz: number, q: number): BiquadCoeffs {
  const w0 = (2 * Math.PI * freqHz) / sampleRate;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * q);

  const b0 = (1 + cosW) / 2;
  const b1 = -(1 + cosW);
  const b2 = (1 + cosW) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;

  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function applyBiquad(input: Float32Array, c: BiquadCoeffs): Float32Array {
  const out = new Float32Array(input.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/**
 * Integrated loudness estimate in LUFS using ITU-R BS.1770-4 K-weighting approximation.
 */
export function estimateLufs(samples: Float32Array, sampleRate: number): number {
  if (samples.length === 0) return -100;
  const shelf = designHighShelf(sampleRate, 1681.97, 4.0, 0.7071);
  const hp = designHighPass(sampleRate, 38.14, 0.5003);
  const weighted = applyBiquad(applyBiquad(samples, shelf), hp);

  let sumSq = 0;
  for (let i = 0; i < weighted.length; i++) {
    sumSq += weighted[i] * weighted[i];
  }
  const meanSq = sumSq / weighted.length;
  if (meanSq <= 1e-12) return -100;
  return -0.691 + 10 * Math.log10(meanSq);
}

/**
 * Measure peak, RMS, LUFS, and clipping/quiet calibration status.
 */
export function measureAudioLevels(
  samples: Float32Array,
  sampleRate: number
): AudioLevelMetrics {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    sumSq += samples[i] * samples[i];
  }
  const rms = samples.length > 0 ? Math.sqrt(sumSq / samples.length) : 0;
  const peakDbfs = peak > 1e-9 ? 20 * Math.log10(peak) : -120;
  const rmsDbfs = rms > 1e-9 ? 20 * Math.log10(rms) : -120;
  const lufs = estimateLufs(samples, sampleRate);

  const isClipping = peak >= 0.9885 || peakDbfs >= -0.1;
  const isTooQuiet = lufs < -48;
  const status = isClipping ? "clipping" : isTooQuiet ? "too-quiet" : "ok";

  return {
    peakLinear: peak,
    peakDbfs: Math.round(peakDbfs * 100) / 100,
    rmsDbfs: Math.round(rmsDbfs * 100) / 100,
    lufs: Math.round(lufs * 100) / 100,
    isClipping,
    isTooQuiet,
    status,
  };
}

/**
 * Scale audio linearly to a target LUFS loudness so volume differences do not dominate
 * spectral or MFCC comparisons.
 */
export function normalizeToLufs(
  samples: Float32Array,
  sampleRate: number,
  targetLufs = -18
): { normalized: Float32Array; sourceLufs: number; gainDb: number } {
  const sourceLufs = estimateLufs(samples, sampleRate);
  if (sourceLufs <= -90) {
    return { normalized: new Float32Array(samples), sourceLufs, gainDb: 0 };
  }
  const gainDb = targetLufs - sourceLufs;
  const gainLin = Math.pow(10, gainDb / 20);
  const normalized = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    normalized[i] = samples[i] * gainLin;
  }
  return { normalized, sourceLufs, gainDb };
}

function computeAveragePowerSpectrum(
  samples: Float32Array,
  fftSize = 2048
): Float32Array {
  const half = fftSize >> 1;
  const avg = new Float32Array(half + 1);
  const win = hannWindow(fftSize);
  const hop = fftSize >> 1;
  const frame = new Float32Array(fftSize);

  let frameCount = 0;
  if (samples.length < fftSize) {
    frame.set(samples);
    const p = computePowerSpectrum(frame, win);
    for (let k = 0; k <= half; k++) avg[k] += p[k];
    frameCount = 1;
  } else {
    for (let offset = 0; offset + fftSize <= samples.length; offset += hop) {
      for (let i = 0; i < fftSize; i++) frame[i] = samples[offset + i];
      const p = computePowerSpectrum(frame, win);
      for (let k = 0; k <= half; k++) avg[k] += p[k];
      frameCount++;
    }
  }

  const inv = 1 / Math.max(frameCount, 1);
  for (let k = 0; k <= half; k++) avg[k] *= inv;
  return avg;
}

function computeThirdOctaveBandsDb(
  powerSpec: Float32Array,
  sampleRate: number,
  fftSize: number
): number[] {
  const binHz = sampleRate / fftSize;
  const halfWidthFactor = Math.pow(2, 1 / 6);

  return CLOSED_LOOP_BANDS_HZ.map((center) => {
    const lowBin = Math.max(1, Math.floor((center / halfWidthFactor) / binHz));
    const highBin = Math.min(
      powerSpec.length - 1,
      Math.max(lowBin, Math.ceil((center * halfWidthFactor) / binHz))
    );
    let sum = 0;
    for (let k = lowBin; k <= highBin; k++) sum += powerSpec[k];
    const mean = sum / Math.max(1, highBin - lowBin + 1);
    return Math.round(10 * Math.log10(Math.max(mean, 1e-12)) * 100) / 100;
  });
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

/**
 * Compute 12 MFCCs (c1..c12, excluding c0 energy) from an averaged power spectrum.
 */
export function computeMfccFromPowerSpectrum(
  powerSpec: Float32Array,
  sampleRate: number,
  fftSize: number,
  numFilters = 26,
  numCoeffs = 12
): number[] {
  const fMin = 60;
  const fMax = Math.min(10000, sampleRate / 2);
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(fMax);

  const melPoints: number[] = [];
  for (let i = 0; i <= numFilters + 1; i++) {
    melPoints.push(melMin + ((melMax - melMin) * i) / (numFilters + 1));
  }
  const bins = melPoints.map((m) =>
    Math.min(
      powerSpec.length - 1,
      Math.max(0, Math.floor(((fftSize + 1) * melToHz(m)) / sampleRate))
    )
  );

  const logEnergies: number[] = [];
  for (let m = 1; m <= numFilters; m++) {
    const left = bins[m - 1];
    const center = bins[m];
    const right = bins[m + 1];
    let energy = 0;

    for (let k = left; k < center; k++) {
      const weight = center > left ? (k - left) / (center - left) : 0;
      energy += powerSpec[k] * weight;
    }
    for (let k = center; k <= right; k++) {
      const weight = right > center ? (right - k) / (right - center) : 1;
      energy += powerSpec[k] * Math.max(0, weight);
    }
    logEnergies.push(Math.log(Math.max(energy, 1e-12)));
  }

  // DCT-II for c1..c{numCoeffs} (skip c0 loudness offset)
  const mfcc: number[] = [];
  const scale = Math.sqrt(2 / numFilters);
  for (let c = 1; c <= numCoeffs; c++) {
    let sum = 0;
    for (let m = 0; m < numFilters; m++) {
      sum += logEnergies[m] * Math.cos((Math.PI * c * (m + 0.5)) / numFilters);
    }
    mfcc.push(sum * scale);
  }
  return mfcc;
}

/**
 * Compare target and current audio using LUFS-normalized Log-Spectral Distance (LSD)
 * and MFCC distance.
 */
export function computeSpectralDistance(
  targetSamples: Float32Array,
  currentSamples: Float32Array,
  sampleRate: number,
  targetLufsLevel = -18
): SpectralComparisonResult {
  const fftSize = 2048;
  const normTarget = normalizeToLufs(targetSamples, sampleRate, targetLufsLevel);
  const normCurrent = normalizeToLufs(currentSamples, sampleRate, targetLufsLevel);

  const targetPower = computeAveragePowerSpectrum(normTarget.normalized, fftSize);
  const currentPower = computeAveragePowerSpectrum(normCurrent.normalized, fftSize);

  const targetBandsDb = computeThirdOctaveBandsDb(targetPower, sampleRate, fftSize);
  const currentBandsDb = computeThirdOctaveBandsDb(currentPower, sampleRate, fftSize);

  let sumSqDb = 0;
  for (let i = 0; i < targetBandsDb.length; i++) {
    const diff = targetBandsDb[i] - currentBandsDb[i];
    sumSqDb += diff * diff;
  }
  const lsdDb = Math.sqrt(sumSqDb / targetBandsDb.length);

  const targetMfcc = computeMfccFromPowerSpectrum(targetPower, sampleRate, fftSize);
  const currentMfcc = computeMfccFromPowerSpectrum(currentPower, sampleRate, fftSize);

  let sumSqMfcc = 0;
  for (let i = 0; i < targetMfcc.length; i++) {
    const diff = targetMfcc[i] - currentMfcc[i];
    sumSqMfcc += diff * diff;
  }
  const mfccDistance = Math.sqrt(sumSqMfcc);

  const combinedDistance = 0.65 * lsdDb + 0.35 * mfccDistance;
  const matchPercent = Math.max(
    0,
    Math.min(100, Math.round(100 * Math.exp(-combinedDistance / 12) * 10) / 10)
  );

  return {
    bandsHz: [...CLOSED_LOOP_BANDS_HZ],
    targetBandsDb,
    currentBandsDb,
    lsdDb: Math.round(lsdDb * 1000) / 1000,
    mfccDistance: Math.round(mfccDistance * 1000) / 1000,
    combinedDistance: Math.round(combinedDistance * 1000) / 1000,
    matchPercent,
    targetLufs: Math.round(normTarget.sourceLufs * 100) / 100,
    currentLufs: Math.round(normCurrent.sourceLufs * 100) / 100,
    targetMfcc,
    currentMfcc,
  };
}
