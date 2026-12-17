import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const GUITARS_SEED = path.resolve(process.cwd(), "data", "seed", "guitars", "guitars.seed.json");
const PICKUPS_SEED = path.resolve(process.cwd(), "data", "seed", "guitars", "pickups.seed.json");

const GuitarSeedEntrySchema = z.object({
  id: z.string().min(2),
  brand: z.string().min(1),
  family: z.string().min(1),
  series: z.string().min(1),
  model: z.string().min(1),
  owner: z.boolean(),
  priority: z.number().int().min(0),
  aliases: z.array(z.string().min(1)),
});

const PickupSeedEntrySchema = z.object({
  id: z.string().min(2),
  brand: z.string().min(1),
  family: z.string().min(1),
  model: z.string().min(1),
  aliases: z.array(z.string().min(1)),
});

describe("Phase 2: Guitar & Pickup Seed Lists Validation", () => {
  it("validates guitars.seed.json, ensures no duplicates, and verifies both owner PRS SE guitars", () => {
    const raw = JSON.parse(fs.readFileSync(GUITARS_SEED, "utf8"));
    const parsed = z.object({ guitars: z.array(GuitarSeedEntrySchema).min(50) }).parse(raw);

    const seenIds = new Set<string>();
    const seenBrandModel = new Set<string>();
    for (const g of parsed.guitars) {
      expect(seenIds.has(g.id), `Duplicate guitar id: ${g.id}`).toBe(false);
      seenIds.add(g.id);

      const bmKey = `${g.brand.toLowerCase()}::${g.series.toLowerCase()}::${g.model.toLowerCase()}`;
      expect(seenBrandModel.has(bmKey), `Duplicate guitar model: ${bmKey}`).toBe(false);
      seenBrandModel.add(bmKey);
    }

    // Both owner guitars MUST exist with owner=true, priority=0, and exact aliases
    const tremontiSe = parsed.guitars.find((g) => g.model === "PRS SE Mark Tremonti Signature");
    expect(tremontiSe).toBeDefined();
    expect(tremontiSe?.owner).toBe(true);
    expect(tremontiSe?.priority).toBe(0);
    expect(tremontiSe?.aliases).toEqual(
      expect.arrayContaining([
        "PRS SE Tremonti",
        "SE Tremonti",
        "Tremonti SE",
        "PRS Tremonti SE",
        "PRS SE Mark Tremonti",
      ])
    );

    const nf3Se = parsed.guitars.find((g) => g.model === "PRS SE NF3");
    expect(nf3Se).toBeDefined();
    expect(nf3Se?.owner).toBe(true);
    expect(nf3Se?.priority).toBe(0);
    expect(nf3Se?.aliases).toEqual(
      expect.arrayContaining(["SE NF3", "PRS NF3 SE", "PRS SE NF 3", "NF3"])
    );

    // Non-SE PRS Core counterparts must exist as SEPARATE entries (never merged)
    expect(parsed.guitars.some((g) => g.id === "prs-core-mark-tremonti" && !g.owner)).toBe(true);
    expect(parsed.guitars.some((g) => g.id === "prs-core-nf3" && !g.owner)).toBe(true);
  });

  it("validates pickups.seed.json with no duplicate pickup models", () => {
    const raw = JSON.parse(fs.readFileSync(PICKUPS_SEED, "utf8"));
    const parsed = z.object({ pickups: z.array(PickupSeedEntrySchema).min(25) }).parse(raw);

    const seenIds = new Set<string>();
    for (const p of parsed.pickups) {
      expect(seenIds.has(p.id), `Duplicate pickup id: ${p.id}`).toBe(false);
      seenIds.add(p.id);
    }
  });
});
