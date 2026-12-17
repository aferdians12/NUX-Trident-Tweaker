import { getModelParameters, Preset } from "@core/index";
import { AudioLevelMetrics, measureAudioLevels } from "@analysis/index";

export interface AudioDeviceInfo {
  deviceId: string;
  label: string;
  kind: "audioinput" | "audiooutput";
  isLikelyTrident: boolean;
}

export interface CalibrationResult {
  metrics: AudioLevelMetrics;
  passed: boolean;
  message: string;
  sampleRate: number;
}

export type TestSignalKind = "di-riff" | "pink-sweep";

export interface AudioIOAdapter {
  readonly mode: "mock" | "hardware";
  readonly sampleRate: number;
  listDevices(): Promise<{ inputs: AudioDeviceInfo[]; outputs: AudioDeviceInfo[] }>;
  calibrate(preset: Preset, inputDeviceId?: string): Promise<CalibrationResult>;
  captureWithSignal(
    testSignal: Float32Array,
    preset: Preset,
    options?: { inputDeviceId?: string; outputDeviceId?: string; liveMode?: boolean }
  ): Promise<Float32Array>;
  stop(): void;
}

/**
 * Generate a realistic harmonic guitar-like DI test riff (A2 power chord + strummed harmonics)
 * or pink-ish broadband sweep for spectral calibration & closed-loop matching.
 */
