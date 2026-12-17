/// <reference types="vite/client" />
import type { GuitarPickupPosition } from "../../data/migrations/005_guitar_models_and_compensation";
import { GUITAR_COMPENSATION_CONFIG, type MagnitudeClass } from "./config";
import { deriveGuitarTraits, type DerivedGuitarTraits, type GuitarProfileInput } from "./traits";
import compRulesJson from "../../data/guitar/compensation-rules.json";
import type { GuitarCatalogEntry, PickupCatalogEntry } from "./resolveGuitar";

import guitarsSeed from "../../data/seed/guitars/guitars.seed.json";
import pickupsSeed from "../../data/seed/guitars/pickups.seed.json";

const enrichedModules = import.meta.glob<Record<string, unknown>>(
  "../../data/seed/guitars/enriched/*.json",
  { eager: true, import: "default" }
);

let cachedGuitars: GuitarCatalogEntry[] | null = null;
let cachedPickups: PickupCatalogEntry[] | null = null;

export function getGuitarCatalog(): GuitarCatalogEntry[] {
  if (cachedGuitars) return cachedGuitars;
  const models = (guitarsSeed as { guitars?: Array<Record<string, unknown>> }).guitars ?? [];
  cachedGuitars = models.map((m) => {
    const id = String(m.id);
    const modKey = Object.keys(enrichedModules).find((k) => k.endsWith(`/${id}.json`));
    const enriched = (modKey ? enrichedModules[modKey] : {}) as Record<string, unknown>;
    return {
      id,
      canonicalName: `${m.brand} ${m.model}`,
      aliases: Array.isArray(m.aliases) ? (m.aliases as string[]) : [],
      owner: Boolean(m.owner),
      priority: typeof m.priority === "number" ? m.priority : 100,
      brand: String(m.brand),
      model: String(m.model),
      series: String(enriched.series ?? m.series ?? ""),
      bodyType: (enriched.bodyType as GuitarProfileInput["bodyType"]) ?? "solid",
      scaleLengthMm: typeof enriched.scaleLengthMm === "number" ? enriched.scaleLengthMm : null,
      activeElectronics:
        typeof enriched.activeElectronics === "boolean" ? enriched.activeElectronics : null,
      selector: String(enriched.selector ?? ""),
      defaultPickupConfig: Array.isArray(enriched.defaultPickupConfig)
        ? (enriched.defaultPickupConfig as GuitarPickupPosition[])
        : [],
      alternatePickupConfigs: Array.isArray(enriched.alternatePickupConfigs)
        ? (enriched.alternatePickupConfigs as Array<{ name: string; positions: GuitarPickupPosition[] }>)
        : undefined,
      variants: Array.isArray(enriched.variants)
        ? (enriched.variants as GuitarCatalogEntry["variants"])
        : [],
      confidence:
        (enriched.confidence as GuitarCatalogEntry["confidence"]) ?? "CONFIRMED",
    };
  });
  return cachedGuitars;
}

export function getPickupCatalog(): PickupCatalogEntry[] {
  if (cachedPickups) return cachedPickups;
  const list = (pickupsSeed as { pickups?: Array<Record<string, unknown>> }).pickups ?? [];
  cachedPickups = list.map((p) => {
    const text = `${p.family ?? ""} ${p.model ?? ""}`.toLowerCase();
    let type: GuitarPickupPosition["pickupType"] = "humbucker";
    if (text.includes("active") && text.includes("single")) type = "active-single";
    else if (text.includes("active") || p.brand === "EMG" || text.includes("fluence")) type = "active-humbucker";
    else if (text.includes("mini")) type = "mini-humbucker";
    else if (text.includes("p90") || text.includes("p-90")) type = "P90";
    else if (text.includes("single-coil") || text.includes("single coil") || text.includes("strat") || text.includes("tele")) type = "single-coil";

    return {
      id: String(p.id),
      canonicalName: `${p.brand} ${p.model}`,
      aliases: Array.isArray(p.aliases) ? (p.aliases as string[]) : [],
      brand: String(p.brand),
      model: String(p.model),
      type,
      outputClass: "unknown",
      voicing: "unknown",
    };
  });
  return cachedPickups;
}

export interface CompensationAdjustment {
  ruleId: string;
  block: string;
  paramKey: string;
  paramLabel: string;
  delta: number;
  oldVal: number;
  newVal: number;
  reason: string;
}

export interface CompensationResult {
  applied: boolean;
  userTraits: DerivedGuitarTraits;
  targetTraits: DerivedGuitarTraits;
  baselineUsed: string;
  adjustments: CompensationAdjustment[];
  disclaimer: string;
}

export function getNeutralTargetProfile(): GuitarProfileInput {
  const b = GUITAR_COMPENSATION_CONFIG.neutralBaseline;
  return {
    id: "neutral-baseline",
    label: b.label,
    bodyType: b.bodyType,
    scaleLengthMm: b.scaleLengthMm,
    activeElectronics: b.activeElectronics,
    selectedPosition: "bridge",
    tuning: "E Standard",
    strings: 6,
    pickups: [
      {
        slot: "bridge",
        pickupType: b.pickupType,
        outputClass: b.outputClass,
        voicing: b.voicing,
        pickupModel: b.label,
        mode: "full",
      },
    ],
  };
}

export function getCompensationRules() {
  return compRulesJson.rules as Array<{
    id: string;
    from_trait: string;
    to_trait: string;
    block: string;
    parameter_hint: string;
    direction: "up" | "down" | "set";
    magnitude_class: MagnitudeClass;
    rationale: string;
    status: "heuristic" | "validated";
  }>;
}

export function buildTraitTokens(profile: GuitarProfileInput, traits: DerivedGuitarTraits): Set<string> {
  const tokens = new Set<string>();
  const active =
    profile.pickups.find((p) => p.slot === profile.selectedPosition) ?? profile.pickups[0];
  if (active) {
    tokens.add(`pickupType:${active.pickupType}`);
  }
  tokens.add(`output:${traits.output}`);
  tokens.add(`noise:${traits.noise}`);
  tokens.add(`lowEnd:${traits.lowEndNote}`);
  if (profile.activeElectronics === true) tokens.add("active:true");
  if (profile.activeElectronics === false) tokens.add("active:false");
  if (profile.selectedPosition) tokens.add(`position:${profile.selectedPosition}`);
  if (profile.bodyType === "hollow" || profile.bodyType === "semi-hollow") {
    tokens.add("bodyType:hollow");
  }
  return tokens;
}

export { deriveGuitarTraits };
