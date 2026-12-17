import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import { UserDatabase } from "./user-db";

export interface SeedProgress {
  stage: "loading_wasm" | "verifying_checksum" | "opening_seed" | "ready";
  message: string;
  percent: number;
}

export interface ToneDbGearEntry {
  gearId: string;
  brand: string;
  model: string;
  canonicalName: string;
  gearType: "guitar" | "pickup" | "amp" | "cab" | "pedal";
  era: string;
  confidence: "CONFIRMED" | "INFERRED" | "UNVERIFIED";
  tridentBlock?: string;
  tridentModelId?: number;
  tridentModelName?: string;
  mapConfidence?: "HIGH" | "MEDIUM" | "LOW";
  mapReason?: string;
}

export interface ToneDbArtistProfile {
  artistId: string;
  canonicalName: string;
  activeYears: string;
  primaryGenre: string;
  aliases: string[];
  guitars: ToneDbGearEntry[];
  amps: ToneDbGearEntry[];
  cabs: ToneDbGearEntry[];
  pedals: ToneDbGearEntry[];
  settingsHints?: {
    gain: number;
    bass: number;
    middle: number;
    treble: number;
    presence: number;
    gateThreshold: number;
    eqCurve: number[];
    delayMix: number;
    reverbMix: number;
  };
  confidence: "CONFIRMED" | "INFERRED" | "UNVERIFIED";
  hasUserOverride: boolean;
  isFavorite: boolean;
  userNote?: string;
}

export interface ToneDbSearchHit {
  artistId: string;
  canonicalName: string;
  primaryGenre: string;
  score: number;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  matchedBand?: string;
  matchedSong?: {
    title: string;
    album: string;
    tuning: string;
    toneCharacter: string;
  };
}

export interface ToneDbBandHit {
  bandId: string;
  canonicalName: string;
  primaryGenre: string;
  activeYears: string;
  primaryGuitaristId: string | null;
  score: number;
}

export interface ToneDbSongHit {
  songId: string;
  title: string;
  artistId: string;
  bandId: string | null;
  album: string;
  releaseYear: number | null;
  genre: string;
  tuning: string;
  toneCharacter: string;
  score: number;
}

export interface DescriptorRuleRow {
  descriptorEn: string;
  descriptorId: string;
  targetBlock: string;
  paramHint: string;
  direction: "up" | "down" | "set";
  defaultDelta: number;
}

export interface NamCatalogRow {
  id: string;
  name: string;
  author: string;
  gearType: string;
  tags: string[];
  license: string;
  licenseStatus: string;
  pageUrl: string;
}

const GENERIC_TONE_WORDS = new Set([
  "sound", "tone", "heavy", "rock", "metal", "blues", "clean", "guitar",
  "solo", "lead", "rhythm", "live", "band", "create", "make", "preset", "rig",
  "me", "the", "for", "like", "style", "era", "buatkan", "suara", "berat",
  "gitar", "untuk", "seperti", "mirip", "ala",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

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

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", copy);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  const { createHash } = await import("node:crypto");
  return createHash("sha256").update(bytes).digest("hex");
}

let sqlJsSingleton: Promise<SqlJsStatic> | null = null;

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsSingleton) {
    sqlJsSingleton = initSqlJs({
      locateFile: (file) => {
        // Browser loads from public/ or node_modules; Node/Vitest resolves from node_modules/sql.js/dist/
        if (typeof window !== "undefined") {
          return `/${file}`;
        }
        return `node_modules/sql.js/dist/${file}`;
      },
    });
  }
  return sqlJsSingleton;
}

/**
 * Local Offline Tone Database (Part B).
 * Opens the shipped `tonedb-<version>.sqlite` seed, verifies SHA-256 checksum,
 * keeps user edits in a separate `UserDatabase`, supports data pack import + rollback,
 * and serves <50ms typo-tolerant offline search.
 */
export class ToneDatabase {
  private SQL!: SqlJsStatic;
  private seedDb: Database | null = null;
  private currentSeedBytes: Uint8Array | null = null;
  private previousSeedBytes: Uint8Array | null = null;
  private seededVersion: string | null = null;
  private seededChecksum: string | null = null;
  public userDb!: UserDatabase;

  private artistSearchCache: Array<{
    artistId: string;
    canonicalName: string;
    canonLower: string;
    primaryGenre: string;
    aliases: string[];
    aliasesLower: string[];
    nameTokens: string[];
    genreTokens: Set<string>;
  }> = [];

