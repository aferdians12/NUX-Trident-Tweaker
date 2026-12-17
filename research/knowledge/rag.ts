import { z } from "zod";
import rawKb from "./artist_tones.json";
import { getActiveToneDatabase, type ToneDbArtistProfile } from "@data/index";

export const ArtistEraSchema = z.object({
  name: z.string().min(1),
  years: z.string().default(""),
  amps: z.array(z.string()),
  cabs: z.array(z.string()),
  pedals: z.array(z.string()),
  settingsHints: z.object({
    gain: z.number().min(0).max(100),
    bass: z.number().min(0).max(100),
    middle: z.number().min(0).max(100),
    treble: z.number().min(0).max(100),
    presence: z.number().min(0).max(100),
    gateThreshold: z.number().min(0).max(100),
    eqCurve: z.array(z.number().min(0).max(100)).length(7),
    delayMix: z.number().min(0).max(100),
    reverbMix: z.number().min(0).max(100),
  }),
});

export const ArtistToneEntrySchema = z.object({
  id: z.string().min(1),
  artist: z.string().min(1),
  aliases: z.array(z.string()),
  guitar: z.string(),
  pickups: z.string(),
  genre: z.string(),
  tags: z.array(z.string()),
  trusted: z.boolean().default(true),
  /** Internal audit field only — never render in UI. */
  sourceUrls: z.array(z.string()).default([]),
  eras: z.array(ArtistEraSchema).min(1),
});

export type ArtistEra = z.infer<typeof ArtistEraSchema>;
export type ArtistToneEntry = z.infer<typeof ArtistToneEntrySchema>;

const KbFileSchema = z.object({
  artists: z.array(ArtistToneEntrySchema),
});

const parsedKb = KbFileSchema.parse(rawKb);

const runtimeEntries: ArtistToneEntry[] = [...parsedKb.artists];

const GENERIC_TONE_WORDS = new Set([
  "sound", "tone", "heavy", "rock", "metal", "blues", "clean", "guitar",
  "solo", "lead", "rhythm", "live", "band", "create", "make", "preset", "rig",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Bounded Levenshtein edit distance for catching artist name typos (e.g. "trimonti" -> "tremonti").
 */
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 3) return 4;
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}

