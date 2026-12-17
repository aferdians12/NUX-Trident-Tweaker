import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  resolveGuitar,
  searchPickupsMini,
  buildGuitarProfileFromResolution,
  type GuitarCatalogEntry,
  type PickupCatalogEntry,
  type UserGuitarProfileHint,
} from "../matching/guitar/resolveGuitar";
import { advancePickupQuestionnaire } from "../matching/guitar/questionnaire";
import { deriveGuitarTraits } from "../matching/guitar/traits";

const ROOT = path.resolve(__dirname, "..");

function loadCatalog(): GuitarCatalogEntry[] {
  const seed = JSON.parse(
    fs.readFileSync(path.join(ROOT, "data/seed/guitars/guitars.seed.json"), "utf8")
  );
  const models = seed.guitars || seed.models || [];
  return models.map((m: Record<string, unknown>) => {
    const id = String(m.id);
    const enriched = JSON.parse(
      fs.readFileSync(path.join(ROOT, "data/seed/guitars/enriched", `${id}.json`), "utf8")
    );
    return {
      id,
      canonicalName: `${m.brand} ${m.model}`,
      aliases: Array.isArray(m.aliases) ? (m.aliases as string[]) : [],
      owner: Boolean(m.owner),
      priority: typeof m.priority === "number" ? m.priority : 100,
      brand: String(m.brand),
      model: String(m.model),
      series: String(enriched.series ?? m.series ?? ""),
      bodyType: enriched.bodyType ?? "solid",
      scaleLengthMm: enriched.scaleLengthMm ?? null,
      activeElectronics: enriched.activeElectronics ?? null,
      selector: String(enriched.selector ?? ""),
      defaultPickupConfig: enriched.defaultPickupConfig ?? [],
      alternatePickupConfigs: enriched.alternatePickupConfigs,
      variants: enriched.variants ?? [],
      confidence: enriched.confidence ?? "CONFIRMED",
    };
  });
}

function loadPickups(): PickupCatalogEntry[] {
  const pSeed = JSON.parse(
    fs.readFileSync(path.join(ROOT, "data/seed/guitars/pickups.seed.json"), "utf8")
  );
  return (pSeed.pickups || []).map((p: Record<string, unknown>) => ({
    id: String(p.id),
    canonicalName: `${p.brand} ${p.model}`,
    aliases: Array.isArray(p.aliases) ? (p.aliases as string[]) : [],
    brand: String(p.brand),
    model: String(p.model),
    type: "humbucker",
    outputClass: "medium",
    voicing: "balanced",
  }));
}

describe("Phase 5 — Guitar Resolver & Pickup Questionnaire", () => {
  const catalog = loadCatalog();
  const pickups = loadPickups();

  const ownerHints: UserGuitarProfileHint[] = [
    {
      guitarModelId: "prs-se-mark-tremonti-signature",
      variantId: "prs-se-tremonti-trem-up-2021",
      defaultSelectorPosition: "bridge",
      tuning: "E Standard",
    },
    {
      guitarModelId: "prs-se-nf3",
      variantId: "prs-se-nf3-2024-2025",
      defaultSelectorPosition: "neck+bridge",
      tuning: "E Standard",
    },
  ];

  it("resolves owner guitars including squashed and typo queries, using stored variant without asking", () => {
    const r1 = resolveGuitar("prs se nf3", catalog, ownerHints);
    expect(r1.status).toBe("resolved");
    if (r1.status === "resolved") {
      expect(r1.guitar.id).toBe("prs-se-nf3");
      expect(r1.ownerProfileMatched).toBe(true);
      expect(r1.activeVariant?.id).toBe("prs-se-nf3-2024-2025");
    }

    const r2 = resolveGuitar("prssenf3", catalog, ownerHints);
    expect(r2.status).toBe("resolved");
    if (r2.status === "resolved") {
      expect(r2.guitar.id).toBe("prs-se-nf3");
    }

    const r3 = resolveGuitar("prs se mark trimonti", catalog, ownerHints);
    expect(r3.status).toBe("resolved");
    if (r3.status === "resolved") {
      expect(r3.guitar.id).toBe("prs-se-mark-tremonti-signature");
      expect(r3.activeVariant?.id).toBe("prs-se-tremonti-trem-up-2021");
    }
  });

  it("asks 'Did you mean ...?' with up to 4 choices for ambiguous family queries like 'strat' or 'ibanez rg'", () => {
    const strat = resolveGuitar("strat", catalog);
    expect(strat.status).toBe("needs_clarification");
    if (strat.status === "needs_clarification") {
      expect(strat.choices.length).toBeGreaterThan(1);
      expect(strat.choices.length).toBeLessThanOrEqual(4);
    }

    const rg = resolveGuitar("ibanez rg", catalog);
    expect(rg.status).toBe("needs_clarification");
    if (rg.status === "needs_clarification") {
      expect(rg.choices.some((c) => c.guitarId.includes("ibanez-rg"))).toBe(true);
    }
  });

  it("handles order-independent token matching ('les paul epiphone') without guessing between Standard/Special", () => {
    const res = resolveGuitar("les paul epiphone", catalog);
    expect(res.status).toBe("needs_clarification");
    if (res.status === "needs_clarification") {
      expect(res.choices.some((c) => c.guitarId === "epiphone-les-paul-standard")).toBe(true);
      expect(res.choices.some((c) => c.guitarId === "epiphone-les-paul-special")).toBe(true);
    }
  });

  it("starts and completes the 6-step skippable Pickup Questionnaire for 'other' or unknown guitars", () => {
    const unknownRes = resolveGuitar("other", catalog);
    expect(unknownRes.status).toBe("questionnaire");
    if (unknownRes.status !== "questionnaire") return;

    let state = unknownRes.state;
    expect(unknownRes.currentQuestion.step).toBe(1);
    expect(unknownRes.currentQuestion.skippable).toBe(true);

    // Step 1: solid, Step 2: 2 pickups, Step 3: single-coil, Step 4: I don't know, Step 5: drop, Step 6: bridge
    const answers = ["solid", "2", "single-coil", "I don't know", "drop", "bridge"];
    let finalProfile = null;
    for (const ans of answers) {
      const stepRes = advancePickupQuestionnaire(state, ans);
      state = stepRes.state;
      finalProfile = stepRes.profile;
    }

    expect(state.completed).toBe(true);
    expect(finalProfile).not.toBeNull();
    const traits = deriveGuitarTraits(finalProfile!);
    expect(traits.noise).toBe("hum-prone");
    expect(traits.lowEndNote).toBe("extended-drop");
  });

  it("supports pickup mini-search and swapped pickup profile building", () => {
    const hits = searchPickupsMini("jb sh4", pickups);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].item.id).toBe("sd-jb-sh4");

    const strat = catalog.find((g) => g.id === "fender-player-stratocaster")!;
    const built = buildGuitarProfileFromResolution(strat, {
      selectedPosition: "bridge",
      swappedPickup: hits[0].item,
    });
    expect(built.traits.noise).toBe("quiet");
  });
});