  private bandSearchCache: Array<{
    bandId: string;
    canonicalName: string;
    canonLower: string;
    primaryGenre: string;
    activeYears: string;
    primaryGuitaristId: string | null;
    aliasesLower: string[];
    nameTokens: string[];
  }> = [];

  private songTokenIndex = new Map<string, number[]>();
  private songExactIndex = new Map<string, number[]>();

  private songSearchCache: Array<{
    songId: string;
    title: string;
    titleLower: string;
    artistId: string;
    bandId: string | null;
    album: string;
    releaseYear: number | null;
    genre: string;
    tuning: string;
    toneCharacter: string;
    aliasesLower: string[];
    titleTokens: string[];
  }> = [];

  /**
   * Idempotent & resumable first-run seeding from SQLite seed bytes.
   */
  async initFromSeed(
    seedBytes: Uint8Array,
    options?: {
      expectedSha256?: string;
      existingUserDbBytes?: Uint8Array;
      onProgress?: (p: SeedProgress) => void;
    }
  ): Promise<{ version: string; checksum: string; alreadySeeded: boolean }> {
    const emit = options?.onProgress ?? (() => {});

    emit({ stage: "loading_wasm", message: "Preparing tone database...", percent: 20 });
    this.SQL = await getSqlJs();

    emit({ stage: "verifying_checksum", message: "Verifying database integrity...", percent: 50 });
    const checksum = await sha256Hex(seedBytes);
    if (options?.expectedSha256 && checksum !== options.expectedSha256) {
      throw new Error(
        `ToneDB checksum mismatch: expected ${options.expectedSha256}, got ${checksum}`
      );
    }

    // Idempotent check: if already loaded with exact same checksum, no-op
    if (this.seedDb && this.seededChecksum === checksum) {
      emit({ stage: "ready", message: "Tone database ready", percent: 100 });
      return { version: this.seededVersion ?? "unknown", checksum, alreadySeeded: true };
    }

    emit({ stage: "opening_seed", message: "Indexing offline tone catalog...", percent: 80 });
    const nextDb = new this.SQL.Database(seedBytes);
    this.validateSeedSchema(nextDb);

    if (this.seedDb) this.seedDb.close();
    this.seedDb = nextDb;
    this.currentSeedBytes = new Uint8Array(seedBytes);
    this.seededChecksum = checksum;
    this.seededVersion = this.readMeta("version") ?? "0.1.0";

    if (!this.userDb) {
      this.userDb = new UserDatabase(this.SQL, options?.existingUserDbBytes);
    }

    this.rebuildSearchCache();
    emit({ stage: "ready", message: "Tone database ready", percent: 100 });
    return { version: this.seededVersion, checksum, alreadySeeded: false };
  }

  private validateSeedSchema(db: Database): void {
    const required = [
      "dataset_meta",
      "sources",
      "artists",
      "artist_aliases",
      "gear_items",
      "artist_gear",
      "gear_map",
      "descriptor_rules",
      "nam_catalog",
    ];
    const res = db.exec(`SELECT name FROM sqlite_master WHERE type='table'`);
    const existing = new Set((res[0]?.values ?? []).map((r) => String(r[0])));
    for (const t of required) {
      if (!existing.has(t)) {
        throw new Error(`Invalid ToneDB pack: missing required table "${t}"`);
      }
    }
  }

  private readMeta(key: string): string | null {
    if (!this.seedDb) return null;
    const stmt = this.seedDb.prepare(`SELECT value FROM dataset_meta WHERE key = ?`);
    stmt.bind([key]);
    const val = stmt.step() ? String(stmt.getAsObject().value) : null;
    stmt.free();
    return val;
  }

  getVersion(): string {
    return this.seededVersion ?? "uninitialized";
  }

  isReady(): boolean {
    return this.seedDb !== null;
  }

