import type { GuitarPickupPosition } from "../../data/migrations/005_guitar_models_and_compensation";
import { deriveGuitarTraits, type DerivedGuitarTraits, type GuitarProfileInput } from "./traits";
import {
  GUITAR_SEARCH_THRESHOLDS,
  searchLayered,
  type SearchableItem,
  type SearchCandidate,
} from "./typoSearch";
import {
  startPickupQuestionnaire,
  type QuestionnaireQuestion,
  type QuestionnaireState,
} from "./questionnaire";

export interface GuitarVariantInfo {
  id?: string;
  yearFrom: number | null;
  yearTo: number | null;
  differences: string;
}

export interface GuitarCatalogEntry extends SearchableItem {
  brand: string;
  model: string;
  series: string;
  bodyType: GuitarProfileInput["bodyType"];
  scaleLengthMm: number | null;
  activeElectronics: boolean | null;
  selector: string;
  defaultPickupConfig: GuitarPickupPosition[];
  alternatePickupConfigs?: Array<{ name: string; positions: GuitarPickupPosition[] }>;
  variants: GuitarVariantInfo[];
  confidence: "CONFIRMED" | "INFERRED" | "UNVERIFIED";
}

export interface PickupCatalogEntry extends SearchableItem {
  brand: string;
  model: string;
  type: GuitarPickupPosition["pickupType"];
  outputClass: GuitarPickupPosition["outputClass"];
  voicing: GuitarPickupPosition["voicing"];
}

export interface UserGuitarProfileHint {
  guitarModelId: string;
  variantId?: string | null;
  defaultSelectorPosition?: string | null;
  tuning?: string | null;
  pickupsStock?: boolean;
}

export type ResolveGuitarResult =
  | {
      status: "resolved";
      guitar: GuitarCatalogEntry;
      activeVariant: GuitarVariantInfo | null;
      selectorOptions: string[];
      coilSplitModes: string[];
      supportsSwappedPickups: true;
      ownerProfileMatched: boolean;
      correction?: { original: string; corrected: string };
    }
  | {
      status: "needs_clarification";
      question: string;
      choices: Array<{
        guitarId: string;
        variantId?: string;
        label: string;
        score: number;
      }>;
    }
  | {
      status: "questionnaire";
      reason: string;
      state: QuestionnaireState;
      currentQuestion: QuestionnaireQuestion;
    };

function extractSelectorOptions(guitar: GuitarCatalogEntry): string[] {
  const slots = new Set(guitar.defaultPickupConfig.map((p) => p.slot));
  const opts: string[] = [];
  if (slots.has("bridge")) opts.push("bridge");
  if (slots.has("neck")) opts.push("neck");
  if (slots.has("middle")) opts.push("middle");
  if (slots.has("neck") && slots.has("bridge")) opts.push("neck+bridge");
  return opts.length > 0 ? opts : ["bridge"];
}

/**
 * Resolve a user-typed guitar query through layered typo search (L0-L6):
 * 1. "other" or no match -> starts the 6-step Pickup Questionnaire.
 * 2. Ambiguous family / multiple variants w/ different pickups (and no stored user variant) ->
 *    returns up to 4 "Did you mean ...?" choices without guessing.
 * 3. Confident match -> loads default + coil-split pickup configs and selector options.
 */
