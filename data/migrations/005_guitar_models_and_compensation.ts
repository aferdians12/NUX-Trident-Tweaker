import { z } from "zod";
import type { Migration } from "../migrations";

/**
 * Shared Zod shapes for Phase 1 guitar & pickup data models (schema only, no data).
 */
export const GuitarBodyTypeSchema = z.enum([
  "solid",
  "semi-hollow",
  "hollow",
  "acoustic-electric",
  "baritone",
  "multiscale",
]);

export const PickupTypeSchema = z.enum([
  "single-coil",
  "humbucker",
  "P90",
  "active-humbucker",
  "active-single",
  "piezo",
  "mini-humbucker",
  "other",
]);

export const PickupOutputClassSchema = z.enum(["low", "medium", "high", "unknown"]);
export const PickupVoicingSchema = z.enum(["dark", "balanced", "bright", "unknown"]);
export const GuitarConfidenceSchema = z.enum(["CONFIRMED", "INFERRED", "UNVERIFIED"]);

export const GuitarPickupPositionSchema = z.object({
  slot: z.enum(["neck", "middle", "bridge"]),
  pickupType: PickupTypeSchema,
  outputClass: PickupOutputClassSchema,
  voicing: PickupVoicingSchema,
  pickupModel: z.string().nullable(),
  mode: z.enum(["full", "coil-split", "other"]),
});

export type GuitarPickupPosition = z.infer<typeof GuitarPickupPositionSchema>;

/**
 * PHASE 1 — Seed Database Migration 005 (Guitar Models, Variants, Pickups & Compensation Rules)
 *
 * Extends existing `artist_gear` table without editing any prior migrations.
 * Contains NO data rows (schema only).
 */
export const SEED_SCHEMA_MIGRATION_005_TABLES_UP = `
  CREATE TABLE IF NOT EXISTS guitar_models (
    id TEXT PRIMARY KEY,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    series TEXT NOT NULL DEFAULT '',
    body_type TEXT NOT NULL CHECK (
      body_type IN ('solid', 'semi-hollow', 'hollow', 'acoustic-electric', 'baritone', 'multiscale')
    ),
    scale_length_mm REAL,
    strings INTEGER NOT NULL DEFAULT 6,
    tuning_default TEXT,
    active_electronics INTEGER CHECK (active_electronics IS NULL OR active_electronics IN (0, 1)),
    tremolo_type TEXT,
    owner INTEGER NOT NULL DEFAULT 0 CHECK (owner IN (0, 1)),
    priority INTEGER NOT NULL DEFAULT 100,
    notes TEXT NOT NULL DEFAULT '',
    confidence TEXT NOT NULL CHECK (confidence IN ('CONFIRMED', 'INFERRED', 'UNVERIFIED')),
    phonetic_key TEXT NOT NULL DEFAULT ''
  );

  -- Production-year variants stored SEPARATELY, never merged
  CREATE TABLE IF NOT EXISTS guitar_variants (
    id TEXT PRIMARY KEY,
    guitar_id TEXT NOT NULL REFERENCES guitar_models(id) ON DELETE CASCADE,
    year_from INTEGER,
    year_to INTEGER,
    differences TEXT NOT NULL DEFAULT '',
    confidence TEXT NOT NULL CHECK (confidence IN ('CONFIRMED', 'INFERRED', 'UNVERIFIED'))
  );

  CREATE TABLE IF NOT EXISTS guitar_model_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guitar_id TEXT NOT NULL REFERENCES guitar_models(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'auto', 'learned')),
    phonetic_key TEXT NOT NULL DEFAULT '',
    UNIQUE(guitar_id, alias)
  );

  -- One config PER mode when a coil-split or similar switch exists
  CREATE TABLE IF NOT EXISTS guitar_pickup_configs (
    id TEXT PRIMARY KEY,
    guitar_id TEXT NOT NULL REFERENCES guitar_models(id) ON DELETE CASCADE,
    variant_id TEXT REFERENCES guitar_variants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    selector_type TEXT NOT NULL DEFAULT '',
    positions_json TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1))
  );

  CREATE TABLE IF NOT EXISTS pickup_models (
    id TEXT PRIMARY KEY,
    brand TEXT NOT NULL,
    model TEXT NOT NULL,
    type TEXT NOT NULL CHECK (
      type IN ('single-coil', 'humbucker', 'P90', 'active-humbucker', 'active-single', 'piezo', 'mini-humbucker', 'other')
    ),
    output_class TEXT NOT NULL DEFAULT 'unknown' CHECK (output_class IN ('low', 'medium', 'high', 'unknown')),
    voicing TEXT NOT NULL DEFAULT 'unknown' CHECK (voicing IN ('dark', 'balanced', 'bright', 'unknown')),
    dc_resistance_ohm REAL,
    alnico_or_ceramic TEXT,
    notes TEXT NOT NULL DEFAULT '',
    confidence TEXT NOT NULL CHECK (confidence IN ('CONFIRMED', 'INFERRED', 'UNVERIFIED')),
    phonetic_key TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS pickup_aliases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pickup_id TEXT NOT NULL REFERENCES pickup_models(id) ON DELETE CASCADE,
    alias TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'seed' CHECK (source IN ('seed', 'auto', 'learned')),
    phonetic_key TEXT NOT NULL DEFAULT '',
    UNIQUE(pickup_id, alias)
  );

  -- Reuse artist_gear: allow guitar and pickup rows to link to guitar_models / pickup_models
  ALTER TABLE artist_gear ADD COLUMN guitar_model_id TEXT REFERENCES guitar_models(id) ON DELETE SET NULL;
  ALTER TABLE artist_gear ADD COLUMN pickup_model_id TEXT REFERENCES pickup_models(id) ON DELETE SET NULL;

  -- Qualitative compensation heuristics (numeric deltas live ONLY in /matching/guitar/config.ts)
  CREATE TABLE IF NOT EXISTS compensation_rules (
    id TEXT PRIMARY KEY,
    from_trait TEXT NOT NULL,
    to_trait TEXT NOT NULL,
    block TEXT NOT NULL,
    parameter_hint TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('up', 'down', 'set')),
    magnitude_class TEXT NOT NULL CHECK (magnitude_class IN ('slight', 'small', 'medium')),
    rationale TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'heuristic' CHECK (status IN ('heuristic', 'validated')),
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE INDEX IF NOT EXISTS idx_guitar_models_owner_priority ON guitar_models(owner DESC, priority ASC);
  CREATE INDEX IF NOT EXISTS idx_guitar_models_phonetic ON guitar_models(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_guitar_model_aliases_phonetic ON guitar_model_aliases(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_pickup_models_phonetic ON pickup_models(phonetic_key);
  CREATE INDEX IF NOT EXISTS idx_pickup_aliases_phonetic ON pickup_aliases(phonetic_key);
`;

