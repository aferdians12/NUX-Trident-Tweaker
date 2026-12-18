export interface ProcessedIrResult {
  buffer: ArrayBuffer;
  hash: string;
  originalSizeBytes: number;
  sizeBytes: number;
  durationMs: number;
  sampleRate: number;
}

const MAX_IR_BYTES = 512 * 1024; // 512 KB Supabase Storage limit
const MAX_IR_SAMPLES = 4096;
const SILENCE_THRESHOLD = 1e-4;

function validateRiffWaveHeader(bytes: Uint8Array): void {
  if (bytes.byteLength < 44) {
    throw new Error("Invalid WAV file: file is too small.");
  }
  const ascii = (offset: number, len: number) =>
    String.fromCharCode(...bytes.slice(offset, offset + len));
  if (ascii(0, 4) !== "RIFF" || ascii(8, 4) !== "WAVE") {
    throw new Error("Invalid WAV file: missing RIFF/WAVE header.");
  }
}

function encodeMonoPcm16Wav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numSamples = samples.length;
  const dataBytes = numSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // Byte rate
  view.setUint16(32, 2, true); // Block align
  view.setUint16(34, 16, true); // 16-bit
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
    offset += 2;
  }

  return buffer;
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Validates a Custom IR .wav file, converts to mono, trims trailing silence,
 * caps length at 4096 samples (48kHz target or native 44.1kHz), encodes compact
 * 16-bit PCM WAV, enforces <= 512 KB, and computes SHA-256 for deduplication.
 */
export async function processIrWavFile(file: File): Promise<ProcessedIrResult> {
  if (!file.name.toLowerCase().endsWith(".wav")) {
    throw new Error("Only .wav files are supported for Custom IRs.");
  }

  const rawBuffer = await file.arrayBuffer();
  const originalSizeBytes = rawBuffer.byteLength;
  validateRiffWaveHeader(new Uint8Array(rawBuffer));

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Web Audio API is unavailable in this environment.");
  }

  const ctx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => {});
  }

  // Mix down to mono
  const channelCount = decoded.numberOfChannels;
  const rawLen = decoded.length;
  const mono = new Float32Array(rawLen);
  for (let ch = 0; ch < channelCount; ch += 1) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < rawLen; i += 1) {
      mono[i] += data[i] / channelCount;
    }
  }

  // Resample to 48kHz unless already 44.1kHz or 48kHz
  let targetRate = decoded.sampleRate;
  let working = mono;
  if (targetRate !== 44100 && targetRate !== 48000) {
    targetRate = 48000;
    const targetLen = Math.max(1, Math.round((mono.length * targetRate) / decoded.sampleRate));
    const offline = new OfflineAudioContext(1, targetLen, targetRate);
    const srcBuf = offline.createBuffer(1, mono.length, decoded.sampleRate);
    srcBuf.copyToChannel(mono, 0);
    const src = offline.createBufferSource();
    src.buffer = srcBuf;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    working = rendered.getChannelData(0);
  }

  // Trim trailing silence
  let endIdx = working.length;
  while (endIdx > 64 && Math.abs(working[endIdx - 1]) < SILENCE_THRESHOLD) {
    endIdx -= 1;
  }

  // Cap at MAX_IR_SAMPLES (4096)
  const finalLen = Math.min(endIdx, MAX_IR_SAMPLES);
  const trimmed = working.subarray(0, finalLen);

  const wavBuffer = encodeMonoPcm16Wav(trimmed, targetRate);
  if (wavBuffer.byteLength > MAX_IR_BYTES) {
    throw new Error(
      `Processed IR is ${(wavBuffer.byteLength / 1024).toFixed(1)} KB, which exceeds the 512 KB limit.`,
    );
  }

  const hash = await computeSha256Hex(wavBuffer);
  return {
    buffer: wavBuffer,
    hash,
    originalSizeBytes,
    sizeBytes: wavBuffer.byteLength,
    durationMs: Number(((finalLen / targetRate) * 1000).toFixed(1)),
    sampleRate: targetRate,
  };
}
