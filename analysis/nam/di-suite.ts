/**
 * Bundled self-generated, 100% royalty-free DI guitar test suite for fair NAM vs Trident
 * comparison. Contains four musical articulations:
 *   1. Clean open chords (broad harmonic spread)
 *   2. Single-note phrase (midrange transient & sustain)
 *   3. Palm-muted low-end chugs (tight low-frequency attack)
 *   4. High-register lead line (upper-harmonic saturation & fizz test)
 */
export interface NamDiSuite {
  sampleRate: number;
  durationSec: number;
  samples: Float32Array;
  segments: Array<{ name: string; startSec: number; endSec: number }>;
}

export function generateNamDiTestSuite(sampleRate = 48000, segmentDurationSec = 0.45): NamDiSuite {
  const segLen = Math.floor(sampleRate * segmentDurationSec);
  const totalLen = segLen * 4;
  const out = new Float32Array(totalLen);

  // Segment 1: Clean open E-minor/A-minor9 chord strum
  const chordFreqs = [82.41, 123.47, 164.81, 246.94, 329.63, 392.0];
  for (let i = 0; i < segLen; i++) {
    const t = i / sampleRate;
    const attack = Math.min(1, t / 0.012);
    const decay = Math.exp(-t * 2.2);
    let s = 0;
    for (let n = 0; n < chordFreqs.length; n++) {
      const f = chordFreqs[n];
      for (let h = 1; h <= 6; h++) {
        s += (1 / Math.pow(h, 0.9)) * Math.sin(2 * Math.PI * f * h * t + n * 0.5);
      }
    }
    out[i] = (s / 18) * attack * (0.2 + 0.8 * decay) * 0.55;
  }

  // Segment 2: Single-note midrange arpeggio (A3 -> C4 -> D4 -> E4)
  const singleNotes = [220.0, 261.63, 293.66, 329.63];
  const noteLen = Math.floor(segLen / singleNotes.length);
  for (let i = 0; i < segLen; i++) {
    const idx = Math.min(singleNotes.length - 1, Math.floor(i / noteLen));
    const localT = (i - idx * noteLen) / sampleRate;
    const f0 = singleNotes[idx];
    const env = Math.min(1, localT / 0.005) * Math.exp(-localT * 5.0);
    let s = 0;
    for (let h = 1; h <= 7; h++) {
      s += (1 / Math.pow(h, 0.8)) * Math.sin(2 * Math.PI * f0 * h * localT + h * 0.15);
    }
    out[segLen + i] = (s / 5.5) * env * 0.6;
  }

  // Segment 3: Tight palm-muted E2/B2 power-chord chugs (4 muted hits)
  const chugLen = Math.floor(segLen / 4);
  for (let i = 0; i < segLen; i++) {
    const localT = (i % chugLen) / sampleRate;
    const env = Math.min(1, localT / 0.003) * Math.exp(-localT * 24.0);
    let s = 0;
    for (const f0 of [82.41, 123.47, 164.81]) {
      for (let h = 1; h <= 5; h++) {
        s += (1 / Math.pow(h, 0.75)) * Math.sin(2 * Math.PI * f0 * h * localT);
      }
    }
    out[segLen * 2 + i] = (s / 8.5) * env * 0.72;
  }

  // Segment 4: High-register lead bend/vibrato (E5 ~ 659 Hz -> F#5 ~ 740 Hz)
  for (let i = 0; i < segLen; i++) {
    const t = i / sampleRate;
    const env = Math.min(1, t / 0.008) * (0.4 + 0.6 * Math.exp(-t * 1.4));
    const vibrato = 1 + 0.008 * Math.sin(2 * Math.PI * 5.8 * t);
    const f0 = (659.25 + 80.0 * Math.min(1, t / 0.18)) * vibrato;
    let s = 0;
    for (let h = 1; h <= 6; h++) {
      s += (1 / Math.pow(h, 0.95)) * Math.sin(2 * Math.PI * f0 * h * t);
    }
    out[segLen * 3 + i] = (s / 5.2) * env * 0.58;
  }

  return {
    sampleRate,
    durationSec: totalLen / sampleRate,
    samples: out,
    segments: [
      { name: "Clean Chords", startSec: 0, endSec: segmentDurationSec },
      { name: "Single Notes", startSec: segmentDurationSec, endSec: segmentDurationSec * 2 },
      { name: "Palm Mutes", startSec: segmentDurationSec * 2, endSec: segmentDurationSec * 3 },
      { name: "Lead Line", startSec: segmentDurationSec * 3, endSec: segmentDurationSec * 4 },
    ],
  };
}
