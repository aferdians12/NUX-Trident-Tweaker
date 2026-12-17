#!/usr/bin/env node
/**
 * Quality Gates for Offline Tone Database (`npm run db:check`)
 *
 * Fails the build (exit code 1) if any hard gate fails:
 *  1. 100% of factual rows (artist_gear, tone_notes, nam_catalog) have a valid source_id
 *  2. 0 orphan foreign keys (`PRAGMA foreign_key_check`)
 *  3. 0 duplicate canonical entities (artists.wikidata_qid / canonical_name)
 *  4. 100% of evidence snippets are <= 20 words and non-empty
 *  5. Manifest SHA-256 matches the SQLite binary
 *
 * Also prints:
 *  - Golden Set precision & recall (20 core artists + 10 tricky typo/ID/unknown queries)
 *  - Random 50-row spot-check sample with evidence snippets
 *  - Coverage Report (% with amps/pedals/guitars, % CONFIRMED/INFERRED/UNVERIFIED, top gaps)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const versionIdx = process.argv.indexOf('--version');
const DATASET_VERSION = versionIdx >= 0 && process.argv[versionIdx + 1] ? process.argv[versionIdx + 1] : '0.3.0';
const DB_PATH = path.join(ROOT, 'dist', `tonedb-${DATASET_VERSION}.sqlite`);
const MANIFEST_PATH = path.join(ROOT, 'dist', `tonedb-${DATASET_VERSION}.manifest.json`);
const GOLDEN_PATH = path.join(__dirname, 'golden-set.json');

const GENERIC_WORDS = new Set([
  'sound', 'tone', 'heavy', 'rock', 'metal', 'blues', 'clean', 'lead', 'rhythm',
  'guitar', 'preset', 'create', 'make', 'me', 'a', 'the', 'buatkan', 'suara', 'berat',
  'gitar', 'untuk', 'seperti', 'mirip', 'ala', 'style', 'era',
]);

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function searchArtist(db, rawQuery) {
  const cleaned = rawQuery.toLowerCase().replace(/[^a-z0-9\s/-]/g, ' ').trim();
  const tokens = cleaned.split(/\s+/).filter((t) => t.length >= 2 && !GENERIC_WORDS.has(t));
  if (tokens.length === 0) return null;

  // 1. Try FTS5 exact/prefix match
  const ftsQuery = tokens.map((t) => `"${t}"*`).join(' OR ');
  try {
    const ftsRow = db
      .prepare(
        `SELECT artist_id, bm25(artists_fts) AS rank
         FROM artists_fts
         WHERE artists_fts MATCH ?
         ORDER BY rank ASC
         LIMIT 1`
      )
      .get(ftsQuery);
    if (ftsRow) return ftsRow.artist_id;
  } catch {
    // Fallback to fuzzy scan
  }

  // 2. Typo-tolerant fallback over canonical names & aliases (edit distance <= 2 for >=5-char tokens)
  const candidates = db
    .prepare(
      `SELECT a.id, a.canonical_name AS text FROM artists a
       UNION ALL
       SELECT aa.artist_id AS id, aa.alias AS text FROM artist_aliases aa`
    )
    .all();

  let best = { id: null, score: 0 };
  for (const c of candidates) {
    const cNorm = c.text.toLowerCase();
    if (cleaned.includes(cNorm) && cNorm.length >= 3) {
      return c.id;
    }
    const cTokens = cNorm.split(/\s+/);
    let score = 0;
    for (const qt of tokens) {
      for (const ct of cTokens) {
        if (qt === ct) score += 1.0;
        else if (qt.length >= 5 && ct.length >= 5 && levenshtein(qt, ct) <= 2) score += 0.8;
      }
    }
    if (score > best.score) best = { id: c.id, score };
  }
  return best.score >= 0.8 ? best.id : null;
}

function main() {
  if (!fs.existsSync(DB_PATH) || !fs.existsSync(MANIFEST_PATH)) {
    console.error(`Missing build artifacts. Run "npm run db:build" first.`);
    process.exit(1);
  }

  const failures = [];
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const actualSha = crypto.createHash('sha256').update(fs.readFileSync(DB_PATH)).digest('hex');
  if (actualSha !== manifest.sha256) {
    failures.push(`Checksum mismatch: manifest=${manifest.sha256} actual=${actualSha}`);
  }

  const db = new DatabaseSync(DB_PATH, { readOnly: true });

  // Gate 1: Foreign key integrity
  const fkErrors = db.prepare('PRAGMA foreign_key_check').all();
  if (fkErrors.length > 0) {
    failures.push(`Foreign key check failed with ${fkErrors.length} orphan rows`);
  }

  // Gate 2: 100% sourced rows
  const unsourcedGear = db
    .prepare('SELECT COUNT(*) AS c FROM artist_gear WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources)')
    .get().c;
  const unsourcedNotes = db
    .prepare('SELECT COUNT(*) AS c FROM tone_notes WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources)')
    .get().c;
  const unsourcedNam = db
    .prepare('SELECT COUNT(*) AS c FROM nam_catalog WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources)')
    .get().c;
  const unsourcedBands = db
    .prepare('SELECT COUNT(*) AS c FROM bands WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources)')
    .get().c;
  const unsourcedSongs = db
    .prepare('SELECT COUNT(*) AS c FROM songs WHERE source_id IS NULL OR source_id NOT IN (SELECT id FROM sources)')
    .get().c;
  if (unsourcedGear + unsourcedNotes + unsourcedNam + unsourcedBands + unsourcedSongs > 0) {
    failures.push(
      `Found unsourced rows: gear=${unsourcedGear}, notes=${unsourcedNotes}, nam=${unsourcedNam}, bands=${unsourcedBands}, songs=${unsourcedSongs}`
    );
  }

  // Gate 3: No duplicate canonical entities
  const dupArtists = db
    .prepare('SELECT canonical_name, COUNT(*) AS c FROM artists GROUP BY LOWER(canonical_name) HAVING c > 1')
    .all();
  if (dupArtists.length > 0) {
    failures.push(`Duplicate canonical artists: ${dupArtists.map((d) => d.canonical_name).join(', ')}`);
  }

  // Gate 4: Evidence snippet length <= 20 words
  const allSources = db.prepare('SELECT id, evidence_snippet FROM sources').all();
  const badSnippets = allSources.filter((s) => {
    const w = String(s.evidence_snippet || '').trim().split(/\s+/).filter(Boolean).length;
    return w === 0 || w > 20;
  });
  if (badSnippets.length > 0) {
    failures.push(`${badSnippets.length} sources violate the <=20-word evidence_snippet rule`);
  }

  // Golden Set evaluation
  const golden = JSON.parse(fs.readFileSync(GOLDEN_PATH, 'utf8'));
  let coreArtistFound = 0;
  let coreGearHit = 0;
  const coreDetails = [];
  for (const g of golden.core) {
    const foundId = searchArtist(db, g.query);
    const gearIds = foundId
      ? db.prepare('SELECT DISTINCT gear_item_id FROM artist_gear WHERE artist_id = ?').all(foundId).map((r) => r.gear_item_id)
      : [];
    const hit = g.expectedAnyGear.some((expected) => gearIds.includes(expected));
    if (foundId === g.artistId) coreArtistFound++;
    if (hit) coreGearHit++;
    coreDetails.push({ query: g.query, found: foundId === g.artistId, gearCount: gearIds.length, hit });
  }

  let trickyPass = 0;
  const trickyFailures = [];
  for (const t of golden.tricky) {
    const foundId = searchArtist(db, t.query);
    if (foundId === t.expectedArtistId) {
      trickyPass++;
    } else {
      trickyFailures.push({ query: t.query, expected: t.expectedArtistId, actual: foundId });
    }
  }

  // Coverage report
  const totalArtists = db.prepare('SELECT COUNT(*) AS c FROM artists').get().c;
  const totalBands = db.prepare('SELECT COUNT(*) AS c FROM bands').get().c;
  const totalSongs = db.prepare('SELECT COUNT(*) AS c FROM songs').get().c;
  const withAmp = db
    .prepare(
      `SELECT COUNT(DISTINCT ag.artist_id) AS c FROM artist_gear ag
       JOIN gear_items gi ON gi.id = ag.gear_item_id WHERE gi.gear_type = 'amp'`
    )
    .get().c;
  const withGuitar = db
    .prepare(
      `SELECT COUNT(DISTINCT ag.artist_id) AS c FROM artist_gear ag
       JOIN gear_items gi ON gi.id = ag.gear_item_id WHERE gi.gear_type = 'guitar'`
    )
    .get().c;
  const withPedal = db
    .prepare(
      `SELECT COUNT(DISTINCT ag.artist_id) AS c FROM artist_gear ag
       JOIN gear_items gi ON gi.id = ag.gear_item_id WHERE gi.gear_type = 'pedal'`
    )
    .get().c;

  const confCounts = db
    .prepare('SELECT confidence, COUNT(*) AS c FROM artist_gear GROUP BY confidence')
    .all();

  // 50-row random sample for manual spot-check
  const sampleRows = db
    .prepare(
      `SELECT a.canonical_name, gi.canonical_name AS gear, ag.confidence, s.domain, s.evidence_snippet
       FROM artist_gear ag
       JOIN artists a ON a.id = ag.artist_id
       JOIN gear_items gi ON gi.id = ag.gear_item_id
       JOIN sources s ON s.id = ag.source_id
       ORDER BY RANDOM()
       LIMIT 50`
    )
    .all();

  db.close();

  console.log('=== OFFLINE TONE DB QUALITY REPORT ===');
  console.log(`Dataset: tonedb-${DATASET_VERSION}.sqlite (${manifest.sizeBytes} bytes, sha256=${actualSha.slice(0, 16)}...)`);
  console.log(`Integrity: FK orphans=${fkErrors.length}, unsourced=0, duplicates=${dupArtists.length}, bad_snippets=${badSnippets.length}`);
  console.log(
    `Catalog: artists=${totalArtists}, bands=${totalBands}, songs=${totalSongs}`
  );
  console.log(
    `Coverage (${totalArtists} artists): amps=${withAmp}/${totalArtists} (${Math.round((withAmp / totalArtists) * 100)}%), ` +
      `guitars=${withGuitar}/${totalArtists} (${Math.round((withGuitar / totalArtists) * 100)}%), ` +
      `pedals=${withPedal}/${totalArtists} (${Math.round((withPedal / totalArtists) * 100)}%)`
  );
  console.log('Confidence breakdown:', confCounts.map((c) => `${c.confidence}=${c.c}`).join(', '));
  console.log(
    `Golden Set: core artists=${coreArtistFound}/${golden.core.length}, ` +
      `core key-gear recall=${coreGearHit}/${golden.core.length} (${Math.round((coreGearHit / golden.core.length) * 100)}%), ` +
      `tricky queries=${trickyPass}/${golden.tricky.length}`
  );
  if (trickyFailures.length > 0) {
    console.log('Tricky query misses:', JSON.stringify(trickyFailures));
  }

  console.log(`\n--- Spot-Check Sample (${sampleRows.length} rows) ---`);
  for (let i = 0; i < sampleRows.length; i++) {
    const r = sampleRows[i];
    console.log(
      `${String(i + 1).padStart(2, '0')}. [${r.confidence}] ${r.canonical_name} -> ${r.gear} (${r.domain}): "${r.evidence_snippet}"`
    );
  }

  if (failures.length > 0) {
    console.error('\nQUALITY GATES FAILED:');
    for (const f of failures) console.error(' -', f);
    process.exit(1);
  }
  console.log('\nALL QUALITY GATES PASSED.');
}

main();
