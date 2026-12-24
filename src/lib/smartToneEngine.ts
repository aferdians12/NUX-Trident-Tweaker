import { createBlankPreset, type Preset, type SignalBlockId } from "../../core/index";
import { applyGuitarCompensation } from "../../matching/guitar/compensate";
import { getGuitarCatalog, type CompensationResult } from "../../matching/guitar/catalog";
import { buildGuitarProfileFromResolution, resolveGuitar } from "../../matching/guitar/resolveGuitar";
import type { GuitarProfileInput } from "../../matching/guitar/traits";
import { supabase } from "./supabase";
import { applyToneDelta, sanitizePreset, type ToneDelta } from "./tridentHardwareAdapter";

export type ToneKbCategory =
  | "base_archetype"
  | "modifier"
  | "artist_ref"
  | "workaround_rule"
  | "negation"
  | "intensity";

export interface ToneKbEntry {
  id: string;
  version: string;
  category: ToneKbCategory;
  keywords: string[];
  delta: ToneDelta;
  workaround_note_en: string | null;
  workaround_note_id?: string | null;
  explanation_en: string | null;
  explanation_id?: string | null;
  updated_at?: string;
}

export interface SmartToneMeta {
  guitar: string;
  pickup: string;
  songs: string[];
}

export interface SmartToneVariation {
  id: string;
  label: string;
  title: string;
  genre: string;
  explanation: string;
  workaround_note: string | null;
  meta: SmartToneMeta;
  preset_data: Preset;
  compensation?: CompensationResult | null;
}

export interface SmartToneGuitarOptions {
  userProfile: GuitarProfileInput;
  enabled: boolean;
}

export interface SmartToneResult {
  language: "en" | "id";
  kbVersion: string;
  kbSource: "supabase" | "cache" | "offline";
  matchedIds: string[];
  unrecognized?: boolean;
  suggestions?: string[];
  variations: SmartToneVariation[];
}

const KB_CACHE_KEY = "trident_smart_tone_kb_v1";

interface CachedKbPayload {
  version: string;
  updatedAt: string;
  entries: ToneKbEntry[];
}

let memoryKb: ToneKbEntry[] = [];
let memoryVersion = "1.0";
let memorySource: "supabase" | "cache" | "offline" = "offline";
let fetchStarted = false;
let bundledKbPromise: Promise<void> | null = null;

async function ensureBundledKbLoaded(): Promise<void> {
  if (memoryKb.length > 0) return;
  if (!bundledKbPromise) {
    bundledKbPromise = import("../data/defaultToneKB.json")
      .then((mod) => {
        if (memoryKb.length === 0) {
          const data = mod.default ?? mod;
          memoryKb = (data.entries ?? []) as ToneKbEntry[];
          memoryVersion = data.version || "1.0";
          memorySource = "offline";
        }
      })
      .catch(() => {
        // Ignore if bundled JSON chunk fails to load
      });
  }
  await bundledKbPromise;
}

