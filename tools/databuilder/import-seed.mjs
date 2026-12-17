#!/usr/bin/env node
/**
 * Phase 4 — Idempotent Seed Importer (`npm run db:import-seed`)
 *
 * Reads:
 *  - Base seed `dist/tonedb-0.3.0.sqlite` (preserves 150 existing artists, gear_items, gear_map, nam_catalog, sources)
 *  - `/data/seed/collections/*.json` (4 collections + ranks)
 *  - `/data/seed/abbreviations.json`
 *  - `/data/seed/enriched/*.json` (114 enriched bands, guitarists, eras, verified songs, gear)
 *  - `/tools/databuilder/gear-dictionary.json` & `/docs/protocol/models.json`
 *
 * Outputs:
 *  - `dist/tonedb-0.4.0.sqlite` + `dist/tonedb-0.4.0.manifest.json`
 *  - `public/tonedb-0.4.0.sqlite` + `public/tonedb-0.4.0.manifest.json`
 *  - `/data/seed/review/unknown-gear.csv`
 *
 * NEVER touches `user.db`, NEVER invents modelIds, and NEVER auto-creates dictionary entries.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { doubleMetaphone, generateAutoAliases } from './phonetics.mjs';
import { SEED_SCHEMA_MIGRATION_004 } from '../../data/migrations/004_collections_and_typo_schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const BASE_VERSION = '0.3.0';
const TARGET_VERSION = '0.4.0';

const PATHS = {
  baseDb: path.join(ROOT, 'dist', `tonedb-${BASE_VERSION}.sqlite`),
  outDb: path.join(ROOT, 'dist', `tonedb-${TARGET_VERSION}.sqlite`),
  outManifest: path.join(ROOT, 'dist', `tonedb-${TARGET_VERSION}.manifest.json`),
  publicDb: path.join(ROOT, 'public', `tonedb-${TARGET_VERSION}.sqlite`),
  publicManifest: path.join(ROOT, 'public', `tonedb-${TARGET_VERSION}.manifest.json`),
  collectionsDir: path.join(ROOT, 'data', 'seed', 'collections'),
  enrichedDir: path.join(ROOT, 'data', 'seed', 'enriched'),
  abbreviations: path.join(ROOT, 'data', 'seed', 'abbreviations.json'),
  reviewDir: path.join(ROOT, 'data', 'seed', 'review'),
  unknownGearCsv: path.join(ROOT, 'data', 'seed', 'review', 'unknown-gear.csv'),
  gearDict: path.join(__dirname, 'gear-dictionary.json'),
  modelsJson: path.join(ROOT, 'docs', 'protocol', 'models.json'),
};

const COLLECTION_NAMES = {
  'top-rock': 'Top Rock',
  'top-metal': 'Top Metal',
  'top-grunge': 'Top Grunge',
  'top-early-2000s-rock': 'Top Early-2000s Rock',
};

const AMBIGUOUS_TERMS = [
  ['tool', 'band', 'Common English noun; ask before resolving to band Tool'],
  ['rush', 'band', 'Common English verb/noun; ask before resolving to band Rush'],
  ['kiss', 'band', 'Common English word; ask before resolving to band Kiss'],
  ['live', 'band', 'Common English word; ask before resolving to band Live'],
  ['death', 'band', 'Common English noun; ask before resolving to band Death'],
  ['heart', 'band', 'Common English noun'],
  ['queen', 'band', 'Common English noun; ask when single word without rock context'],
  ['boston', 'band', 'City name'],
  ['europe', 'band', 'Continent name'],
  ['toto', 'band', 'Short ambiguous name'],
  ['yes', 'band', 'Common English word'],
  ['train', 'band', 'Common English noun'],
  ['hole', 'band', 'Common English noun'],
  ['bush', 'band', 'Common English noun'],
  ['cream', 'band', 'Common English noun'],
  ['tad', 'band', 'Common 3-letter word'],
  ['dave', 'guitarist', 'Ambiguous first name (Dave Mustaine / Dave Grohl / Dave Murray)'],
  ['mark', 'guitarist', 'Ambiguous first name (Mark Tremonti / Mark Knopfler / Mark Morton)'],
  ['john', 'guitarist', 'Ambiguous first name (John Mayer / John Petrucci / John Frusciante)'],
];

function slugify(str) {
  return String(str || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function capWords(str, maxWords = 18) {
  return String(str || '').trim().split(/\s+/).slice(0, maxWords).join(' ');
}

function ensurePhase4Schema(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(bands)').all().map((c) => c.name));
  if (!cols.has('phonetic_key')) {
    db.exec(SEED_SCHEMA_MIGRATION_004.up);
  }
}

function buildGearResolver(db, gearDictItems) {
  const lookup = new Map();
  const dbGear = db.prepare('SELECT id, canonical_name FROM gear_items').all();
  for (const row of dbGear) {
    lookup.set(row.canonical_name.toLowerCase(), row.id);
  }
  for (const g of gearDictItems) {
    const canon = `${g.brand} ${g.model}`.toLowerCase();
    lookup.set(canon, g.id);
    for (const al of g.aliases || []) {
      lookup.set(String(al).toLowerCase(), g.id);
    }
  }
  return (gearName) => lookup.get(String(gearName || '').trim().toLowerCase()) ?? null;
}

function loadValidModelIds(modelsJson) {
  const valid = new Map();
  for (const [blk, cfg] of Object.entries(modelsJson.blocks || modelsJson)) {
    if (Array.isArray(cfg?.models)) {
      valid.set(blk, new Set(cfg.models.map((m) => m.id)));
    }
  }
  return valid;
}

function ensureGenreFallbackGearMap(db, validModels) {
  const unmapped = db
    .prepare(
      `SELECT id, gear_type FROM gear_items
       WHERE gear_type IN ('amp', 'cab', 'pedal')
         AND id NOT IN (SELECT gear_item_id FROM gear_map)`
    )
    .all();

  const insertMap = db.prepare(
    `INSERT OR IGNORE INTO gear_map (gear_item_id, trident_block, trident_model_id, trident_model_name, confidence, reason)
     VALUES (?, ?, ?, ?, 'LOW', ?)`
  );

  let fallbackCount = 0;
  for (const item of unmapped) {
    if (item.gear_type === 'amp' && validModels.get('AMP')?.has(12)) {
      insertMap.run(item.id, 'AMP', 12, 'BRIT 800', 'Genre/era fallback amp (LOW confidence)');
      fallbackCount++;
    } else if (item.gear_type === 'cab' && validModels.get('CAB')?.has(10)) {
      insertMap.run(item.id, 'CAB', 10, 'GREEN 412', 'Genre/era fallback 4x12 cab (LOW confidence)');
      fallbackCount++;
    } else if (item.gear_type === 'pedal' && validModels.get('BST')?.has(4)) {
      insertMap.run(item.id, 'BST', 4, 'T SCREAMER', 'Genre/era fallback overdrive (LOW confidence)');
      fallbackCount++;
    }
  }
  return fallbackCount;
}

function main() {
  if (!fs.existsSync(PATHS.baseDb)) {
    throw new Error(`Missing base database ${PATHS.baseDb}. Run npm run db:build first.`);
  }
  fs.mkdirSync(PATHS.reviewDir, { recursive: true });
  fs.copyFileSync(PATHS.baseDb, PATHS.outDb);

  const db = new DatabaseSync(PATHS.outDb);
  db.exec('PRAGMA foreign_keys = ON;');
  ensurePhase4Schema(db);

  const abbrJson = JSON.parse(fs.readFileSync(PATHS.abbreviations, 'utf8'));
  const abbreviationsMap = abbrJson.abbreviations || {};
  const gearDictItems = JSON.parse(fs.readFileSync(PATHS.gearDict, 'utf8')).items || [];
  const modelsJson = JSON.parse(fs.readFileSync(PATHS.modelsJson, 'utf8'));
  const validModels = loadValidModelIds(modelsJson);
  const resolveGearId = buildGearResolver(db, gearDictItems);

  // 1. Collections
  const insertCollection = db.prepare(
    `INSERT INTO collections (id, slug, name) VALUES (?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET name = excluded.name`
  );
  for (const [slug, name] of Object.entries(COLLECTION_NAMES)) {
    insertCollection.run(slug, slug, name);
  }

  // 2. Ambiguous terms
  const insertAmbig = db.prepare(
    `INSERT OR REPLACE INTO ambiguous_terms (term, kind, note) VALUES (?, ?, ?)`
  );
  for (const [term, kind, note] of AMBIGUOUS_TERMS) {
    insertAmbig.run(term, kind, note);
  }

  // Prepared statements
  const insertSource = db.prepare(
    `INSERT INTO sources (url, domain, fetched_at, license, extraction_method, evidence_snippet)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const getArtistByName = db.prepare(
    `SELECT id FROM artists WHERE LOWER(canonical_name) = LOWER(?) LIMIT 1`
  );
  const insertArtist = db.prepare(
    `INSERT OR IGNORE INTO artists (id, canonical_name, primary_genre, review_status, phonetic_key)
     VALUES (?, ?, ?, 'approved', ?)`
  );
  const updateArtistPhonetic = db.prepare(`UPDATE artists SET phonetic_key = ? WHERE id = ?`);
  const updateArtistAliasPhonetic = db.prepare(`UPDATE artist_aliases SET phonetic_key = ? WHERE id = ?`);

  const getBandByName = db.prepare(
    `SELECT id FROM bands WHERE LOWER(canonical_name) = LOWER(?) LIMIT 1`
  );
  const upsertBand = db.prepare(
    `INSERT INTO bands (id, canonical_name, primary_genre, active_years, primary_guitarist_id, source_id, era_tag, notes, phonetic_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       primary_genre = COALESCE(NULLIF(bands.primary_genre, ''), excluded.primary_genre),
       era_tag = COALESCE(NULLIF(excluded.era_tag, ''), bands.era_tag),
       notes = COALESCE(NULLIF(excluded.notes, ''), bands.notes),
       phonetic_key = excluded.phonetic_key`
  );
  const insertBandCollection = db.prepare(
    `INSERT INTO band_collections (band_id, collection_id, rank) VALUES (?, ?, ?)
     ON CONFLICT(band_id, collection_id) DO UPDATE SET rank = excluded.rank`
  );
  const insertBandAlias = db.prepare(
    `INSERT OR IGNORE INTO band_aliases (band_id, alias, source, phonetic_key) VALUES (?, ?, ?, ?)`
  );

  const upsertGuitarist = db.prepare(
    `INSERT INTO guitarists (id, name, artist_id, band_ids, role, notes, phonetic_key)
     VALUES (?, ?, ?, ?, ?, '', ?)
     ON CONFLICT(id) DO UPDATE SET
       artist_id = COALESCE(guitarists.artist_id, excluded.artist_id),
       band_ids = excluded.band_ids,
       phonetic_key = excluded.phonetic_key`
  );
  const insertGuitaristAlias = db.prepare(
    `INSERT OR IGNORE INTO guitarist_aliases (guitarist_id, alias, source, phonetic_key) VALUES (?, ?, ?, ?)`
  );

  const getSongByTitleArtist = db.prepare(
    `SELECT id FROM songs WHERE LOWER(title) = LOWER(?) AND artist_id = ? LIMIT 1`
  );
  const upsertSong = db.prepare(
    `INSERT INTO songs (id, title, artist_id, band_id, album, release_year, genre, tuning, tone_character, source_id, guitarist_id, tone_notes, gain_level, tags, phonetic_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'E Standard', ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       band_id = COALESCE(songs.band_id, excluded.band_id),
       guitarist_id = COALESCE(songs.guitarist_id, excluded.guitarist_id),
       tone_notes = COALESCE(NULLIF(excluded.tone_notes, ''), songs.tone_notes),
       gain_level = excluded.gain_level,
       tags = excluded.tags,
       phonetic_key = excluded.phonetic_key`
  );
  const insertSongAlias = db.prepare(
    `INSERT OR IGNORE INTO song_aliases (song_id, alias, source, phonetic_key) VALUES (?, ?, ?, ?)`
  );

  const insertArtistGear = db.prepare(
    `INSERT OR IGNORE INTO artist_gear (artist_id, gear_item_id, era, role, confidence, source_id, review_status, band_id, guitarist_id, gear_role)
     VALUES (?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?)`
  );

  const nowIso = new Date().toISOString();
  const collectionFiles = fs
    .readdirSync(PATHS.collectionsDir)
    .filter((f) => f.endsWith('.json'));

  const bandCollectionMeta = new Map();
  const guitaristBandMap = new Map();

  for (const file of collectionFiles) {
    const colJson = JSON.parse(fs.readFileSync(path.join(PATHS.collectionsDir, file), 'utf8'));
    const colSlug = colJson.collection;
    const genreLabel = COLLECTION_NAMES[colSlug] || colSlug;

    for (const b of colJson.bands) {
      const existingBand = getBandByName.get(b.name);
      const bandId = existingBand ? existingBand.id : `band-${slugify(b.name)}`;
      const existing = bandCollectionMeta.get(bandId) || {
        bandId,
        name: b.name,
        aliases: new Set(),
        guitarists: new Set(),
        collections: [],
        genres: new Set(),
      };
      for (const al of b.aliases || []) existing.aliases.add(al);
      for (const g of b.guitarists || []) existing.guitarists.add(g);
      existing.collections.push({ slug: colSlug, rank: b.rank });
      existing.genres.add(genreLabel);
      bandCollectionMeta.set(bandId, existing);
    }
  }

  // Pre-seed all 114 collection bands + rankings
  for (const meta of bandCollectionMeta.values()) {
    const srcRes = insertSource.run(
      `https://en.wikipedia.org/wiki/${encodeURIComponent(meta.name.replace(/\s+/g, '_'))}`,
      'en.wikipedia.org',
      nowIso,
      'CC BY-SA 4.0',
      'collection-seed-importer-v1',
      `${meta.name} collection seed entry`
    );
    const eraTag = meta.collections.some((c) => c.slug === 'top-early-2000s-rock')
      ? 'Early-2000s'
      : meta.collections.some((c) => c.slug === 'top-grunge')
        ? '1990s Grunge'
        : 'Classic / Modern';

    upsertBand.run(
      meta.bandId,
      meta.name,
      [...meta.genres].join(' / '),
      '',
      null,
      Number(srcRes.lastInsertRowid),
      eraTag,
      '',
      doubleMetaphone(meta.name)
    );
    for (const c of meta.collections) {
      insertBandCollection.run(meta.bandId, c.slug, c.rank);
    }
    for (const al of meta.aliases) {
      insertBandAlias.run(meta.bandId, al, 'seed', doubleMetaphone(al));
    }
    for (const autoAl of generateAutoAliases(meta.name, { allowLeadingThe: true, abbreviationsMap })) {
      insertBandAlias.run(meta.bandId, autoAl, 'auto', doubleMetaphone(autoAl));
    }
  }

  // 3. Import enriched band files
  const unknownGearRows = [];
  const enrichedFiles = fs
    .readdirSync(PATHS.enrichedDir)
    .filter((f) => f.endsWith('.json') && f !== '_progress.json');

  for (const file of enrichedFiles) {
    const doc = JSON.parse(fs.readFileSync(path.join(PATHS.enrichedDir, file), 'utf8'));
    const existingBand = getBandByName.get(doc.band);
    const bandId = existingBand ? existingBand.id : `band-${slugify(doc.band)}`;
    const era0 = doc.eras?.[0];

    // Update band notes / tone summary
    if (era0?.toneSummary) {
      db.prepare(`UPDATE bands SET notes = ? WHERE id = ?`).run(era0.toneSummary, bandId);
    }

    // Guitarists
    let leadArtistId = null;
    let leadGuitaristId = null;
    for (const g of doc.guitarists || []) {
      const gId = `gtr-${slugify(g.name)}`;
      const existingArtist = getArtistByName.get(g.name);
      const artistId = existingArtist ? existingArtist.id : slugify(g.name);
      if (!existingArtist) {
        insertArtist.run(artistId, g.name, '', doubleMetaphone(g.name));
      }
      if (!leadArtistId) leadArtistId = artistId;
      if (!leadGuitaristId) leadGuitaristId = gId;

      const bandsSet = guitaristBandMap.get(gId) || new Set();
      bandsSet.add(bandId);
      guitaristBandMap.set(gId, bandsSet);

      upsertGuitarist.run(
        gId,
        g.name,
        artistId,
        JSON.stringify([...bandsSet]),
        g.role || 'both',
        doubleMetaphone(g.name)
      );
      for (const autoAl of generateAutoAliases(g.name, { allowLeadingThe: false, abbreviationsMap })) {
        insertGuitaristAlias.run(gId, autoAl, 'auto', doubleMetaphone(autoAl));
      }
    }

    // Ensure band has a fallback artist_id for songs FK if guitarists[] was empty
    if (!leadArtistId) {
      leadArtistId = slugify(doc.band);
      insertArtist.run(leadArtistId, doc.band, '', doubleMetaphone(doc.band));
    }

    // Gear links (normalized to gear dictionary; unknowns -> unknown-gear.csv)
    for (const era of doc.eras || []) {
      for (const item of era.gear || []) {
        const gearId = resolveGearId(item.name);
        if (!gearId) {
          unknownGearRows.push({ name: item.name, band: doc.band, source: item.sourceUrl });
          continue;
        }
        let domain = 'en.wikipedia.org';
        try {
          domain = new URL(item.sourceUrl).hostname;
        } catch {
          domain = 'en.wikipedia.org';
        }
        const words = String(item.evidence || '').trim().split(/\s+/).slice(0, 19).join(' ');
        if (!words) continue;
        const srcRes = insertSource.run(
          item.sourceUrl,
          domain,
          nowIso,
          'CC BY-SA 4.0',
          'phase3-enriched-import-v1',
          words
        );
        insertArtistGear.run(
          leadArtistId,
          gearId,
          era.label || 'General',
          item.type,
          item.confidence || 'INFERRED',
          Number(srcRes.lastInsertRowid),
          bandId,
          leadGuitaristId,
          item.type
        );
      }
    }

    // Songs
    for (const s of doc.songs || []) {
      const songArtistId = s.guitarist
        ? getArtistByName.get(s.guitarist)?.id || slugify(s.guitarist)
        : leadArtistId;
      const existingSong = getSongByTitleArtist.get(s.title, songArtistId);
      const songId = existingSong ? existingSong.id : `song-${slugify(doc.band)}-${slugify(s.title)}`;
      const songGuitaristId = s.guitarist ? `gtr-${slugify(s.guitarist)}` : leadGuitaristId;
      const mbUrl = `https://musicbrainz.org/search?query=${encodeURIComponent(s.title)}&type=recording`;
      const snippet = capWords(`${doc.band} track "${s.title}" (${s.album || 'Studio'}, ${s.year || 'n/a'})`, 18);
      const srcRes = insertSource.run(
        mbUrl,
        'musicbrainz.org',
        nowIso,
        'CC0 1.0',
        'musicbrainz-song-importer-v1',
        snippet
      );
      const gainLevel = ['clean', 'crunch', 'high', 'extreme'].includes(s.gainLevel)
        ? s.gainLevel
        : 'crunch';

      upsertSong.run(
        songId,
        s.title,
        songArtistId,
        bandId,
        s.album || '',
        s.year || null,
        '',
        s.toneNotes || '',
        Number(srcRes.lastInsertRowid),
        songGuitaristId,
        s.toneNotes || '',
        gainLevel,
        JSON.stringify([gainLevel]),
        doubleMetaphone(s.title)
      );
      for (const autoAl of generateAutoAliases(s.title, { allowLeadingThe: true, abbreviationsMap })) {
        insertSongAlias.run(songId, autoAl, 'auto', doubleMetaphone(autoAl));
      }
    }
  }

  // 4. Backfill phonetic_key on all existing artists, artist_aliases, bands, band_aliases, songs
  for (const a of db.prepare('SELECT id, canonical_name FROM artists').all()) {
    updateArtistPhonetic.run(doubleMetaphone(a.canonical_name), a.id);
  }
  for (const aa of db.prepare('SELECT id, alias FROM artist_aliases').all()) {
    updateArtistAliasPhonetic.run(doubleMetaphone(aa.alias), aa.id);
  }
  for (const b of db.prepare('SELECT id, canonical_name FROM bands').all()) {
    db.prepare('UPDATE bands SET phonetic_key = ? WHERE id = ?').run(doubleMetaphone(b.canonical_name), b.id);
    for (const autoAl of generateAutoAliases(b.canonical_name, { allowLeadingThe: true, abbreviationsMap })) {
      insertBandAlias.run(b.id, autoAl, 'auto', doubleMetaphone(autoAl));
    }
  }
  for (const ba of db.prepare('SELECT id, alias FROM band_aliases').all()) {
    db.prepare('UPDATE band_aliases SET phonetic_key = ? WHERE id = ?').run(doubleMetaphone(ba.alias), ba.id);
  }
  for (const s of db.prepare('SELECT id, title FROM songs').all()) {
    db.prepare('UPDATE songs SET phonetic_key = ? WHERE id = ?').run(doubleMetaphone(s.title), s.id);
    for (const autoAl of generateAutoAliases(s.title, { allowLeadingThe: true, abbreviationsMap })) {
      insertSongAlias.run(s.id, autoAl, 'auto', doubleMetaphone(autoAl));
    }
  }

  // 5. Fallback gear_map for any unmapped gear items (tagged LOW)
  const fallbackMappedCount = ensureGenreFallbackGearMap(db, validModels);

  // 6. Write unknown-gear.csv
  const csvLines = ['name,band,source'];
  for (const u of unknownGearRows) {
    csvLines.push([u.name, u.band, u.source].map(csvEscape).join(','));
  }
  fs.writeFileSync(PATHS.unknownGearCsv, csvLines.join('\n') + '\n', 'utf8');

  // 7. Rebuild unified FTS5 search_index & search_index_trigram
  db.exec('DELETE FROM search_index; DELETE FROM search_index_trigram;');
  const insFts = db.prepare(
    `INSERT INTO search_index (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`
  );
  const insTri = db.prepare(
    `INSERT INTO search_index_trigram (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`
  );

  for (const b of db.prepare('SELECT id, canonical_name FROM bands').all()) {
    const als = db
      .prepare('SELECT alias FROM band_aliases WHERE band_id = ?')
      .all(b.id)
      .map((r) => r.alias)
      .join(' ');
    insFts.run('band', b.canonical_name, als, b.id);
    insTri.run('band', b.canonical_name, als, b.id);
  }
  for (const g of db.prepare('SELECT id, name FROM guitarists').all()) {
    const als = db
      .prepare('SELECT alias FROM guitarist_aliases WHERE guitarist_id = ?')
      .all(g.id)
      .map((r) => r.alias)
      .join(' ');
    insFts.run('guitarist', g.name, als, g.id);
    insTri.run('guitarist', g.name, als, g.id);
  }
  for (const s of db.prepare('SELECT id, title FROM songs').all()) {
    const als = db
      .prepare('SELECT alias FROM song_aliases WHERE song_id = ?')
      .all(s.id)
      .map((r) => r.alias)
      .join(' ');
    insFts.run('song', s.title, als, s.id);
    insTri.run('song', s.title, als, s.id);
  }

  const builtAt = new Date().toISOString();
  const insertMeta = db.prepare(`INSERT OR REPLACE INTO dataset_meta (key, value) VALUES (?, ?)`);
  insertMeta.run('version', TARGET_VERSION);
  insertMeta.run('schema_version', '4');
  insertMeta.run('built_at', builtAt);

  db.exec('VACUUM;');

  const counts = {
    collections: db.prepare('SELECT COUNT(*) AS c FROM collections').get().c,
    bands: db.prepare('SELECT COUNT(*) AS c FROM bands').get().c,
    guitarists: db.prepare('SELECT COUNT(*) AS c FROM guitarists').get().c,
    artists: db.prepare('SELECT COUNT(*) AS c FROM artists').get().c,
    songs: db.prepare('SELECT COUNT(*) AS c FROM songs').get().c,
    gearLinks: db.prepare('SELECT COUNT(*) AS c FROM artist_gear').get().c,
    bandAliases: db.prepare('SELECT COUNT(*) AS c FROM band_aliases GROUP BY source').all(),
    guitaristAliases: db.prepare('SELECT COUNT(*) AS c FROM guitarist_aliases').get().c,
    songAliases: db.prepare('SELECT COUNT(*) AS c FROM song_aliases').get().c,
    confidenceBreakdown: db
      .prepare('SELECT confidence, COUNT(*) AS c FROM artist_gear GROUP BY confidence')
      .all(),
    unmappedGear: db
      .prepare('SELECT COUNT(*) AS c FROM gear_items WHERE id NOT IN (SELECT gear_item_id FROM gear_map)')
      .get().c,
  };
  const aliasByType = {
    band_seed: db.prepare("SELECT COUNT(*) AS c FROM band_aliases WHERE source='seed'").get().c,
    band_auto: db.prepare("SELECT COUNT(*) AS c FROM band_aliases WHERE source='auto'").get().c,
    guitarist_auto: db.prepare("SELECT COUNT(*) AS c FROM guitarist_aliases WHERE source='auto'").get().c,
    song_auto: db.prepare("SELECT COUNT(*) AS c FROM song_aliases WHERE source='auto'").get().c,
  };

  db.close();

  const bytes = fs.readFileSync(PATHS.outDb);
  const checksum = sha256(bytes);
  const manifest = {
    version: TARGET_VERSION,
    schemaVersion: 4,
    builtAt,
    file: `tonedb-${TARGET_VERSION}.sqlite`,
    sizeBytes: bytes.length,
    sha256: checksum,
    counts: { ...counts, aliasByType, fallbackMappedCount, unknownGearRows: unknownGearRows.length },
  };

  fs.writeFileSync(PATHS.outManifest, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.copyFileSync(PATHS.outDb, PATHS.publicDb);
  fs.copyFileSync(PATHS.outManifest, PATHS.publicManifest);

  console.log(`=== PHASE 4 IMPORT REPORT (${TARGET_VERSION}) ===`);
  console.log(`Seed DB: ${PATHS.outDb} (${bytes.length} B, sha256=${checksum.slice(0, 12)}...)`);
  console.log(`Counts:`, JSON.stringify(manifest.counts, null, 2));
}

main();
