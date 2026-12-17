import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import initSqlJs from "sql.js";
import { UserDatabase } from "../data/user-db";
import { importOwnerGuitarsToUserDb } from "../data/guitar/owner-import";
import { deriveGuitarTraits, type GuitarProfileInput } from "../matching/guitar/traits";
import { GUITAR_COMPENSATION_CONFIG } from "../matching/guitar/config";
import compRulesJson from "../data/guitar/compensation-rules.json";

const ROOT = path.resolve(__dirname, "..");

function loadEnrichedProfile(id: string, selectedPosition?: string): GuitarProfileInput {
  const data = JSON.parse(
    fs.readFileSync(path.join(ROOT, "data/seed/guitars/enriched", `${id}.json`), "utf8")
  );
  return {
    id: data.id,
    label: `${data.brand} ${data.model}`,
    bodyType: data.bodyType ?? null,
    scaleLengthMm: data.scaleLengthMm ?? null,
    activeElectronics: data.activeElectronics ?? null,
    selectedPosition: selectedPosition ?? "bridge",
    tuning: "E Standard",
    strings: 6,
    pickups: data.defaultPickupConfig ?? [],
  };
}

describe("Phase 4 — Guitar Import, Traits, Compensation Rules & Owner Profile", () => {
  it("imports owner guitars idempotently into user.db without overwriting user edits", async () => {
    const SQL = await initSqlJs();
    const userDb = new UserDatabase(SQL);
    const rawDb = (userDb as unknown as { db: import("sql.js").Database }).db;

    const first = importOwnerGuitarsToUserDb(rawDb);
    expect(first.inserted).toBe(2);
    expect(first.skippedExisting).toBe(0);

    // Simulate user editing their first guitar in the app
    rawDb.run(`UPDATE user_guitars SET tuning = 'Drop D' WHERE id = 'owner-prs-se-mark-tremonti'`);

    // Second run must be a no-op and preserve user's Drop D edit
    const second = importOwnerGuitarsToUserDb(rawDb);
    expect(second.inserted).toBe(0);
    expect(second.skippedExisting).toBe(2);

    const rows = rawDb.exec(
      `SELECT id, guitar_model_id, variant_id, default_selector_position, tuning, is_default FROM user_guitars ORDER BY is_default DESC`
    )[0].values;
    expect(rows).toHaveLength(2);
    expect(rows[0][0]).toBe("owner-prs-se-mark-tremonti");
    expect(rows[0][1]).toBe("prs-se-mark-tremonti-signature");
    expect(rows[0][2]).toBe("prs-se-tremonti-trem-up-2021");
    expect(rows[0][3]).toBe("bridge");
    expect(rows[0][4]).toBe("Drop D");
    expect(rows[0][5]).toBe(1);
  });

  it("validates compensation-rules.json (all heuristic) and conservative config caps", () => {
    expect(compRulesJson.rules.length).toBeGreaterThanOrEqual(15);
    const validBlocks = new Set(["NG", "BST", "FX", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB", "PATCH"]);
    for (const r of compRulesJson.rules) {
      expect(r.status).toBe("heuristic");
      expect(validBlocks.has(r.block)).toBe(true);
    }
    expect(GUITAR_COMPENSATION_CONFIG.maxDeltaPerRule).toBeLessThanOrEqual(12);
    expect(GUITAR_COMPENSATION_CONFIG.maxTotalDeltaPerParam).toBeLessThanOrEqual(20);
  });

  it("derives 10 sample trait sets accurately and flags unknown traits", () => {
    const sampleIds: Array<[string, string?]> = [
      ["prs-se-mark-tremonti-signature", "bridge"],
      ["prs-se-nf3", "neck+bridge"],
      ["fender-player-stratocaster", "neck"],
      ["fender-player-telecaster", "bridge"],
      ["gibson-les-paul-standard", "bridge"],
      ["esp-ltd-iron-cross", "bridge"],
      ["ibanez-rg-prestige", "bridge"],
      ["gretsch-white-falcon", "bridge"],
      ["rickenbacker-330", "bridge"],
      ["fender-jag-stang", "bridge"],
    ];

    const derived = sampleIds.map(([id, pos]) => deriveGuitarTraits(loadEnrichedProfile(id, pos)));
    expect(derived).toHaveLength(10);

    // Spot-check key physical expectations
    expect(derived[0].output).toBe("high"); // Tremonti bridge
    expect(derived[0].noise).toBe("quiet");
    expect(derived[1].noise).toBe("quiet"); // NF3 Narrowfield hum-cancelling
    expect(derived[2].noise).toBe("hum-prone"); // Strat single-coil
    expect(derived[5].sustainFeel).toBe("compressed"); // LTD Iron Cross active EMG
    expect(derived[7].lowMidWeight).toBe("heavy"); // White Falcon hollow body
    expect(derived[9].lowEndNote).toBe("short-warm"); // Jag-Stang 610mm scale

    // Unknown guitar flags unknown traits cleanly
    const unknownDerived = deriveGuitarTraits({
      id: "unknown-test",
      label: "Unknown Custom",
      bodyType: null,
      scaleLengthMm: null,
      activeElectronics: null,
      pickups: [],
    });
    expect(unknownDerived.unknownFlags.length).toBeGreaterThanOrEqual(4);
    expect(unknownDerived.output).toBe("unknown");
  });

  it("verifies tonedb-0.5.0.sqlite contains imported guitars, pickups, aliases, and compensation rules", async () => {
    const dbPath = path.join(ROOT, "dist", "tonedb-0.5.0.sqlite");
    expect(fs.existsSync(dbPath)).toBe(true);
    const SQL = await initSqlJs();
    const db = new SQL.Database(fs.readFileSync(dbPath));
    const gCount = Number(db.exec(`SELECT COUNT(*) FROM guitar_models`)[0].values[0][0]);
    const pCount = Number(db.exec(`SELECT COUNT(*) FROM pickup_models`)[0].values[0][0]);
    const rCount = Number(db.exec(`SELECT COUNT(*) FROM compensation_rules`)[0].values[0][0]);
    const aCount = Number(db.exec(`SELECT COUNT(*) FROM guitar_model_aliases`)[0].values[0][0]);
    expect(gCount).toBe(70);
    expect(pCount).toBe(36);
    expect(rCount).toBe(19);
    expect(aCount).toBeGreaterThan(500);
    db.close();
  });
});
