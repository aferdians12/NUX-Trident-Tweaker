/**
 * Pure TypeScript WAV parser, validator, and IR preparation utility.
 * Never mutates the original buffer; outputs a fresh prepared 48 kHz Mono 24-bit WAV
 * for export/audition. Hardware SysEx IR upload (0x10/0x6A) remains UNVERIFIED.
 */

export const TARGET_IR_SAMPLE_RATE = 48000;
export const TARGET_IR_MAX_SAMPLES = 2048; // Matches 8192 B / 4 B or standard 42.67 ms @ 48 kHz

export interface ParsedWavInfo {
  sampleRate: number;
  bitDepth: number;
  channels: number;
  audioFormat: number; // 1 = PCM, 3 = IEEE float
  sampleCountPerChannel: number;
  durationMs: number;
  peakLinear: number;
  peakDb: number;
  monoSamples: Float32Array;
}

export interface PreparedIrResult {
  wavBytes: Uint8Array;
  samples: Float32Array;
  sampleRate: number;
  bitDepth: number;
  channels: number;
  durationMs: number;
  peakDb: number;
  spectrumBins: number[]; // 16 normalized dB bins [0..1]
  hash: string;
}

export function sanitizeIrName(raw: string): string {
  const cleaned = raw
    .replace(/\.[^/.]+$/, "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
  return (cleaned || "User_IR").slice(0, 32);
}

export function computeIrHash(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[i] + ((h2 << 6) >>> 0) + (h2 >>> 2);
    h2 = h2 >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function parseWavBuffer(bytes: Uint8Array): ParsedWavInfo {
  if (bytes.byteLength < 44) {
    throw new Error("Invalid WAV file: file is too small (< 44 bytes).");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (off: number) =>
    String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);

  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    throw new Error("Invalid WAV file: missing RIFF/WAVE header.");
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = tag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;

    if (chunkId === "fmt ") {
      if (chunkSize < 16 || bodyStart + 16 > bytes.byteLength) {
        throw new Error("Corrupt WAV file: truncated fmt chunk.");
      }
      audioFormat = view.getUint16(bodyStart, true);
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitDepth = view.getUint16(bodyStart + 14, true);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, bytes.byteLength - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!sampleRate || !channels || !bitDepth) {
    throw new Error("Corrupt WAV file: missing fmt chunk.");
  }
  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(`Unsupported WAV format (${audioFormat}): only uncompressed PCM or IEEE Float is supported.`);
  }
  if (channels < 1 || channels > 2) {
    throw new Error(`Unsupported channel count (${channels}): only Mono or Stereo WAV files are supported.`);
  }
  if (bitDepth !== 16 && bitDepth !== 24 && bitDepth !== 32) {
    throw new Error(`Unsupported bit depth (${bitDepth}-bit): only 16, 24, or 32-bit WAV is supported.`);
  }
  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error("Corrupt WAV file: missing or empty data chunk.");
  }

  const bytesPerSample = bitDepth / 8;
  const frameSize = bytesPerSample * channels;
  const frameCount = Math.floor(dataSize / frameSize);
  if (frameCount === 0) {
    throw new Error("Corrupt WAV file: contains zero audio frames.");
  }

  const mono = new Float32Array(frameCount);
  let peak = 0;

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const p = dataOffset + i * frameSize + ch * bytesPerSample;
      let sample = 0;
      if (audioFormat === 3 && bitDepth === 32) {
        sample = view.getFloat32(p, true);
      } else if (bitDepth === 16) {
        sample = view.getInt16(p, true) / 32768;
      } else if (bitDepth === 24) {
        const b0 = bytes[p];
        const b1 = bytes[p + 1];
        const b2 = bytes[p + 2];
        const signed = (b2 & 0x80) ? (b0 | (b1 << 8) | (b2 << 16) | 0xff000000) : (b0 | (b1 << 8) | (b2 << 16));
        sample = signed / 8388608;
      } else if (bitDepth === 32) {
        sample = view.getInt32(p, true) / 2147483648;
      }
      sum += sample;
    }
    const avg = sum / channels;
    mono[i] = avg;
    const abs = Math.abs(avg);
    if (abs > peak) peak = abs;
  }

  const peakDb = peak > 1e-7 ? 20 * Math.log10(peak) : -120;
  return {
    sampleRate,
    bitDepth,
    channels,
    audioFormat,
    sampleCountPerChannel: frameCount,
    durationMs: (frameCount / sampleRate) * 1000,
    peakLinear: peak,
    peakDb,
    monoSamples: mono,
  };
}

