/**
 * Pluggable stem-separation interface to isolate guitar from a full mix.
 * Ships with a PassthroughStemSeparator stub; a future Python/FastAPI Demucs
 * service can implement this interface without changing the analysis pipeline.
 */

export interface StemSeparationResult {
  guitarSamples: Float32Array;
  sampleRate: number;
  applied: boolean;
  provider: string;
  note: string;
}

export interface StemSeparator {
  readonly name: string;
  isAvailable(): boolean;
  separateGuitar(samples: Float32Array, sampleRate: number): Promise<StemSeparationResult>;
}

export class PassthroughStemSeparator implements StemSeparator {
  readonly name = "Stub (No Stem Separation)";

  isAvailable(): boolean {
    return false;
  }

  async separateGuitar(samples: Float32Array, sampleRate: number): Promise<StemSeparationResult> {
    return {
      guitarSamples: samples,
      sampleRate,
      applied: false,
      provider: this.name,
      note: "Analyzing full audio track directly. For mixed songs, an isolated guitar track or future Demucs stem service improves accuracy.",
    };
  }
}
