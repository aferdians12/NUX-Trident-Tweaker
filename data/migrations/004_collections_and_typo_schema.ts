import type { Migration } from "../migrations";

/**
 * PHASE 1 — Seed Database Migration 004 (Collections, Guitarists, Songs & Typo Schema)
 *
 * Extends existing tables (`bands`, `band_aliases`, `artists`, `artist_aliases`,
 * `songs`, `song_aliases`, `artist_gear`) without modifying any prior migrations.
 * Contains NO data rows (schema only).
 */
export const SEED_SCHEMA_MIGRATION_004_TABLES_UP = `
  CREATE TABLE IF NOT EXISTS collections (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE CHECK (
      slug IN ('top-rock', 'top-metal', 'top-grunge', 'top-early-2000s-rock')
    ),
    name TEXT NOT NULL
  );

  -- Extend existing bands table
  ALTER TABLE bands ADD COLUMN formed_year INTEGER;
  ALTER TABLE bands ADD COLUMN country TEXT NOT NULL DEFAULT '';
  ALTER TABLE bands ADD COLUMN genres TEXT NOT NULL DEFAULT '';
  ALTER TABLE bands ADD COLUMN era_tag TEXT NOT NULL DEFAULT '';
  ALTER TABLE bands ADD COLUMN notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE bands ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';

  CREATE TABLE IF NOT EXISTS band_collections (
    band_id TEXT NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
    collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    rank INTEGER,
    PRIMARY KEY (band_id, collection_id)
  );

  -- Extend existing band_aliases table
  ALTER TABLE band_aliases ADD COLUMN source TEXT NOT NULL DEFAULT 'seed'
    CHECK (source IN ('seed', 'auto', 'learned'));
  ALTER TABLE band_aliases ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';

  -- Guitarists table (links optionally to existing artists table)
  CREATE TABLE IF NOT EXISTS guitarists (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    artist_id TEXT REFERENCES artists(id) ON DELETE SET NULL,
    band_ids TEXT NOT NULL DEFAULT '[]',
    role TEXT NOT NULL DEFAULT 'both' CHECK (role IN ('lead', 'rhythm', 'both')),
    notes TEXT NOT NULL DEFAULT '',
    phonetic_key TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS guitarist_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guitarist_id TEXT NOT NULL REFERENCES guitarists(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'auto', 'learned')),
    phonetic_key TEXT NOT NULL DEFAULT '',
    UNIQUE(guitarist_id, alias)
  );

  -- Extend existing artists & artist_aliases with Double Metaphone phonetic_key
  ALTER TABLE artists ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';
  ALTER TABLE artist_aliases ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';

  -- Extend existing songs & song_aliases tables
  ALTER TABLE songs ADD COLUMN guitarist_id TEXT REFERENCES guitarists(id) ON DELETE SET NULL;
  ALTER TABLE songs ADD COLUMN tone_notes TEXT NOT NULL DEFAULT '';
  ALTER TABLE songs ADD COLUMN gain_level TEXT NOT NULL DEFAULT 'crunch'
    CHECK (gain_level IN ('clean', 'crunch', 'high', 'extreme'));
  ALTER TABLE songs ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE songs ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';

  ALTER TABLE song_aliases ADD COLUMN source TEXT NOT NULL DEFAULT 'seed'
    CHECK (source IN ('seed', 'auto', 'learned'));
  ALTER TABLE song_aliases ADD COLUMN phonetic_key TEXT NOT NULL DEFAULT '';

  -- Reuse existing gear_items & artist_gear: extend artist_gear to also link bands, guitarists, and songs
  ALTER TABLE artist_gear ADD COLUMN band_id TEXT REFERENCES bands(id) ON DELETE CASCADE;
  ALTER TABLE artist_gear ADD COLUMN guitarist_id TEXT REFERENCES guitarists(id) ON DELETE CASCADE;
  ALTER TABLE artist_gear ADD COLUMN song_id TEXT REFERENCES songs(id) ON DELETE CASCADE;
  ALTER TABLE artist_gear ADD COLUMN gear_role TEXT
    CHECK (gear_role IS NULL OR gear_role IN ('guitar', 'pickup', 'amp', 'cab', 'pedal'));

  -- Ambiguous common words that must never be auto-corrected without context
  CREATE TABLE IF NOT EXISTS ambiguous_terms (
    term TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('band', 'guitarist', 'song', 'general')),
    note TEXT NOT NULL DEFAULT ''
  );

  -- Lookup indexes for phonetic & collection browsing
  CREATE INDEX IF NOT EXISTS idx_bands_phonetic ON bands(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_band_aliases_phonetic ON band_aliases(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_guitarists_phonetic ON guitarists(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_guitarist_aliases_phonetic ON guitarist_aliases(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_songs_phonetic ON songs(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_song_aliases_phonetic ON song_aliases(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_band_collections_rank ON band_collections(collection_id, rank);
`;