export function generateTestSignal(
  kind: TestSignalKind = "di-riff",
  sampleRate = 44100,
  durationSec = 1.2
): Float32Array {
  const len = Math.floor(sampleRate * durationSec);
  const out = new Float32Array(len);

  if (kind === "pink-sweep") {
    // Deterministic multi-sine broadband comb covering 70 Hz .. 8 kHz
    const freqs = [
      75, 110, 155, 220, 310, 440, 620, 880, 1240, 1760, 2480, 3520, 4960, 7000,
    ];
    for (let i = 0; i < len; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t * 20) * Math.min(1, (durationSec - t) * 20);
      let s = 0;
      for (let fIdx = 0; fIdx < freqs.length; fIdx++) {
        const f = freqs[fIdx];
        const weight = 1 / Math.sqrt(f / 110); // pink slope (-3 dB/oct)
        s += weight * Math.sin(2 * Math.PI * f * t + fIdx * 0.7);
      }
      out[i] = (s / 5.5) * env * 0.45;
    }
    return out;
  }

  // "di-riff": Two-chord guitar DI phrase (A2 + E3 + A3 + C#4, then D3 + A3 + D4 + F#4)
  // with rich upper harmonics (1..8) and realistic pick-attack envelopes.
  const notes1 = [110, 164.81, 220, 277.18];
  const notes2 = [146.83, 220, 293.66, 369.99];
  const half = Math.floor(len / 2);

  for (let i = 0; i < len; i++) {
    const isSecond = i >= half;
    const localI = isSecond ? i - half : i;
    const t = localI / sampleRate;
    const notes = isSecond ? notes2 : notes1;
    const attack = Math.min(1, t / 0.008);
    const decay = Math.exp(-t * 2.1);
    const env = attack * (0.25 + 0.75 * decay);

    let sum = 0;
    for (let n = 0; n < notes.length; n++) {
      const f0 = notes[n];
      for (let h = 1; h <= 7; h++) {
        const harmWeight = 1 / Math.pow(h, 0.85);
        sum += harmWeight * Math.sin(2 * Math.PI * f0 * h * t + n * 0.4 + h * 0.2);
      }
    }
    out[i] = (sum / 11) * env * 0.55;
  }
  return out;
}

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function peakingEq(sampleRate: number, freqHz: number, q: number, gainDb: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  const b0 = 1 + alpha * A;
  const b1 = -2 * cosW;
  const b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha / A;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function lowPassBiquad(sampleRate: number, freqHz: number, q = 0.707): Biquad {
  const w0 = (2 * Math.PI * Math.min(freqHz, sampleRate * 0.45)) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  const b0 = (1 - cosW) / 2;
  const b1 = 1 - cosW;
  const b2 = (1 - cosW) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function highPassBiquad(sampleRate: number, freqHz: number, q = 0.707): Biquad {
  const w0 = (2 * Math.PI * Math.max(20, Math.min(freqHz, sampleRate * 0.45))) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  const b0 = (1 + cosW) / 2;
  const b1 = -(1 + cosW);
  const b2 = (1 + cosW) / 2;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function runBiquad(input: Float32Array, c: Biquad): Float32Array {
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

function readParamByLabel(
  preset: Preset,
  blockId: "AMP" | "EQ" | "CAB" | "RVB",
  labelMatchers: RegExp[],
  fallback = 50
): number {
  const block = preset.blocks[blockId];
  const specs = getModelParameters(blockId, block.modelId);
  for (const matcher of labelMatchers) {
    const found = specs.find((s) => matcher.test(s.label));
    if (found && typeof block.params[found.key] === "number") {
      return block.params[found.key];
    }
  }
  return fallback;
}

/**
 * Pure-TS parametric DSP model simulating a NUX Trident signal chain (AMP saturation +
 * 3-band/presence tone stack, 7-band parametric EQ, CAB low/high cut, RVB comb tail,
 * and patchLevel output stage) so closed-loop optimization can be tested deterministically
 * without hardware.
 */
export function simulateTridentPresetAudio(
  inputSignal: Float32Array,
  preset: Preset,
  sampleRate = 44100
): Float32Array {
  let buf: Float32Array = new Float32Array(inputSignal);

  // 1. AMP block: saturation + tone stack
  if (preset.blocks.AMP.enabled) {
    const gain = readParamByLabel(preset, "AMP", [/gain/i, /drive/i, /normal/i], 50);
    const bass = readParamByLabel(preset, "AMP", [/bass/i], 50);
    const mid = readParamByLabel(preset, "AMP", [/mid/i], 50);
    const treble = readParamByLabel(preset, "AMP", [/treb/i, /tone/i], 50);
    const presence = readParamByLabel(preset, "AMP", [/pres/i, /bright/i, /cut/i], 50);

    // Pre-clipping drive (1.0 .. 11.0x)
    const drive = 1 + (gain / 100) * 10;
    const normFactor = 1 / Math.tanh(drive * 0.55);
    const sat = new Float32Array(buf.length);
    for (let i = 0; i < buf.length; i++) {
      sat[i] = Math.tanh(buf[i] * drive) * normFactor * 0.55;
    }
    buf = sat;

    // Tone stack peaking filters (-8..+8 dB)
    const bassDb = ((bass - 50) / 50) * 8;
    const midDb = ((mid - 50) / 50) * 8;
    const trebDb = ((treble - 50) / 50) * 8;
    const presDb = ((presence - 50) / 50) * 6;

    if (Math.abs(bassDb) > 0.05) buf = runBiquad(buf, peakingEq(sampleRate, 130, 0.9, bassDb));
    if (Math.abs(midDb) > 0.05) buf = runBiquad(buf, peakingEq(sampleRate, 700, 1.0, midDb));
    if (Math.abs(trebDb) > 0.05) buf = runBiquad(buf, peakingEq(sampleRate, 2600, 0.9, trebDb));
    if (Math.abs(presDb) > 0.05) buf = runBiquad(buf, peakingEq(sampleRate, 5200, 1.0, presDb));
  }

  // 2. CAB block: speaker resonance + low-cut / high-cut
  if (preset.blocks.CAB.enabled) {
    const lowCutParam = readParamByLabel(preset, "CAB", [/low\s*cut/i, /hpf/i, /knob 2/i], 20);
    const highCutParam = readParamByLabel(preset, "CAB", [/high\s*cut/i, /lpf/i, /knob 3/i], 65);

    const lowCutHz = 45 + (lowCutParam / 100) * 240; // 45..285 Hz
    const highCutHz = 2200 + (highCutParam / 100) * 5800; // 2.2..8.0 kHz

    buf = runBiquad(buf, highPassBiquad(sampleRate, lowCutHz, 0.707));
    buf = runBiquad(buf, lowPassBiquad(sampleRate, highCutHz, 0.85));
  }

  // 3. EQ block: 7-band parametric EQ (100, 200, 400, 800, 1600, 3200, 6400 Hz)
  if (preset.blocks.EQ.enabled) {
    const eqFreqs = [100, 200, 400, 800, 1600, 3200, 6400];
    const eqParams = preset.blocks.EQ.params;
    for (let idx = 0; idx < eqFreqs.length; idx++) {
      const key = `knob${idx + 1}`;
      const val = typeof eqParams[key] === "number" ? eqParams[key] : 50;
      const gainDb = ((val - 50) / 50) * 10; // -10..+10 dB
      if (Math.abs(gainDb) > 0.05) {
        buf = runBiquad(buf, peakingEq(sampleRate, eqFreqs[idx], 1.4, gainDb));
      }
    }
  }

  // 4. RVB block: lightweight multi-tap reverb tail
  if (preset.blocks.RVB.enabled) {
    const mix = readParamByLabel(preset, "RVB", [/mix/i, /level/i, /knob 1/i], 25) / 100;
    const decay = readParamByLabel(preset, "RVB", [/decay/i, /time/i, /knob 2/i], 45) / 100;
    if (mix > 0.01) {
      const out = new Float32Array(buf.length);
      const taps = [
        Math.floor(sampleRate * 0.029),
        Math.floor(sampleRate * 0.043),
        Math.floor(sampleRate * 0.067),
      ];
      const fb = 0.25 + decay * 0.45;
      for (let i = 0; i < buf.length; i++) {
        let wet = 0;
        for (let t = 0; t < taps.length; t++) {
          const idx = i - taps[t];
          if (idx >= 0) wet += (buf[idx] + out[idx] * fb) / taps.length;
        }
        out[i] = buf[i] * (1 - mix * 0.4) + wet * mix * 0.55;
      }
      buf = out;
    }
  }

  // 5. Patch Level output scaling (hard-capped against NaN/Inf)
  const levelScale = Math.max(0.05, (preset.patchLevel / 50) * 0.72);
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i] * levelScale;
    buf[i] = Number.isFinite(v) ? v : 0;
  }
  return buf;
}

/**
 * Mock Audio I/O simulator for closed-loop testing without hardware.
 */
export class MockAudioSimulator implements AudioIOAdapter {
  readonly mode = "mock" as const;
  readonly sampleRate: number;
  private forceClip = false;

  constructor(sampleRate = 44100) {
    this.sampleRate = sampleRate;
  }

  setForceClipping(clip: boolean): void {
    this.forceClip = clip;
  }

  async listDevices(): Promise<{ inputs: AudioDeviceInfo[]; outputs: AudioDeviceInfo[] }> {
    return {
      inputs: [
        {
          deviceId: "mock-trident-in",
          label: "Mock NUX Trident USB Audio (Simulated)",
          kind: "audioinput",
          isLikelyTrident: true,
        },
      ],
      outputs: [
        {
          deviceId: "mock-trident-out",
          label: "Mock NUX Trident USB Return (Simulated)",
          kind: "audiooutput",
          isLikelyTrident: true,
        },
      ],
    };
  }

  async calibrate(preset: Preset): Promise<CalibrationResult> {
    const sig = generateTestSignal("di-riff", this.sampleRate, 0.8);
    const out = await this.captureWithSignal(sig, preset);
    const metrics = measureAudioLevels(out, this.sampleRate);
    const passed = metrics.status === "ok";
    const message =
      metrics.status === "clipping"
        ? `Input clipping detected (${metrics.peakDbfs} dBFS). Lower Trident output / patch level.`
        : metrics.status === "too-quiet"
          ? `Signal too quiet (${metrics.lufs} LUFS). Increase input gain or check routing.`
          : `Calibrated OK (${metrics.lufs} LUFS, peak ${metrics.peakDbfs} dBFS).`;
    return { metrics, passed, message, sampleRate: this.sampleRate };
  }

  async captureWithSignal(testSignal: Float32Array, preset: Preset): Promise<Float32Array> {
    const out = simulateTridentPresetAudio(testSignal, preset, this.sampleRate);
    if (this.forceClip) {
      for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i] * 8));
    }
    return out;
  }

  stop(): void {
    // Stateless in mock mode
  }
}

