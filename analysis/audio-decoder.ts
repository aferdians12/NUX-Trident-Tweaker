/**
 * Browser Web Audio API decoder for WAV, MP3, FLAC, M4A files,
 * plus a synthetic guitar-like demo clip generator for instant testing.
 */

export interface DecodedAudio {
  samples: Float32Array;
  sampleRate: number;
  durationSec: number;
}

export async function decodeAudioFile(file: File): Promise<DecodedAudio> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Web Audio API is not supported in this browser.");
  }

  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const len = audioBuffer.length;
    const mono = new Float32Array(len);
    const numCh = audioBuffer.numberOfChannels;

    for (let ch = 0; ch < numCh; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        mono[i] += chData[i] / numCh;
      }
    }

    return {
      samples: mono,
      sampleRate: audioBuffer.sampleRate,
      durationSec: audioBuffer.duration,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Generates a 3.5-second synthetic rock-guitar-like reference clip (saturated chord +
 * 360ms slapback/echo + 1.4s reverb tail) for instant zero-file testing in Mock Mode.
 */
export function generateSyntheticDemoClip(sampleRate = 44100): DecodedAudio {
  const durationSec = 3.5;
  const total = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(total);

  // Power chord frequencies (E2, B2, E3, G#3) with tanh overdrive saturation + exponential decay
  const freqs = [110, 164.81, 220, 277.18, 329.63];
  const delaySamples = Math.round(0.36 * sampleRate);

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t / 0.55);
    let sig = 0;
    for (let f = 0; f < freqs.length; f++) {
      sig += Math.sin(2 * Math.PI * freqs[f] * t) / (f + 1);
    }
    // Soft-clipping overdrive adds harmonics
    const driven = Math.tanh(sig * 3.8 * env) * 0.65;
    out[i] += driven;
    // Add 360ms echo tap
    if (i >= delaySamples) {
      out[i] += out[i - delaySamples] * 0.42;
    }
  }

  // Normalize peak to 0.9
  let peak = 1e-6;
  for (let i = 0; i < total; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  for (let i = 0; i < total; i++) {
    out[i] = (out[i] / peak) * 0.9;
  }

  return { samples: out, sampleRate, durationSec };
}