export const SEED_SCHEMA_MIGRATION_005_FTS_UP = `
  CREATE VIRTUAL TABLE IF NOT EXISTS guitar_search_index USING fts5(
    kind,
    name,
    alias_text,
    ref_id UNINDEXED,
    prefix='2 3'
  );

  CREATE VIRTUAL TABLE IF NOT EXISTS guitar_search_index_trigram USING fts5(
    kind,
    name,
    alias_text,
    ref_id UNINDEXED,
    tokenize='trigram'
  );
`;

export const SEED_SCHEMA_MIGRATION_005_FTS_DOWN = `
  DROP TABLE IF EXISTS guitar_search_index_trigram;
  DROP TABLE IF EXISTS guitar_search_index;
`;

export const SEED_SCHEMA_MIGRATION_005_TABLES_DOWN = `
  DROP INDEX IF EXISTS idx_pickup_aliases_phonetic;
  DROP INDEX IF EXISTS idx_pickup_models_phonetic;
  DROP INDEX IF EXISTS idx_guitar_model_aliases_phonetic;
  DROP INDEX IF EXISTS idx_guitar_models_phonetic;
  DROP INDEX IF EXISTS idx_guitar_models_owner_priority;

  DROP TABLE IF EXISTS compensation_rules;

  ALTER TABLE artist_gear DROP COLUMN pickup_model_id;
  ALTER TABLE artist_gear DROP COLUMN guitar_model_id;

  DROP TABLE IF EXISTS pickup_aliases;
  DROP TABLE IF EXISTS pickup_models;
  DROP TABLE IF EXISTS guitar_pickup_configs;
  DROP TABLE IF EXISTS guitar_model_aliases;
  DROP TABLE IF EXISTS guitar_variants;
  DROP TABLE IF EXISTS guitar_models;
`;

export const SEED_SCHEMA_MIGRATION_005: Migration = {
  version: 5,
  name: "guitar_models_and_compensation_schema",
  up: `${SEED_SCHEMA_MIGRATION_005_TABLES_UP}\n${SEED_SCHEMA_MIGRATION_005_FTS_UP}`,
  down: `${SEED_SCHEMA_MIGRATION_005_FTS_DOWN}\n${SEED_SCHEMA_MIGRATION_005_TABLES_DOWN}`,
};

/**
 * PHASE 1 — User Database Migration 005 (`user.db` ONLY — never in the shipped seed).
 * Stores the user's personal guitars ("My guitars") and optional DI LTAS calibrations.
 */
export const USER_DB_MIGRATION_005: Migration = {
  version: 5,
  name: "add_user_guitars_and_calibrations",
  up: `
    CREATE TABLE IF NOT EXISTS user_guitars (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      guitar_model_id TEXT,
      variant_id TEXT,
      custom_config_json TEXT,
      pickups_stock INTEGER NOT NULL DEFAULT 1 CHECK (pickups_stock IN (0, 1)),
      swapped_pickups_json TEXT,
      default_selector_position TEXT NOT NULL DEFAULT 'bridge',
      tuning TEXT NOT NULL DEFAULT 'E Standard',
      string_gauge TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guitar_calibrations (
      id TEXT PRIMARY KEY,
      user_guitar_id TEXT NOT NULL REFERENCES user_guitars(id) ON DELETE CASCADE,
      selector_position TEXT NOT NULL,
      ltas_curve_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_user_guitars_default ON user_guitars(is_default DESC, active DESC);
    CREATE INDEX IF NOT EXISTS idx_guitar_calibrations_guitar ON guitar_calibrations(user_guitar_id, selector_position);
  `,
  down: `
    DROP INDEX IF EXISTS idx_guitar_calibrations_guitar;
    DROP INDEX IF EXISTS idx_user_guitars_default;
    DROP TABLE IF EXISTS guitar_calibrations;
    DROP TABLE IF EXISTS user_guitars;
  `,
};
