import { describe, expect, it } from "vitest";
import {
  applyValidatedParam,
  clonePreset,
  createBlankPreset,
  PresetSchema,
} from "@core/index";
import {
  generateTestSignal,
  MockAudioSimulator,
  MockDeviceAdapter,
  simulateTridentPresetAudio,
  TridentMidiAdapter,
} from "@device/index";
import {
  computeSpectralDistance,
  measureAudioLevels,
} from "@analysis/index";
import {
  enforceHardOutputLimits,
  HARD_MAX_AMP_OUTPUT,
  HARD_MAX_PATCH_LEVEL,
  runClosedLoopToneMatch,
} from "@matching/index";

describe("LUFS-Normalized Spectral & MFCC Distance (/analysis/spectral-distance)", () => {
  const sr = 44100;
  const baseSig = generateTestSignal("di-riff", sr, 0.8);

  it("is invariant to pure volume/gain differences after LUFS normalization", () => {
    const quieter = new Float32Array(baseSig.length);
    const louder = new Float32Array(baseSig.length);
    for (let i = 0; i < baseSig.length; i++) {
      quieter[i] = baseSig[i] * 0.25; // -12 dB
      louder[i] = baseSig[i] * 1.6;   // +4 dB
    }

    const cmp = computeSpectralDistance(quieter, louder, sr);
    expect(cmp.lsdDb).toBeLessThan(0.05);
    expect(cmp.mfccDistance).toBeLessThan(0.05);
    expect(cmp.matchPercent).toBeGreaterThan(99);
    expect(Math.abs(cmp.targetLufs - cmp.currentLufs)).toBeGreaterThan(10);
  });

  it("detects spectral difference between distinct EQ curves and detects clipping", () => {
    const flatPreset = createBlankPreset(0, "Flat");
    flatPreset.blocks.EQ.enabled = true;

    const sculptedPreset = clonePreset(flatPreset);
    sculptedPreset.blocks.EQ = applyValidatedParam(sculptedPreset.blocks.EQ, "knob1", 85).nextBlock;
    sculptedPreset.blocks.EQ = applyValidatedParam(sculptedPreset.blocks.EQ, "knob4", 15).nextBlock;
    sculptedPreset.blocks.EQ = applyValidatedParam(sculptedPreset.blocks.EQ, "knob6", 90).nextBlock;

    const a1 = simulateTridentPresetAudio(baseSig, flatPreset, sr);
    const a2 = simulateTridentPresetAudio(baseSig, sculptedPreset, sr);

    const same = computeSpectralDistance(a1, a1, sr);
    expect(same.combinedDistance).toBe(0);
    expect(same.matchPercent).toBe(100);

    const diff = computeSpectralDistance(a1, a2, sr);
    expect(diff.lsdDb).toBeGreaterThan(2.0);
    expect(diff.mfccDistance).toBeGreaterThan(0.3);
    expect(diff.matchPercent).toBeLessThan(90);

    // Clipping detection
    const clipped = new Float32Array(1024).fill(0.995);
    const levels = measureAudioLevels(clipped, sr);
    expect(levels.isClipping).toBe(true);
    expect(levels.status).toBe("clipping");
  });
});