export function resolveGuitar(
  query: string,
  catalog: GuitarCatalogEntry[],
  userProfiles: UserGuitarProfileHint[] = []
): ResolveGuitarResult {
  const trimmed = query.trim();
  if (!trimmed || /^other$/i.test(trimmed)) {
    const q = startPickupQuestionnaire();
    return {
      status: "questionnaire",
      reason: "User selected 'other' or left query blank.",
      state: q.state,
      currentQuestion: q.currentQuestion,
    };
  }

  const hits: Array<SearchCandidate<GuitarCatalogEntry>> = searchLayered(
    trimmed,
    catalog,
    GUITAR_SEARCH_THRESHOLDS.maxChoices
  );

  if (hits.length === 0) {
    const q = startPickupQuestionnaire();
    return {
      status: "questionnaire",
      reason: `No guitar match found for "${trimmed}".`,
      state: q.state,
      currentQuestion: q.currentQuestion,
    };
  }

  const top = hits[0];
  const second = hits[1];
  const gap = second ? top.score - second.score : 1;

  // Check if user's profile already stores an active variant for the top hit
  const matchedProfile = userProfiles.find((p) => p.guitarModelId === top.item.id);

  // Ambiguous if score < 0.90 OR gap to 2nd < 0.10 (unless top is an owner profile exact/strong hit)
  const isAmbiguousMatch =
    top.score < GUITAR_SEARCH_THRESHOLDS.autoCorrectScore ||
    (second != null && gap < GUITAR_SEARCH_THRESHOLDS.minGapToSecond && !matchedProfile);

  if (isAmbiguousMatch && hits.length > 1) {
    return {
      status: "needs_clarification",
      question: `Did you mean one of these guitars for "${trimmed}"?`,
      choices: hits.slice(0, GUITAR_SEARCH_THRESHOLDS.maxChoices).map((h) => ({
        guitarId: h.item.id,
        label: `${h.item.brand} ${h.item.model}`,
        score: h.score,
      })),
    };
  }

  // If the resolved model has multiple production-year variants with different pickups
  // AND user profile does NOT store an active variant, ask up to 4 variants instead of guessing.
  const hasMultipleVariants = top.item.variants.length > 1;
  const hasPickupModeVariants =
    (top.item.alternatePickupConfigs?.length ?? 0) > 0 && hasMultipleVariants;

  if (hasPickupModeVariants && !matchedProfile?.variantId && top.score < 0.99) {
    return {
      status: "needs_clarification",
      question: `${top.item.brand} ${top.item.model} has variants with different pickups. Which one are you using?`,
      choices: top.item.variants.slice(0, 4).map((v, idx) => ({
        guitarId: top.item.id,
        variantId: v.id ?? `${top.item.id}-v${idx + 1}`,
        label: `${top.item.brand} ${top.item.model} (${v.yearFrom ?? "?"}-${v.yearTo ?? "present"}): ${v.differences.slice(0, 70)}`,
        score: top.score,
      })),
    };
  }

  const activeVariant =
    matchedProfile?.variantId
      ? top.item.variants.find((v) => v.id === matchedProfile.variantId) ?? top.item.variants[0] ?? null
      : top.item.variants[0] ?? null;

  const coilSplitModes = (top.item.alternatePickupConfigs ?? []).map((c) => c.name);

  return {
    status: "resolved",
    guitar: top.item,
    activeVariant,
    selectorOptions: extractSelectorOptions(top.item),
    coilSplitModes,
    supportsSwappedPickups: true,
    ownerProfileMatched: Boolean(matchedProfile),
    correction:
      top.layer !== "L1_EXACT"
        ? { original: trimmed, corrected: `${top.item.brand} ${top.item.model}` }
        : undefined,
  };
}

export function searchPickupsMini(
  query: string,
  pickups: PickupCatalogEntry[],
  limit = 4
): Array<SearchCandidate<PickupCatalogEntry>> {
  return searchLayered(query, pickups, limit);
}

export function buildGuitarProfileFromResolution(
  guitar: GuitarCatalogEntry,
  options: {
    selectedPosition?: string;
    modeName?: string;
    swappedPickup?: PickupCatalogEntry | null;
    tuning?: string;
  } = {}
): { profile: GuitarProfileInput; traits: DerivedGuitarTraits } {
  let pickups = [...guitar.defaultPickupConfig];

  if (options.modeName && guitar.alternatePickupConfigs) {
    const alt = guitar.alternatePickupConfigs.find((c) => c.name === options.modeName);
    if (alt) pickups = [...alt.positions];
  }

  if (options.swappedPickup) {
    const slot = (options.selectedPosition?.includes("neck") ? "neck" : "bridge") as
      | "neck"
      | "bridge";
    pickups = pickups.map((p) =>
      p.slot === slot
        ? {
            ...p,
            pickupType: options.swappedPickup!.type,
            outputClass: options.swappedPickup!.outputClass,
            voicing: options.swappedPickup!.voicing,
            pickupModel: `${options.swappedPickup!.brand} ${options.swappedPickup!.model}`,
          }
        : p
    );
  }

  const profile: GuitarProfileInput = {
    id: guitar.id,
    label: `${guitar.brand} ${guitar.model}`,
    bodyType: guitar.bodyType,
    scaleLengthMm: guitar.scaleLengthMm,
    activeElectronics: guitar.activeElectronics,
    selectedPosition: options.selectedPosition ?? "bridge",
    tuning: options.tuning ?? "E Standard",
    strings: 6,
    pickups,
  };

  return {
    profile,
    traits: deriveGuitarTraits(profile),
  };
}
