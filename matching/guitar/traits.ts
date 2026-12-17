import type { GuitarPickupPosition } from "../../data/migrations/005_guitar_models_and_compensation";

export type BrightnessTrait = "dark" | "balanced" | "bright" | "unknown";
export type OutputTrait = "low" | "medium" | "high" | "unknown";
export type LowMidWeightTrait = "light" | "balanced" | "heavy" | "unknown";
export type NoiseTrait = "hum-prone" | "moderate" | "quiet" | "unknown";
export type SustainFeelTrait = "open" | "balanced" | "compressed" | "unknown";
export type LowEndNoteTrait = "short-warm" | "standard" | "extended-tight" | "extended-drop" | "unknown";

export interface GuitarProfileInput {
  id: string;
  label: string;
  bodyType: "solid" | "semi-hollow" | "hollow" | "acoustic-electric" | "baritone" | "multiscale" | null;
  scaleLengthMm: number | null;
  activeElectronics: boolean | null;
  strings?: number | null;
  tuning?: string | null;
  selectedPosition?: "neck" | "middle" | "bridge" | "neck+bridge" | string | null;
  pickups: GuitarPickupPosition[];
}

export interface DerivedGuitarTraits {
  id: string;
  label: string;
  brightness: BrightnessTrait;
  output: OutputTrait;
  lowMidWeight: LowMidWeightTrait;
  noise: NoiseTrait;
  sustainFeel: SustainFeelTrait;
  lowEndNote: LowEndNoteTrait;
  unknownFlags: string[];
  reasons: Record<string, string>;
}

function pickActivePickup(
  pickups: GuitarPickupPosition[],
  selectedPosition?: string | null
): GuitarPickupPosition | null {
  if (!pickups || pickups.length === 0) return null;
  if (selectedPosition) {
    const exact = pickups.find((p) => p.slot === selectedPosition);
    if (exact) return exact;
    if (selectedPosition.includes("bridge")) {
      const br = pickups.find((p) => p.slot === "bridge");
      if (br) return br;
    }
    if (selectedPosition.includes("neck")) {
      const nk = pickups.find((p) => p.slot === "neck");
      if (nk) return nk;
    }
  }
  return pickups.find((p) => p.slot === "bridge") ?? pickups[0];
}

/**
 * Derive guitar tonal traits ONLY from sourced profile fields:
 * pickupType, outputClass, voicing, bodyType, scaleLengthMm, activeElectronics, tuning, strings.
 * Any missing/unknown input produces "unknown" and is flagged in `unknownFlags`.
 */
