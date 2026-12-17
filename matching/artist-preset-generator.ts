import gearMapData from "./gearMap.json";
import {
  applyValidatedParam,
  BLOCK_CATALOG,
  createBlankPreset,
  createDefaultBlockState,
  getGearEntriesForBlock,
  getModelParameters,
  Preset,
  PresetSchema,
  resolveGearSearch,
  SignalBlockId,
} from "@core/index";
import { ExtractedRig, SourceCitation } from "@research/types";

export interface GearMapEntry {
  realGear: string;
  aliases: string[];
  tridentBlock: SignalBlockId;
  tridentModelId: number;
  tridentModelName: string;
  confidence: "high" | "medium" | "low";
  explanation: string;
}

export interface GearBreakdownItem {
  realGear: string;
  tridentBlock: SignalBlockId;
  tridentModelId: number;
  tridentModelName: string;
  confidence: "high" | "medium" | "low";
  explanation: string;
  sourceUrl?: string;
  isFallback: boolean;
}

export interface ArtistPresetResult {
  preset: Preset;
  breakdown: GearBreakdownItem[];
  sources: SourceCitation[];
  confidenceScore: number; // 0..100
  warnings: string[];
  honestyDisclaimer: string;
}

const HONESTY_DISCLAIMER =
  "Artist tone presets are approximations mapped from documented public gear lists to the nearest NUX Trident models — never an exact clone of studio recordings.";

function matchInList(name: string, list: GearMapEntry[]): GearMapEntry | null {
  const lower = name.toLowerCase();
  for (const entry of list) {
    if (lower.includes(entry.realGear.toLowerCase())) return entry;
    if (entry.aliases.some((a) => lower.includes(a.toLowerCase()))) return entry;
  }
  return null;
}

const CHARACTER_SYNONYMS: Array<{ pattern: RegExp; hints: string[] }> = [
  { pattern: /\b(5150|6505|evh|peavey|archon|prs|uberschall|bogner|engl|krankenstein|randall|mesa|rectifier|mark\s*(iv|v|2c))\b/i, hints: ["mesa", "rectifier", "dual rect", "high-gain", "metal", "modern", "5150"] },
  { pattern: /\b(friedman|be-?100|slo|soldano|bogner|hot\s*rod|modded\s*marshall)\b/i, hints: ["friedman", "solo", "marshall", "plexi", "800"] },
  { pattern: /\b(diezel|vh4|herbert|bogner)\b/i, hints: ["diezel", "rectifier", "metal"] },
  { pattern: /\b(orange|rockerverb|tiny\s*terror|matamp)\b/i, hints: ["orange", "british", "rock", "crunch"] },
  { pattern: /\b(plexi|jcm|800|900|2000|dsl|marshall|super\s*lead|jvm)\b/i, hints: ["marshall", "plexi", "brit", "800", "rock"] },
  { pattern: /\b(vox|ac30|ac15|matchless|dr\.?\s*z|bad\s*cat)\b/i, hints: ["vox", "ac30", "class a", "brit blues", "chime"] },
  { pattern: /\b(fender|twin|deluxe|princeton|bassman|super\s*reverb|vibrolux|champ|tweed)\b/i, hints: ["fender", "twin", "deluxe", "tweed", "clean"] },
  { pattern: /\b(roland|jc-?120|jazz\s*chorus|hiwatt)\b/i, hints: ["roland", "jc-120", "jazz clean", "clean"] },
  { pattern: /\b(4x12|412|v30|vintage\s*30|greenback|mesa\s*cab|marshall\s*cab)\b/i, hints: ["412", "4x12", "v30", "1960"] },
  { pattern: /\b(2x12|212)\b/i, hints: ["212", "2x12"] },
  { pattern: /\b(1x12|112)\b/i, hints: ["112", "1x12"] },
  { pattern: /\b(rat|proco|ds-?1|distortion\+|metal\s*zone|hm-?2)\b/i, hints: ["distortion", "rat", "drive"] },
  { pattern: /\b(muff|big\s*muff|fuzz\s*face|tone\s*bender|fuzz)\b/i, hints: ["fuzz", "muff"] },
  { pattern: /\b(klon|centaur|tubescreamer|ts-?808|ts-?9|sd-?1|blues\s*driver|bd-?2|od-?1|ocd|timmy)\b/i, hints: ["overdrive", "screamer", "klon", "boost"] },
  { pattern: /\b(chorus|ce-?1|ce-?2|small\s*clone|julia|detune)\b/i, hints: ["chorus", "ce-1"] },
  { pattern: /\b(phase|phaser|phase\s*90|small\s*stone|univibe|vibe)\b/i, hints: ["phaser", "vibe"] },
  { pattern: /\b(flanger|electric\s*mistress|bf-?2)\b/i, hints: ["flanger"] },
  { pattern: /\b(timeline|dd-?3|dd-?7|dd-?20|dm-?2|memory\s*man|carbon\s*copy|tape\s*echo|echoplex)\b/i, hints: ["delay", "analog", "tape", "digital"] },
  { pattern: /\b(bigsky|holy\s*grail|hall\s*of\s*fame|spring|plate|shimmer|hall)\b/i, hints: ["reverb", "spring", "hall", "plate"] },
];