  private rebuildSearchCache(): void {
    if (!this.seedDb) return;
    const artistsRes = this.seedDb.exec(
      `SELECT id, canonical_name, primary_genre FROM artists WHERE review_status != 'rejected'`
    );
    const aliasRes = this.seedDb.exec(`SELECT artist_id, alias FROM artist_aliases`);

    const aliasMap = new Map<string, string[]>();
    if (aliasRes.length > 0) {
      for (const row of aliasRes[0].values) {
        const id = String(row[0]);
        const alias = String(row[1]);
        const list = aliasMap.get(id) ?? [];
        list.push(alias);
        aliasMap.set(id, list);
      }
    }

    this.artistSearchCache = (artistsRes[0]?.values ?? []).map((r) => {
      const artistId = String(r[0]);
      const canonicalName = String(r[1]);
      const primaryGenre = String(r[2]);
      const aliases = aliasMap.get(artistId) ?? [];
      return {
        artistId,
        canonicalName,
        canonLower: canonicalName.toLowerCase(),
        primaryGenre,
        aliases,
        aliasesLower: aliases.map((al) => al.toLowerCase()).filter((al) => al.length >= 3),
        nameTokens: tokenize(`${canonicalName} ${aliases.join(" ")}`).filter(
          (t) => t.length >= 3 && !GENERIC_TONE_WORDS.has(t)
        ),
        genreTokens: new Set(tokenize(primaryGenre)),
      };
    });

    // Optional bands & songs tables (schema_version >= 2)
    this.bandSearchCache = [];
    this.songSearchCache = [];
    const tablesRes = this.seedDb.exec(`SELECT name FROM sqlite_master WHERE type='table'`);
    const tableSet = new Set((tablesRes[0]?.values ?? []).map((r) => String(r[0])));

    if (tableSet.has("bands")) {
      const bRes = this.seedDb.exec(
        `SELECT id, canonical_name, primary_genre, active_years, primary_guitarist_id FROM bands`
      );
      const bAliasRes = tableSet.has("band_aliases")
        ? this.seedDb.exec(`SELECT band_id, alias FROM band_aliases`)
        : [];
      const bAliasMap = new Map<string, string[]>();
      for (const row of bAliasRes[0]?.values ?? []) {
        const id = String(row[0]);
        const list = bAliasMap.get(id) ?? [];
        list.push(String(row[1]));
        bAliasMap.set(id, list);
      }
      this.bandSearchCache = (bRes[0]?.values ?? []).map((r) => {
        const bandId = String(r[0]);
        const canonicalName = String(r[1]);
        const aliases = bAliasMap.get(bandId) ?? [];
        return {
          bandId,
          canonicalName,
          canonLower: canonicalName.toLowerCase(),
          primaryGenre: String(r[2] ?? ""),
          activeYears: String(r[3] ?? ""),
          primaryGuitaristId: r[4] ? String(r[4]) : null,
          aliasesLower: aliases.map((a) => a.toLowerCase()).filter((a) => a.length >= 2),
          nameTokens: tokenize(`${canonicalName} ${aliases.join(" ")}`).filter(
            (t) => t.length >= 2 && !GENERIC_TONE_WORDS.has(t)
          ),
        };
      });
    }

    if (tableSet.has("songs")) {
      const sRes = this.seedDb.exec(
        `SELECT id, title, artist_id, band_id, album, release_year, genre, tuning, tone_character FROM songs`
      );
      const sAliasRes = tableSet.has("song_aliases")
        ? this.seedDb.exec(`SELECT song_id, alias FROM song_aliases`)
        : [];
      const sAliasMap = new Map<string, string[]>();
      for (const row of sAliasRes[0]?.values ?? []) {
        const id = String(row[0]);
        const list = sAliasMap.get(id) ?? [];
        list.push(String(row[1]));
        sAliasMap.set(id, list);
      }
      this.songTokenIndex.clear();
      this.songExactIndex.clear();
      this.songSearchCache = (sRes[0]?.values ?? []).map((r, songIdx) => {
        const songId = String(r[0]);
        const title = String(r[1]);
        const titleLower = title.toLowerCase();
        const aliases = sAliasMap.get(songId) ?? [];
        const aliasesLower = aliases.map((a) => a.toLowerCase()).filter((a) => a.length >= 3);
        const titleTokens = Array.from(
          new Set(tokenize(title).filter((t) => t.length >= 3 && !GENERIC_TONE_WORDS.has(t)))
        );

        const addExact = (k: string) => {
          const list = this.songExactIndex.get(k);
          if (list) list.push(songIdx);
          else this.songExactIndex.set(k, [songIdx]);
        };
        if (titleLower.length >= 3) addExact(titleLower);
        for (const al of aliasesLower) addExact(al);

        for (const tok of titleTokens) {
          const list = this.songTokenIndex.get(tok);
          if (list) list.push(songIdx);
          else this.songTokenIndex.set(tok, [songIdx]);
        }

        return {
          songId,
          title,
          titleLower,
          artistId: String(r[2]),
          bandId: r[3] ? String(r[3]) : null,
          album: String(r[4] ?? ""),
          releaseYear: r[5] !== null && r[5] !== undefined ? Number(r[5]) : null,
          genre: String(r[6] ?? ""),
          tuning: String(r[7] ?? "E Standard"),
          toneCharacter: String(r[8] ?? ""),
          aliasesLower,
          titleTokens,
        };
      });
    }
  }