export function deriveGuitarTraits(profile: GuitarProfileInput): DerivedGuitarTraits {
  const unknownFlags: string[] = [];
  const reasons: Record<string, string> = {};
  const active = pickActivePickup(profile.pickups, profile.selectedPosition);

  // 1. Brightness
  let brightness: BrightnessTrait = "unknown";
  if (!active || active.voicing === "unknown") {
    if (active?.pickupType === "single-coil") {
      brightness = "bright";
      reasons.brightness = "Inferred bright from single-coil pickup type.";
    } else if (active?.pickupType === "humbucker" || active?.pickupType === "P90") {
      brightness = "balanced";
      reasons.brightness = `Inferred balanced from ${active.pickupType} pickup type.`;
    } else {
      unknownFlags.push("brightness");
      reasons.brightness = "Pickup voicing is unknown; treated as neutral.";
    }
  } else {
    brightness = active.voicing;
    reasons.brightness = `Derived from ${active.pickupModel ?? active.pickupType} (${active.slot}, voicing=${active.voicing}).`;
  }
  if (profile.selectedPosition === "bridge" && brightness === "balanced") {
    reasons.brightness += " Bridge position emphasizes upper-mid cut.";
  } else if (profile.selectedPosition === "neck" && brightness === "bright") {
    brightness = "balanced";
    reasons.brightness += " Neck position rounds off top-end brightness.";
  }

  // 2. Output
  let output: OutputTrait = "unknown";
  if (!active || active.outputClass === "unknown") {
    if (profile.activeElectronics === true || active?.pickupType === "active-humbucker") {
      output = "high";
      reasons.output = "High output derived from active electronics.";
    } else {
      unknownFlags.push("output");
      reasons.output = "Pickup output class is unknown; treated as neutral.";
    }
  } else {
    output = active.outputClass;
    reasons.output = `Derived from ${active.pickupModel ?? active.pickupType} (outputClass=${active.outputClass}).`;
  }

  // 3. Low-mid weight
  let lowMidWeight: LowMidWeightTrait = "unknown";
  if (!active && !profile.bodyType) {
    unknownFlags.push("lowMidWeight");
    reasons.lowMidWeight = "Pickup and body type unknown; treated as neutral.";
  } else if (profile.bodyType === "hollow" || profile.bodyType === "semi-hollow") {
    lowMidWeight = active?.pickupType === "single-coil" ? "balanced" : "heavy";
    reasons.lowMidWeight = `${profile.bodyType} body adds acoustic low-mid resonance.`;
  } else if (active?.pickupType === "single-coil" || active?.pickupType === "active-single" || active?.mode === "coil-split") {
    lowMidWeight = "light";
    reasons.lowMidWeight = `Single-coil / split mode yields leaner low-mid weight.`;
  } else if (active?.pickupType === "humbucker" || active?.pickupType === "P90" || active?.pickupType === "active-humbucker") {
    lowMidWeight = active.voicing === "dark" ? "heavy" : "balanced";
    reasons.lowMidWeight = `${active.pickupType} provides full low-mid body.`;
  } else {
    unknownFlags.push("lowMidWeight");
    reasons.lowMidWeight = "Low-mid weight could not be determined; treated as neutral.";
  }

  // 4. Noise susceptibility
  let noise: NoiseTrait = "unknown";
  if (!active) {
    unknownFlags.push("noise");
    reasons.noise = "Pickup type unknown; noise profile treated as neutral.";
  } else if (active.pickupType === "humbucker" || active.pickupType === "mini-humbucker" || active.pickupType === "active-humbucker" || active.pickupType === "active-single") {
    noise = active.mode === "coil-split" ? "hum-prone" : "quiet";
    reasons.noise =
      active.mode === "coil-split"
        ? "Coil-split mode disables hum cancellation."
        : `${active.pickupType} provides hum-cancelling operation.`;
  } else if (active.pickupType === "single-coil" || active.pickupType === "P90") {
    noise = "hum-prone";
    reasons.noise = `Passive ${active.pickupType} is susceptible to 60Hz hum at high gain.`;
  } else {
    noise = "moderate";
    reasons.noise = `Pickup type ${active.pickupType} has moderate noise behavior.`;
  }

  // 5. Sustain / compression feel
  let sustainFeel: SustainFeelTrait = "unknown";
  if (profile.activeElectronics === true || active?.pickupType === "active-humbucker") {
    sustainFeel = "compressed";
    reasons.sustainFeel = "Active preamp/pickups yield tighter, compressed sustain.";
  } else if (active?.outputClass === "high") {
    sustainFeel = "compressed";
    reasons.sustainFeel = "High-output pickup compresses preamp attack.";
  } else if (active?.outputClass === "low" || active?.pickupType === "single-coil") {
    sustainFeel = "open";
    reasons.sustainFeel = "Lower-output passive pickup preserves open dynamic transients.";
  } else if (active) {
    sustainFeel = "balanced";
    reasons.sustainFeel = "Medium-output passive response.";
  } else {
    unknownFlags.push("sustainFeel");
    reasons.sustainFeel = "Sustain feel unknown; treated as neutral.";
  }

  // 6. Scale length / tuning low-end note
  let lowEndNote: LowEndNoteTrait = "unknown";
  const tuningLower = (profile.tuning || "").toLowerCase();
  const isDropOrExtended =
    profile.bodyType === "baritone" ||
    profile.bodyType === "multiscale" ||
    (profile.strings ?? 6) >= 7 ||
    /\b(drop\s*[a-d]|baritone|d\s*standard|c\s*standard|b\s*standard)\b/.test(tuningLower);

  if (isDropOrExtended) {
    lowEndNote = "extended-drop";
    reasons.lowEndNote = `Drop/extended tuning or multi-string/baritone (${profile.tuning || profile.bodyType}) adds sub-bass weight.`;
  } else if (profile.scaleLengthMm == null) {
    unknownFlags.push("lowEndNote");
    reasons.lowEndNote = "Scale length unknown; low-end tightness treated as neutral.";
  } else if (profile.scaleLengthMm <= 620) {
    lowEndNote = "short-warm";
    reasons.lowEndNote = `Short scale (${profile.scaleLengthMm} mm) gives softer string tension and warmer lows.`;
  } else if (profile.scaleLengthMm >= 645) {
    lowEndNote = "extended-tight";
    reasons.lowEndNote = `Long scale (${profile.scaleLengthMm} mm) keeps low strings tight and snappy.`;
  } else {
    lowEndNote = "standard";
    reasons.lowEndNote = `Mid scale (${profile.scaleLengthMm} mm) balances warmth and low-end tightness.`;
  }

  return {
    id: profile.id,
    label: profile.label,
    brightness,
    output,
    lowMidWeight,
    noise,
    sustainFeel,
    lowEndNote,
    unknownFlags,
    reasons,
  };
}