export interface RagMatch {
  entry: ArtistToneEntry;
  matchedEra: ArtistEra;
  score: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

/**
 * Add or update a knowledge base entry in memory (e.g., from Mode A research review).
 */
export function upsertLocalArtistTone(entry: ArtistToneEntry): ArtistToneEntry {
  const valid = ArtistToneEntrySchema.parse(entry);
  const idx = runtimeEntries.findIndex((e) => e.id === valid.id);
  if (idx >= 0) runtimeEntries[idx] = valid;
  else runtimeEntries.push(valid);
  return valid;
}

export function listLocalArtistTones(): ArtistToneEntry[] {
  return [...runtimeEntries];
}

function defaultSettingsForGenre(genre: string) {
  const g = genre.toLowerCase();
  if (g.includes("metal") || g.includes("thrash")) {
    return {
      gain: 78,
      bass: 54,
      middle: 44,
      treble: 64,
      presence: 58,
      gateThreshold: 55,
      eqCurve: [46, 52, 48, 42, 54, 58, 48],
      delayMix: 14,
      reverbMix: 16,
    };
  }
  if (g.includes("blues") || g.includes("clean") || g.includes("pop")) {
    return {
      gain: 38,
      bass: 52,
      middle: 58,
      treble: 62,
      presence: 52,
      gateThreshold: 15,
      eqCurve: [50, 52, 56, 56, 54, 52, 48],
      delayMix: 12,
      reverbMix: 28,
    };
  }
  return {
    gain: 62,
    bass: 52,
    middle: 56,
    treble: 60,
    presence: 55,
    gateThreshold: 30,
    eqCurve: [48, 52, 54, 52, 54, 54, 50],
    delayMix: 18,
    reverbMix: 22,
  };
}

function profileToArtistToneEntry(profile: ToneDbArtistProfile): ArtistToneEntry {
  const hints = profile.settingsHints ?? defaultSettingsForGenre(profile.primaryGenre);
  const eqCurve =
    Array.isArray(hints.eqCurve) && hints.eqCurve.length === 7
      ? hints.eqCurve
      : [50, 50, 50, 50, 50, 50, 50];

  return {
    id: profile.artistId,
    artist: profile.canonicalName,
    aliases: profile.aliases,
    guitar: profile.guitars[0]?.canonicalName ?? "Electric Guitar",
    pickups: profile.primaryGenre.toLowerCase().includes("metal") ? "Humbuckers" : "Single-Coil / Humbucker",
    genre: profile.primaryGenre,
    tags: profile.primaryGenre
      .toLowerCase()
      .split(/[\s/]+/)
      .filter((w) => w.length >= 3),
    trusted: profile.confidence !== "UNVERIFIED",
    // Never surface internal source URLs into UI-facing RAG entries
    sourceUrls: [],
    eras: [
      {
        name: profile.hasUserOverride ? "User Custom Rig" : "Documented Rig",
        years: profile.activeYears,
        amps: profile.amps.map((a) => a.canonicalName),
        cabs: profile.cabs.map((c) => c.canonicalName),
        pedals: profile.pedals.map((p) => p.canonicalName),
        settingsHints: {
          gain: hints.gain,
          bass: hints.bass,
          middle: hints.middle,
          treble: hints.treble,
          presence: hints.presence,
          gateThreshold: hints.gateThreshold,
          eqCurve,
          delayMix: hints.delayMix,
          reverbMix: hints.reverbMix,
        },
      },
    ],
  };
}

/**
 * Offline-first RAG retriever.
 * Queries the local SQLite `ToneDatabase` first when initialized, falling back to
 * `/research/knowledge/artist_tones.json` only if the SQLite seed has not loaded yet.
 * Handles typos ("Mark trimonti" -> Mark Tremonti) and mixed Indonesian/English prompts.
 */
export function retrieveArtistTones(query: string, topK = 3): RagMatch[] {
  const activeDb = getActiveToneDatabase();
  if (activeDb && activeDb.isReady()) {
    const dbHits = activeDb.searchArtists(query, topK);
    if (dbHits.length > 0) {
      const mapped: RagMatch[] = [];
      for (const hit of dbHits) {
        const profile = activeDb.getArtistToneProfile(hit.artistId);
        if (!profile) continue;
        const entry = profileToArtistToneEntry(profile);
        const era = hit.matchedSong
          ? {
              ...entry.eras[0],
              name: `${hit.matchedSong.title} (${hit.matchedSong.tuning})`,
            }
          : hit.matchedBand
            ? {
                ...entry.eras[0],
                name: `${hit.matchedBand} Rig`,
              }
            : entry.eras[0];
        mapped.push({
          entry,
          matchedEra: era,
          score: hit.score,
          confidence: hit.confidence,
        });
      }
      if (mapped.length > 0) return mapped;
    }

    // Check saved AI prompt tone results in user.db so previously generated tones work offline
    if (activeDb.userDb) {
      const savedHits = activeDb.userDb.searchAiToneResults(query, topK);
      if (savedHits.length > 0) {
        return savedHits.map(({ record, score }) => {
          const snap = record.presetSnapshot as {
            blocks?: Record<string, { params?: Record<string, number> }>;
          };
          const ampParams = snap?.blocks?.AMP?.params ?? {};
          const entry: ArtistToneEntry = {
            id: record.id,
            artist: record.title,
            aliases: [record.prompt],
            guitar: "Electric Guitar",
            pickups: "Humbucker / Single-Coil",
            genre: "Saved AI Tone",
            tags: ["saved-ai"],
            trusted: record.status === "approved",
            sourceUrls: [],
            eras: [
              {
                name: `${record.title} (Saved Offline)`,
                years: "",
                amps: [],
                cabs: [],
                pedals: [],
                settingsHints: {
                  gain: Number(ampParams.knob1 ?? 60),
                  bass: Number(ampParams.knob3 ?? 52),
                  middle: Number(ampParams.knob4 ?? 54),
                  treble: Number(ampParams.knob5 ?? 58),
                  presence: Number(ampParams.knob6 ?? 52),
                  gateThreshold: 30,
                  eqCurve: [50, 50, 50, 50, 50, 50, 50],
                  delayMix: 18,
                  reverbMix: 22,
                },
              },
            ],
          };
          return {
            entry,
            matchedEra: entry.eras[0],
            score,
            confidence: record.confidence,
          };
        });
      }
    }

    // If local DB is active and returned 0 hits, do not hallucinate matches
    return [];
  }

  const qLower = query.toLowerCase();
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return [];

  const results: RagMatch[] = [];

  for (const entry of runtimeEntries) {
    let score = 0;

    // 1. Direct substring match on artist name or alias
    let identityScore = 0;
    if (qLower.includes(entry.artist.toLowerCase())) identityScore += 120;
    for (const alias of entry.aliases) {
      const aL = alias.toLowerCase();
      if (aL.length >= 3 && qLower.includes(aL)) identityScore += 95;
    }

    // 2. Fuzzy token match against artist/alias tokens (catches typos like "trimonti" -> "tremonti")
    const nameTokens = tokenize(`${entry.artist} ${entry.aliases.join(" ")}`).filter(
      (t) => !GENERIC_TONE_WORDS.has(t)
    );
    for (const qt of qTokens) {
      if (qt.length < 4 || GENERIC_TONE_WORDS.has(qt)) continue;
      for (const nt of nameTokens) {
        if (nt.length < 4) continue;
        const dist = levenshtein(qt, nt);
        if (dist === 0) identityScore += 35;
        else if (dist === 1) identityScore += 28;
        else if (dist === 2 && qt.length >= 6) identityScore += 18;
      }
    }

    // Require a genuine artist/band identity match so unknown artists cleanly return LOW confidence
    if (identityScore < 18) continue;
    score = identityScore;

    // 3. Genre & tag BM25-style overlap (lower weight than identity match)
    const metaTokens = tokenize(`${entry.genre} ${entry.tags.join(" ")}`);
    for (const qt of qTokens) {
      if (metaTokens.includes(qt)) score += 6;
    }

    if (score < 18) continue;

    // Pick best matching era if query mentions era keywords
    let matchedEra = entry.eras[0];
    let bestEraScore = -1;
    for (const era of entry.eras) {
      const eraTokens = tokenize(era.name);
      let es = 0;
      for (const qt of qTokens) {
        if (eraTokens.includes(qt)) es += 10;
      }
      if (es > bestEraScore) {
        bestEraScore = es;
        matchedEra = era;
      }
    }

    const confidence: "HIGH" | "MEDIUM" | "LOW" =
      score >= 60 ? "HIGH" : score >= 28 ? "MEDIUM" : "LOW";

    results.push({ entry, matchedEra, score, confidence });
  }

  return results.sort((a, b) => b.score - a.score).slice(0, topK);
}
