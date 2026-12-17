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
import { SEED_SCHEMA_MIGRATION_004_TABLES_UP } from "@data/migrations/004_collections_and_typo_schema";
import {
  GuitarPickupPositionSchema,
  SEED_SCHEMA_MIGRATION_005_TABLES_UP,
  SEED_SCHEMA_MIGRATION_005_TABLES_DOWN,
} from "@data/migrations/005_guitar_models_and_compensation";

const BASE_SCHEMA_PATH = path.resolve(process.cwd(), "tools", "databuilder", "schema.sql");

function stripFtsVirtualTables(sql: string): string {
  return sql.replace(/CREATE VIRTUAL TABLE[\s\S]*?;\s*/gi, "");
}

describe("Phase 1: Guitar Database & Compensation Schema Migrations (005)", () => {
  it("runs seed migration 005 UP, enforces CHECK constraints, rolls back DOWN, and re-applies UP", async () => {
    const SQL = await initSqlJs({
      locateFile: (file) => `node_modules/sql.js/dist/${file}`,
    });
    const db = new SQL.Database();
    db.exec(stripFtsVirtualTables(fs.readFileSync(BASE_SCHEMA_PATH, "utf8")));
    db.exec(SEED_SCHEMA_MIGRATION_004_TABLES_UP);
    db.exec(SEED_SCHEMA_MIGRATION_005_TABLES_UP);

    const tables = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    for (const required of [
      "guitar_models",
      "guitar_variants",
      "guitar_model_aliases",
      "guitar_pickup_configs",
      "pickup_models",
      "pickup_aliases",
      "compensation_rules",
    ]) {
      expect(tables.has(required), `Missing table ${required}`).toBe(true);
    }
    // user_guitars and guitar_calibrations must live ONLY in user.db
    expect(tables.has("user_guitars")).toBe(false);
    expect(tables.has("guitar_calibrations")).toBe(false);

    // artist_gear reused with guitar_model_id and pickup_model_id
    const agCols = db.exec(`PRAGMA table_info(artist_gear)`)[0]?.values.map((r) => String(r[1])) ?? [];
    expect(agCols).toContain("guitar_model_id");
    expect(agCols).toContain("pickup_model_id");

    // CHECK constraints on guitar_models, pickup_models, compensation_rules
    expect(() =>
      db.run(
        `INSERT INTO guitar_models (id, brand, model, body_type, confidence) VALUES ('g1', 'PRS', 'SE', 'invalid', 'CONFIRMED')`
      )
    ).toThrow();
    db.run(
      `INSERT INTO guitar_models (id, brand, model, series, body_type, owner, priority, confidence, phonetic_key)
       VALUES ('g1', 'PRS', 'Sample Guitar', 'SE', 'solid', 1, 0, 'UNVERIFIED', 'PRS')`
    );

    expect(() =>
      db.run(
        `INSERT INTO pickup_models (id, brand, model, type, confidence) VALUES ('p1', 'PRS', 'S', 'invalid-type', 'INFERRED')`
      )
    ).toThrow();
    db.run(
      `INSERT INTO pickup_models (id, brand, model, type, output_class, voicing, confidence, phonetic_key)
       VALUES ('p1', 'PRS', 'Sample PU', 'humbucker', 'high', 'balanced', 'INFERRED', 'PRS')`
    );

    expect(() =>
      db.run(
        `INSERT INTO compensation_rules (id, from_trait, to_trait, block, parameter_hint, direction, magnitude_class, rationale, status)
         VALUES ('r1', 'single-coil', 'humbucker', 'AMP', 'treble', 'down', 'huge', 'test', 'heuristic')`
      )
    ).toThrow();
    db.run(
      `INSERT INTO compensation_rules (id, from_trait, to_trait, block, parameter_hint, direction, magnitude_class, rationale, status)
       VALUES ('r1', 'single-coil', 'humbucker', 'AMP', 'treble', 'down', 'small', 'test', 'heuristic')`
    );

    // Verify positions JSON shape via Zod
    const samplePos = GuitarPickupPositionSchema.parse({
      slot: "bridge",
      pickupType: "humbucker",
      outputClass: "high",
      voicing: "balanced",
      pickupModel: null,
      mode: "full",
    });
    expect(samplePos.slot).toBe("bridge");

    // Clean test rows before rollback
    db.run(`DELETE FROM compensation_rules`);
    db.run(`DELETE FROM pickup_models`);
    db.run(`DELETE FROM guitar_models`);

    // Rollback DOWN
    db.exec(SEED_SCHEMA_MIGRATION_005_TABLES_DOWN);
    const afterDown = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(afterDown.has("guitar_models")).toBe(false);
    expect(afterDown.has("guitar_variants")).toBe(false);
    expect(afterDown.has("pickup_models")).toBe(false);
    expect(afterDown.has("compensation_rules")).toBe(false);

    // Re-apply UP
    db.exec(SEED_SCHEMA_MIGRATION_005_TABLES_UP);
    const afterReUp = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(afterReUp.has("guitar_models")).toBe(true);
    expect(afterReUp.has("compensation_rules")).toBe(true);

    db.close();
  });

  it("runs user.db migration 005 (user_guitars + guitar_calibrations) UP, DOWN, and UP cleanly", async () => {
    const SQL = await initSqlJs({
      locateFile: (file) => `node_modules/sql.js/dist/${file}`,
    });
    const db = new SQL.Database();

    expect(migrateUp(db, USER_DB_MIGRATIONS)).toBe(5);
    expect(getCurrentMigrationVersion(db)).toBe(5);

    db.run(
      `INSERT INTO user_guitars (id, name, pickups_stock, default_selector_position, tuning, is_default, active, created_at)
       VALUES ('ug-1', 'My Guitar', 1, 'bridge', 'E Standard', 1, 1, '2026-12-15T00:00:00Z')`
    );
    db.run(
      `INSERT INTO guitar_calibrations (id, user_guitar_id, selector_position, ltas_curve_json, created_at)
       VALUES ('cal-1', 'ug-1', 'bridge', '[-18,-16,-14]', '2026-12-15T00:00:00Z')`
    );

    expect(migrateDown(db, USER_DB_MIGRATIONS, 4)).toBe(4);
    const tablesAtV4 = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(tablesAtV4.has("user_guitars")).toBe(false);
    expect(tablesAtV4.has("guitar_calibrations")).toBe(false);

    expect(migrateDown(db, USER_DB_MIGRATIONS, 0)).toBe(0);
    expect(migrateUp(db, USER_DB_MIGRATIONS)).toBe(5);
    const tablesAtV5 = new Set(
      (db.exec(`SELECT name FROM sqlite_master WHERE type='table'`)[0]?.values ?? []).map((r) =>
        String(r[0])
      )
    );
    expect(tablesAtV5.has("user_guitars")).toBe(true);
    expect(tablesAtV5.has("guitar_calibrations")).toBe(true);

    db.close();
  });
});