function readCachedKb(): CachedKbPayload | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(KB_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedKbPayload;
    if (!Array.isArray(parsed.entries) || parsed.entries.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedKb(entries: ToneKbEntry[], version: string): void {
  try {
    if (typeof localStorage === "undefined") return;
    const payload: CachedKbPayload = {
      version,
      updatedAt: new Date().toISOString(),
      entries,
    };
    localStorage.setItem(KB_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function getActiveToneKbStatus(): {
  version: string;
  source: "supabase" | "cache" | "offline";
  entryCount: number;
} {
  return {
    version: memoryVersion,
    source: memorySource,
    entryCount: memoryKb.length,
  };
}

/**
 * Loads cached KB immediately if available, then silently fetches the latest
 * public tone_knowledge_base rows from Supabase (zero login / zero API key).
 */
export async function refreshToneKbInBackground(): Promise<{
  version: string;
  source: "supabase" | "cache" | "offline";
  entryCount: number;
}> {
  if (memorySource === "offline") {
    const cached = readCachedKb();
    if (cached) {
      memoryKb = cached.entries;
      memoryVersion = cached.version;
      memorySource = "cache";
    } else {
      await ensureBundledKbLoaded();
    }
  }

  if (!supabase) return getActiveToneKbStatus();

  try {
    const pageSize = 500;
    const allRows: ToneKbEntry[] = [];
    for (let from = 0; from < 5000; from += pageSize) {
      const { data, error } = await supabase
        .from("tone_knowledge_base")
        .select(
          "id,version,category,keywords,delta,workaround_note_en,explanation_en,updated_at",
        )
        .order("updated_at", { ascending: false })
        .range(from, from + pageSize - 1);

      if (error || !Array.isArray(data)) break;
      allRows.push(...(data as ToneKbEntry[]));
      if (data.length < pageSize) break;
    }

    if (allRows.length > 0) {
      const version = allRows[0]?.version || memoryVersion;
      memoryKb = allRows;
      memoryVersion = version;
      memorySource = "supabase";
      writeCachedKb(allRows, version);
    }
  } catch {
    // Offline or table not created yet — stay on cache/bundled JSON seamlessly
  }

  return getActiveToneKbStatus();
}

export function ensureToneKbStarted(): void {
  if (fetchStarted) return;
  fetchStarted = true;
  void refreshToneKbInBackground();
}

// ===== Lightweight EN/ID NLP Helpers =====

const ID_HINT_WORDS = [
  "yang", "untuk", "dengan", "tanpa", "jangan", "kurang", "gak", "ga", "nggak", "tidak",
  "bikin", "buatin", "suara", "bening", "anget", "hangat", "tipis", "gahar", "melengking",
  "banget", "parah", "dikit", "sedikit", "agak", "halus", "ketat", "nendang", "tebal",
  "kotor", "cadas", "syahdu", "luas", "gema", "pantul", "akustik", "tumpuk", "dua", "pakai",
];

function detectLanguage(input: string): "en" | "id" {
  const lower = ` ${input.toLowerCase().replace(/[^a-z0-9\s]/g, " ")} `;
  let idScore = 0;
  for (const w of ID_HINT_WORDS) {
    if (lower.includes(` ${w} `)) idScore++;
  }
  return idScore > 0 ? "id" : "en";
}

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+/-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  if (Math.abs(a.length - b.length) > 2) return 99;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function keywordMatchesExact(normalizedPrompt: string, keyword: string): boolean {
  const kw = keyword.toLowerCase().trim();
  if (!kw) return false;

  // Word-boundary exact match so short words like "dio", "king", "creed", "white",
  // "cream", "izzy", "andra", "hole" do NOT falsely match inside other band names
  // (e.g. "audioslave", "breaking benjamin", "creedence", "whitesnake", "screaming trees").
  const pattern = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(kw)}(?:$|[^a-z0-9])`);
  if (pattern.test(normalizedPrompt)) return true;

  // Joined-word match (e.g. "greenday" matches "green day", "dreamtheater" matches "dream theater")
  if (kw.includes(" ")) {
    const compactKw = kw.replace(/\s+/g, "");
    if (compactKw.length >= 6) {
      const tokens = normalizedPrompt.split(/[^a-z0-9]+/).filter(Boolean);
      if (tokens.some((t) => t === compactKw)) return true;
    }
  }
  return false;
}

function keywordMatches(normalizedPrompt: string, tokens: string[], keyword: string): boolean {
  if (keywordMatchesExact(normalizedPrompt, keyword)) return true;

  const kw = keyword.toLowerCase().trim();
  // Single-word typo tolerance via Levenshtein distance (require length >= 5 so 4-letter
  // band words like "park" don't collide with modifiers like "dark")
  if (!kw.includes(" ") && kw.length >= 5) {
    const maxDist = kw.length >= 7 ? 2 : 1;
    for (const tok of tokens) {
      if (tok.length < 5) continue;
      if (levenshtein(tok, kw) <= maxDist) return true;
    }
  }
  return false;
}

const BLOCK_NEGATION_KEYWORDS: Array<{ blockId: SignalBlockId; terms: string[] }> = [
  { blockId: "DLY", terms: ["delay", "echo", "gema", "pantul"] },
  { blockId: "RVB", terms: ["reverb", "hall", "spring", "plate", "shimmer"] },
  { blockId: "MOD", terms: ["chorus", "korus", "phaser", "flanger", "tremolo", "mod"] },
  { blockId: "BST", terms: ["boost", "booster", "drive", "overdrive", "screamer"] },
  { blockId: "NG", terms: ["gate", "noise gate"] },
  { blockId: "FX", terms: ["comp", "compressor", "kompresor", "wah"] },
  { blockId: "EQ", terms: ["eq"] },
];

function detectNegatedBlocks(normalizedPrompt: string, negationWords: string[]): Set<SignalBlockId> {
  const negated = new Set<SignalBlockId>();
  const negPattern = negationWords
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  if (!negPattern) return negated;

  for (const { blockId, terms } of BLOCK_NEGATION_KEYWORDS) {
    for (const term of terms) {
      const re = new RegExp(`(?:\\b(?:${negPattern})\\b)(?:\\s+\\w+){0,2}\\s+\\b${term}\\b`, "i");
      if (re.test(normalizedPrompt)) {
        negated.add(blockId);
      }
    }
  }
  return negated;
}

function detectIntensity(normalizedPrompt: string, kb: ToneKbEntry[]): number {
  let factor = 1.0;
  const tokens = normalizedPrompt.split(" ");
  for (const entry of kb) {
    if (entry.category !== "intensity") continue;
    const hit = entry.keywords.some((kw) => keywordMatches(normalizedPrompt, tokens, kw));
    if (!hit) continue;
    if (entry.id.includes("strong")) factor = 1.4;
    if (entry.id.includes("mild")) factor = 0.5;
  }
  return factor;
}

function invertDelta(delta: ToneDelta): ToneDelta {
  if (!delta.blocks) return delta;
  const nextBlocks: ToneDelta["blocks"] = {};
  for (const [blkId, cfg] of Object.entries(delta.blocks) as Array<[SignalBlockId, NonNullable<ToneDelta["blocks"]>[SignalBlockId]]>) {
    if (!cfg) continue;
    const nextCfg = { ...cfg };
    if (cfg.params) {
      const inv: Record<string, number> = {};
      for (const [k, v] of Object.entries(cfg.params)) inv[k] = -v;
      nextCfg.params = inv;
    }
    if (cfg.enabled === true) nextCfg.enabled = false;
    nextBlocks[blkId] = nextCfg;
  }
  return { ...delta, blocks: nextBlocks };
}

const TONE_META_BY_ID: Record<string, SmartToneMeta> = {
  "arch-clean-glass": {
    guitar: "Strat / Tele Single-Coil",
    pickup: "Neck or Position 4",
    songs: ["Slow Dancing in a Burning Room (style)", "Little Wing (clean intro)"],
  },
  "arch-jazz-warm": {
    guitar: "Hollowbody / Semi-Hollow (ES-335)",
    pickup: "Neck Humbucker (tone rolled slightly down)",
    songs: ["Autumn Leaves", "Breezin' (style)"],
  },
  "arch-edge-breakup": {
    guitar: "Telecaster / Stratocaster / Gretsch",
    pickup: "Bridge or Middle pickup",
    songs: ["Where the Streets Have No Name (style)", "Yellow (clean/crunch)"],
  },
  "arch-blues-warm": {
    guitar: "Stratocaster / ES-335",
    pickup: "Neck / Position 4",
    songs: ["Pride and Joy (style)", "The Thrill Is Gone"],
  },
  "arch-classic-rock": {
    guitar: "Les Paul / SG",
    pickup: "Bridge Humbucker",
    songs: ["Back in Black", "Highway to Hell"],
  },
  "arch-hard-rock-lead": {
    guitar: "Superstrat (HSS / HH)",
    pickup: "Bridge Humbucker",
    songs: ["Sweet Child O' Mine (solo)", "Flying in a Blue Dream (style)"],
  },
  "arch-modern-metal": {
    guitar: "7-String / Baritone / HH Metal Guitar",
    pickup: "High-Output Bridge Humbucker",
    songs: ["Master of Puppets", "Bleed (style)"],
  },
  "arch-funk-pop": {
    guitar: "Stratocaster",
    pickup: "Position 4 (Neck + Middle)",
    songs: ["Le Freak", "Get Lucky"],
  },
  "arch-ambient-worship": {
    guitar: "Telecaster / Jazzmaster / Semi-Hollow",
    pickup: "Middle or Neck pickup",
    songs: ["Oceans (style)", "What a Beautiful Name (style)"],
  },
  "arch-acoustic": {
    guitar: "Acoustic-Electric (Piezo)",
    pickup: "Piezo / Acoustic Blend",
    songs: ["Blackbird (style)", "Fast Car (style)"],
  },
  "artist-john-mayer": {
    guitar: "Stratocaster (Silver Sky / '63-style)",
    pickup: "Neck or Position 4",
    songs: ["Slow Dancing in a Burning Room", "Gravity"],
  },
  "artist-gilmour": {
    guitar: "Stratocaster ('Black Strat')",
    pickup: "Neck or Bridge single-coil",
    songs: ["Comfortably Numb", "Time"],
  },
  "artist-srv": {
    guitar: "Stratocaster (heavy strings)",
    pickup: "Neck / Position 4",
    songs: ["Pride and Joy", "Texas Flood"],
  },
  "artist-metallica": {
    guitar: "Explorer / Flying V / LP (EMG HH)",
    pickup: "Active Bridge Humbucker",
    songs: ["Master of Puppets", "Enter Sandman"],
  },
  "artist-satriani-vai": {
    guitar: "Ibanez JS / JEM (HH/HSH)",
    pickup: "High-Output Bridge Humbucker",
    songs: ["Surfing with the Alien", "For the Love of God"],
  },
};

const DEFAULT_TONE_META: SmartToneMeta = {
  guitar: "Any Electric Guitar",
  pickup: "Bridge or Neck pickup",
  songs: ["General live & studio use"],
};

function makeShortTitle(base: string, suffix: string): string {
  const maxBase = Math.max(4, 16 - suffix.length - 1);
  return `${base.slice(0, maxBase).trim()} ${suffix}`.slice(0, 16);
}

const PHONETIC_CORRECTIONS: Array<[RegExp, string]> = [
  [/\bsatriyani\b/gi, "Satriani"],
  [/\bsteave?\s*vai\b/gi, "Steve Vai"],
  [/\bjimmy\s*hendrix\b/gi, "Jimi Hendrix"],
  [/\bgilmore\b/gi, "Gilmour"],
  [/\bkrunch\b/gi, "crunch"],
  [/\bcrunsh\b/gi, "crunch"],
  [/\bover\s+drive\b/gi, "overdrive"],
  [/\bdilei\b|\bdelai\b/gi, "delay"],
  [/\breverp\b|\brefreb\b|\briverb\b/gi, "reverb"],
  [/\bshimer\b/gi, "shimmer"],
  [/\bkorus\b/gi, "chorus"],
  [/\bplaksi\b|\bpleksy\b/gi, "plexi"],
  [/\bdambel\b|\bdumbel\b/gi, "Dumble"],
  [/\bmetel\b/gi, "metal"],
  [/\bbluus\b|\bblus\b/gi, "blues"],
  [/\bfungky\b|\bfungki\b/gi, "funky"],
  [/\bambien\b/gi, "ambient"],
  [/\bworsip\b/gi, "worship"],
  [/\bga\s+pake\b|\bgak\s+pake\b/gi, "tanpa"],
  [/\bdistorsi\b/gi, "distortion"],
];

/**
 * Auto-corrects voice/typed text against phonetic guitar typos and the active
 * Tone Knowledge Base dictionary (EN + ID slang & artist names).
 */
export function autoCorrectTonePrompt(rawInput: string): string {
  let text = rawInput.trim();
  if (!text) return "";

  for (const [pattern, replacement] of PHONETIC_CORRECTIONS) {
    text = text.replace(pattern, replacement);
  }

  const kb = memoryKb;
  const normalizedRaw = normalizeText(text);

  // Protect any word that is part of an exact multi-word phrase or single-word keyword in the KB
  // so e.g. "dream" inside "Dream Theater" is never rewritten to "dreamy" or "cream".
  const protectedWords = new Set<string>();
  const singleKeywords = new Set<string>();
  for (const entry of kb) {
    for (const kw of entry.keywords) {
      const k = kw.trim().toLowerCase();
      if (!k) continue;
      if (k.includes(" ")) {
        if (keywordMatchesExact(normalizedRaw, k)) {
          for (const part of k.split(/\s+/)) {
            const c = part.replace(/[^a-z0-9]/g, "");
            if (c) protectedWords.add(c);
          }
        }
      } else if (k.length >= 5) {
        singleKeywords.add(k);
      }
    }
  }

  const correctedTokens = text.split(/\s+/).map((tok) => {
    const clean = tok.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (clean.length < 5 || singleKeywords.has(clean) || protectedWords.has(clean)) return tok;

    let bestWord: string | null = null;
    let bestDist = clean.length >= 7 ? 2 : 1;
    for (const kw of singleKeywords) {
      const d = levenshtein(clean, kw);
      if (d > 0 && d <= bestDist) {
        bestDist = d;
        bestWord = kw;
      }
    }
    return bestWord ?? tok;
  });

  return correctedTokens.join(" ");
}

/**
 * Generates 3 hardware-validated NUX Trident tone variations from a natural-language
 * prompt in English or Indonesian. All returned UI copy & explanations are in English.
 */
function resolveTargetGuitarProfile(meta: SmartToneMeta): GuitarProfileInput | null {
  const catalog = getGuitarCatalog();
  if (!meta.guitar || catalog.length === 0) return null;
  const cleanedGuitar = meta.guitar
    .replace(/\([^)]*\)/g, " ")
    .replace(/['"].*?['"]/g, " ")
    .split("/")[0]
    .trim();
  if (!cleanedGuitar) return null;

  const res = resolveGuitar(cleanedGuitar, catalog);
  if (res.status !== "resolved") return null;

  const pText = (meta.pickup || "").toLowerCase();
  const selectedPosition = pText.includes("neck") && pText.includes("middle")
    ? "middle"
    : pText.includes("neck")
      ? "neck"
      : pText.includes("middle")
        ? "middle"
        : "bridge";

  return buildGuitarProfileFromResolution(res.guitar, { selectedPosition }).profile;
}

function compensateVariationPreset(
  preset: Preset,
  meta: SmartToneMeta,
  guitarOptions?: SmartToneGuitarOptions,
): { preset: Preset; compensation: CompensationResult | null } {
  if (!guitarOptions?.enabled) return { preset, compensation: null };
  const targetProfile = resolveTargetGuitarProfile(meta);
  const gainParam = preset.blocks.AMP?.params?.knob2;
  const targetGainLevel =
    typeof gainParam === "number"
      ? gainParam >= 75
        ? "high"
        : gainParam >= 48
          ? "crunch"
          : "clean"
      : null;
  const res = applyGuitarCompensation(preset, guitarOptions.userProfile, {
    targetProfile,
    targetGainLevel,
  });
  return { preset: res.preset, compensation: res.compensation };
}

function prettifyEntryLabel(entry: ToneKbEntry): string {
  const cleanedId = entry.id
    .replace(/^(artist|arch|mod|wa)-/, "")
    .replace(/-\d+$/, "");
  const fallback = cleanedId
    .split("-")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
  if (entry.category === "artist_ref" && fallback) return fallback;
  return fallback || (entry.keywords[0] ?? entry.id);
}

function findToneSuggestions(
  normalized: string,
  tokens: string[],
  kb: ToneKbEntry[],
  fuzzyMatchedArtists: ToneKbEntry[],
  limit = 6,
): string[] {
  const scored: Array<{ label: string; score: number }> = [];
  const seen = new Set<string>();
  const meaningfulTokens = tokens.filter((t) => t.length >= 3);

  // Any fuzzy-matched artist is a high-priority suggestion
  for (const a of fuzzyMatchedArtists) {
    const label = prettifyEntryLabel(a);
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      scored.push({ label, score: 100 });
    }
  }

  for (const entry of kb) {
    if (entry.category === "negation" || entry.category === "intensity") continue;
    let bestScore = 0;

    for (const kwRaw of entry.keywords) {
      const kw = normalizeText(kwRaw);
      if (!kw || kw.length < 3) continue;
      if (normalized.length >= 3 && (kw.includes(normalized) || normalized.includes(kw))) {
        bestScore = Math.max(bestScore, 80);
      }
      const kwTokens = kw.split(" ");
      for (const t of meaningfulTokens) {
        for (const kt of kwTokens) {
          if (kt.length < 3) continue;
          if (kt.startsWith(t) || t.startsWith(kt)) {
            bestScore = Math.max(bestScore, 65);
          } else {
            const dist = levenshtein(t, kt);
            if (dist === 1 && Math.min(t.length, kt.length) >= 4) {
              bestScore = Math.max(bestScore, 55);
            } else if (dist === 2 && Math.min(t.length, kt.length) >= 6) {
              bestScore = Math.max(bestScore, 40);
            }
          }
        }
      }
    }

    if (bestScore > 0) {
      const label = prettifyEntryLabel(entry);
      const key = label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        scored.push({ label, score: bestScore });
      }
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.label);
}

export function generateSmartToneVariations(
  prompt: string,
  baseSlot = 0,
  guitarOptions?: SmartToneGuitarOptions,
): SmartToneResult {
  ensureToneKbStarted();

  const kb = memoryKb;
  const normalizedRaw = normalizeText(prompt);
  // If raw input already has an exact artist_ref match, keep it untouched so autocorrect
  // cannot corrupt valid multi-word band names (e.g. "Dream Theater" -> "dreamy theater").
  const hasRawExactArtist = kb.some(
    (entry) =>
      entry.category === "artist_ref" &&
      entry.keywords.some((kw) => keywordMatchesExact(normalizedRaw, kw)),
  );
  const correctedPrompt = hasRawExactArtist ? prompt.trim() : autoCorrectTonePrompt(prompt);
  const language = detectLanguage(correctedPrompt);
  const normalized = normalizeText(correctedPrompt);
  const tokens = normalized ? normalized.split(" ") : [];

  const negationEntry = kb.find((e) => e.category === "negation");
  const negationWords = negationEntry?.keywords ?? [
    "no", "without", "less", "not", "tanpa", "jangan", "kurang", "gak usah", "ga usah",
  ];
  const negatedBlocks = detectNegatedBlocks(normalized, negationWords);
  const intensity = detectIntensity(normalized, kb);

  const matchedArchetypes: ToneKbEntry[] = [];
  const exactMatchedArtists: ToneKbEntry[] = [];
  const fuzzyMatchedEntries: ToneKbEntry[] = [];
  const matchedModifiers: ToneKbEntry[] = [];
  const matchedWorkarounds: ToneKbEntry[] = [];

  for (const entry of kb) {
    if (entry.category === "negation" || entry.category === "intensity") continue;
    const exactMatch = entry.keywords.some((kw) => keywordMatchesExact(normalized, kw));
    const fuzzyMatch = !exactMatch && entry.keywords.some((kw) => keywordMatches(normalized, tokens, kw));
    if (!exactMatch && !fuzzyMatch) continue;

    if (!exactMatch) {
      fuzzyMatchedEntries.push(entry);
      continue;
    }

    if (entry.category === "artist_ref") exactMatchedArtists.push(entry);
    else if (entry.category === "base_archetype") matchedArchetypes.push(entry);
    else if (entry.category === "workaround_rule") matchedWorkarounds.push(entry);
    else if (entry.category === "modifier") matchedModifiers.push(entry);
  }

  // Only use exact KB matches as generated presets — never force fuzzy guesses as results.
  const matchedArtists = exactMatchedArtists;

  // Do NOT force fake results when the KB did not recognize any artist, archetype, modifier, or workaround.
  // Return 0 results and surface close keyword suggestions instead.
  if (
    matchedArtists.length === 0 &&
    matchedArchetypes.length === 0 &&
    matchedModifiers.length === 0 &&
    matchedWorkarounds.length === 0
  ) {
    const suggestions = findToneSuggestions(normalized, tokens, kb, fuzzyMatchedEntries);
    return {
      language,
      kbVersion: memoryVersion,
      kbSource: memorySource,
      matchedIds: [],
      unrecognized: true,
      suggestions,
      variations: [],
    };
  }

  // Helper to resolve an entry's SmartToneMeta cleanly
  const resolveMeta = (entry: ToneKbEntry | undefined): SmartToneMeta => {
    const kbMeta = entry?.delta?.meta;
    if (kbMeta && kbMeta.guitar) {
      return {
        guitar: kbMeta.guitar,
        pickup: kbMeta.pickup || "Bridge / Neck pickup",
        songs:
          Array.isArray(kbMeta.songs) && kbMeta.songs.length > 0
            ? kbMeta.songs
            : ["Signature rig voicing"],
      };
    }
    return (entry && TONE_META_BY_ID[entry.id]) || DEFAULT_TONE_META;
  };

  // Multi-preset artist mode: when 2+ distinct artist_ref entries match (e.g. Green Day Dookie vs American Idiot,
  // Incubus 4 eras, Metallica heavy vs clean), show EACH real preset with its own guitar/pickup/songs/settings!
  if (matchedArtists.length >= 2) {
    const multiVariations: SmartToneVariation[] = matchedArtists.slice(0, 6).map((artist, idx) => {
      let preset = applyToneDelta(createBlankPreset(baseSlot), artist.delta, 1.0);
      const entryExps: string[] = [];
      const entryWorkarounds: string[] = [];
      const entryGenre = artist.delta.genre || "Rock";

      if (artist.explanation_en) entryExps.push(artist.explanation_en);
      if (artist.workaround_note_en) entryWorkarounds.push(artist.workaround_note_en);

      for (const wa of matchedWorkarounds) {
        preset = applyToneDelta(preset, wa.delta, 1.0);
        if (wa.workaround_note_en) entryWorkarounds.push(wa.workaround_note_en);
      }
      for (const mod of matchedModifiers) {
        const modBlocks = Object.keys(mod.delta.blocks ?? {}) as SignalBlockId[];
        const isNegated = modBlocks.length > 0 && modBlocks.every((b) => negatedBlocks.has(b));
        if (isNegated) {
          preset = applyToneDelta(preset, invertDelta(mod.delta), intensity);
        } else {
          preset = applyToneDelta(preset, mod.delta, intensity);
          if (mod.explanation_en && entryExps.length < 3) entryExps.push(mod.explanation_en);
        }
      }
      for (const blkId of negatedBlocks) {
        preset = applyToneDelta(preset, { blocks: { [blkId]: { enabled: false } } });
      }

      const prettyLabel = artist.id
        .replace(/^artist-/, "")
        .split("-")
        .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
        .join(" ");
      const shortRoot = prettyLabel.slice(0, 12);
      const artistMeta = resolveMeta(artist);
      const rawPreset = sanitizePreset({ ...preset, name: makeShortTitle(shortRoot, `V${idx + 1}`) }, baseSlot);
      const compRes = compensateVariationPreset(rawPreset, artistMeta, guitarOptions);

      return {
        id: artist.id,
        label: prettyLabel,
        title: compRes.preset.name,
        genre: entryGenre,
        explanation: entryExps.join(" ") || "Voiced directly within NUX Trident hardware capabilities.",
        workaround_note: entryWorkarounds.length > 0 ? entryWorkarounds.join(" ") : null,
        meta: artistMeta,
        preset_data: compRes.preset,
        compensation: compRes.compensation,
      };
    });

    const matchedIds = [
      ...matchedArtists.slice(0, 6).map((a) => a.id),
      ...matchedWorkarounds.map((w) => w.id),
      ...matchedModifiers.map((m) => m.id),
    ];

    return {
      language,
      kbVersion: memoryVersion,
      kbSource: memorySource,
      matchedIds,
      variations: multiVariations,
    };
  }

  // Pick starting base preset (artist ref > archetype > sensible base when modifiers/workarounds matched)
  let basePreset = createBlankPreset(baseSlot);
  let genre = "Rock";
  const explanations: string[] = [];
  const workarounds: string[] = [];
  const matchedIds: string[] = [];

  const primaryBase =
    matchedArtists[0] ??
    matchedArchetypes[0] ??
    kb.find((e) => e.id === "arch-edge-breakup") ??
    kb.find((e) => e.category === "base_archetype");

  if (primaryBase) {
    matchedIds.push(primaryBase.id);
    basePreset = applyToneDelta(basePreset, primaryBase.delta, 1.0);
    if (primaryBase.delta.genre) genre = primaryBase.delta.genre;
    const exp = primaryBase.explanation_en;
    if (exp) explanations.push(exp);
    if (primaryBase.workaround_note_en) workarounds.push(primaryBase.workaround_note_en);
  }

  // Apply workarounds
  for (const wa of matchedWorkarounds) {
    matchedIds.push(wa.id);
    basePreset = applyToneDelta(basePreset, wa.delta, 1.0);
    const note = wa.workaround_note_en;
    if (note) workarounds.push(note);
  }

  // Apply modifiers (with negation check)
  for (const mod of matchedModifiers) {
    matchedIds.push(mod.id);
    const modBlocks = Object.keys(mod.delta.blocks ?? {}) as SignalBlockId[];
    const isNegated = modBlocks.length > 0 && modBlocks.every((b) => negatedBlocks.has(b));
    if (isNegated) {
      basePreset = applyToneDelta(basePreset, invertDelta(mod.delta), intensity);
    } else {
      basePreset = applyToneDelta(basePreset, mod.delta, intensity);
      const exp = mod.explanation_en;
      if (exp && explanations.length < 3) explanations.push(exp);
    }
  }

  // Enforce explicit negated blocks off
  for (const blkId of negatedBlocks) {
    basePreset = applyToneDelta(basePreset, {
      blocks: { [blkId]: { enabled: false } },
    });
  }

  const labelRoot =
    (prompt.trim().replace(/[^\x20-\x7E]/g, "").split(/\s+/).slice(0, 2).join(" ") || genre).slice(0, 11);

  const classicPreset = sanitizePreset(
    {
      ...basePreset,
      name: makeShortTitle(labelRoot, "CLS"),
    },
    baseSlot,
  );

  const tighterPreset = sanitizePreset(
    applyToneDelta(
      basePreset,
      {
        blocks: {
          NG: basePreset.blocks.AMP.params.knob2 >= 45 ? { enabled: true, modelId: 1, params: { knob1: 12 } } : undefined,
          CAB: { params: { knob4: 14, knob5: -4 } },
          DLY: negatedBlocks.has("DLY") ? { enabled: false } : { params: { knob3: -12 } },
          RVB: negatedBlocks.has("RVB") ? { enabled: false } : { params: { knob2: -10 } },
          EQ: { enabled: true, modelId: 1, setParams: { knob1: 42, knob2: 48, knob3: 54, knob4: 60, knob5: 58, knob6: 52, knob7: 50, knob8: 52 } },
        },
      },
      1.0,
    ),
    baseSlot,
  );
  tighterPreset.name = makeShortTitle(labelRoot, "TGT");

  const ambientPreset = sanitizePreset(
    applyToneDelta(
      basePreset,
      {
        dlyRvbRouting: "parallel",
        blocks: {
          MOD: negatedBlocks.has("MOD")
            ? { enabled: false }
            : { enabled: true, modelId: basePreset.blocks.MOD.modelId || 2, setParams: { knob1: 30, knob2: 38, knob3: 36 } },
          DLY: negatedBlocks.has("DLY")
            ? { enabled: false }
            : { enabled: true, modelId: 3, setParams: { knob1: 44, knob2: 46, knob3: 38 } },
          RVB: negatedBlocks.has("RVB")
            ? { enabled: false }
            : { enabled: true, modelId: 5, setParams: { knob1: 58, knob2: 54 } },
        },
      },
      1.0,
    ),
    baseSlot,
  );
  ambientPreset.name = makeShortTitle(labelRoot, "AMB");

  const baseExplanation =
    explanations.join(" ") ||
    "Voiced directly within NUX Trident hardware capabilities.";

  const workaroundNote = workarounds.length > 0 ? workarounds.join(" ") : null;
  const kbMeta = primaryBase?.delta?.meta;
  const baseMeta: SmartToneMeta =
    kbMeta && kbMeta.guitar
      ? {
          guitar: kbMeta.guitar,
          pickup: kbMeta.pickup || "Bridge / Neck pickup",
          songs:
            Array.isArray(kbMeta.songs) && kbMeta.songs.length > 0
              ? kbMeta.songs
              : ["Signature rig voicing"],
        }
      : (primaryBase && TONE_META_BY_ID[primaryBase.id]) || DEFAULT_TONE_META;

  const classicMeta: SmartToneMeta = baseMeta;
  const tighterMeta: SmartToneMeta = {
    guitar: baseMeta.guitar,
    pickup: "Bridge position (tighter attack & pick definition)",
    songs: baseMeta.songs.length > 1 ? [baseMeta.songs[0], "Live rhythm / band mix"] : [...baseMeta.songs, "Live rhythm mix"],
  };
  const ambientMeta: SmartToneMeta = {
    guitar: baseMeta.guitar,
    pickup: "Neck / Middle position (warmer harmonic bloom)",
    songs: baseMeta.songs.length > 1 ? [baseMeta.songs[baseMeta.songs.length - 1], "Intro / atmospheric solo"] : [...baseMeta.songs, "Atmospheric / solo"],
  };

  const classicComp = compensateVariationPreset(classicPreset, classicMeta, guitarOptions);
  const tighterComp = compensateVariationPreset(tighterPreset, tighterMeta, guitarOptions);
  const ambientComp = compensateVariationPreset(ambientPreset, ambientMeta, guitarOptions);

  return {
    language,
    kbVersion: memoryVersion,
    kbSource: memorySource,
    matchedIds,
    variations: [
      {
        id: "classic",
        label: "Spot-On / Classic",
        title: classicComp.preset.name,
        genre,
        explanation: baseExplanation,
        workaround_note: workaroundNote,
        meta: classicMeta,
        preset_data: classicComp.preset,
        compensation: classicComp.compensation,
      },
      {
        id: "tighter",
        label: "Tighter / Focused",
        title: tighterComp.preset.name,
        genre,
        explanation: `${baseExplanation} Trims excess low end and time-based wash so the tone sits tighter in a full mix.`,
        workaround_note: workaroundNote,
        meta: tighterMeta,
        preset_data: tighterComp.preset,
        compensation: tighterComp.compensation,
      },
      {
        id: "ambient",
        label: "Ambient / Expressive",
        title: ambientComp.preset.name,
        genre,
        explanation: `${baseExplanation} Adds parallel Delay/Reverb space and subtle modulation for a wider, more expressive feel.`,
        workaround_note: workaroundNote,
        meta: ambientMeta,
        preset_data: ambientComp.preset,
        compensation: ambientComp.compensation,
      },
    ],
  };
}
