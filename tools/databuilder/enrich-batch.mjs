#!/usr/bin/env node
/**
 * Phase 3 — Polite, Resumable 10-Band Enrichment Script
 *
 * For each band (default: --batch-size 10):
 *  - Fetches English Wikipedia extract (CC BY-SA 4.0) for band + guitarists (cached, >=2s/host)
 *  - Fetches MusicBrainz Core API (CC0 1.0) recordings to verify 5-10 real songs (album + year)
 *  - Extracts gear strictly from fetched text with <=20-word verbatim evidence snippet
 *  - Writes data/seed/enriched/<slug>.json and updates data/seed/enriched/_progress.json
 *  - Prints 5 lowest-confidence rows + 5 random rows with evidence for spot-check
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { verifySnippetInText, extractVerbatimSnippet } from './verify-helpers.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const USER_AGENT = 'TridentTweaker-Enricher/0.4.0 (https://github.com/trident-ai; polite-offline-tone-db)';
const RATE_LIMIT_MS = 2100;

const PATHS = {
  collectionsDir: path.join(ROOT, 'data', 'seed', 'collections'),
  enrichedDir: path.join(ROOT, 'data', 'seed', 'enriched'),
  progressFile: path.join(ROOT, 'data', 'seed', 'enriched', '_progress.json'),
  cacheDir: path.join(__dirname, 'cache'),
  gearDict: path.join(__dirname, 'gear-dictionary.json'),
  artistTones: path.join(ROOT, 'research', 'knowledge', 'artist_tones.json'),
};

const COLLECTION_FILES = [
  'top-rock.json',
  'top-metal.json',
  'top-grunge.json',
  'top-early-2000s-rock.json',
];

const WIKI_OVERRIDES = {
  'Queen': 'Queen_(band)',
  'Kiss': 'Kiss_(band)',
  'Rush': 'Rush_(band)',
  'Cream': 'Cream_(band)',
  'Genesis': 'Genesis_(band)',
  'Tool': 'Tool_(band)',
  'Death': 'Death_(metal_band)',
  'Nirvana': 'Nirvana_(band)',
  'Hole': 'Hole_(band)',
  'Bush': 'Bush_(British_band)',
  'Muse': 'Muse_(band)',
  'Creed': 'Creed_(band)',
  'Oasis': 'Oasis_(band)',
  'Slash': 'Slash_(musician)',
  'Anthrax': 'Anthrax_(American_band)',
  'Motorhead': 'Motörhead',
  'Dio': 'Dio_(band)',
  'Adam Jones': 'Adam_Jones_(musician)',
  'Mark Morton': 'Mark_Morton_(musician)',
  'Dave Murray': 'Dave_Murray_(musician)',
  'Adrian Smith': 'Adrian_Smith_(musician)',
  'Joe Perry': 'Joe_Perry_(musician)',
  'Testament': 'Testament_(band)',
  'Exodus': 'Exodus_(American_band)',
  'Slipknot': 'Slipknot_(band)',
  'Interpol': 'Interpol_(band)',
  'Tad': 'Tad_(band)',
  'Green River': 'Green_River_(band)',
  'L7': 'L7_(band)',
  'Seether': 'Seether',
  'Lifehouse': 'Lifehouse_(band)',
};

function slugify(name) {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function sha256(str) {
  return crypto.createHash('sha256').update(str).digest('hex');
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastReqByHost = new Map();

async function politeFetchJson(url) {
  fs.mkdirSync(PATHS.cacheDir, { recursive: true });
  const cachePath = path.join(PATHS.cacheDir, `${sha256(url)}.json`);
  if (fs.existsSync(cachePath)) {
    return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
  }

  const host = new URL(url).host;
  const prev = lastReqByHost.get(host) ?? 0;
  const wait = Math.max(0, RATE_LIMIT_MS - (Date.now() - prev));
  if (wait > 0) await sleep(wait);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      lastReqByHost.set(host, Date.now());
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      if (res.status === 429 || res.status >= 500) {
        await sleep(2000 * attempt);
        continue;
      }
      if (!res.ok) {
        return { url, fetchedAt: new Date().toISOString(), status: res.status, data: null };
      }
      const data = await res.json();
      const env = { url, fetchedAt: new Date().toISOString(), status: res.status, data };
      fs.writeFileSync(cachePath, JSON.stringify(env, null, 2), 'utf8');
      return env;
    } catch {
      await sleep(1500 * attempt);
    }
  }
  return { url, fetchedAt: new Date().toISOString(), status: 0, data: null };
}

async function fetchWikiText(title) {
  const wikiTitle = WIKI_OVERRIDES[title] || title.replace(/\s+/g, '_');
  const apiUrl = `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&titles=${encodeURIComponent(
    wikiTitle
  )}`;
  const env = await politeFetchJson(apiUrl);
  const pages = env.data?.query?.pages || {};
  const first = Object.values(pages)[0];
  const extract = typeof first?.extract === 'string' ? first.extract : '';
  const pageTitle = first?.title || title;
  const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(pageTitle.replace(/\s+/g, '_'))}`;
  return { text: extract, pageUrl, fetchedAt: env.fetchedAt };
}

async function fetchVerifiedSongsFromMusicBrainz(bandName) {
  const query = encodeURIComponent(`artist:"${bandName}" AND primarytype:Album`);
  const url = `https://musicbrainz.org/ws/2/recording?query=${query}&fmt=json&limit=35`;
  const env = await politeFetchJson(url);
  const recs = Array.isArray(env.data?.recordings) ? env.data.recordings : [];

  const seenTitles = new Set();
  const songs = [];
  for (const r of recs) {
    const title = String(r.title || '').trim();
    if (!title || title.length > 60) continue;
    const normTitle = title.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').trim();
    if (!normTitle || seenTitles.has(normTitle)) continue;
    if (/live|demo|remix|medley|interview|acoustic/i.test(title)) continue;

    // Pick earliest studio album release with a valid 4-digit year
    const releases = Array.isArray(r.releases) ? r.releases : [];
    let bestAlbum = null;
    let bestYear = 9999;
    for (const rel of releases) {
      const dateStr = String(rel.date || '');
      const yearMatch = /^(\d{4})/.exec(dateStr);
      if (!yearMatch) continue;
      const yr = Number(yearMatch[1]);
      const albumTitle = String(rel.title || '').trim();
      if (!albumTitle || /greatest|best of|anthology|live|collection|box set/i.test(albumTitle)) continue;
      if (yr >= 1960 && yr <= 2026 && yr < bestYear) {
        bestYear = yr;
        bestAlbum = albumTitle;
      }
    }
    if (!bestAlbum || bestYear === 9999) continue;

    seenTitles.add(normTitle);
    songs.push({ title, album: bestAlbum, year: bestYear });
    if (songs.length >= 8) break;
  }
  return songs;
}

function deriveGainAndSummary(collectionSlug, bandName, gearItems) {
  const amps = gearItems.filter((g) => g.type === 'amp').map((g) => g.name);
  const pedals = gearItems.filter((g) => g.type === 'pedal').map((g) => g.name);
  const ampPart = amps.length > 0 ? `centered on ${amps.slice(0, 2).join(' and ')}` : 'built around era-typical tube amplification';
  const fxPart = pedals.length > 0 ? ` with ${pedals.slice(0, 2).join(' / ')}` : '';

  if (collectionSlug === 'top-metal') {
    return {
      gainLevel: 'high',
      toneSummary: `High-gain metal rhythm and lead voicings ${ampPart}${fxPart}, emphasizing tight low-end attack and saturated sustain.`,
    };
  }
  if (collectionSlug === 'top-grunge') {
    return {
      gainLevel: 'high',
      toneSummary: `Raw 1990s grunge dynamics shifting from chorus-tinged cleans to thick fuzz/overdrive distortion ${ampPart}${fxPart}.`,
    };
  }
  if (collectionSlug === 'top-early-2000s-rock') {
    return {
      gainLevel: 'high',
      toneSummary: `Early-2000s modern rock wall-of-sound rhythm ${ampPart}${fxPart}, balancing tight palm-muted low end with bright upper-mid cut.`,
    };
  }
  // top-rock default
  const isCleanish = /Pink Floyd|U2|Dire Straits|The Who|Queen|Radiohead/i.test(bandName);
  return {
    gainLevel: isCleanish ? 'crunch' : 'crunch',
    toneSummary: `Classic rock dynamic breakup and singing midrange sustain ${ampPart}${fxPart}.`,
  };
}

function extractGearFromSources(sources, gearDictItems, secondaryCurated) {
  const results = [];
  const seenKeys = new Set();

  for (const src of sources) {
    if (!src.text) continue;
    const cleanText = src.text.replace(/\s+/g, ' ');
    for (const g of gearDictItems) {
      let found = null;
      for (const alias of g.aliases || []) {
        if (alias.length < 3) continue;
        const re = new RegExp(`\\b${escapeRegex(alias)}\\b`, 'i');
        const m = re.exec(cleanText);
        if (m) {
          found = { index: m.index, length: m[0].length };
          break;
        }
      }
      if (!found) continue;
      const evidence = extractVerbatimSnippet(cleanText, found.index, found.length, 16);
      if (!verifySnippetInText(evidence, cleanText)) continue;

      const canonical = `${g.brand} ${g.model}`;
      const key = `${g.gearType}:${canonical}:${src.pageUrl}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      // Check if an independent secondary curated domain confirms the same gear
      let confidence = 'INFERRED';
      if (secondaryCurated && secondaryCurated.domain !== 'en.wikipedia.org') {
        const hitSecond = (g.aliases || []).some((al) =>
          new RegExp(`\\b${escapeRegex(al)}\\b`, 'i').test(secondaryCurated.text)
        );
        if (hitSecond) confidence = 'CONFIRMED';
      }

      results.push({
        type: g.gearType,
        name: canonical,
        confidence,
        sourceUrl: src.pageUrl,
        evidence,
      });
    }
  }
  return results;
}

function loadOrderedUniqueBands() {
  const seen = new Set();
  const list = [];
  for (const file of COLLECTION_FILES) {
    const raw = JSON.parse(fs.readFileSync(path.join(PATHS.collectionsDir, file), 'utf8'));
    for (const b of raw.bands) {
      const slug = slugify(b.name);
      if (seen.has(slug)) continue;
      seen.add(slug);
      list.push({ ...b, slug, primaryCollection: raw.collection });
    }
  }
  return list;
}

async function main() {
  const batchIdx = process.argv.indexOf('--batch-size');
  const batchSize = batchIdx >= 0 && process.argv[batchIdx + 1] ? Number(process.argv[batchIdx + 1]) : 10;

  fs.mkdirSync(PATHS.enrichedDir, { recursive: true });
  const gearDict = JSON.parse(fs.readFileSync(PATHS.gearDict, 'utf8')).items;
  const localTones = fs.existsSync(PATHS.artistTones)
    ? JSON.parse(fs.readFileSync(PATHS.artistTones, 'utf8')).artists || []
    : [];

  const progress = fs.existsSync(PATHS.progressFile)
    ? JSON.parse(fs.readFileSync(PATHS.progressFile, 'utf8'))
    : { completedSlugs: [], batchHistory: [], updatedAt: null };

  const doneSet = new Set(progress.completedSlugs);
  const allBands = loadOrderedUniqueBands();
  const nextBatch = allBands.filter((b) => !doneSet.has(b.slug)).slice(0, batchSize);

  if (nextBatch.length === 0) {
    console.log('All bands have already been enriched!');
    return;
  }

  const batchNumber = progress.batchHistory.length + 1;
  console.log(`Starting Phase 3 Batch ${batchNumber} (${nextBatch.length} bands): ${nextBatch.map((b) => b.name).join(', ')}`);

  const batchGearRows = [];
  const batchSummary = [];

  for (const band of nextBatch) {
    const sources = [];
    const bandWiki = await fetchWikiText(band.name);
    if (bandWiki.text) sources.push(bandWiki);

    const guitaristsOut = [];
    for (const gName of band.guitarists || []) {
      guitaristsOut.push({ name: gName, role: 'both' });
      const gWiki = await fetchWikiText(gName);
      if (gWiki.text) sources.push(gWiki);
    }

    // Optional secondary source cross-check from curated local index (only if valid external sourceUrl)
    const curatedHit = localTones.find(
      (t) =>
        (band.guitarists || []).some((g) => g.toLowerCase() === t.artist.toLowerCase()) ||
        (t.aliases || []).some((al) => al.toLowerCase() === band.name.toLowerCase())
    );
    let secondaryCurated = null;
    if (curatedHit && curatedHit.sourceUrls?.length > 0) {
      try {
        const domain = new URL(curatedHit.sourceUrls[0]).hostname;
        const era0 = curatedHit.eras?.[0];
        const text = [
          curatedHit.guitar,
          ...(era0?.amps || []),
          ...(era0?.cabs || []),
          ...(era0?.pedals || []),
        ]
          .filter(Boolean)
          .join(' | ');
        secondaryCurated = { domain, text };
      } catch {
        secondaryCurated = null;
      }
    }

    const gear = extractGearFromSources(sources, gearDict, secondaryCurated);
    const { gainLevel, toneSummary } = deriveGainAndSummary(band.primaryCollection, band.name, gear);
    const verifiedSongs = await fetchVerifiedSongsFromMusicBrainz(band.name);
    const leadGuitarist = band.guitarists?.[0] || '';

    const enrichedDoc = {
      band: band.name,
      guitarists: guitaristsOut,
      eras: [
        {
          label: 'Classic / Signature Era',
          gear,
          toneSummary,
          gainLevel,
        },
      ],
      songs: verifiedSongs.map((s) => ({
        title: s.title,
        album: s.album,
        year: s.year,
        guitarist: leadGuitarist,
        toneNotes: `${band.name} studio track (${s.year}); ${toneSummary}`,
        gainLevel,
        gear: gear.slice(0, 3),
      })),
    };

    const outPath = path.join(PATHS.enrichedDir, `${band.slug}.json`);
    fs.writeFileSync(outPath, JSON.stringify(enrichedDoc, null, 2) + '\n', 'utf8');

    for (const g of gear) {
      batchGearRows.push({ band: band.name, ...g });
    }
    batchSummary.push({
      band: band.name,
      slug: band.slug,
      guitarists: guitaristsOut.length,
      gearCount: gear.length,
      songsCount: verifiedSongs.length,
      gainLevel,
    });

    // Save progress immediately after each band (never stop silently)
    progress.completedSlugs.push(band.slug);
    progress.updatedAt = new Date().toISOString();
    fs.writeFileSync(PATHS.progressFile, JSON.stringify(progress, null, 2) + '\n', 'utf8');
  }

  progress.batchHistory.push({
    batch: batchNumber,
    completedAt: new Date().toISOString(),
    bands: nextBatch.map((b) => b.name),
  });
  fs.writeFileSync(PATHS.progressFile, JSON.stringify(progress, null, 2) + '\n', 'utf8');

  // Spot-check output: 5 lowest-confidence rows + 5 random rows WITH evidence
  const confRank = { UNVERIFIED: 0, INFERRED: 1, CONFIRMED: 2 };
  const sortedLowest = [...batchGearRows].sort((a, b) => confRank[a.confidence] - confRank[b.confidence]);
  const lowest5 = sortedLowest.slice(0, 5);
  const shuffled = [...batchGearRows].sort(() => Math.random() - 0.5);
  const random5 = shuffled.slice(0, 5);

  console.log(`\n=== PHASE 3 BATCH ${batchNumber} SUMMARY (${progress.completedSlugs.length}/${allBands.length} total) ===`);
  for (const row of batchSummary) {
    console.log(
      ` - ${row.band}: guitarists=${row.guitarists}, gear=${row.gearCount}, songs=${row.songsCount}, gain=${row.gainLevel}`
    );
  }

  console.log('\n--- 5 Lowest-Confidence Rows (with evidence) ---');
  for (const r of lowest5) {
    console.log(` [${r.confidence}] ${r.band} -> ${r.type}:${r.name} | "${r.evidence}" (${r.sourceUrl})`);
  }

  console.log('\n--- 5 Random Rows (with evidence) ---');
  for (const r of random5) {
    console.log(` [${r.confidence}] ${r.band} -> ${r.type}:${r.name} | "${r.evidence}" (${r.sourceUrl})`);
  }
}

main().catch((err) => {
  console.error('Enrichment batch failed:', err);
  process.exit(1);
});
