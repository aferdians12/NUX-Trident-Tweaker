import type { Database } from "sql.js";
import { USER_DB_MIGRATION_004 } from "./migrations/004_collections_and_typo_schema";
import { USER_DB_MIGRATION_005 } from "./migrations/005_guitar_models_and_compensation";

export interface Migration {
  version: number;
  name: string;
  up: string;
  down: string;
}

/**
 * Versioned migrations for the separate `user.db` store.
 * Keeps user edits, favorites, notes, and pending online top-ups isolated
 * from the read-only shipped `tonedb-<version>.sqlite` seed.
 */
export const USER_DB_MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: "initial_user_tables",
    up: `
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_artist_overrides (
        artist_id TEXT PRIMARY KEY,
        canonical_name TEXT NOT NULL,
        guitar TEXT NOT NULL DEFAULT '',
        pickups TEXT NOT NULL DEFAULT '',
        amps_json TEXT NOT NULL DEFAULT '[]',
        cabs_json TEXT NOT NULL DEFAULT '[]',
        pedals_json TEXT NOT NULL DEFAULT '[]',
        settings_hints_json TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_favorites (
        artist_id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_notes (
        artist_id TEXT PRIMARY KEY,
        note TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS user_pending_topups (
        id TEXT PRIMARY KEY,
        artist_name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
        created_at TEXT NOT NULL
      );
    `,
    down: `
      DROP TABLE IF EXISTS user_pending_topups;
      DROP TABLE IF EXISTS user_notes;
      DROP TABLE IF EXISTS user_favorites;
      DROP TABLE IF EXISTS user_artist_overrides;
      DROP TABLE IF EXISTS schema_migrations;
    `,
  },
  {
    version: 2,
    name: "add_user_tags_column",
    up: `
      ALTER TABLE user_notes ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]';
    `,
    down: `
      CREATE TABLE user_notes_backup AS SELECT artist_id, note, updated_at FROM user_notes;
      DROP TABLE user_notes;
      CREATE TABLE user_notes (
        artist_id TEXT PRIMARY KEY,
        note TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      INSERT INTO user_notes (artist_id, note, updated_at) SELECT artist_id, note, updated_at FROM user_notes_backup;
      DROP TABLE user_notes_backup;
    `,
  },
  {
    version: 3,
    name: "add_user_ai_tones_table",
    up: `
      CREATE TABLE IF NOT EXISTS user_ai_tones (
        id TEXT PRIMARY KEY,
        prompt TEXT NOT NULL,
        title TEXT NOT NULL,
        intent TEXT NOT NULL,
        provider TEXT NOT NULL,
        confidence TEXT NOT NULL,
        summary TEXT NOT NULL,
        preset_snapshot_json TEXT NOT NULL,
        tool_calls_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
        created_at TEXT NOT NULL
      );
    `,
    down: `
      DROP TABLE IF EXISTS user_ai_tones;
    `,
  },
  USER_DB_MIGRATION_004,
  USER_DB_MIGRATION_005,
];

export function getCurrentMigrationVersion(db: Database): number {
  const tableCheck = db.exec(
    `SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'`
  );
  if (tableCheck.length === 0 || tableCheck[0].values.length === 0) {
    return 0;
  }
  const res = db.exec(`SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`);
  return Number(res[0]?.values[0]?.[0] ?? 0);
}

/**
 * Applies all pending migrations up to `targetVersion` (idempotent).
 */
export function migrateUp(
  db: Database,
  migrations: Migration[] = USER_DB_MIGRATIONS,
  targetVersion?: number
): number {
  const current = getCurrentMigrationVersion(db);
  const maxTarget = targetVersion ?? Math.max(...migrations.map((m) => m.version), 0);

  let appliedVersion = current;
  for (const m of migrations) {
    if (m.version <= current || m.version > maxTarget) continue;
    db.exec(m.up);
    db.run(
      `INSERT OR REPLACE INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)`,
      [m.version, m.name, new Date().toISOString()]
    );
    appliedVersion = m.version;
  }
  return appliedVersion;
}

/**
 * Rolls back migrations down to `targetVersion`.
 */
export function migrateDown(
  db: Database,
  migrations: Migration[] = USER_DB_MIGRATIONS,
  targetVersion = 0
): number {
  const current = getCurrentMigrationVersion(db);
  const descending = [...migrations].sort((a, b) => b.version - a.version);

  let version = current;
  for (const m of descending) {
    if (m.version > current || m.version <= targetVersion) continue;
    db.exec(m.down);
    if (m.version > 1) {
      db.run(`DELETE FROM schema_migrations WHERE version = ?`, [m.version]);
    }
    version = m.version - 1;
  }
  return version;
}
