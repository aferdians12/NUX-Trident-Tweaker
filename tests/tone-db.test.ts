import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ToneDatabase,
  setActiveToneDatabase,
  type SeedProgress,
} from "@data/index";
import { createBlankPreset } from "@core/index";
import { interpretNaturalLanguageTweak } from "@matching/nl-tweaker";
// @ts-expect-error ESM helper from tools/databuilder
import { verifySnippetInText, extractVerbatimSnippet } from "../tools/databuilder/verify-helpers.mjs";

const DIST_SQLITE = path.resolve(process.cwd(), "dist", "tonedb-0.4.0.sqlite");
const DIST_MANIFEST = path.resolve(process.cwd(), "dist", "tonedb-0.4.0.manifest.json");

describe("Offline Tone Database (Part A verification + Part B SQLite layer)", () => {
  let seedBytes: Uint8Array;
  let manifestSha: string;
  let db: ToneDatabase;

  beforeAll(async () => {
    seedBytes = new Uint8Array(fs.readFileSync(DIST_SQLITE));
    const manifest = JSON.parse(fs.readFileSync(DIST_MANIFEST, "utf8"));
    manifestSha = manifest.sha256;
    db = new ToneDatabase();
  });

  afterAll(() => {
    setActiveToneDatabase(null);
    db.close();
  });

  it("verifies evidence snippets against raw source text and enforces <=20-word limit", () => {
    const raw =
      "Mark Tremonti is known for playing PRS guitars through Mesa/Boogie Dual Rectifier amplifiers and an Ibanez Tube Screamer overdrive pedal.";
    const idx = raw.indexOf("Dual Rectifier");
    const snippet = extractVerbatimSnippet(raw, idx, "Dual Rectifier".length, 14);
    expect(verifySnippetInText(snippet, raw)).toBe(true);

    // Fabricated claim must be rejected
    expect(verifySnippetInText("Tremonti exclusively used a 1959 Fender Champ on every album", raw)).toBe(
      false
    );

    // >20-word snippet must be rejected
    const tooLong = Array.from({ length: 22 }, (_, i) => `word${i}`).join(" ");
    expect(verifySnippetInText(tooLong, tooLong)).toBe(false);
  });

  it("performs idempotent first-run seeding in <10s and verifies SHA-256 checksum", async () => {
    const stages: SeedProgress["stage"][] = [];
    const t0 = performance.now();
    const res1 = await db.initFromSeed(seedBytes, {
      expectedSha256: manifestSha,
      onProgress: (p) => stages.push(p.stage),
    });
    const elapsedMs = performance.now() - t0;

    expect(res1.alreadySeeded).toBe(false);
    expect(res1.version).toBe("0.4.0");
    expect(res1.checksum).toBe(manifestSha);
    expect(stages).toContain("ready");
    expect(elapsedMs).toBeLessThan(10_000);

    // Idempotent second call
    const res2 = await db.initFromSeed(seedBytes, { expectedSha256: manifestSha });
    expect(res2.alreadySeeded).toBe(true);

    // Bad checksum must reject
    const badDb = new ToneDatabase();
    await expect(
      badDb.initFromSeed(seedBytes, { expectedSha256: "0000deadbeef" })
    ).rejects.toThrow(/checksum mismatch/i);
    badDb.close();
  });

  it("supports fast (<50ms) typo-tolerant & Indonesian artist search", () => {
    const queries: Array<[string, string | null]> = [
      ["Mark Tremonti", "mark-tremonti"],
      ["Mark trimonti", "mark-tremonti"],
      ["buatkan sound berat Mark trimonti", "mark-tremonti"],
      ["Metalica", "james-hetfield"],
      ["SRV", "stevie-ray-vaughan"],
      ["Pantera Dimebag", "dimebag-darrell"],
      ["Polyphia Tim Henson", "tim-henson"],
      ["The Smiths Johnny Marr", "johnny-marr"],
      ["Dewa 19", "andra-ramadhan"],
      ["Sheila on 7", "eross-candra"],
      ["Separuh Nafas", "andra-ramadhan"],
      ["Sweet Child o' Mine", "slash"],
      ["Master of Puppets", "james-hetfield"],
      ["Playing God", "tim-henson"],
      ["Zorgblax 9000", null],
    ];

    for (const [q, expected] of queries) {
      const t0 = performance.now();
      const hits = db.searchArtists(q, 3);
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(50);
      expect(hits[0]?.artistId ?? null).toBe(expected);
    }

    // Direct band & song search APIs
    expect(db.searchBands("Dewa 19")[0]?.canonicalName).toBe("Dewa 19");
    expect(db.searchBands("Linkin Park")[0]?.primaryGuitaristId).toBe("brad-delson");
    expect(db.searchSongs("Separuh Nafas")[0]?.tuning).toBe("E Standard");
    expect(db.searchSongs("Metalingus")[0]?.tuning).toBe("Drop C#");
  });

  it("supports UserDatabase migrations up & down cleanly", () => {
    expect(db.userDb.getSchemaVersion()).toBe(5);
    expect(db.userDb.migrateTo(1)).toBe(1);
    expect(db.userDb.getSchemaVersion()).toBe(1);
    expect(db.userDb.migrateTo(5)).toBe(5);
    expect(db.userDb.getSchemaVersion()).toBe(5);
  });

  it("preserves user overrides, favorites, notes, and pending top-ups across seed update & rollback (user rows win)", async () => {
    db.userDb.upsertOverride({
      artistId: "mark-tremonti",
      canonicalName: "Mark Tremonti",
      guitar: "PRS Tremonti Custom",
      pickups: "Tremonti Treble/Bass",
      amps: ["Custom User MT15 Rig"],
      cabs: ["Rectifier 4x12"],
      pedals: ["Tube Screamer"],
      settingsHints: { gain: 88 },
    });
    db.userDb.setFavorite("mark-tremonti", true);
    db.userDb.setNote("mark-tremonti", "Drop C# tuning", ["metal", "drop-c"]);
    db.userDb.addPendingTopUp("topup-1", "Plini", { amps: ["Friedman BE-100"] });

    // Import a "new" seed pack (using the same valid SQLite pack)
    const imp = await db.importDataPack(seedBytes, manifestSha);
    expect(imp.newVersion).toBe("0.4.0");

    // Verify user rows survived and won over seed rows
    const profile = db.getArtistToneProfile("mark-tremonti");
    expect(profile).not.toBeNull();
    expect(profile!.hasUserOverride).toBe(true);
    expect(profile!.isFavorite).toBe(true);
    expect(profile!.userNote).toBe("Drop C# tuning");
    expect(profile!.amps[0].canonicalName).toBe("Custom User MT15 Rig");
    expect(profile!.settingsHints?.gain).toBe(88);
    expect(db.userDb.listPendingTopUps()[0]?.status).toBe("pending_review");

    // Rollback to previous seed and confirm user data still intact
    const rolledBack = await db.rollbackToPreviousSeed();
    expect(rolledBack).toBe(true);
    expect(db.userDb.listFavorites()).toContain("mark-tremonti");

    // Verify no internal source URLs leak in exported JSON backup
    const backupJson = db.exportBackupJson();
    expect(backupJson).not.toContain("en.wikipedia.org");
    expect(backupJson).not.toContain("evidence_snippet");
  });

  it("integrates offline with Tone Tweaker CREATE_TONE with zero network calls", async () => {
    setActiveToneDatabase(db);
    const originalFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = (async () => {
      fetchCalls++;
      throw new Error("Network disabled in offline test");
    }) as typeof fetch;

    try {
      const preset = createBlankPreset(0);
      const res = interpretNaturalLanguageTweak(
        "create me a Mark Tremonti heavy sound",
        preset
      );
      expect(fetchCalls).toBe(0);
      expect(res.intent).toBe("CREATE_TONE");
      expect(res.diffs.length).toBeGreaterThanOrEqual(4);
      expect(res.plan.confidence).not.toBe("LOW");

      // Unknown artist returns LOW confidence / clarifying question with zero network calls
      const unknownRes = interpretNaturalLanguageTweak(
        "create me a Zorgblax 9000 tone",
        preset
      );
      expect(fetchCalls).toBe(0);
      expect(unknownRes.plan.confidence).toBe("LOW");

      // Saving an AI prompt result into user.db enables instant offline recall on subsequent queries
      const saved = db.userDb.saveAiToneResult({
        prompt: "custom ambient synth shimmer lead",
        title: "Custom Ambient Synth Shimmer",
        intent: "CREATE_TONE",
        provider: "cloud (gemini)",
        confidence: "MEDIUM",
        summary: "Saved AI ambient lead",
        presetSnapshot: preset as unknown as Record<string, unknown>,
        toolCalls: [],
        status: "approved",
      });
      expect(saved.status).toBe("approved");
      const recalled = db.userDb.searchAiToneResults("ambient synth shimmer");
      expect(recalled.length).toBe(1);
      expect(recalled[0].record.title).toBe("Custom Ambient Synth Shimmer");

      const recalledViaTweaker = interpretNaturalLanguageTweak(
        "create ambient synth shimmer",
        preset
      );
      expect(fetchCalls).toBe(0);
      expect(recalledViaTweaker.intent).toBe("CREATE_TONE");
      expect(recalledViaTweaker.diffs.length).toBeGreaterThanOrEqual(4);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