export const SEED_SCHEMA_MIGRATION_004_FTS_UP = `
  -- FTS5 unified search index with prefix tokenizer
  CREATE VIRTUAL TABLE IF NOT EXISTS search_index USING fts5(
    kind,
    name,
    alias_text,
    ref_id UNINDEXED,
    prefix='2 3'
  );

  -- FTS5 trigram companion index for substring & typo-tolerant matching
  CREATE VIRTUAL TABLE IF NOT EXISTS search_index_trigram USING fts5(
    kind,
    name,
    alias_text,
    ref_id UNINDEXED,
    tokenize='trigram'
  );
`;

export const SEED_SCHEMA_MIGRATION_004_FTS_DOWN = `
  DROP TABLE IF EXISTS search_index_trigram;
  DROP TABLE IF EXISTS search_index;
`;

export const SEED_SCHEMA_MIGRATION_004_TABLES_DOWN = `
  DROP INDEX IF EXISTS idx_band_collections_rank;
  DROP INDEX IF EXISTS idx_song_aliases_phonetic;
  DROP INDEX IF EXISTS idx_songs_phonetic;
  DROP INDEX IF EXISTS idx_guitarist_aliases_phonetic;
  DROP INDEX IF EXISTS idx_guitarists_phonetic;
  DROP INDEX IF EXISTS idx_band_aliases_phonetic;
  DROP INDEX IF EXISTS idx_bands_phonetic;

  DROP TABLE IF EXISTS ambiguous_terms;
  DROP TABLE IF EXISTS guitarist_aliases;
  DROP TABLE IF EXISTS band_collections;
  DROP TABLE IF EXISTS collections;

  ALTER TABLE artist_gear DROP COLUMN gear_role;
  ALTER TABLE artist_gear DROP COLUMN song_id;
  ALTER TABLE artist_gear DROP COLUMN guitarist_id;
  ALTER TABLE artist_gear DROP COLUMN band_id;

  ALTER TABLE song_aliases DROP COLUMN phonetic_key;
  ALTER TABLE song_aliases DROP COLUMN source;

  ALTER TABLE songs DROP COLUMN phonetic_key;
  ALTER TABLE songs DROP COLUMN tags;
  ALTER TABLE songs DROP COLUMN gain_level;
  ALTER TABLE songs DROP COLUMN tone_notes;
  ALTER TABLE songs DROP COLUMN guitarist_id;

  DROP TABLE IF EXISTS guitarists;

  ALTER TABLE artist_aliases DROP COLUMN phonetic_key;
  ALTER TABLE artists DROP COLUMN phonetic_key;

  ALTER TABLE band_aliases DROP COLUMN phonetic_key;
  ALTER TABLE band_aliases DROP COLUMN source;

  ALTER TABLE bands DROP COLUMN phonetic_key;
  ALTER TABLE bands DROP COLUMN notes;
  ALTER TABLE bands DROP COLUMN era_tag;
  ALTER TABLE bands DROP COLUMN genres;
  ALTER TABLE bands DROP COLUMN country;
  ALTER TABLE bands DROP COLUMN formed_year;
`;

export const SEED_SCHEMA_MIGRATION_004: Migration = {
  version: 4,
  name: "collections_and_typo_schema",
  up: `${SEED_SCHEMA_MIGRATION_004_TABLES_UP}\n${SEED_SCHEMA_MIGRATION_004_FTS_UP}`,
  down: `${SEED_SCHEMA_MIGRATION_004_FTS_DOWN}\n${SEED_SCHEMA_MIGRATION_004_TABLES_DOWN}`,
};

/**
 * PHASE 1 — User Database Migration 004 (`user.db` ONLY — never in the shipped seed).
 * Stores spellings confirmed by the user through "Did you mean" / accepted auto-corrections.
 */
export const USER_DB_MIGRATION_004: Migration = {
  version: 4,
  name: "add_learned_aliases_table",
  up: `
    CREATE TABLE IF NOT EXISTS learned_aliases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL CHECK (kind IN ('band', 'guitarist', 'song')),
      ref_id TEXT NOT NULL,
      alias TEXT NOT NULL,
      phonetic_key TEXT NOT NULL DEFAULT '',
      confirmed_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(kind, ref_id, alias)
    );
    CREATE INDEX IF NOT EXISTS idx_learned_aliases_alias ON learned_aliases(alias);
    CREATE INDEX IF NOT EXISTS idx_learned_aliases_phonetic ON learned_aliases(phonetic_key);
  `,
  down: `
    DROP INDEX IF EXISTS idx_learned_aliases_phonetic;
    DROP INDEX IF EXISTS idx_learned_aliases_alias;
    DROP TABLE IF EXISTS learned_aliases;
  `,
};