export function resolveNearestTridentModel(
  blockId: SignalBlockId,
  queryOrId: string | number
): { modelId: number; modelName: string; exact: boolean; note: string } | null {
  const models = BLOCK_CATALOG[blockId].models;
  if (models.length === 0) return null;

  if (typeof queryOrId === "number" && Number.isFinite(queryOrId)) {
    const rounded = Math.round(queryOrId);
    const exact = models.find((m) => m.id === rounded);
    if (exact) {
      return { modelId: exact.id, modelName: exact.name, exact: true, note: `Exact model #${exact.id}` };
    }
  }

  const query = String(queryOrId ?? "").trim();
  if (!query) return null;

  // 1. Direct catalog search on realName / nuxName / aliases / brand / genre
  const direct = resolveGearSearch(query, blockId);
  if (direct.length > 0) {
    const top = direct[0];
    return {
      modelId: top.modelId,
      modelName: top.nuxName,
      exact: top.realName.toLowerCase() === query.toLowerCase() || top.nuxName.toLowerCase() === query.toLowerCase(),
      note: `Matched "${query}" -> ${top.nuxName} (${top.realName})`,
    };
  }

  // 2. Token + character-synonym similarity across catalog entries for this block
  const catalogEntries = getGearEntriesForBlock(blockId);
  const rawTokens = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const expandedHints = new Set<string>(rawTokens);
  for (const rule of CHARACTER_SYNONYMS) {
    if (rule.pattern.test(query)) {
      for (const h of rule.hints) expandedHints.add(h);
    }
  }

  let bestEntry = catalogEntries[0];
  let bestScore = -1;
  for (const entry of catalogEntries) {
    const haystack = [
      entry.nuxName,
      entry.realName,
      entry.brand,
      ...entry.aliases,
      ...entry.genre,
    ]
      .join(" ")
      .toLowerCase();

    let score = 0;
    for (const hint of expandedHints) {
      if (haystack.includes(hint)) score += rawTokens.includes(hint) ? 3 : 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  if (bestEntry && bestScore > 0) {
    return {
      modelId: bestEntry.modelId,
      modelName: bestEntry.nuxName,
      exact: false,
      note: `Nearest Trident match for "${query}" -> ${bestEntry.nuxName} (${bestEntry.realName})`,
    };
  }

  const fallbackModel = models[0];
  return {
    modelId: fallbackModel.id,
    modelName: fallbackModel.name,
    exact: false,
    note: `Fallback Trident model for "${query}" -> ${fallbackModel.name}`,
  };
}

export function resolveGearItem(
  realName: string,
  category: "amps" | "cabs" | "pedals"
): GearMapEntry | null {
  const list = gearMapData[category] as GearMapEntry[];
  return matchInList(realName, list);
}

function setKnobIfPresent(
  preset: Preset,
  blockId: SignalBlockId,
  label: string,
  value: number
): void {
  const blk = preset.blocks[blockId];
  const specs = getModelParameters(blockId, blk.modelId);
  const spec = specs.find((s) => s.label.toLowerCase() === label.toLowerCase());
  if (!spec) return;
  const { nextBlock } = applyValidatedParam(blk, spec.key, value);
  preset.blocks[blockId] = nextBlock;
}

/**
 * Maps a Zod-validated ExtractedRig into a NUX Trident Preset using matching/gearMap.json.
 * Unknown gear falls back to genre/era heuristics with LOW confidence.
 */
export function generatePresetFromRig(
  artistName: string,
  rig: ExtractedRig,
  targetSlot = 0
): ArtistPresetResult {
  const safeName = artistName
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, 13);
  const preset = createBlankPreset(targetSlot, `A:${safeName || "Artist"}`.slice(0, 16));
  const breakdown: GearBreakdownItem[] = [];
  const warnings: string[] = [];

  // 1. Resolve Amp
  let ampMatched: GearMapEntry | null = null;
  let ampSourceUrl: string | undefined;
  let ampRealName = "";

  for (const amp of rig.amps) {
    const m = resolveGearItem(amp.name, "amps");
    if (m) {
      ampMatched = m;
      ampSourceUrl = amp.sourceUrl;
      ampRealName = amp.name;
      break;
    }
  }

  // Fallback by genre/era if amp is unknown
  const genreEraText = `${rig.genre} ${rig.era} ${artistName}`.toLowerCase();
  const fallback =
    gearMapData.genreEraFallbacks.find((fb) =>
      fb.keywords.some((kw) => genreEraText.includes(kw))
    ) ?? gearMapData.genreEraFallbacks[1];

  if (ampMatched) {
    preset.blocks.AMP = createDefaultBlockState("AMP", ampMatched.tridentModelId, true);
    breakdown.push({
      realGear: ampRealName,
      tridentBlock: "AMP",
      tridentModelId: ampMatched.tridentModelId,
      tridentModelName: ampMatched.tridentModelName,
      confidence: ampMatched.confidence,
      explanation: ampMatched.explanation,
      sourceUrl: ampSourceUrl,
      isFallback: false,
    });
  } else {
    const fbAmpName =
      BLOCK_CATALOG.AMP.models.find((m) => m.id === fallback.ampModelId)?.name ?? "BRIT 800";
    preset.blocks.AMP = createDefaultBlockState("AMP", fallback.ampModelId, true);
    breakdown.push({
      realGear: rig.amps[0]?.name ?? `Unknown (${rig.genre} / ${rig.era})`,
      tridentBlock: "AMP",
      tridentModelId: fallback.ampModelId,
      tridentModelName: fbAmpName,
      confidence: "low",
      explanation: `Fallback heuristic: ${fallback.explanation}`,
      sourceUrl: rig.amps[0]?.sourceUrl,
      isFallback: true,
    });
    warnings.push(
      `No exact amp match in gearMap.json — used LOW-confidence ${rig.genre}/${rig.era} fallback (${fbAmpName}).`
    );
  }

  // 2. Resolve Cab
  let cabMatched: GearMapEntry | null = null;
  let cabSourceUrl: string | undefined;
  let cabRealName = "";
  for (const cab of rig.cabs) {
    const m = resolveGearItem(cab.name, "cabs");
    if (m) {
      cabMatched = m;
      cabSourceUrl = cab.sourceUrl;
      cabRealName = cab.name;
      break;
    }
  }

  if (cabMatched) {
    preset.blocks.CAB = createDefaultBlockState("CAB", cabMatched.tridentModelId, true);
    breakdown.push({
      realGear: cabRealName,
      tridentBlock: "CAB",
      tridentModelId: cabMatched.tridentModelId,
      tridentModelName: cabMatched.tridentModelName,
      confidence: cabMatched.confidence,
      explanation: cabMatched.explanation,
      sourceUrl: cabSourceUrl,
      isFallback: false,
    });
  } else {
    // Pair cab with amp ID (1..28 match amp-to-cab pairing in Trident)
    const pairedCabId = Math.min(28, Math.max(1, preset.blocks.AMP.modelId));
    const pairedCabName =
      BLOCK_CATALOG.CAB.models.find((m) => m.id === pairedCabId)?.name ?? "GREEN 412";
    preset.blocks.CAB = createDefaultBlockState("CAB", pairedCabId, true);
    breakdown.push({
      realGear: rig.cabs[0]?.name ?? "Matched Cabinet",
      tridentBlock: "CAB",
      tridentModelId: pairedCabId,
      tridentModelName: pairedCabName,
      confidence: "low",
      explanation: "No exact cab in gearMap.json — paired default matching Trident cabinet.",
      sourceUrl: rig.cabs[0]?.sourceUrl,
      isFallback: true,
    });
  }

  // 3. Resolve Pedals (first match per Trident block wins)
  const usedBlocks = new Set<SignalBlockId>(["AMP", "CAB"]);
  for (const pedal of rig.pedals) {
    const m = resolveGearItem(pedal.name, "pedals");
    if (m && !usedBlocks.has(m.tridentBlock)) {
      usedBlocks.add(m.tridentBlock);
      preset.blocks[m.tridentBlock] = createDefaultBlockState(m.tridentBlock, m.tridentModelId, true);
      breakdown.push({
        realGear: pedal.name,
        tridentBlock: m.tridentBlock,
        tridentModelId: m.tridentModelId,
        tridentModelName: m.tridentModelName,
        confidence: m.confidence,
        explanation: m.explanation,
        sourceUrl: pedal.sourceUrl,
        isFallback: false,
      });
    } else if (!m) {
      warnings.push(`Pedal "${pedal.name}" is not in gearMap.json (skipped; add it to matching/gearMap.json to map).`);
    }
  }

  // 4. Refine amp gain/gate/reverb from genre & settingsHints
  const hintsText = rig.settingsHints.map((h) => h.name).join(" ").toLowerCase();
  if (genreEraText.includes("metal") || hintsText.includes("high-gain")) {
    preset.blocks.NG = createDefaultBlockState("NG", 1, true);
    setKnobIfPresent(preset, "NG", "Sensitivity", 44);
    setKnobIfPresent(preset, "NG", "Decay", 38);
    setKnobIfPresent(preset, "AMP", "Gain", 78);
    setKnobIfPresent(preset, "AMP", "Middle", 42);
  } else if (genreEraText.includes("clean") || hintsText.includes("clean headroom")) {
    setKnobIfPresent(preset, "AMP", "Gain", 30);
    if (!usedBlocks.has("RVB")) {
      preset.blocks.RVB = createDefaultBlockState("RVB", 1, true); // 1. SPRING
    }
  } else {
    setKnobIfPresent(preset, "AMP", "Gain", 60);
  }

  if (hintsText.includes("parallel")) {
    preset.dlyRvbRouting = "parallel";
  }

  // Compute confidence score from breakdown
  const weights = breakdown.map((b) =>
    b.confidence === "high" ? 90 : b.confidence === "medium" ? 68 : 38
  );
  const confidenceScore = weights.length
    ? Math.round(weights.reduce((a, b) => a + b, 0) / weights.length)
    : 35;

  return {
    preset: PresetSchema.parse(preset),
    breakdown,
    sources: rig.sources,
    confidenceScore,
    warnings,
    honestyDisclaimer: HONESTY_DISCLAIMER,
  };
}