/**
 * Browser Web Audio API adapter for capturing the real NUX Trident USB audio stream
 * and playing a test DI riff / sweep into it.
 */
export class WebAudioTridentIO implements AudioIOAdapter {
  readonly mode = "hardware" as const;
  readonly sampleRate = 44100;
  private activeStream: MediaStream | null = null;
  private activeContext: AudioContext | null = null;

  async listDevices(): Promise<{ inputs: AudioDeviceInfo[]; outputs: AudioDeviceInfo[] }> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) {
      return { inputs: [], outputs: [] };
    }
    const devices = await navigator.mediaDevices.enumerateDevices();
    const inputs: AudioDeviceInfo[] = [];
    const outputs: AudioDeviceInfo[] = [];
    for (const d of devices) {
      const label = d.label || `${d.kind} (${d.deviceId.slice(0, 6)})`;
      const isLikelyTrident = /trident|nux|nme-5/i.test(label);
      if (d.kind === "audioinput") {
        inputs.push({ deviceId: d.deviceId, label, kind: "audioinput", isLikelyTrident });
      } else if (d.kind === "audiooutput") {
        outputs.push({ deviceId: d.deviceId, label, kind: "audiooutput", isLikelyTrident });
      }
    }
    return { inputs, outputs };
  }

  async calibrate(preset: Preset, inputDeviceId?: string): Promise<CalibrationResult> {
    const probe = generateTestSignal("di-riff", this.sampleRate, 0.8);
    const captured = await this.captureWithSignal(probe, preset, { inputDeviceId });
    const metrics = measureAudioLevels(captured, this.sampleRate);
    const passed = metrics.status === "ok";
    const message =
      metrics.status === "clipping"
        ? `Hardware input clipping (${metrics.peakDbfs} dBFS). Reduce Trident USB level.`
        : metrics.status === "too-quiet"
          ? `Hardware signal too quiet (${metrics.lufs} LUFS). Verify Trident USB audio input.`
          : `Hardware calibrated (${metrics.lufs} LUFS, peak ${metrics.peakDbfs} dBFS).`;
    return { metrics, passed, message, sampleRate: this.sampleRate };
  }

  async captureWithSignal(
    testSignal: Float32Array,
    _preset: Preset,
    options?: { inputDeviceId?: string; outputDeviceId?: string; liveMode?: boolean }
  ): Promise<Float32Array> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Web Audio getUserMedia is not available in this environment.");
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: options?.inputDeviceId ? { exact: options.inputDeviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
    });
    this.activeStream = stream;

    const ctx = new AudioContext({ sampleRate: this.sampleRate });
    this.activeContext = ctx;

    try {
      const durationMs = Math.max(400, Math.round((testSignal.length / this.sampleRate) * 1000));
      const chunks: Float32Array[] = [];

      const source = ctx.createMediaStreamSource(stream);
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (ev) => {
        const ch = ev.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(ch));
      };
      source.connect(processor);
      processor.connect(ctx.destination);

      // Play test signal into output unless user chose live play
      if (!options?.liveMode) {
        const audioBuf = ctx.createBuffer(1, testSignal.length, this.sampleRate);
        audioBuf.copyToChannel(new Float32Array(testSignal), 0);
        const player = ctx.createBufferSource();
        player.buffer = audioBuf;
        player.connect(ctx.destination);
        player.start();
      }

      await new Promise((resolve) => setTimeout(resolve, durationMs + 120));

      processor.disconnect();
      source.disconnect();

      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let offset = 0;
      for (const c of chunks) {
        merged.set(c, offset);
        offset += c.length;
      }
      return merged;
    } finally {
      this.stop();
    }
  }

  stop(): void {
    if (this.activeStream) {
      for (const track of this.activeStream.getTracks()) track.stop();
      this.activeStream = null;
    }
    if (this.activeContext) {
      void this.activeContext.close();
      this.activeContext = null;
    }
  }
}