describe("Closed-Loop Tone Matching Optimizer (/matching/closed-loop-optimizer)", () => {
  it("enforces hard output-level safety caps", () => {
    const hot = createBlankPreset(0, "TooHot");
    hot.patchLevel = 100;
    const safe = enforceHardOutputLimits(hot);
    expect(safe.patchLevel).toBeLessThanOrEqual(HARD_MAX_PATCH_LEVEL);
    expect(HARD_MAX_AMP_OUTPUT).toBeLessThanOrEqual(75);
    expect(() => PresetSchema.parse(safe)).not.toThrow();
  });

  it("measurably reduces spectral distance in Mock mode and creates a pre-loop backup", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    await adapter.connect();
    const audioIO = new MockAudioSimulator(44100);
    const testSignal = generateTestSignal("di-riff", 44100, 0.7);

    const initialPreset = await adapter.readPreset(0);
    initialPreset.blocks.EQ.enabled = true;

    // Build a target tone with strong mid-scoop & bright upper-mids
    const targetPreset = clonePreset(initialPreset);
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob1", 80).nextBlock;
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob4", 15).nextBlock;
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob6", 88).nextBlock;
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob7", 82).nextBlock;
    const targetAudio = simulateTridentPresetAudio(testSignal, targetPreset, 44100);

    const result = await runClosedLoopToneMatch({
      adapter,
      audioIO,
      initialPreset,
      targetAudio,
      testSignal,
      strategy: "bayesian",
      maxIterations: 12,
      groups: { ampTone: false, eq: true, cab: false, reverb: false },
      seed: 123,
    });

    expect(["completed", "converged"]).toContain(result.status);
    expect(result.backupRecord).not.toBeNull();
    expect(result.iterations.length).toBeGreaterThanOrEqual(4);
    expect(result.bestDistance).toBeLessThan(result.initialDistance);
    expect(result.bestMatchPercent).toBeGreaterThan(result.initialMatchPercent);
    expect(() => PresetSchema.parse(result.bestPreset)).not.toThrow();
  });

  it("aborts immediately on clipping and restores the original preset", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    await adapter.connect();
    const audioIO = new MockAudioSimulator(44100);
    audioIO.setForceClipping(true);

    const initialPreset = await adapter.readPreset(0);
    const testSignal = generateTestSignal("di-riff", 44100, 0.5);
    const targetAudio = simulateTridentPresetAudio(testSignal, initialPreset, 44100);

    const result = await runClosedLoopToneMatch({
      adapter,
      audioIO,
      initialPreset,
      targetAudio,
      testSignal,
      maxIterations: 8,
    });

    expect(result.status).toBe("aborted-clipping");
    expect(result.reason.toLowerCase()).toContain("clipping");
    const restored = await adapter.readPreset(0);
    expect(restored.name).toBe(initialPreset.name);
  });

  it("stops cleanly when AbortSignal is triggered mid-loop", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    await adapter.connect();
    const audioIO = new MockAudioSimulator(44100);

    const initialPreset = await adapter.readPreset(0);
    initialPreset.blocks.EQ.enabled = true;
    const targetPreset = clonePreset(initialPreset);
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob1", 90).nextBlock;
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob4", 10).nextBlock;
    targetPreset.blocks.EQ = applyValidatedParam(targetPreset.blocks.EQ, "knob6", 90).nextBlock;
    const testSignal = generateTestSignal("di-riff", 44100, 0.4);
    const targetAudio = simulateTridentPresetAudio(testSignal, targetPreset, 44100);

    const controller = new AbortController();
    const result = await runClosedLoopToneMatch({
      adapter,
      audioIO,
      initialPreset,
      targetAudio,
      testSignal,
      maxIterations: 15,
      signal: controller.signal,
      onIteration: (rec) => {
        if (rec.iteration === 2) controller.abort();
      },
    });

    expect(result.status).toBe("stopped-by-user");
    expect(result.iterations.length).toBeLessThanOrEqual(3);
  });

  it("refuses writes when adapter is in Phase A Read-Only mode", async () => {
    const readOnlyAdapter = new TridentMidiAdapter();
    const audioIO = new MockAudioSimulator(44100);
    const preset = createBlankPreset(0, "ROTest");
    const testSignal = generateTestSignal("di-riff", 44100, 0.4);

    const result = await runClosedLoopToneMatch({
      adapter: readOnlyAdapter,
      audioIO,
      initialPreset: preset,
      targetAudio: testSignal,
      testSignal,
    });

    expect(result.status).toBe("aborted-error");
    expect(result.reason).toContain("Read-Only");
    expect(result.iterations.length).toBe(0);
  });
});
