import { describe, expect, it } from "vitest";
import rawModels from "@protocol/models.json";
import {
  computeWcagContrastRatio,
  formatGearDisplay,
  GEAR_CATALOG_ENTRIES,
  GearCatalogEntrySchema,
  getGearCoverageReport,
  getGearEntry,
  resolveEffectiveSkin,
  resolveGearSearch,
  SIGNAL_CHAIN_BLOCKS,
} from "@core/index";
import { createEditorStore } from "@ui/store/useEditorStore";
import { MockDeviceAdapter } from "@device/index";

describe("Gear Identity Catalog & Procedural Skins (/core/gear)", () => {
  it("validates every gearCatalog.json entry and covers 100% of models.json", () => {
    for (const entry of GEAR_CATALOG_ENTRIES) {
      expect(() => GearCatalogEntrySchema.parse(entry)).not.toThrow();
    }

    let totalInModelsJson = 0;
    for (const blockId of SIGNAL_CHAIN_BLOCKS) {
      const models = rawModels.blocks[blockId].models;
      for (const m of models) {
        totalInModelsJson++;
        const entry = getGearEntry(blockId, m.id);
        expect(entry, `Missing gearCatalog entry for ${blockId}:${m.id} (${m.name})`).toBeDefined();
        expect(entry!.nuxName).toBe(m.name);

        // Every model resolves either a custom skin or Classic fallback
        const skin = resolveEffectiveSkin(entry);
        expect(skin.skinId.length).toBeGreaterThan(0);
      }
    }
    expect(GEAR_CATALOG_ENTRIES.length).toBe(totalInModelsJson);
  });

  it("achieves 100% distinct approved skin coverage across all 98 models (amps, drives, mod, delay, reverb, cabs, utility)", () => {
    const report = getGearCoverageReport();
    expect(report.ampSkinPct).toBe(100);
    expect(report.driveSkinPct).toBe(100);
    expect(report.approvedSkinsPct).toBe(100);
    expect(report.approvedSkinsCount).toBe(report.totalModels);
    expect(report.confirmedCount + report.inferredCount + report.unverifiedCount).toBe(
      report.totalModels
    );
  });

  it("passes WCAG AA contrast (>= 4.5:1) for labelText on faceplate across EVERY skin", () => {
    for (const entry of GEAR_CATALOG_ENTRIES) {
      const skin = resolveEffectiveSkin(entry);
      const ratio = computeWcagContrastRatio(skin.palette.labelText, skin.palette.faceplate);
      expect(
        ratio,
        `WCAG AA contrast failed for ${entry.blockId}:${entry.modelId} (${skin.skinId}): ${ratio}:1`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("resolves real names, NUX names, and aliases to the exact same modelId", () => {
    const byReal = resolveGearSearch("Tube Screamer", "BST")[0];
    const byNux = resolveGearSearch("T SCREAMER", "BST")[0];
    const byAlias = resolveGearSearch("ts808", "BST")[0];

    expect(byReal.modelId).toBe(4);
    expect(byNux.modelId).toBe(4);
    expect(byAlias.modelId).toBe(4);

    const plexi = resolveGearSearch("plexi", "AMP")[0];
    expect(plexi.modelId).toBe(10);
  });

  it("enforces RELEASE_MODE=public safety valve (Classic skin + NUX primary + no brand in artwork)", () => {
    const twin = getGearEntry("AMP", 5)!;
    const pubDisplay = formatGearDisplay(twin, "real", "public");
    expect(pubDisplay.primaryName).toBe("TWIN RVB");
    expect(pubDisplay.secondaryLine).toContain("Based on:");

    const pubSkin = resolveEffectiveSkin(twin, { releaseMode: "public" });
    expect(pubSkin.family).toBe("classic");
    expect(pubSkin.skinId).toBe("classic-neutral");
    expect(pubSkin.typographyVibe.displayTitle).toBe("TWIN RVB");
    expect(pubSkin.typographyVibe.displayTitle.toLowerCase()).not.toContain("fender");
  });

  it("never alters parameter values when switching naming modes", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    const beforeParams = JSON.stringify(store.getState().activePreset.blocks.AMP.params);
    store.getState().setNamingMode("nux");
    store.getState().setNamingMode("both");
    store.getState().setNamingMode("real");
    const afterParams = JSON.stringify(store.getState().activePreset.blocks.AMP.params);

    expect(afterParams).toBe(beforeParams);
  });
});
