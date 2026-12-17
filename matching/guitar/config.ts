/**
 * Phase 4 — Guitar Compensation Numeric Configuration
 *
 * Editable heuristic tuning constants. All raw parameter deltas and caps live ONLY here
 * (never hardcoded in compensation-rules.json or UI components).
 *
 * Scale assumes standard Trident 0..100 continuous parameters.
 */

export type MagnitudeClass = "slight" | "small" | "medium";

export interface GuitarCompensationConfig {
  /** Conservative 0-100 delta per qualitative magnitude class */
  magnitudeDeltas: Record<MagnitudeClass, number>;
  /** Hard cap on any single rule's contribution (0-100 scale) */
  maxDeltaPerRule: number;
  /** Hard cap on total accumulated compensation on any single parameter (0-100 scale) */
  maxTotalDeltaPerParam: number;
  /** Neutral reference guitar when target artist guitar is unknown */
  neutralBaseline: {
    label: string;
    pickupType: "humbucker";
    outputClass: "medium";
    voicing: "balanced";
    bodyType: "solid";
    scaleLengthMm: number;
    activeElectronics: false;
  };
}

export const GUITAR_COMPENSATION_CONFIG: GuitarCompensationConfig = {
  magnitudeDeltas: {
    slight: 4,
    small: 8,
    medium: 12,
  },
  maxDeltaPerRule: 12,
  maxTotalDeltaPerParam: 18,
  neutralBaseline: {
    label: "Generic humbucker electric",
    pickupType: "humbucker",
    outputClass: "medium",
    voicing: "balanced",
    bodyType: "solid",
    scaleLengthMm: 648,
    activeElectronics: false,
  },
};
