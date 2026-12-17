import { describe, it, expect } from "vitest";
import {
  enforceSourceCitations,
  isAllowedByRobotsTxt,
  isAllowedPublicTextContentType,
  runArtistResearch,
  TtlCache,
} from "@research/index";
import { generatePresetFromRig, resolveGearItem } from "@matching/index";
import { PresetSchema } from "@core/index";

describe("Research Pipeline Compliance & Hallucination Guard (/research)", () => {
  it("drops claims without a sourceUrl or citing an unlisted URL (hallucination guard)", () => {
    const { rig, droppedUnsourcedClaims } = enforceSourceCitations({
      guitar: "Stratocaster",
      pickups: "Single-coil",
      genre: "Blues",
      era: "2000s",
      sources: [
        { title: "Premier Guitar", url: "https://www.premierguitar.com/gear/john-mayer" },
      ],
      amps: [
        { name: "Fender Twin Reverb", sourceUrl: "https://www.premierguitar.com/gear/john-mayer" },
        { name: "Invented Amp Without Source" }, // missing sourceUrl -> MUST be dropped
        { name: "Hallucinated Amp", sourceUrl: "https://unlisted.example.com/fake" }, // unlisted URL -> MUST be dropped
      ],
      cabs: [],
      pedals: [
        { name: "Ibanez TS10", sourceUrl: "https://www.premierguitar.com/gear/john-mayer" },
        { name: "Imaginary Pedal", sourceUrl: "not-a-url" }, // invalid URL -> MUST be dropped
      ],
      settingsHints: [],
    });

    expect(rig.amps).toHaveLength(1);
    expect(rig.amps[0].name).toBe("Fender Twin Reverb");
    expect(rig.pedals).toHaveLength(1);
    expect(rig.pedals[0].name).toBe("Ibanez TS10");
    expect(droppedUnsourcedClaims).toBe(3);
  });

  it("enforces robots.txt Disallow rules and blocks copyrighted audio/video MIME types", () => {
    const robots = `
      User-agent: *
      Disallow: /private/
      Disallow: /api/
    `;
    expect(isAllowedByRobotsTxt(robots, "/gear/slash-rig")).toBe(true);
    expect(isAllowedByRobotsTxt(robots, "/private/audio")).toBe(false);
    expect(isAllowedByRobotsTxt(robots, "/api/export")).toBe(false);

    expect(isAllowedPublicTextContentType("text/html; charset=utf-8")).toBe(true);
    expect(isAllowedPublicTextContentType("text/plain")).toBe(true);
    expect(isAllowedPublicTextContentType("audio/mpeg")).toBe(false);
    expect(isAllowedPublicTextContentType("audio/wav")).toBe(false);
    expect(isAllowedPublicTextContentType("video/mp4")).toBe(false);
    expect(isAllowedPublicTextContentType("application/octet-stream")).toBe(false);
  });

  it("caches fetched responses with TTL expiration", () => {
    const cache = new TtlCache<string>(50);
    cache.set("k", "hello", 5000);
    expect(cache.get("k")).toBe("hello");
    cache.set("expired", "bye", -1);
    expect(cache.get("expired")).toBeUndefined();
  });
});

describe("Gear Mapping & Artist Preset Generator (/matching/gearMap.json)", () => {
  it("resolves known real-world amps, cabs, and pedals to exact Trident model IDs", () => {
    expect(resolveGearItem("Hiwatt DR103", "amps")?.tridentModelId).toBe(6); // HIWIRE
    expect(resolveGearItem("Ibanez TS10 Tube Screamer", "pedals")?.tridentModelId).toBe(4); // T SCREAMER
    expect(resolveGearItem("Binson Echorec Tape Echo", "pedals")?.tridentModelId).toBe(3); // TAPE ECHO
    expect(resolveGearItem("Marshall 4x12 Greenback", "cabs")?.tridentModelId).toBe(10); // GREEN 412
  });

  it("falls back to genre/era heuristic with LOW confidence for unknown gear", () => {
    const { rig } = enforceSourceCitations({
      guitar: "Custom 7-String",
      pickups: "Active Humbuckers",
      genre: "Modern Metal",
      era: "2020s",
      sources: [
        { title: "Interview 1", url: "https://example.com/interview-1" },
        { title: "Interview 2", url: "https://example.com/interview-2" },
      ],
      amps: [{ name: "Obscure Boutique Prototype 9000", sourceUrl: "https://example.com/interview-1" }],
      cabs: [{ name: "Custom Unlisted Cab", sourceUrl: "https://example.com/interview-2" }],
      pedals: [],
      settingsHints: [],
    });

    const result = generatePresetFromRig("Unknown Metal Act", rig, 5);
    expect(() => PresetSchema.parse(result.preset)).not.toThrow();
    const ampItem = result.breakdown.find((b) => b.tridentBlock === "AMP")!;
    expect(ampItem.isFallback).toBe(true);
    expect(ampItem.confidence).toBe("low");
    expect(ampItem.tridentModelId).toBe(16); // DUAL RECT metal fallback
    expect(result.warnings.some((w) => w.includes("LOW-confidence"))).toBe(true);
  });

  it("runs full offline artist query and returns valid preset + gear breakdown + >= 2 cited sources", async () => {
    const res = await runArtistResearch({
      artist: "David Gilmour",
      song: "Comfortably Numb",
      era: "1979",
    });
    expect(res.rig.sources.length).toBeGreaterThanOrEqual(2);
    expect(res.droppedUnsourcedClaims).toBe(0);

    const presetResult = generatePresetFromRig("David Gilmour", res.rig, 2);
    expect(() => PresetSchema.parse(presetResult.preset)).not.toThrow();
    expect(presetResult.preset.blocks.AMP.modelId).toBe(6); // HIWIRE (Hiwatt DR103)
    expect(presetResult.sources.length).toBeGreaterThanOrEqual(2);
    expect(presetResult.breakdown.length).toBeGreaterThanOrEqual(4);
    expect(presetResult.honestyDisclaimer.toLowerCase()).toContain("approximation");
  });
});
