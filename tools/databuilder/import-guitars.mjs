#!/usr/bin/env node
/**
 * Phase 4 — Idempotent Guitar & Pickup Seed Importer (`npm run db:import-guitars`)
 *
 * Reads:
 *  - Base seed `dist/tonedb-0.4.0.sqlite` (preserves bands/artists/songs/gear_map/sources)
 *  - `/data/seed/guitars/guitars.seed.json`
 *  - `/data/seed/guitars/pickups.seed.json`
 *  - `/data/seed/guitars/enriched/*.json`
 *  - `/data/guitar/compensation-rules.json`
 *
 * Outputs:
 *  - `dist/tonedb-0.5.0.sqlite` + `dist/tonedb-0.5.0.manifest.json`
 *  - `public/tonedb-0.5.0.sqlite` + `public/tonedb-0.5.0.manifest.json`
 *  - `/data/seed/review/unknown-pickups.csv`
 *
 * NEVER touches `user.db`.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { doubleMetaphone, generateAutoAliases } from './phonetics.mjs';
import { SEED_SCHEMA_MIGRATION_005 } from '../../data/migrations/005_guitar_models_and_compensation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const BASE_VERSION = '0.4.0';
const TARGET_VERSION = '0.5.0';

const PATHS = {
  baseDb: path.join(ROOT, 'dist', `tonedb-${BASE_VERSION}.sqlite`),
  outDb: path.join(ROOT, 'dist', `tonedb-${TARGET_VERSION}.sqlite`),
  outManifest: path.join(ROOT, 'dist', `tonedb-${TARGET_VERSION}.manifest.json`),
  publicDb: path.join(ROOT, 'public', `tonedb-${TARGET_VERSION}.sqlite`),
  publicManifest: path.join(ROOT, 'public', `tonedb-${TARGET_VERSION}.manifest.json`),
  guitarsSeed: path.join(ROOT, 'data', 'seed', 'guitars', 'guitars.seed.json'),
  pickupsSeed: path.join(ROOT, 'data', 'seed', 'guitars', 'pickups.seed.json'),
  enrichedDir: path.join(ROOT, 'data', 'seed', 'guitars', 'enriched'),
  compRules: path.join(ROOT, 'data', 'guitar', 'compensation-rules.json'),
  reviewDir: path.join(ROOT, 'data', 'seed', 'review'),
  unknownPickupsCsv: path.join(ROOT, 'data', 'seed', 'review', 'unknown-pickups.csv'),
};

function normText(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function squashedText(s) {
  return normText(s).replace(/\s+/g, '');
}

function generateGuitarAliases(seedItem, enriched) {
  const full = `${seedItem.brand} ${seedItem.model}`.trim();
  const baseAliases = new Set([
    ...generateAutoAliases(full),
    ...generateAutoAliases(seedItem.model),
    ...(seedItem.aliases || []),
  ]);

  const lowerModel = seedItem.model.toLowerCase();
  const lowerBrand = seedItem.brand.toLowerCase();

  // Real-world shorthand aliases derived from model/brand
  if (lowerModel.includes('stratocaster')) {
    baseAliases.add('strat');
    if (lowerBrand === 'fender') baseAliases.add('fender strat');
    if (lowerBrand === 'squier') baseAliases.add('squier strat');
  }
  if (lowerModel.includes('telecaster')) {
    baseAliases.add('tele');
    if (lowerBrand === 'fender') baseAliases.add('fender tele');
    if (lowerBrand === 'squier') baseAliases.add('squier tele');
  }
  if (lowerModel.includes('les paul standard')) {
    baseAliases.add('les paul std');
    baseAliases.add('lp std');
    baseAliases.add('lp standard');
  }
  if (lowerModel.includes('les paul studio')) {
    baseAliases.add('lp studio');
  }
  if (lowerModel === 'sg standard' || lowerModel.includes('sg ')) {
    baseAliases.add('sg');
    baseAliases.add('gibson sg');
  }
  if (lowerModel.includes('rg series') || lowerModel.includes('rg prestige')) {
    baseAliases.add('rg550');
    baseAliases.add('ibanez rg');
  }
  if (lowerModel.includes('es-335')) {
    baseAliases.add('es335');
    baseAliases.add('335');
  }
  if (lowerModel.includes('nf3')) {
    baseAliases.add('nf3');
    baseAliases.add('prs nf3');
  }
  if (lowerModel.includes('tremonti')) {
    baseAliases.add('tremonti');
  }

  // Add squashed & hyphenless forms for every alias
  const finalAliases = new Set();
  for (const a of baseAliases) {
    const clean = String(a || '').trim();
    if (!clean) continue;
    finalAliases.add(clean);
    const noDash = clean.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (noDash) finalAliases.add(noDash);
    const sq = clean.replace(/[^a-zA-Z0-9]+/g, '');
    if (sq.length >= 3) finalAliases.add(sq);
  }
  return Array.from(finalAliases);
}

function applyMigration005Idempotent(db) {
  const hasGuitarModels = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='guitar_models'`)
    .get();
  if (!hasGuitarModels) {
    // Check if artist_gear already has guitar_model_id
    const cols = db.prepare(`PRAGMA table_info(artist_gear)`).all().map((r) => r.name);
    let sql = SEED_SCHEMA_MIGRATION_005.up;
    if (cols.includes('guitar_model_id')) {
      sql = sql.replace(/ALTER TABLE artist_gear ADD COLUMN guitar_model_id[^;]*;/g, '');
    }
    if (cols.includes('pickup_model_id')) {
      sql = sql.replace(/ALTER TABLE artist_gear ADD COLUMN pickup_model_id[^;]*;/g, '');
    }
    db.exec(sql);
  }
  const hasMigrations = db
    .prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'`)
    .get();
  if (hasMigrations) {
    db.exec(`INSERT OR IGNORE INTO schema_migrations (version, name, applied_at) VALUES (5, 'guitar_models_and_compensation_schema', '${new Date().toISOString()}')`);
  }
  db.exec(`PRAGMA user_version = 5;`);
}

function main() {
  if (!fs.existsSync(PATHS.baseDb)) {
    throw new Error(`Base seed DB not found at ${PATHS.baseDb}`);
  }
  fs.mkdirSync(path.dirname(PATHS.outDb), { recursive: true });
  fs.mkdirSync(path.dirname(PATHS.publicDb), { recursive: true });
  fs.mkdirSync(PATHS.reviewDir, { recursive: true });

  // Copy base DB to target so we preserve all bands/artists/songs/sources untouched
  fs.copyFileSync(PATHS.baseDb, PATHS.outDb);
  const db = new DatabaseSync(PATHS.outDb);

  applyMigration005Idempotent(db);

  const guitarsSeed = JSON.parse(fs.readFileSync(PATHS.guitarsSeed, 'utf8'));
  const pickupsSeed = JSON.parse(fs.readFileSync(PATHS.pickupsSeed, 'utf8'));
  const compRulesJson = JSON.parse(fs.readFileSync(PATHS.compRules, 'utf8'));

  const seedModels = guitarsSeed.guitars || guitarsSeed.models || [];
  const pickupList = pickupsSeed.pickups || [];

  db.exec('BEGIN TRANSACTION');
  try {
    // Idempotent clear of guitar/pickup tables in seed DB (never touches user.db)
    db.exec(`
      DELETE FROM guitar_search_index;
      DELETE FROM guitar_search_index_trigram;
      DELETE FROM compensation_rules;
      DELETE FROM guitar_pickup_configs;
      DELETE FROM guitar_model_aliases;
      DELETE FROM guitar_variants;
      DELETE FROM guitar_models;
      DELETE FROM pickup_aliases;
      DELETE FROM pickup_models;
    `);

    const insertPickup = db.prepare(`
      INSERT INTO pickup_models (id, brand, model, type, output_class, voicing, dc_resistance_ohm, alnico_or_ceramic, notes, confidence, phonetic_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertPickupAlias = db.prepare(`
      INSERT OR IGNORE INTO pickup_aliases (pickup_id, alias, source, phonetic_key)
      VALUES (?, ?, ?, ?)
    `);

    const pickupLookup = new Map(); // normalized/squashed name -> pickup_id

    const inferPickupType = (p) => {
      if (p.type) return p.type;
      const text = `${p.family || ''} ${p.model || ''}`.toLowerCase();
      if (text.includes('active') && text.includes('single')) return 'active-single';
      if (text.includes('active') || p.brand === 'EMG' || text.includes('fluence')) return 'active-humbucker';
      if (text.includes('mini')) return 'mini-humbucker';
      if (text.includes('p90') || text.includes('p-90')) return 'P90';
      if (text.includes('piezo')) return 'piezo';
      if (text.includes('single-coil') || text.includes('single coil') || text.includes('strat') || text.includes('tele') || text.includes('jazzmaster') || text.includes('jaguar')) return 'single-coil';
      if (text.includes('humbucker') || text.includes('narrowfield') || text.includes('tremonti') || text.includes('85/15')) return 'humbucker';
      return 'other';
    };

    for (const p of pickupList) {
      const fullName = `${p.brand} ${p.model}`.trim();
      const pk = doubleMetaphone(fullName);
      insertPickup.run(
        p.id,
        p.brand,
        p.model,
        inferPickupType(p),
        p.outputClass || 'unknown',
        p.voicing || 'unknown',
        p.dcResistanceOhm ?? null,
        p.alnicoOrCeramic ?? null,
        p.notes || '',
        p.confidence || 'INFERRED',
        pk
      );
      pickupLookup.set(normText(fullName), p.id);
      pickupLookup.set(squashedText(fullName), p.id);
      pickupLookup.set(normText(p.model), p.id);
      pickupLookup.set(squashedText(p.model), p.id);

      const pAliases = new Set([
        ...generateAutoAliases(fullName),
        ...generateAutoAliases(p.model),
        ...(p.aliases || []),
      ]);
      for (const alias of pAliases) {
        const clean = String(alias || '').trim();
        if (!clean) continue;
        const src = (p.aliases || []).includes(clean) ? 'seed' : 'auto';
        insertPickupAlias.run(p.id, clean, src, doubleMetaphone(clean));
        pickupLookup.set(normText(clean), p.id);
        pickupLookup.set(squashedText(clean), p.id);
      }

      db.prepare(`INSERT INTO guitar_search_index (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`).run(
        'pickup',
        fullName,
        Array.from(pAliases).join(' | '),
        p.id
      );
      db.prepare(`INSERT INTO guitar_search_index_trigram (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`).run(
        'pickup',
        fullName,
        Array.from(pAliases).join(' | '),
        p.id
      );
    }

    const insertGuitar = db.prepare(`
      INSERT INTO guitar_models (
        id, brand, model, series, body_type, scale_length_mm, strings, tuning_default,
        active_electronics, tremolo_type, owner, priority, notes, confidence, phonetic_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertVariant = db.prepare(`
      INSERT INTO guitar_variants (id, guitar_id, year_from, year_to, differences, confidence)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const insertConfig = db.prepare(`
      INSERT INTO guitar_pickup_configs (id, guitar_id, variant_id, name, selector_type, positions_json, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    const insertGuitarAlias = db.prepare(`
      INSERT OR IGNORE INTO guitar_model_aliases (guitar_id, alias, source, phonetic_key)
      VALUES (?, ?, ?, ?)
    `);

    const unknownPickups = [];
    const confCounts = { CONFIRMED: 0, INFERRED: 0, UNVERIFIED: 0 };
    let variantCount = 0;
    let aliasCount = 0;

    for (const item of seedModels) {
      const enrichedPath = path.join(PATHS.enrichedDir, `${item.id}.json`);
      const enriched = fs.existsSync(enrichedPath)
        ? JSON.parse(fs.readFileSync(enrichedPath, 'utf8'))
        : null;

      const conf = enriched?.confidence || 'UNVERIFIED';
      confCounts[conf] = (confCounts[conf] || 0) + 1;

      const fullName = `${item.brand} ${item.model}`.trim();
      const activeInt =
        enriched?.activeElectronics === true ? 1 : enriched?.activeElectronics === false ? 0 : null;

      insertGuitar.run(
        item.id,
        item.brand,
        item.model,
        enriched?.series || item.series || '',
        enriched?.bodyType || 'solid',
        enriched?.scaleLengthMm ?? null,
        6,
        'E Standard',
        activeInt,
        null,
        item.owner ? 1 : 0,
        item.priority ?? 100,
        '',
        conf,
        doubleMetaphone(fullName)
      );

      // Variants
      const variants = enriched?.variants || [];
      variants.forEach((v, idx) => {
        const varId = v.id || `${item.id}-v${idx + 1}`;
        insertVariant.run(varId, item.id, v.yearFrom ?? null, v.yearTo ?? null, v.differences || '', conf);
        variantCount++;
      });

      // Default pickup config
      if (enriched?.defaultPickupConfig) {
        insertConfig.run(
          `${item.id}-default`,
          item.id,
          null,
          'Stock Default',
          enriched.selector || '',
          JSON.stringify(enriched.defaultPickupConfig),
          1
        );
        for (const pos of enriched.defaultPickupConfig) {
          if (pos.pickupModel) {
            const norm = normText(pos.pickupModel);
            const sq = squashedText(pos.pickupModel);
            if (!pickupLookup.has(norm) && !pickupLookup.has(sq)) {
              unknownPickups.push({ pickupModel: pos.pickupModel, guitarId: item.id, source: 'defaultPickupConfig' });
            }
          }
        }
      }

      // Alternate pickup configs (coil-split, active/passive modes, etc.)
      if (Array.isArray(enriched?.alternatePickupConfigs)) {
        enriched.alternatePickupConfigs.forEach((alt, idx) => {
          insertConfig.run(
            `${item.id}-alt-${idx + 1}`,
            item.id,
            null,
            alt.name || `Mode ${idx + 1}`,
            enriched.selector || '',
            JSON.stringify(alt.positions || []),
            0
          );
        });
      }

      // Aliases
      const aliases = generateGuitarAliases(item, enriched);
      for (const alias of aliases) {
        const src = (item.aliases || []).includes(alias) ? 'seed' : 'auto';
        const res = insertGuitarAlias.run(item.id, alias, src, doubleMetaphone(alias));
        if (res.changes > 0) aliasCount++;
      }

      db.prepare(`INSERT INTO guitar_search_index (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`).run(
        'guitar',
        fullName,
        aliases.join(' | '),
        item.id
      );
      db.prepare(`INSERT INTO guitar_search_index_trigram (kind, name, alias_text, ref_id) VALUES (?, ?, ?, ?)`).run(
        'guitar',
        fullName,
        aliases.join(' | '),
        item.id
      );
    }

    // Compensation rules
    const insertRule = db.prepare(`
      INSERT INTO compensation_rules (id, from_trait, to_trait, block, parameter_hint, direction, magnitude_class, rationale, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of compRulesJson.rules || []) {
      insertRule.run(
        r.id,
        r.from_trait,
        r.to_trait,
        r.block,
        r.parameter_hint,
        r.direction,
        r.magnitude_class,
        r.rationale,
        r.status || 'heuristic',
        r.notes || ''
      );
    }

    db.exec('COMMIT');

    // Write unknown-pickups.csv
    const csvLines = ['pickupModel,guitarId,source'];
    const seenCsv = new Set();
    for (const u of unknownPickups) {
      const key = `${u.pickupModel}|${u.guitarId}`;
      if (seenCsv.has(key)) continue;
      seenCsv.add(key);
      csvLines.push(`"${u.pickupModel.replace(/"/g, '""')}","${u.guitarId}","${u.source}"`);
    }
    fs.writeFileSync(PATHS.unknownPickupsCsv, csvLines.join('\n') + '\n', 'utf8');

    // Compute counts for report & manifest
    const pickupAliasCount = db.prepare(`SELECT COUNT(*) AS c FROM pickup_aliases`).get().c;
    const ruleCount = db.prepare(`SELECT COUNT(*) AS c FROM compensation_rules`).get().c;

    db.close();

    // Checksum & manifest
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(PATHS.outDb)).digest('hex');
    const manifest = {
      version: TARGET_VERSION,
      builtAt: new Date().toISOString(),
      sha256,
      counts: {
        guitars: seedModels.length,
        variants: variantCount,
        pickups: pickupList.length,
        guitarAliases: aliasCount,
        pickupAliases: pickupAliasCount,
        compensationRules: ruleCount,
        unknownPickups: seenCsv.size,
        confidence: confCounts,
      },
    };
    fs.writeFileSync(PATHS.outManifest, JSON.stringify(manifest, null, 2), 'utf8');
    fs.copyFileSync(PATHS.outDb, PATHS.publicDb);
    fs.writeFileSync(PATHS.publicManifest, JSON.stringify(manifest, null, 2), 'utf8');

    console.log('=== Phase 4 Guitar Import Report ===');
    console.log(JSON.stringify(manifest.counts, null, 2));
  } catch (err) {
    db.exec('ROLLBACK');
    db.close();
    throw err;
  }
}

main();
