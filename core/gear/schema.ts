import { z } from "zod";
import { SIGNAL_CHAIN_BLOCKS, SignalBlockId } from "../schema";

export const NamingDisplayModeSchema = z.enum(["real", "nux", "both"]);
export type NamingDisplayMode = z.infer<typeof NamingDisplayModeSchema>;

export const ReleaseModeSchema = z.enum(["personal", "public"]);
export type ReleaseMode = z.infer<typeof ReleaseModeSchema>;

export const BasedOnConfidenceSchema = z.enum(["CONFIRMED", "INFERRED", "UNVERIFIED"]);
export type BasedOnConfidence = z.infer<typeof BasedOnConfidenceSchema>;

export const GearTypeSchema = z.enum(["amp", "cab", "pedal", "rack"]);
export type GearType = z.infer<typeof GearTypeSchema>;

export const SkinFamilySchema = z.enum([
  "amp-head",
  "amp-combo",
  "cab",
  "pedal",
  "rack",
  "classic",
]);
export type SkinFamily = z.infer<typeof SkinFamilySchema>;

export const KnobStyleSchema = z.enum([
  "skirted-vintage",
  "gold-cap-marshall",
  "chicken-head",
  "fluted-stomp",
  "bakelite-mxr",
  "rack-aluminum",
]);
export type KnobStyle = z.infer<typeof KnobStyleSchema>;

const HexColorSchema = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Expected 6-digit hex color");

export const SkinBriefSchema = z.object({
  skinId: z.string().min(1),
  family: SkinFamilySchema,
  status: z.enum(["draft", "approved", "classic-fallback"]),
  silhouette: z.object({
    aspectRatio: z.string().min(1),
    cornerRadiusPx: z.number().min(0).max(32),
    hasHandle: z.boolean().optional(),
    hasRackEars: z.boolean().optional(),
    hasFootswitch: z.boolean().optional(),
  }),
  palette: z.object({
    enclosure: HexColorSchema,
    faceplate: HexColorSchema,
    accent: HexColorSchema,
    trim: HexColorSchema,
    labelText: HexColorSchema,
    knobBody: HexColorSchema,
    knobPointer: HexColorSchema,
  }),
  materials: z.object({
    enclosureTexture: z.enum([
      "black-tolex",
      "tweed-weave",
      "powder-coat",
      "brushed-steel",
      "anodized-rack",
      "crinkle-enamel",
    ]),
    faceplateFinish: z.enum([
      "brushed-gold",
      "black-acrylic",
      "silver-face",
      "hammered-metal",
      "powder-coat",
      "brushed-dark",
    ]),
    grillePattern: z
      .enum(["none", "silver-sparkle", "basketweave", "oxblood", "diamond-weave", "black-mesh"])
      .default("none"),
  }),
  controlLayout: z.object({
    rows: z.number().int().min(1).max(3),
    alignment: z.enum(["even", "staggered", "triangular", "single-center", "rack-strip"]),
    jackPlacement: z.enum(["front-left", "front-right", "side", "top", "none"]),
    switchPosition: z.enum(["bottom-center", "front-right", "front-left", "none"]),
  }),
  knobStyle: KnobStyleSchema,
  indicators: z.object({
    type: z.enum(["jewel-lamp", "round-led", "bezel-led", "bar-meter", "none"]),
    color: HexColorSchema,
    toggleStyle: z.enum(["bat-toggle", "rocker-red", "slide", "none"]),
  }),
  typographyVibe: z.object({
    fontFamily: z.enum([
      "Inter",
      "Oswald",
      "Space Grotesk",
      "JetBrains Mono",
      "Playfair Display",
      "Bebas Neue",
    ]),
    textTransform: z.enum(["uppercase", "titlecase", "italic-script-vibe"]),
    tracking: z.string().min(1),
    displayTitle: z.string().min(1),
  }),
  labelText: z.array(z.string()),
  descriptionSource: z.string().min(1),
});

export type SkinBrief = z.infer<typeof SkinBriefSchema>;

export const GearCatalogEntrySchema = z.object({
  blockId: z.enum(SIGNAL_CHAIN_BLOCKS),
  modelId: z.number().int().min(1),
  nuxName: z.string().min(1),
  realName: z.string().min(1),
  brand: z.string(),
  model: z.string(),
  type: GearTypeSchema,
  era: z.string(),
  genre: z.array(z.string()),
  knownUsers: z.array(z.string()),
  basedOnConfidence: BasedOnConfidenceSchema,
  source: z.string().min(1),
  aliases: z.array(z.string()),
  skinBrief: SkinBriefSchema.optional(),
});

export type GearCatalogEntry = z.infer<typeof GearCatalogEntrySchema>;

export const GearCatalogFileSchema = z.object({
  _meta: z.object({
    version: z.string(),
    disclaimer: z.string(),
    lastUpdated: z.string(),
  }),
  entries: z.array(GearCatalogEntrySchema),
});

