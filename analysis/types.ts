import { z } from "zod";

export const GainCategorySchema = z.enum(["clean", "edge", "crunch", "high-gain"]);
export type GainCategory = z.infer<typeof GainCategorySchema>;

export const ModulationTypeSchema = z.enum([
  "none",
  "tremolo",
  "chorus",
  "phaser",
  "flanger",
]);
export type ModulationType = z.infer<typeof ModulationTypeSchema>;

export interface OctaveBandPoint {
  centerHz: number;
  label: string;
  db: number;
  relativeDb: number;
}

export interface SpectrumAnalysis {
  thirdOctaveBands: OctaveBandPoint[];
  spectralCentroidHz: number;
  spectralRolloffHz: number;
  spectralTiltDbPerOct: number;
}

export interface GainAnalysis {
  rmsDb: number;
  peakDb: number;
  crestFactorDb: number;
  harmonicRatio: number;
  compressionIndex: number; // 0 (very dynamic) .. 1 (heavily compressed/saturated)
  category: GainCategory;
  confidence: number; // 0..1
}

export interface ReverbAnalysis {
  detected: boolean;
  rt60Sec: number;
  wetness: number; // 0..1
  confidence: number;
}

export interface DelayAnalysis {
  detected: boolean;
  tapTimeMs: number | null;
  bpmEstimate: number | null;
  subdivision: string | null;
  feedbackEstimate: number; // 0..1
  confidence: number;
}

export interface ModulationAnalysis {
  detected: boolean;
  type: ModulationType;
  lfoRateHz: number | null;
  lfoDepth: number; // 0..1
  confidence: number;
}

export interface StemSeparationInfo {
  applied: boolean;
  provider: string;
  note: string;
}

export interface AudioAnalysisReport {
  fileName: string;
  durationSec: number;
  sampleRate: number;
  analysisTimeMs: number;
  waveformPeaks: number[]; // downsampled 0..1 peaks for UI preview
  spectrum: SpectrumAnalysis;
  gain: GainAnalysis;
  reverb: ReverbAnalysis;
  delay: DelayAnalysis;
  modulation: ModulationAnalysis;
  stemSeparation: StemSeparationInfo;
  overallConfidence: number; // 0..1
  warnings: string[];
}
