import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const COLLECTIONS_DIR = path.resolve(process.cwd(), "data", "seed", "collections");
const ABBREVIATIONS_PATH = path.resolve(process.cwd(), "data", "seed", "abbreviations.json");

const CollectionBandSchema = z.object({
  name: z.string().min(1),
  rank: z.number().int().min(1),
  aliases: z.array(z.string().min(1)),
  guitarists: z.array(z.string().min(1)),
});

const CollectionFileSchema = z.object({
  collection: z.enum(["top-rock", "top-metal", "top-grunge", "top-early-2000s-rock"]),
  bands: z.array(CollectionBandSchema).min(1),
});

const AbbreviationsFileSchema = z.object({
  abbreviations: z.record(z.string().min(2), z.string().min(2)),
  needsReview: z.array(
    z.object({
      abbr: z.string().min(2),
      candidate: z.string().min(2),
      reason: z.string().min(3),
    })
  ),
});

const EXPECTED_FILES = [
  { file: "top-rock.json", slug: "top-rock", expectedCount: 33 },
  { file: "top-metal.json", slug: "top-metal", expectedCount: 32 },
  { file: "top-grunge.json", slug: "top-grunge", expectedCount: 18 },
  { file: "top-early-2000s-rock.json", slug: "top-early-2000s-rock", expectedCount: 34 },
] as const;

describe("Phase 2: Collection Seed Lists & Abbreviations Validation", () => {
  for (const spec of EXPECTED_FILES) {
    it(`validates ${spec.file} shape, unique bands, and ranks`, () => {
      const fullPath = path.join(COLLECTIONS_DIR, spec.file);
      expect(fs.existsSync(fullPath)).toBe(true);

      const raw = JSON.parse(fs.readFileSync(fullPath, "utf8"));
      const parsed = CollectionFileSchema.parse(raw);

      expect(parsed.collection).toBe(spec.slug);
      expect(parsed.bands.length).toBe(spec.expectedCount);

      const seenNames = new Set<string>();
      const seenRanks = new Set<number>();
      for (const b of parsed.bands) {
        const key = b.name.trim().toLowerCase();
        expect(seenNames.has(key), `Duplicate band "${b.name}" in ${spec.file}`).toBe(false);
        seenNames.add(key);

        expect(seenRanks.has(b.rank), `Duplicate rank ${b.rank} in ${spec.file}`).toBe(false);
        seenRanks.add(b.rank);
      }
    });
  }

  it("validates data/seed/abbreviations.json", () => {
    expect(fs.existsSync(ABBREVIATIONS_PATH)).toBe(true);
    const raw = JSON.parse(fs.readFileSync(ABBREVIATIONS_PATH, "utf8"));
    const parsed = AbbreviationsFileSchema.parse(raw);

    expect(parsed.abbreviations.ratm).toBe("Rage Against the Machine");
    expect(parsed.abbreviations.soad).toBe("System of a Down");
    expect(parsed.abbreviations.gnr).toBe("Guns N' Roses");
    expect(parsed.needsReview.length).toBeGreaterThan(0);
  });
});