export const CLASSIC_FALLBACK_SKIN: SkinBrief = {
  skinId: "classic-neutral",
  family: "classic",
  status: "classic-fallback",
  silhouette: {
    aspectRatio: "16:7",
    cornerRadiusPx: 10,
  },
  palette: {
    enclosure: "#151920",
    faceplate: "#1B212B",
    accent: "#F59E0B",
    trim: "#2C3545",
    labelText: "#F1F5F9",
    knobBody: "#101318",
    knobPointer: "#F59E0B",
  },
  materials: {
    enclosureTexture: "anodized-rack",
    faceplateFinish: "brushed-dark",
    grillePattern: "none",
  },
  controlLayout: {
    rows: 1,
    alignment: "even",
    jackPlacement: "none",
    switchPosition: "none",
  },
  knobStyle: "rack-aluminum",
  indicators: {
    type: "round-led",
    color: "#22C55E",
    toggleStyle: "none",
  },
  typographyVibe: {
    fontFamily: "Inter",
    textTransform: "uppercase",
    tracking: "0.06em",
    displayTitle: "CLASSIC",
  },
  labelText: [],
  descriptionSource: "TridentAI neutral dark pro-audio fallback skin",
};

/**
 * Determine active RELEASE_MODE ("personal" | "public").
 * In "public" mode, brand names fall back to NUX names + plain-text "Based on"
 * and all skins use the neutral Classic theme.
 */
export function getReleaseMode(override?: ReleaseMode): ReleaseMode {
  if (override) return override;
  try {
    const viteEnv = (import.meta as unknown as { env?: Record<string, string> }).env;
    if (viteEnv?.VITE_RELEASE_MODE === "public") return "public";
  } catch {
    // Node/Vitest without import.meta.env
  }
  const gProc = (globalThis as unknown as { process?: { env?: Record<string, string> } }).process;
  if (gProc?.env?.VITE_RELEASE_MODE === "public") {
    return "public";
  }
  return "personal";
}

/**
 * Compute WCAG 2.1 contrast ratio between two 6-digit hex colors (1..21).
 */
export function computeWcagContrastRatio(hexA: string, hexB: string): number {
  const toLin = (hex: string) => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const l1 = toLin(hexA);
  const l2 = toLin(hexB);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

export interface FormattedGearDisplay {
  primaryName: string;
  secondaryLine: string;
  confidence: BasedOnConfidence;
  isUnverified: boolean;
}

/**
 * Format model primary + secondary "Based on" text according to displayMode & RELEASE_MODE.
 * Never implies the model IS the original hardware.
 */
export function formatGearDisplay(
  entry: GearCatalogEntry,
  displayMode: NamingDisplayMode = "real",
  releaseMode: ReleaseMode = getReleaseMode()
): FormattedGearDisplay {
  const isUnverified = entry.basedOnConfidence === "UNVERIFIED";
  const prefix = isUnverified ? "Possibly based on:" : "Based on:";

  // IP Safety Valve: in public release mode, always show NUX name primary + plain-text Based on
  if (releaseMode === "public") {
    return {
      primaryName: entry.nuxName,
      secondaryLine: `${prefix} ${entry.realName}`,
      confidence: entry.basedOnConfidence,
      isUnverified,
    };
  }

  if (displayMode === "nux" || isUnverified) {
    return {
      primaryName: entry.nuxName,
      secondaryLine: `${prefix} ${entry.realName}`,
      confidence: entry.basedOnConfidence,
      isUnverified,
    };
  }

  if (displayMode === "both") {
    return {
      primaryName: `${entry.realName} (${entry.nuxName})`,
      secondaryLine: `${prefix} ${entry.realName}`,
      confidence: entry.basedOnConfidence,
      isUnverified,
    };
  }

  // Default: "real"
  return {
    primaryName: entry.realName,
    secondaryLine: `${prefix} ${entry.realName} · NUX: ${entry.nuxName}`,
    confidence: entry.basedOnConfidence,
    isUnverified,
  };
}

/**
 * Resolve the effective SkinBrief for an entry, enforcing the RELEASE_MODE=public safety valve
 * and falling back to ClassicSkin when no skin is defined or when Classic mode is requested.
 */
export function resolveEffectiveSkin(
  entry: GearCatalogEntry | undefined,
  options?: { releaseMode?: ReleaseMode; forceClassic?: boolean }
): SkinBrief {
  const releaseMode = getReleaseMode(options?.releaseMode);
  if (releaseMode === "public" || options?.forceClassic || !entry?.skinBrief) {
    return {
      ...CLASSIC_FALLBACK_SKIN,
      typographyVibe: {
        ...CLASSIC_FALLBACK_SKIN.typographyVibe,
        displayTitle: entry ? entry.nuxName : "CLASSIC",
      },
    };
  }
  const baseSkin = entry.skinBrief;
  const enforcedTitle =
    entry.basedOnConfidence === "UNVERIFIED"
      ? entry.nuxName
      : baseSkin.typographyVibe.displayTitle || entry.realName;
  return {
    ...baseSkin,
    typographyVibe: {
      ...baseSkin.typographyVibe,
      displayTitle: enforcedTitle,
    },
  };
}

export type BlockModelKey = `${SignalBlockId}:${number}`;