  /**
   * Fast (<5ms) search over bands & band aliases.
   */
  searchBands(query: string, topK = 5): ToneDbBandHit[] {
    if (!this.seedDb || this.bandSearchCache.length === 0) return [];
    const qLower = query.toLowerCase().trim();
    const qTokens = tokenize(query).filter((t) => t.length >= 2 && !GENERIC_TONE_WORDS.has(t));
    if (qTokens.length === 0) return [];

    const hits: ToneDbBandHit[] = [];
    for (const b of this.bandSearchCache) {
      let score = 0;
      if (qLower.includes(b.canonLower) && b.canonLower.length >= 2) score += 120;
      for (const al of b.aliasesLower) {
        if (al.length >= 3 && qLower.includes(al)) score += 95;
      }
      for (const qt of qTokens) {
        for (const nt of b.nameTokens) {
          if (qt === nt && qt.length >= 3) score += 35;
          else if (qt.length >= 5 && nt.length >= 5 && levenshtein(qt, nt) === 1) score += 26;
        }
      }
      if (score >= 25) {
        hits.push({
          bandId: b.bandId,
          canonicalName: b.canonicalName,
          primaryGenre: b.primaryGenre,
          activeYears: b.activeYears,
          primaryGuitaristId: b.primaryGuitaristId,
          score,
        });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /**
   * Fast (<5ms) search over guitar songs & song aliases using inverted indexes.
   */
  searchSongs(query: string, topK = 5): ToneDbSongHit[] {
    if (!this.seedDb || this.songSearchCache.length === 0) return [];
    const qLower = query.toLowerCase().trim();
    const qTokens = tokenize(query).filter((t) => t.length >= 3 && !GENERIC_TONE_WORDS.has(t));
    if (qTokens.length === 0) return [];

    const candidateIndices = new Set<number>();
    const exactList = this.songExactIndex.get(qLower);
    if (exactList) {
      for (const idx of exactList) candidateIndices.add(idx);
    }
    for (const qt of qTokens) {
      const idxList = this.songTokenIndex.get(qt);
      if (idxList) {
        for (const idx of idxList) candidateIndices.add(idx);
      }
    }
    // If no exact/token hit, check squashed query or 1-edit token match against indexed song tokens
    if (candidateIndices.size === 0) {
      const squashed = qLower.replace(/[^a-z0-9]/g, "");
      if (squashed.length >= 4) {
        const sqList = this.songExactIndex.get(squashed);
        if (sqList) for (const idx of sqList) candidateIndices.add(idx);
      }
      for (const [st, idxList] of this.songTokenIndex) {
        if (st.length < 5) continue;
        for (const qt of qTokens) {
          if (qt.length >= 5 && levenshtein(qt, st) <= 1) {
            for (const idx of idxList) candidateIndices.add(idx);
          }
        }
      }
    }

    const hits: ToneDbSongHit[] = [];
    for (const idx of candidateIndices) {
      const s = this.songSearchCache[idx];
      let score = 0;
      if (s.titleLower.length >= 3 && qLower.includes(s.titleLower)) score += 130;
      for (const al of s.aliasesLower) {
        if (qLower.includes(al)) {
          score += 100;
          break;
        }
      }
      if (s.titleTokens.length > 0) {
        let matchedToks = 0;
        for (const st of s.titleTokens) {
          if (
            qTokens.some(
              (qt) => qt === st || (qt.length >= 5 && st.length >= 5 && levenshtein(qt, st) <= 1)
            )
          ) {
            matchedToks++;
          }
        }
        if (matchedToks > 0 && matchedToks / s.titleTokens.length >= 0.6) {
          score += matchedToks * 35;
        }
      }
      if (score >= 40) {
        hits.push({
          songId: s.songId,
          title: s.title,
          artistId: s.artistId,
          bandId: s.bandId,
          album: s.album,
          releaseYear: s.releaseYear,
          genre: s.genre,
          tuning: s.tuning,
          toneCharacter: s.toneCharacter,
          score,
        });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /**
   * Fast (<50ms, typically <2ms) typo-tolerant search over artists & aliases.
   * Handles English + Indonesian queries and typos like "Mark trimonti" -> Mark Tremonti.
   */
  searchArtists(query: string, topK = 5): ToneDbSearchHit[] {
    if (!this.seedDb) return [];
    const qLower = query.toLowerCase().trim();
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return [];
    const identityTokens = qTokens.filter((t) => t.length >= 3 && !GENERIC_TONE_WORDS.has(t));

    const hits: ToneDbSearchHit[] = [];

    for (const a of this.artistSearchCache) {
      let identityScore = 0;
      if (qLower.includes(a.canonLower)) identityScore += 120;

      for (const alLower of a.aliasesLower) {
        if (qLower.includes(alLower)) {
          identityScore += 95;
        }
      }

      for (const qt of identityTokens) {
        const qtIsNumeric = /^\d+$/.test(qt);
        for (const nt of a.nameTokens) {
          if (qt === nt) {
            identityScore += 35;
          } else if (!qtIsNumeric && !/^\d+$/.test(nt) && qt.length >= 4 && nt.length >= 4) {
            const dist = levenshtein(qt, nt);
            if (dist === 1) identityScore += 28;
            else if (dist === 2 && qt.length >= 6) identityScore += 18;
          }
        }
      }

      if (identityScore < 18) continue;

      let score = identityScore;
      for (const qt of qTokens) {
        if (a.genreTokens.has(qt)) score += 6;
      }

      const confidence: "HIGH" | "MEDIUM" | "LOW" =
        score >= 60 ? "HIGH" : score >= 28 ? "MEDIUM" : "LOW";

      hits.push({
        artistId: a.artistId,
        canonicalName: a.canonicalName,
        primaryGenre: a.primaryGenre,
        score,
        confidence,
      });
    }

    // Merge song & band matches so querying a song title or band name resolves to its guitarist
    const byArtist = new Map<string, ToneDbSearchHit>();
    for (const h of hits) byArtist.set(h.artistId, h);

    for (const song of this.searchSongs(query, topK)) {
      const artistMeta = this.artistSearchCache.find((x) => x.artistId === song.artistId);
      if (!artistMeta) continue;
      const existing = byArtist.get(song.artistId);
      const songScore = Math.max(existing?.score ?? 0, song.score);
      byArtist.set(song.artistId, {
        artistId: song.artistId,
        canonicalName: artistMeta.canonicalName,
        primaryGenre: song.genre || artistMeta.primaryGenre,
        score: songScore,
        confidence: songScore >= 60 ? "HIGH" : songScore >= 28 ? "MEDIUM" : "LOW",
        matchedBand: existing?.matchedBand,
        matchedSong: {
          title: song.title,
          album: song.album,
          tuning: song.tuning,
          toneCharacter: song.toneCharacter,
        },
      });
    }

    for (const band of this.searchBands(query, topK)) {
      if (!band.primaryGuitaristId) continue;
      const artistMeta = this.artistSearchCache.find((x) => x.artistId === band.primaryGuitaristId);
      if (!artistMeta) continue;
      const existing = byArtist.get(band.primaryGuitaristId);
      const bandScore = Math.max(existing?.score ?? 0, band.score);
      byArtist.set(band.primaryGuitaristId, {
        artistId: band.primaryGuitaristId,
        canonicalName: artistMeta.canonicalName,
        primaryGenre: band.primaryGenre || artistMeta.primaryGenre,
        score: bandScore,
        confidence: bandScore >= 60 ? "HIGH" : bandScore >= 28 ? "MEDIUM" : "LOW",
        matchedBand: band.canonicalName,
        matchedSong: existing?.matchedSong,
      });
    }

    return [...byArtist.values()].sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /**
   * Returns a merged artist tone profile (Seed DB + User DB where user rows win).
   * Never exposes internal source URLs or provenance strings.
   */
  getArtistToneProfile(artistId: string): ToneDbArtistProfile | null {
    if (!this.seedDb) return null;

    const aStmt = this.seedDb.prepare(
      `SELECT id, canonical_name, active_years, primary_genre FROM artists WHERE id = ?`
    );
    aStmt.bind([artistId]);
    if (!aStmt.step()) {
      aStmt.free();
      return null;
    }
    const artistRow = aStmt.getAsObject() as Record<string, unknown>;
    aStmt.free();

    const aliases = this.artistSearchCache.find((x) => x.artistId === artistId)?.aliases ?? [];

    // Fetch gear rows joined with gear_items and gear_map (never selecting from sources)
    const gStmt = this.seedDb.prepare(`
      SELECT
        gi.id AS gear_id,
        gi.brand,
        gi.model,
        gi.canonical_name,
        gi.gear_type,
        ag.era,
        ag.confidence,
        gm.trident_block,
        gm.trident_model_id,
        gm.trident_model_name,
        gm.confidence AS map_confidence,
        gm.reason AS map_reason
      FROM artist_gear ag
      JOIN gear_items gi ON gi.id = ag.gear_item_id
      LEFT JOIN gear_map gm ON gm.gear_item_id = gi.id
      WHERE ag.artist_id = ? AND ag.review_status != 'rejected'
      GROUP BY gi.id
    `);
    gStmt.bind([artistId]);

    const guitars: ToneDbGearEntry[] = [];
    const amps: ToneDbGearEntry[] = [];
    const cabs: ToneDbGearEntry[] = [];
    const pedals: ToneDbGearEntry[] = [];
    let bestConf: "CONFIRMED" | "INFERRED" | "UNVERIFIED" = "UNVERIFIED";

    while (gStmt.step()) {
      const r = gStmt.getAsObject() as Record<string, unknown>;
      const conf = String(r.confidence) as "CONFIRMED" | "INFERRED" | "UNVERIFIED";
      if (conf === "CONFIRMED") bestConf = "CONFIRMED";
      else if (conf === "INFERRED" && bestConf === "UNVERIFIED") bestConf = "INFERRED";

      const entry: ToneDbGearEntry = {
        gearId: String(r.gear_id),
        brand: String(r.brand),
        model: String(r.model),
        canonicalName: String(r.canonical_name),
        gearType: String(r.gear_type) as ToneDbGearEntry["gearType"],
        era: String(r.era ?? "General"),
        confidence: conf,
        tridentBlock: r.trident_block ? String(r.trident_block) : undefined,
        tridentModelId:
          r.trident_model_id !== null && r.trident_model_id !== undefined
            ? Number(r.trident_model_id)
            : undefined,
        tridentModelName: r.trident_model_name ? String(r.trident_model_name) : undefined,
        mapConfidence: r.map_confidence
          ? (String(r.map_confidence) as "HIGH" | "MEDIUM" | "LOW")
          : undefined,
        mapReason: r.map_reason ? String(r.map_reason) : undefined,
      };

      if (entry.gearType === "guitar" || entry.gearType === "pickup") guitars.push(entry);
      else if (entry.gearType === "amp") amps.push(entry);
      else if (entry.gearType === "cab") cabs.push(entry);
      else if (entry.gearType === "pedal") pedals.push(entry);
    }
    gStmt.free();

    // Tone notes (settings hints)
    const nStmt = this.seedDb.prepare(
      `SELECT settings_hints_json FROM tone_notes WHERE artist_id = ? LIMIT 1`
    );
    nStmt.bind([artistId]);
    let settingsHints: ToneDbArtistProfile["settingsHints"] = undefined;
    if (nStmt.step()) {
      const raw = nStmt.getAsObject().settings_hints_json;
      if (raw) {
        try {
          settingsHints = JSON.parse(String(raw));
        } catch {
          settingsHints = undefined;
        }
      }
    }
    nStmt.free();

    // Merge user overrides (User rows win!)
    const userOverride = this.userDb.getOverride(artistId);
    const isFavorite = this.userDb.listFavorites().includes(artistId);
    const userNote = this.userDb.getNote(artistId)?.note;

    if (userOverride) {
      if (userOverride.amps.length > 0) {
        amps.unshift(
          ...userOverride.amps.map((name, idx) => ({
            gearId: `user-amp-${idx}`,
            brand: "User",
            model: name,
            canonicalName: name,
            gearType: "amp" as const,
            era: "User Override",
            confidence: "CONFIRMED" as const,
          }))
        );
      }
      if (userOverride.settingsHints) {
        settingsHints = {
          ...(settingsHints ?? {
            gain: 60,
            bass: 50,
            middle: 50,
            treble: 55,
            presence: 50,
            gateThreshold: 25,
            eqCurve: [50, 50, 50, 50, 50, 50, 50],
            delayMix: 15,
            reverbMix: 20,
          }),
          ...(userOverride.settingsHints as Partial<NonNullable<ToneDbArtistProfile["settingsHints"]>>),
        };
      }
    }

    return {
      artistId,
      canonicalName: userOverride?.canonicalName || String(artistRow.canonical_name),
      activeYears: String(artistRow.active_years ?? ""),
      primaryGenre: String(artistRow.primary_genre ?? ""),
      aliases,
      guitars,
      amps,
      cabs,
      pedals,
      settingsHints,
      confidence: userOverride ? "CONFIRMED" : bestConf,
      hasUserOverride: Boolean(userOverride),
      isFavorite,
      userNote,
    };
  }

  listDescriptorRules(): DescriptorRuleRow[] {
    if (!this.seedDb) return [];
    const res = this.seedDb.exec(
      `SELECT descriptor_en, descriptor_id, target_block, param_hint, direction, default_delta FROM descriptor_rules`
    );
    if (res.length === 0) return [];
    return res[0].values.map((r) => ({
      descriptorEn: String(r[0]),
      descriptorId: String(r[1]),
      targetBlock: String(r[2]),
      paramHint: String(r[3]),
      direction: String(r[4]) as DescriptorRuleRow["direction"],
      defaultDelta: Number(r[5]),
    }));
  }

  listNamCatalog(): NamCatalogRow[] {
    if (!this.seedDb) return [];
    const res = this.seedDb.exec(
      `SELECT id, name, author, gear_type, tags_json, license, license_status, page_url FROM nam_catalog`
    );
    if (res.length === 0) return [];
    return res[0].values.map((r) => ({
      id: String(r[0]),
      name: String(r[1]),
      author: String(r[2]),
      gearType: String(r[3]),
      tags: JSON.parse(String(r[4] ?? "[]")),
      license: String(r[5]),
      licenseStatus: String(r[6]),
      pageUrl: String(r[7]),
    }));
  }

  /**
   * Imports a newer `tonedb-<version>.sqlite` data pack.
   * Verifies checksum & schema, preserves `user.db`, and keeps previous seed bytes for rollback.
   */
  async importDataPack(
    newSeedBytes: Uint8Array,
    expectedSha256?: string
  ): Promise<{ previousVersion: string; newVersion: string; checksum: string }> {
    const previousVersion = this.getVersion();
    const prevBackup = this.currentSeedBytes ? new Uint8Array(this.currentSeedBytes) : null;

    const checksum = await sha256Hex(newSeedBytes);
    if (expectedSha256 && checksum !== expectedSha256) {
      throw new Error(`Data pack checksum mismatch`);
    }

    const candidateDb = new this.SQL.Database(newSeedBytes);
    try {
      this.validateSeedSchema(candidateDb);
    } catch (err) {
      candidateDb.close();
      throw err;
    }

    this.previousSeedBytes = prevBackup;
    if (this.seedDb) this.seedDb.close();
    this.seedDb = candidateDb;
    this.currentSeedBytes = new Uint8Array(newSeedBytes);
    this.seededChecksum = checksum;
    this.seededVersion = this.readMeta("version") ?? "unknown";
    this.rebuildSearchCache();

    return { previousVersion, newVersion: this.seededVersion, checksum };
  }

  /**
   * Rolls back to the previous seed pack while preserving all `user.db` rows.
   */
  async rollbackToPreviousSeed(): Promise<boolean> {
    if (!this.previousSeedBytes) return false;
    const prev = this.previousSeedBytes;
    this.previousSeedBytes = null;
    await this.initFromSeed(prev);
    return true;
  }

  /**
   * JSON backup export (for user backup / interoperability; omits internal `sources`).
   */
  exportBackupJson(): string {
    const profiles = this.artistSearchCache
      .map((a) => this.getArtistToneProfile(a.artistId))
      .filter((p): p is ToneDbArtistProfile => p !== null);

    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        datasetVersion: this.getVersion(),
        artists: profiles,
        favorites: this.userDb.listFavorites(),
        pendingTopUps: this.userDb.listPendingTopUps(),
      },
      null,
      2
    );
  }

  close(): void {
    if (this.seedDb) {
      this.seedDb.close();
      this.seedDb = null;
    }
    if (this.userDb) {
      this.userDb.close();
    }
  }
}
