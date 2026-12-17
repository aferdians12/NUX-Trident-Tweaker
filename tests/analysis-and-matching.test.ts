import { describe, it, expect } from "vitest";
import { analyzeAudioBuffer, generateSyntheticDemoClip } from "@analysis/index";
import { generatePresetFromAnalysis } from "@matching/index";
import { PresetSchema } from "@core/index";

const SR = 44100;

function makeSine(freqHz: number, durationSec: number, amp = 0.8): Float32Array {
  const n = Math.floor(SR * durationSec);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = Math.sin((2 * Math.PI * freqHz * i) / SR) * amp;
  }
  return out;
}

function makeExponentialReverbIR(rt60Sec: number, durationSec = 3.0): Float32Array {
  const n = Math.floor(SR * durationSec);
  const out = new Float32Array(n);
  // Deterministic PRNG noise carrier with exact exponential decay exp(-6.907755 * t / rt60)
  let seed = 1234567;
  const decayConst = Math.log(1000) / rt60Sec; // -60 dB amplitude decay = 1/1000
  for (let i = 0; i < n; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const noise = (seed / 0xffffffff) * 2 - 1;
    const t = i / SR;
    out[i] = noise * Math.exp(-decayConst * t);
  }
  return out;
}

function makeKnownDelaySignal(delayMs: number, feedback = 0.55, durationSec = 2.5): Float32Array {
  const n = Math.floor(SR * durationSec);
  const out = new Float32Array(n);
  const delaySamples = Math.round((delayMs / 1000) * SR);
  // Short 25ms percussive burst at t=0.05s
  const burstStart = Math.round(0.05 * SR);
  const burstLen = Math.round(0.025 * SR);
  for (let i = 0; i < burstLen; i++) {
    const env = Math.sin((Math.PI * i) / burstLen);
    out[burstStart + i] = Math.sin((2 * Math.PI * 440 * i) / SR) * env * 0.9;
  }
  // Apply feedback delay line
  for (let i = delaySamples; i < n; i++) {
    out[i] += out[i - delaySamples] * feedback;
  }
  return out;
}

function makeTremoloSignal(lfoHz: number, depth = 0.7, durationSec = 3.0): Float32Array {
  const n = Math.floor(SR * durationSec);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const lfo = 1 - depth * 0.5 * (1 - Math.cos(2 * Math.PI * lfoHz * t));
    out[i] = Math.sin(2 * Math.PI * 330 * t) * lfo * 0.8;
  }
  return out;
}

describe("DSP Reference Audio Analyzer (/analysis)", () => {
  it("accurately measures spectral centroid on synthetic sine waves", async () => {
    const s1k = makeSine(1000, 1.5);
    const r1k = await analyzeAudioBuffer(s1k, SR, { fileName: "sine_1k.wav" });
    expect(r1k.spectrum.spectralCentroidHz).toBeGreaterThan(940);
    expect(r1k.spectrum.spectralCentroidHz).toBeLessThan(1060);
    expect(r1k.spectrum.thirdOctaveBands).toHaveLength(24);

    const s4k = makeSine(4000, 1.5);
    const r4k = await analyzeAudioBuffer(s4k, SR, { fileName: "sine_4k.wav" });
    expect(r4k.spectrum.spectralCentroidHz).toBeGreaterThan(3880);
    expect(r4k.spectrum.spectralCentroidHz).toBeLessThan(4120);
  });

  it("accurately estimates RT60 on a synthetic known-RT60 impulse response", async () => {
    const ir = makeExponentialReverbIR(1.6, 3.2);
    const report = await analyzeAudioBuffer(ir, SR, { fileName: "ir_1600ms.wav" });
    expect(report.reverb.detected).toBe(true);
    expect(report.reverb.rt60Sec).toBeGreaterThan(1.35);
    expect(report.reverb.rt60Sec).toBeLessThan(1.85);
    expect(report.reverb.confidence).toBeGreaterThanOrEqual(0.65);
  });

  it("accurately detects delay tap time via envelope autocorrelation", async () => {
    const sig = makeKnownDelaySignal(320, 0.55, 2.5);
    const report = await analyzeAudioBuffer(sig, SR, { fileName: "delay_320ms.wav" });
    expect(report.delay.detected).toBe(true);
    expect(report.delay.tapTimeMs).not.toBeNull();
    expect(Math.abs((report.delay.tapTimeMs ?? 0) - 320)).toBeLessThanOrEqual(15);
  });

  it("accurately detects tremolo LFO rate on a modulated signal", async () => {
    const sig = makeTremoloSignal(5.0, 0.75, 3.0);
    const report = await analyzeAudioBuffer(sig, SR, { fileName: "trem_5hz.wav" });
    expect(report.modulation.detected).toBe(true);
    expect(report.modulation.type).toBe("tremolo");
    expect(report.modulation.lfoRateHz).not.toBeNull();
    expect(Math.abs((report.modulation.lfoRateHz ?? 0) - 5.0)).toBeLessThanOrEqual(0.45);
  });

  it("distinguishes dynamic clean audio from heavily clipped high-gain audio", async () => {
    // Dynamic clean pluck
    const clean = new Float32Array(SR * 2);
    for (let i = 0; i < clean.length; i++) {
      const t = i / SR;
      clean[i] = Math.sin(2 * Math.PI * 220 * t) * Math.exp(-t * 4) * 0.9;
    }
    const cleanReport = await analyzeAudioBuffer(clean, SR);

    // Heavily clipped square-like overdrive with high harmonics
    const clipped = new Float32Array(SR * 2);
    for (let i = 0; i < clipped.length; i++) {
      const t = i / SR;
      const raw =
        Math.sin(2 * Math.PI * 110 * t) +
        0.7 * Math.sin(2 * Math.PI * 330 * t) +
        0.5 * Math.sin(2 * Math.PI * 2400 * t);
      clipped[i] = Math.tanh(raw * 12) * 0.85;
    }
    const clipReport = await analyzeAudioBuffer(clipped, SR);

    expect(cleanReport.gain.crestFactorDb).toBeGreaterThan(clipReport.gain.crestFactorDb);
    expect(clipReport.gain.compressionIndex).toBeGreaterThan(cleanReport.gain.compressionIndex);
    expect(["crunch", "high-gain"]).toContain(clipReport.gain.category);
  });
});

describe("Preset Matching Engine (/matching)", () => {
  it("generates a Zod-valid NUX Trident preset + reasons in under 15 seconds", async () => {
    const demo = generateSyntheticDemoClip(SR);
    const t0 = performance.now();
    const report = await analyzeAudioBuffer(demo.samples, demo.sampleRate, {
      fileName: "Demo_Rock_Crunch_360ms.wav",
    });
    const result = generatePresetFromAnalysis(report, 3);
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThan(15000);
    expect(() => PresetSchema.parse(result.preset)).not.toThrow();
    expect(result.preset.slot).toBe(3);
    expect(result.reasons.length).toBeGreaterThanOrEqual(4);
    expect(result.honestyDisclaimer.toLowerCase()).toContain("approximation");
    expect(result.confidenceScore).toBeGreaterThan(0);
    expect(result.confidenceScore).toBeLessThanOrEqual(100);
  });
});