export function resampleLinear(input: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate || input.length === 0) return input.slice();
  const ratio = srcRate / dstRate;
  const outLen = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcPos = i * ratio;
    const i0 = Math.floor(srcPos);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = srcPos - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

export function computeSpectrumBins(samples: Float32Array, binCount = 16): number[] {
  const N = Math.min(samples.length, 512);
  if (N === 0) return new Array(binCount).fill(0);
  const mags: number[] = [];
  for (let b = 0; b < binCount; b++) {
    // Log-spaced bins from ~60 Hz to 18 kHz
    const k = Math.max(1, Math.round(Math.pow(N / 2, (b + 1) / binCount)));
    let re = 0;
    let im = 0;
    const omega = (2 * Math.PI * k) / N;
    for (let n = 0; n < N; n++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (N - 1 || 1)));
      const s = samples[n] * w;
      re += s * Math.cos(omega * n);
      im -= s * Math.sin(omega * n);
    }
    const mag = Math.sqrt(re * re + im * im) / N;
    mags.push(mag);
  }
  const maxMag = Math.max(...mags, 1e-6);
  return mags.map((m) => Math.max(0.05, Math.min(1, m / maxMag)));
}

export function encodeWav24BitMono(samples: Float32Array, sampleRate = TARGET_IR_SAMPLE_RATE): Uint8Array {
  const dataSize = samples.length * 3;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) out[off + i] = str.charCodeAt(i);
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // format = 1
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 3, true);
  view.setUint16(32, 3, true); // block align
  view.setUint16(34, 24, true); // bits per sample
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const intVal = Math.round(clamped * 8388607);
    const p = 44 + i * 3;
    out[p] = intVal & 0xff;
    out[p + 1] = (intVal >> 8) & 0xff;
    out[p + 2] = (intVal >> 16) & 0xff;
  }

  return out;
}

export function prepareIrForDevice(
  parsed: ParsedWavInfo,
  options: { normalize?: boolean; maxSamples?: number; targetSampleRate?: number } = {},
): PreparedIrResult {
  const targetRate = options.targetSampleRate ?? TARGET_IR_SAMPLE_RATE;
  const maxSamples = options.maxSamples ?? TARGET_IR_MAX_SAMPLES;
  const normalize = options.normalize ?? true;

  let work = resampleLinear(parsed.monoSamples, parsed.sampleRate, targetRate);
  if (work.length > maxSamples) {
    work = work.slice(0, maxSamples);
  }

  // Apply short 5% tail fade-out to avoid truncation clicks
  const fadeLen = Math.max(8, Math.floor(work.length * 0.05));
  for (let i = 0; i < fadeLen && i < work.length; i++) {
    const idx = work.length - 1 - i;
    work[idx] *= i / fadeLen;
  }

  // Optional peak normalization to -1 dBFS (~0.891)
  let peak = 0;
  for (let i = 0; i < work.length; i++) {
    const a = Math.abs(work[i]);
    if (a > peak) peak = a;
  }
  if (normalize && peak > 1e-6) {
    const gain = 0.891 / peak;
    for (let i = 0; i < work.length; i++) {
      work[i] *= gain;
    }
    peak = 0.891;
  }

  const peakDb = peak > 1e-7 ? 20 * Math.log10(peak) : -120;
  const wavBytes = encodeWav24BitMono(work, targetRate);
  return {
    wavBytes,
    samples: work,
    sampleRate: targetRate,
    bitDepth: 24,
    channels: 1,
    durationMs: (work.length / targetRate) * 1000,
    peakDb,
    spectrumBins: computeSpectrumBins(work, 16),
    hash: computeIrHash(wavBytes),
  };
}
