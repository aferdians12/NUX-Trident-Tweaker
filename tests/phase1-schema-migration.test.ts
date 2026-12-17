import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import initSqlJs from "sql.js";
import {
  USER_DB_MIGRATIONS,
  migrateUp,
  migrateDown,
  getCurrentMigrationVersion,
} from "@data/migrations";
import {
  SEED_SCHEMA_MIGRATION_004_TABLES_UP,
  SEED_SCHEMA_MIGRATION_004_TABLES_DOWN,
} from "@data/migrations/004_collections_and_typo_schema";

const BASE_SCHEMA_PATH = path.resolve(process.cwd(), "tools", "databuilder", "schema.sql");

function stripFtsVirtualTables(sql: string): string {
  return sql.replace(/CREATE VIRTUAL TABLE[\s\S]*?;\s*/gi, "");
}

describe("Phase 1: Collections, Guitarists, Songs & Typo Schema Migrations", () => {
  it("runs seed migration 004 UP, enforces constraints, rolls back DOWN, and re-applies UP cleanly", async () => {
    const SQL = await initSqlJs({
      locateFile: (file) => `node_modules/sql.js/dist/${file}`,
    });
    const db = new SQL.Database();
    const baseSql = stripFtsVirtualTables(fs.readFileSync(BASE_SCHEMA_PATH, "utf8"));
    db.exec(baseSql);

    // Apply migration 004 UP
    db.exec(SEED_SCHEMA_MIGRATION_004_TABLES_UP);

    const tablesRes = db.exec(`SELECT name FROM sqlite_master WHERE type='table'`);
    const tables = new Set((tablesRes[0]?.values ?? []).map((r) => String(r[0])));

    expect(tables.has("collections")).toBe(true);
    expect(tables.has("band_collections")).toBe(true);
    expect(tables.has("guitarists")).toBe(true);
    expect(tables.has("guitarist_aliases")).toBe(true);
    expect(tables.has("ambiguous_terms")).toBe(true);
    // learned_aliases must live ONLY in user.db, never in the seed
    expect(tables.has("learned_aliases")).toBe(false);

    // Verify phonetic_key exists on canonical and alias tables
    for (const tbl of [
      "bands",
      "band_aliases",
      "guitarists",
      "guitarist_aliases",
      "artists",
      "artist_aliases",
      "songs",
      "song_aliases",
    ]) {
      const cols = db.exec(`PRAGMA table_info(${tbl})`)[0]?.values.map((r) => String(r[1])) ?? [];
      expect(cols, `${tbl} must have phonetic_key`).toContain("phonetic_key");
    }

    // Verify CHECK constraints: collection slug, guitarist role, song gain_level, alias source
    expect(() =>
      db.run(`INSERT INTO collections (id, slug, name) VALUES ('c1', 'invalid-slug', 'Bad')`)
    ).toThrow();
    db.run(`INSERT INTO collections (id, slug, name) VALUES ('c1', 'top-metal', 'Top Metal')`);

    expect(() =>
      db.run(`INSERT INTO guitarists (id, name, role) VALUES ('g1', 'Test', 'invalid')`)
    ).toThrow();
    db.run(`INSERT INTO guitarists (id, name, role, phonetic_key) VALUES ('g1', 'Test', 'lead', 'TST')`);

    expect(() =>
      db.run(
        `INSERT INTO guitarist_aliases (guitarist_id, alias, source) VALUES ('g1', 't', 'unknown')`
      )
    ).toThrow();
    db.run(
      `INSERT INTO guitarist_aliases (guitarist_id, alias, source, phonetic_key) VALUES ('g1', 't', 'seed', 'T')`
    );

    // Verify gain_level CHECK constraint on songs
    db.run(
      `INSERT INTO sources (url, domain, fetched_at, license, extraction_method, evidence_snippet)
       VALUES ('https://example.org', 'example.org', '2026-01-01', 'CC0', 'test', 'test snippet')`
    );
    db.run(`INSERT INTO artists (id, canonical_name) VALUES ('a1', 'Artist 1')`);
    expect(() =>
      db.run(
        `INSERT INTO songs (id, title, artist_id, gain_level, source_id) VALUES ('s1', 'Song', 'a1', 'ultra', 1)`
      )
    ).toThrow();
    db.run(
      `INSERT INTO songs (id, title, artist_id, guitarist_id, gain_level, source_id) VALUES ('s1', 'Song', 'a1', 'g1', 'high', 1)`
    );

    // Clean rows before rollback so DROP COLUMN succeeds cleanly
    db.run(`DELETE FROM songs`);
    db.run(`DELETE FROM guitarist_aliases`);
    db.run(`DELETE FROM guitarists`);
    db.run(`DELETE FROM collections`);

    // Rollback DOWN
    db.exec(SEED_SCHEMA_MIGRATION_004_TABLES_DOWN);
    const afterDownRes = db.exec(`SELECT name FROM sqlite_master WHERE type='table'`);
    const afterDown = new Set((afterDownRes[0]?.values ?? []).map((r) => String(r[0])));
    expect(afterDown.has("collections")).toBe(false);
    expect(afterDown.has("band_collections")).toBe(false);
    expect(afterDown.has("guitarists")).toBe(false);
    expect(afterDown.has("guitarist_aliases")).toBe(false);
    expect(afterDown.has("ambiguous_terms")).toBe(false);

    // Re-apply UP (idempotent reversibility)
    db.exec(SEED_SCHEMA_MIGRATION_004_TABLES_UP);
    const afterReUp = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(afterReUp.has("collections")).toBe(true);
    expect(afterReUp.has("ambiguous_terms")).toBe(true);

    db.close();
  });

  it("runs user.db migration 004 (learned_aliases) UP, DOWN, and UP cleanly", async () => {
    const SQL = await initSqlJs({
      locateFile: (file) => `node_modules/sql.js/dist/${file}`,
    });
    const db = new SQL.Database();

    expect(migrateUp(db, USER_DB_MIGRATIONS, 4)).toBe(4);
    expect(getCurrentMigrationVersion(db)).toBe(4);

    // Insert & verify learned_aliases constraints
    db.run(
      `INSERT INTO learned_aliases (kind, ref_id, alias, phonetic_key, confirmed_count, created_at)
       VALUES ('band', 'band-metallica', 'metalica', 'MTLK', 2, '2026-12-15T00:00:00Z')`
    );
    expect(() =>
      db.run(
        `INSERT INTO learned_aliases (kind, ref_id, alias, created_at)
         VALUES ('invalid', 'x', 'y', '2026-12-15T00:00:00Z')`
      )
    ).toThrow();

    // Roll back to v3 -> learned_aliases dropped
    expect(migrateDown(db, USER_DB_MIGRATIONS, 3)).toBe(3);
    const tablesAtV3 = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(tablesAtV3.has("learned_aliases")).toBe(false);

    // Roll back to v0 and re-apply up to v4
    expect(migrateDown(db, USER_DB_MIGRATIONS, 0)).toBe(0);
    expect(migrateUp(db, USER_DB_MIGRATIONS, 4)).toBe(4);
    const tablesAtV4 = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(tablesAtV4.has("learned_aliases")).toBe(true);

    db.close();
  });
});
