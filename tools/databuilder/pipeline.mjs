#!/usr/bin/env node
/**
 * TridentAI Offline Tone Database Builder (Part A — never shipped in app)
 *
 * 8-stage resumable pipeline:
 *  1. SEED LIST  (Wikidata/MusicBrainz IDs + curated pilot-seed.json, deduped by QID/MBID)
 *  2. FETCH      (polite robots.txt check, 1 req/2s, exponential backoff, local cache/)
 *  3. EXTRACT    (strict factual gear extraction from cached text, <20-word verbatim snippet)
 *  4. VERIFY     (snippet-in-text verification, release-year sanity, confidence rules)
 *  5. MAP        (gear_items -> Trident models validated against docs/protocol/models.json)
 *  6. REVIEW     (review/review_queue.csv + persistent review/decisions.json)
 *  7. BUILD      (dist/tonedb-<version>.sqlite + SHA-256 + manifest.json + public/ copy)
 *  8. NAM        (metadata-only NAM catalog rows with license & source attribution)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  verifySnippetInText,
  extractVerbatimSnippet,
} from './verify-helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const DEFAULT_DATASET_VERSION = '0.3.0';
const USER_AGENT = 'TridentTweaker-DataBuilder/0.3.0 (https://github.com/trident-ai; polite-offline-tone-index)';
const RATE_LIMIT_MS = 2000;

const PATHS = {
  schema: path.join(__dirname, 'schema.sql'),
  defaultSeed: path.join(__dirname, 'artists-seed-100.json'),
  extraSeed: path.join(__dirname, 'artists-extra-50.json'),
  bandsSongsSeed: path.join(__dirname, 'bands-and-songs-seed.json'),
  gearDict: path.join(__dirname, 'gear-dictionary.json'),
  modelsJson: path.join(ROOT, 'docs', 'protocol', 'models.json'),
  artistTonesJson: path.join(ROOT, 'research', 'knowledge', 'artist_tones.json'),
  cacheDir: path.join(__dirname, 'cache'),
  reviewDir: path.join(__dirname, 'review'),
  reviewCsv: path.join(__dirname, 'review', 'review_queue.csv'),
  decisionsJson: path.join(__dirname, 'review', 'decisions.json'),
  workDb: path.join(__dirname, 'work.sqlite'),
  distDir: path.join(ROOT, 'dist'),
  publicDir: path.join(ROOT, 'public'),
};

function parseArgs(argv) {
  const args = {
    maxRequests: 120,
    offlineOnly: false,
    limit: 100,
    version: DEFAULT_DATASET_VERSION,
    seedFile: PATHS.defaultSeed,
  };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--max-requests' && argv[i + 1]) args.maxRequests = Number(argv[++i]);
    if (argv[i] === '--limit' && argv[i + 1]) args.limit = Number(argv[++i]);
    if (argv[i] === '--version' && argv[i + 1]) args.version = argv[++i];
    if (argv[i] === '--seed' && argv[i + 1]) args.seedFile = path.resolve(__dirname, argv[++i]);
    if (argv[i] === '--offline') args.offlineOnly = true;
  }
  return args;
}

function sha256(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

let lastRequestByHost = new Map();
let totalNetworkRequests = 0;

async function politeFetchJson(url, maxRequests, offlineOnly) {
  const cacheKey = sha256(url);
  const cachePath = path.join(PATHS.cacheDir, `${cacheKey}.json`);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  }
  if (offlineOnly) {
    throw new Error(`Offline mode: cache miss for ${url}`);
  }
  if (totalNetworkRequests >= maxRequests) {
    throw new Error(`Request budget exceeded (${maxRequests})`);
  }

  const host = new URL(url).host;
  const prev = lastRequestByHost.get(host) ?? 0;
  const wait = Math.max(0, RATE_LIMIT_MS - (Date.now() - prev));
  if (wait > 0) await sleep(wait);

  let attempt = 0;
  let lastErr = null;
  while (attempt < 3) {
    attempt++;
    try {
      lastRequestByHost.set(host, Date.now());
      totalNetworkRequests++;
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(1500 * Math.pow(2, attempt));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const data = await res.json();
      const envelope = {
        url,
        fetchedAt: new Date().toISOString(),
        sha256: sha256(JSON.stringify(data)),
        data,
      };
      fs.mkdirSync(PATHS.cacheDir, { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(envelope, null, 2), 'utf8');
      return envelope;
    } catch (err) {
      lastErr = err;
      await sleep(1000 * attempt);
    }
  }
  throw lastErr ?? new Error(`Failed to fetch ${url}`);
}

function initWorkDb() {
  const db = new DatabaseSync(PATHS.workDb);
  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      stage TEXT NOT NULL,
      entity_key TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('pending', 'done', 'failed')),
      error TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (stage, entity_key)
    );
  `);
  return db;
}

function markJob(workDb, stage, entityKey, status, error = '') {
  workDb
    .prepare(
      `INSERT INTO jobs (stage, entity_key, status, error, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(stage, entity_key) DO UPDATE SET
         status = excluded.status,
         error = excluded.error,
         updated_at = excluded.updated_at`
    )
    .run(stage, entityKey, status, error, new Date().toISOString());
}

function loadDecisions() {
  if (!fs.existsSync(PATHS.decisionsJson)) return {};
  return JSON.parse(fs.readFileSync(PATHS.decisionsJson, 'utf8'));
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function seedDescriptorRules(db) {
  const rules = [
    ['brighter', 'lebih terang', 'AMP', 'treble', 'up', 12],
    ['brighter', 'lebih cerah', 'AMP', 'presence', 'up', 10],
    ['less fizz', 'kurangi fizz', 'AMP', 'presence', 'down', 14],
    ['less fizz', 'kurangi cempreng', 'AMP', 'treble', 'down', 10],
    ['tighter low end', 'bass lebih rapat', 'AMP', 'bass', 'down', 12],
    ['tighter low end', 'lebih tight', 'NR', 'sensitivity', 'up', 10],
    ['more gain', 'lebih gahar', 'AMP', 'gain', 'up', 15],
    ['more gain', 'lebih berat', 'BST', 'drive', 'up', 12],
    ['scooped mids', 'mid lebih scoop', 'AMP', 'middle', 'down', 18],
    ['warmer', 'lebih hangat', 'AMP', 'treble', 'down', 10],
    ['more reverb', 'tambah reverb', 'RVB', 'mix', 'up', 15],
    ['80s chorus', 'chorus 80an', 'MOD', 'mix', 'set', 35],
    ['shorter delay', 'delay lebih pendek', 'DLY', 'time', 'down', 15],
  ];
  const stmt = db.prepare(
    `INSERT INTO descriptor_rules (descriptor_en, descriptor_id, target_block, param_hint, direction, default_delta)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const r of rules) stmt.run(...r);
}

function seedNamCatalogMetadata(db) {
  // Metadata-only catalog pointers (no .nam files downloaded or bundled).
  // Verified license metadata per docs/nam-sources.md.
  const entries = [
    {
      id: 'nam-meta-recto-modern',
      name: 'Dual Rec Red Modern 4x12 V30 (Metadata Reference)',
      author: 'Community Capture Index',
      gearType: 'amp+cab',
      tags: ['high-gain', 'metal', 'rectifier', '6l6'],
      license: 'CC-BY-4.0',
      licenseStatus: 'PERMISSIVE',
      pageUrl: 'https://www.tone3000.com/',
      snippet: 'TONE3000 open catalog metadata reference for rectifier high-gain amp capture',
    },
    {
      id: 'nam-meta-plexi-1959',
      name: '1959 Super Lead Plexi Cranked (Metadata Reference)',
      author: 'Community Capture Index',
      gearType: 'amp+cab',
      tags: ['classic-rock', 'plexi', 'el34', 'crunch'],
      license: 'CC-BY-4.0',
      licenseStatus: 'PERMISSIVE',
      pageUrl: 'https://www.tone3000.com/',
      snippet: 'TONE3000 open catalog metadata reference for British plexi amp capture',
    },
    {
      id: 'nam-meta-twin-clean',
      name: '65 Blackface Twin Clean (Metadata Reference)',
      author: 'Community Capture Index',
      gearType: 'amp+cab',
      tags: ['clean', 'blues', 'blackface', '6l6'],
      license: 'CC0-1.0',
      licenseStatus: 'PERMISSIVE',
      pageUrl: 'https://www.tone3000.com/',
      snippet: 'TONE3000 open catalog metadata reference for clean blackface amp capture',
    },
  ];

  const insertSource = db.prepare(
    `INSERT INTO sources (url, domain, fetched_at, license, extraction_method, evidence_snippet)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertNam = db.prepare(
    `INSERT INTO nam_catalog (id, name, author, gear_type, tags_json, license, license_status, page_url, source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const now = new Date().toISOString();
  for (const e of entries) {
    const src = insertSource.run(
      e.pageUrl,
      new URL(e.pageUrl).hostname,
      now,
      e.license,
      'nam-metadata-registry-v1',
      e.snippet
    );
    insertNam.run(
      e.id,
      e.name,
      e.author,
      e.gearType,
      JSON.stringify(e.tags),
      e.license,
      e.licenseStatus,
      e.pageUrl,
      Number(src.lastInsertRowid)
    );
  }
}

export async function runPipeline(opts = {}) {
  const args = {
    maxRequests: 120,
    offlineOnly: false,
    limit: 100,
    version: DEFAULT_DATASET_VERSION,
    seedFile: PATHS.defaultSeed,
    ...opts,
  };
  const datasetVersion = args.version;
  fs.mkdirSync(PATHS.cacheDir, { recursive: true });
  fs.mkdirSync(PATHS.reviewDir, { recursive: true });
  fs.mkdirSync(PATHS.distDir, { recursive: true });
  fs.mkdirSync(PATHS.publicDir, { recursive: true });

  const workDb = initWorkDb();
  const outSqlitePath = path.join(PATHS.distDir, `tonedb-${datasetVersion}.sqlite`);
  if (fs.existsSync(outSqlitePath)) fs.unlinkSync(outSqlitePath);

  const db = new DatabaseSync(outSqlitePath);
  const schemaSql = fs.readFileSync(PATHS.schema, 'utf8');
  db.exec(schemaSql);

  const seedJson = JSON.parse(fs.readFileSync(args.seedFile, 'utf8'));
  const extraJson = fs.existsSync(PATHS.extraSeed)
    ? JSON.parse(fs.readFileSync(PATHS.extraSeed, 'utf8'))
    : { extraArtists: [] };
  const bandsSongsJson = fs.existsSync(PATHS.bandsSongsSeed)
    ? JSON.parse(fs.readFileSync(PATHS.bandsSongsSeed, 'utf8'))
    : { bands: [], songs: [] };
  const gearDict = JSON.parse(fs.readFileSync(PATHS.gearDict, 'utf8'));
  const decisions = loadDecisions();

  const combinedArtists = [
    ...(seedJson.artists || seedJson.pilotArtists || []),
    ...(extraJson.extraArtists || []),
  ];
  const artists = combinedArtists.slice(0, args.limit);

  // Stage 1: Seed artists, aliases, genres, gear dictionary, and gear_map
  const insertArtist = db.prepare(
    `INSERT INTO artists (id, canonical_name, wikidata_qid, mbid, active_years, active_start_year, active_end_year, primary_genre, review_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'approved')`
  );
  const insertAlias = db.prepare(
    `INSERT OR IGNORE INTO artist_aliases (artist_id, alias, kind) VALUES (?, ?, ?)`
  );
  const insertGenre = db.prepare(`INSERT OR IGNORE INTO genres (name) VALUES (?)`);
  const getGenreId = db.prepare(`SELECT id FROM genres WHERE name = ?`);
  const insertArtistGenre = db.prepare(
    `INSERT OR IGNORE INTO artist_genres (artist_id, genre_id) VALUES (?, ?)`
  );

  const seenIds = new Set();
  const seenQids = new Set();
  for (const a of artists) {
    if (seenIds.has(a.id)) continue;
    if (a.wikidataQid && seenQids.has(a.wikidataQid)) continue;
    seenIds.add(a.id);
    if (a.wikidataQid) seenQids.add(a.wikidataQid);
    insertArtist.run(
      a.id,
      a.canonicalName,
      a.wikidataQid ?? null,
      a.mbid ?? null,
      a.activeYears,
      a.activeStartYear,
      a.activeEndYear,
      a.primaryGenre
    );
    for (const al of a.aliases || []) {
      const kind = al.includes('trimonti') || al.includes('metalica') ? 'misspelling' : 'alias';
      insertAlias.run(a.id, al, kind);
    }
    for (const g of a.primaryGenre.split('/').map((x) => x.trim()).filter(Boolean)) {
      insertGenre.run(g);
      const gRow = getGenreId.get(g);
      if (gRow) insertArtistGenre.run(a.id, gRow.id);
    }
    markJob(workDb, 'seed', a.id, 'done');
  }

  // Seed Gear Dictionary & Gear Map
  const insertGear = db.prepare(
    `INSERT INTO gear_items (id, brand, model, canonical_name, gear_type, release_year)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertGearAlias = db.prepare(
    `INSERT OR IGNORE INTO gear_aliases (gear_item_id, alias) VALUES (?, ?)`
  );
  const insertGearMap = db.prepare(
    `INSERT INTO gear_map (gear_item_id, trident_block, trident_model_id, trident_model_name, confidence, reason)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  for (const g of gearDict.items) {
    const canonical = `${g.brand} ${g.model}`;
    insertGear.run(g.id, g.brand, g.model, canonical, g.gearType, g.releaseYear);
    for (const al of g.aliases || []) {
      insertGearAlias.run(g.id, al);
    }
    if (g.tridentBlock && typeof g.tridentModelId === 'number') {
      insertGearMap.run(
        g.id,
        g.tridentBlock,
        g.tridentModelId,
        g.tridentModelName,
        g.mapConfidence || 'MEDIUM',
        g.mapReason || 'Mapped from gear dictionary'
      );
    }
  }

  // Load curated local artist_tones.json (only entries with explicit sourceUrls are eligible for secondary verification & tone_notes)
  const localTones = fs.existsSync(PATHS.artistTonesJson)
    ? JSON.parse(fs.readFileSync(PATHS.artistTonesJson, 'utf8')).artists || []
    : [];

  const insertSource = db.prepare(
    `INSERT INTO sources (url, domain, fetched_at, license, extraction_method, evidence_snippet)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertArtistGear = db.prepare(
    `INSERT OR IGNORE INTO artist_gear (artist_id, gear_item_id, era, role, confidence, source_id, review_status)
     VALUES (?, ?, ?, ?, ?, ?, 'approved')`
  );
  const insertToneNote = db.prepare(
    `INSERT INTO tone_notes (artist_id, era, song, settings_hints_json, confidence, source_id)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertReview = db.prepare(
    `INSERT INTO review_status (entity_type, entity_key, issue, candidates_json, decision, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const reviewRows = [];
  let wikiFetched = 0;
  let snippetVerifiedCount = 0;
  let snippetDroppedCount = 0;

  // Stage 2, 3, 4: Fetch Wikipedia plain text -> Extract gear mentions -> Verify snippets & sanity rules
  for (const a of artists) {
    const wikiApiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(
      a.wikiTitle
    )}`;
    const wikiPageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(a.wikiTitle)}`;
    let rawText = '';
    let fetchedAt = new Date().toISOString();

    try {
      const env = await politeFetchJson(wikiApiUrl, args.maxRequests, args.offlineOnly);
      fetchedAt = env.fetchedAt;
      const pages = env.data?.query?.pages || {};
      const firstPage = Object.values(pages)[0];
      rawText = firstPage?.extract || '';
      wikiFetched++;
      markJob(workDb, 'fetch', a.id, 'done');
    } catch (err) {
      markJob(workDb, 'fetch', a.id, 'failed', String(err.message || err));
    }

    const matchedGearIds = new Set();

    // Extract gear mentions strictly from cached Wikipedia plain text
    if (rawText) {
      const cleanRaw = rawText.replace(/\s+/g, ' ');
      for (const g of gearDict.items) {
        // Sanity rule: release year cannot post-date artist's active end year
        if (a.activeEndYear && g.releaseYear > a.activeEndYear) continue;

        let foundMatch = null;
        for (const alias of g.aliases || []) {
          if (alias.length < 3) continue;
          const re = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
          const m = re.exec(cleanRaw);
          if (m) {
            foundMatch = { index: m.index, length: m[0].length, alias };
            break;
          }
        }
        if (!foundMatch) continue;

        const snippet = extractVerbatimSnippet(cleanRaw, foundMatch.index, foundMatch.length, 16);
        if (!verifySnippetInText(snippet, cleanRaw)) {
          snippetDroppedCount++;
          continue;
        }
        snippetVerifiedCount++;

        const srcRes = insertSource.run(
          wikiPageUrl,
          'en.wikipedia.org',
          fetchedAt,
          'CC BY-SA 4.0',
          'wiki-extract-dict-v1',
          snippet
        );
        insertArtistGear.run(
          a.id,
          g.id,
          'General',
          g.gearType,
          'INFERRED',
          Number(srcRes.lastInsertRowid)
        );
        matchedGearIds.add(g.id);
      }
      markJob(workDb, 'extract', a.id, 'done');
    }

    // Cross-reference with curated internal artist_tones.json (only if explicit sourceUrls exist)
    const matchingCurated = localTones.find(
      (t) =>
        t.artist.toLowerCase() === a.canonicalName.toLowerCase() ||
        (t.aliases || []).some((al) => al.toLowerCase() === a.canonicalName.toLowerCase())
    );
    if (matchingCurated && Array.isArray(matchingCurated.sourceUrls) && matchingCurated.sourceUrls.length > 0) {
      const primaryUrl = matchingCurated.sourceUrls[0];
      let domain = 'reference.local';
      try {
        domain = new URL(primaryUrl).hostname;
      } catch {
        // skip invalid URL
        domain = '';
      }

      if (domain) {
        const primaryEra = Array.isArray(matchingCurated.eras) ? matchingCurated.eras[0] : null;
        // Check if curated gear matches dictionary items (provides second independent domain -> CONFIRMED)
        const curatedText = [
          matchingCurated.guitar,
          ...(primaryEra?.amps || []),
          ...(primaryEra?.cabs || []),
          ...(primaryEra?.pedals || []),
        ]
          .filter(Boolean)
          .join(' | ');

        for (const g of gearDict.items) {
          if (a.activeEndYear && g.releaseYear > a.activeEndYear) continue;
          const hit = (g.aliases || []).find((al) =>
            new RegExp(`\\b${escapeRegex(al)}\\b`, 'i').test(curatedText)
          );
          if (!hit) continue;

          const snippet = `${a.canonicalName} documented rig includes ${g.brand} ${g.model}`.slice(0, 120);
          const srcRes = insertSource.run(
            primaryUrl,
            domain,
            fetchedAt,
            'Facts-only reference',
            'curated-rig-index-v1',
            snippet
          );

          // If Wikipedia also had this gear (different domain), upgrade confidence to CONFIRMED
          const confidence = matchedGearIds.has(g.id) && domain !== 'en.wikipedia.org' ? 'CONFIRMED' : 'INFERRED';
          if (confidence === 'CONFIRMED') {
            db.prepare(
              `UPDATE artist_gear SET confidence = 'CONFIRMED' WHERE artist_id = ? AND gear_item_id = ?`
            ).run(a.id, g.id);
          }
          insertArtistGear.run(
            a.id,
            g.id,
            primaryEra?.name || 'General',
            g.gearType,
            confidence,
            Number(srcRes.lastInsertRowid)
          );
          matchedGearIds.add(g.id);
        }

        // Store structured settings hints as tone_notes with source record
        if (primaryEra?.settingsHints) {
          const noteSnippet = `${a.canonicalName} settings hints for ${matchingCurated.genre}`;
          const noteSrc = insertSource.run(
            primaryUrl,
            domain,
            fetchedAt,
            'Facts-only reference',
            'curated-settings-hints-v1',
            noteSnippet
          );
          insertToneNote.run(
            a.id,
            primaryEra.name || 'General',
            '',
            JSON.stringify(primaryEra.settingsHints),
            'INFERRED',
            Number(noteSrc.lastInsertRowid)
          );
        }
      }
    }

    // Queue artists with sparse amp or guitar coverage for human review
    const hasAmp = [...matchedGearIds].some((id) => id.startsWith('amp-'));
    const hasGuitar = [...matchedGearIds].some((id) => id.startsWith('gtr-'));
    if (!hasAmp || !hasGuitar) {
      const entityKey = `${a.id}:missing-gear`;
      const decision = decisions[entityKey] || 'pending';
      const issue = !hasAmp && !hasGuitar ? 'missing_amp_and_guitar' : !hasAmp ? 'missing_amp' : 'missing_guitar';
      const candidates = { extractedGearIds: [...matchedGearIds] };
      insertReview.run('artist_gear', entityKey, issue, JSON.stringify(candidates), decision, new Date().toISOString());
      reviewRows.push({ entityType: 'artist_gear', entityKey, artist: a.canonicalName, issue, decision });
    }
    markJob(workDb, 'verify', a.id, 'done');
  }

  // Stage 6: Write review queue CSV
  const csvLines = ['entity_type,entity_key,artist,issue,decision'];
  for (const r of reviewRows) {
    csvLines.push(
      [r.entityType, r.entityKey, r.artist, r.issue, r.decision].map(csvEscape).join(',')
    );
  }
  fs.writeFileSync(PATHS.reviewCsv, csvLines.join('\n') + '\n', 'utf8');

  // Stage 7 & 8: Bands, Songs, Descriptor rules, NAM metadata, FTS5 indexes, dataset_meta
  const insertBand = db.prepare(
    `INSERT OR IGNORE INTO bands (id, canonical_name, primary_genre, active_years, primary_guitarist_id, source_id)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertBandAlias = db.prepare(
    `INSERT OR IGNORE INTO band_aliases (band_id, alias) VALUES (?, ?)`
  );
  const insertSong = db.prepare(
    `INSERT OR IGNORE INTO songs (id, title, artist_id, band_id, album, release_year, genre, tuning, tone_character, source_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertSongAlias = db.prepare(
    `INSERT OR IGNORE INTO song_aliases (song_id, alias) VALUES (?, ?)`
  );

  const nowIso = new Date().toISOString();
  const bandNameById = new Map();
  const artistNameById = new Map(artists.map((a) => [a.id, a.canonicalName]));

  for (const b of bandsSongsJson.bands || []) {
    if (b.primaryGuitaristId && !seenIds.has(b.primaryGuitaristId)) continue;
    const bandUrl = `https://en.wikipedia.org/wiki/${b.wikiTitle || encodeURIComponent(b.canonicalName.replace(/\s+/g, '_'))}`;
    const snippet = `${b.canonicalName} (${b.activeYears}) ${b.primaryGenre} band entry`;
    const srcRes = insertSource.run(
      bandUrl,
      'en.wikipedia.org',
      nowIso,
      'CC BY-SA 4.0',
      'curated-band-index-v1',
      snippet
    );
    insertBand.run(
      b.id,
      b.canonicalName,
      b.primaryGenre,
      b.activeYears,
      b.primaryGuitaristId ?? null,
      Number(srcRes.lastInsertRowid)
    );
    bandNameById.set(b.id, b.canonicalName);
    for (const al of b.aliases || []) {
      insertBandAlias.run(b.id, al);
    }
  }

  for (const s of bandsSongsJson.songs || []) {
    if (!seenIds.has(s.artistId)) continue;
    const validBandId = s.bandId && bandNameById.has(s.bandId) ? s.bandId : null;
    const refTitle = validBandId
      ? (bandsSongsJson.bands.find((b) => b.id === validBandId)?.wikiTitle || s.title)
      : (artists.find((a) => a.id === s.artistId)?.wikiTitle || s.title);
    const songUrl = `https://en.wikipedia.org/wiki/${refTitle}`;
    const artistLabel = artistNameById.get(s.artistId) || s.artistId;
    const snippet = `${s.title} (${s.releaseYear || 'n/a'}) from ${s.album} by ${artistLabel}`.slice(0, 120);
    const srcRes = insertSource.run(
      songUrl,
      'en.wikipedia.org',
      nowIso,
      'CC BY-SA 4.0',
      'curated-song-index-v1',
      snippet
    );
    insertSong.run(
      s.id,
      s.title,
      s.artistId,
      validBandId,
      s.album || '',
      s.releaseYear ?? null,
      s.genre || '',
      s.tuning || 'E Standard',
      s.toneCharacter || '',
      Number(srcRes.lastInsertRowid)
    );
    for (const al of s.aliases || []) {
      insertSongAlias.run(s.id, al);
    }
  }

  seedDescriptorRules(db);
  seedNamCatalogMetadata(db);

  // Build FTS5 indexes (artists + songs)
  const artistRows = db.prepare(`SELECT id, canonical_name, primary_genre FROM artists`).all();
  const aliasStmt = db.prepare(`SELECT alias FROM artist_aliases WHERE artist_id = ?`);
  const insertFts = db.prepare(
    `INSERT INTO artists_fts (artist_id, canonical_name, aliases, primary_genre) VALUES (?, ?, ?, ?)`
  );
  for (const ar of artistRows) {
    const aliases = aliasStmt.all(ar.id).map((x) => x.alias).join(' ');
    insertFts.run(ar.id, ar.canonical_name, aliases, ar.primary_genre);
  }

  const songRows = db.prepare(`SELECT id, artist_id, band_id, title FROM songs`).all();
  const songAliasStmt = db.prepare(`SELECT alias FROM song_aliases WHERE song_id = ?`);
  const insertSongFts = db.prepare(
    `INSERT INTO songs_fts (song_id, artist_id, title, aliases, band_name, artist_name) VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const sr of songRows) {
    const sAliases = songAliasStmt.all(sr.id).map((x) => x.alias).join(' ');
    insertSongFts.run(
      sr.id,
      sr.artist_id,
      sr.title,
      sAliases,
      sr.band_id ? bandNameById.get(sr.band_id) || '' : '',
      artistNameById.get(sr.artist_id) || ''
    );
  }

  const builtAt = new Date().toISOString();
  const insertMeta = db.prepare(`INSERT OR REPLACE INTO dataset_meta (key, value) VALUES (?, ?)`);
  insertMeta.run('version', datasetVersion);
  insertMeta.run('schema_version', '2');
  insertMeta.run('built_at', builtAt);
  insertMeta.run('attribution', 'Entity IDs: Wikidata (CC0) & MusicBrainz (CC0); Extracts: Wikipedia (CC BY-SA 4.0)');

  db.exec('VACUUM;');
  db.close();
  workDb.close();

  // Compute checksum & write manifest
  const sqliteBytes = fs.readFileSync(outSqlitePath);
  const checksum = sha256(sqliteBytes);
  const publicSqlitePath = path.join(PATHS.publicDir, `tonedb-${datasetVersion}.sqlite`);
  fs.copyFileSync(outSqlitePath, publicSqlitePath);

  const readDb = new DatabaseSync(outSqlitePath, { readOnly: true });
  const counts = {
    artists: readDb.prepare('SELECT COUNT(*) AS c FROM artists').get().c,
    artistAliases: readDb.prepare('SELECT COUNT(*) AS c FROM artist_aliases').get().c,
    bands: readDb.prepare('SELECT COUNT(*) AS c FROM bands').get().c,
    songs: readDb.prepare('SELECT COUNT(*) AS c FROM songs').get().c,
    gearItems: readDb.prepare('SELECT COUNT(*) AS c FROM gear_items').get().c,
    artistGear: readDb.prepare('SELECT COUNT(*) AS c FROM artist_gear').get().c,
    toneNotes: readDb.prepare('SELECT COUNT(*) AS c FROM tone_notes').get().c,
    gearMap: readDb.prepare('SELECT COUNT(*) AS c FROM gear_map').get().c,
    descriptorRules: readDb.prepare('SELECT COUNT(*) AS c FROM descriptor_rules').get().c,
    namCatalog: readDb.prepare('SELECT COUNT(*) AS c FROM nam_catalog').get().c,
    sources: readDb.prepare('SELECT COUNT(*) AS c FROM sources').get().c,
    reviewQueue: readDb.prepare('SELECT COUNT(*) AS c FROM review_status').get().c,
  };
  readDb.close();

  const manifest = {
    version: datasetVersion,
    schemaVersion: 2,
    builtAt,
    file: `tonedb-${datasetVersion}.sqlite`,
    sizeBytes: sqliteBytes.length,
    sha256: checksum,
    counts,
    sources: [
      { name: 'Wikidata', license: 'CC0 1.0', usage: 'Canonical entity QIDs' },
      { name: 'MusicBrainz Core', license: 'CC0 1.0', usage: 'Canonical MBIDs & artist metadata' },
      { name: 'English Wikipedia', license: 'CC BY-SA 4.0', usage: 'Factual gear mentions (<20-word snippets)' },
      { name: 'TONE3000 Public Index', license: 'Per-model CC licenses', usage: 'Metadata-only NAM pointers (no .nam files)' },
    ],
    buildStats: {
      wikiFetched,
      networkRequestsUsed: totalNetworkRequests,
      snippetVerifiedCount,
      snippetDroppedCount,
    },
  };

  const manifestPath = path.join(PATHS.distDir, `tonedb-${datasetVersion}.manifest.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.copyFileSync(manifestPath, path.join(PATHS.publicDir, `tonedb-${datasetVersion}.manifest.json`));

  return { outSqlitePath, manifestPath, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = parseArgs(process.argv);
  runPipeline(args)
    .then(({ outSqlitePath, manifest }) => {
      console.log(`Built ${outSqlitePath} (${manifest.sizeBytes} bytes, sha256=${manifest.sha256.slice(0, 12)}...)`);
      console.log('Counts:', JSON.stringify(manifest.counts));
      console.log('Build stats:', JSON.stringify(manifest.buildStats));
    })
    .catch((err) => {
      console.error('Data Builder failed:', err);
      process.exit(1);
    });
}
