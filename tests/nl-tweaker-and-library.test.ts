import { describe, expect, it } from "vitest";
import {
  createBlankPreset,
  PresetLibraryStore,
  PresetSchema,
} from "@core/index";
import {
  interpretNaturalLanguageTweak,
  previewTweakPlan,
} from "@matching/index";
import { createEditorStore } from "@ui/store/useEditorStore";
import { MockDeviceAdapter } from "@device/index";

describe("Natural-Language Function-Calling Tweaker (/matching/nl-tweaker)", () => {
  it("translates common tone requests into schema-validated tool calls with diff preview", () => {
    const base = createBlankPreset(0, "BaseTone");
    base.blocks.MOD.enabled = false;

    const preview = interpretNaturalLanguageTweak("more 80s chorus and brighter", base);
    expect(preview.valid).toBe(true);
    expect(preview.plan.confidence).toBe("HIGH");
    expect(preview.plan.toolCalls.length).toBeGreaterThanOrEqual(3);
    expect(preview.diffs.length).toBeGreaterThanOrEqual(3);

    // Dry-run must NOT mutate the original preset
    expect(base.blocks.MOD.enabled).toBe(false);
    expect(preview.nextPreset.blocks.MOD.enabled).toBe(true);
    expect(() => PresetSchema.parse(preview.nextPreset)).not.toThrow();
  });

  it("handles 'less fizz' and 'tighter low end' safely", () => {
    const base = createBlankPreset(0, "HighGain");
    const preview = interpretNaturalLanguageTweak("less fizz and tighter low end", base);
    expect(preview.valid).toBe(true);
    expect(preview.diffs.some((d) => d.blockId === "CAB")).toBe(true);
    expect(preview.diffs.some((d) => d.blockId === "EQ")).toBe(true);
  });

  it("rejects invalid/hallucinated model IDs or parameter keys in raw LLM tool plans", () => {
    const base = createBlankPreset(0, "SafeCheck");
    const preview = previewTweakPlan(base, {
      summary: "Bad LLM output",
      confidence: "HIGH",
      toolCalls: [
        {
          tool: "setModel",
          args: { blockId: "AMP", modelId: 9999 },
          reason: "Invented model",
        },
        {
          tool: "setParameter",
          args: { blockId: "AMP", paramKey: "nonexistentKnob", value: 50 },
          reason: "Invented knob",
        },
      ],
      warnings: [],
      disclaimer: "Test",
    });

    expect(preview.valid).toBe(false);
    expect(preview.rejectedCalls.length).toBe(2);
    expect(preview.diffs.length).toBe(0);
  });

  it("flags ambiguous prompts with LOW confidence and makes confirmed edits reversible via Undo", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    const before = store.getState().activePreset;
    const ambiguous = interpretNaturalLanguageTweak("make it purple dinosaur", before);
    expect(ambiguous.plan.confidence).toBe("LOW");
    expect(ambiguous.plan.warnings.length).toBeGreaterThan(0);

    const tweak = interpretNaturalLanguageTweak("more 80s chorus", before);
    await store.getState().applyGeneratedPreset(tweak.nextPreset, false);
    expect(store.getState().activePreset.blocks.MOD.enabled).toBe(true);

    // Reversible via Undo
    store.getState().undo();
    expect(store.getState().activePreset.blocks.MOD.enabled).toBe(before.blocks.MOD.enabled);
  });
});

describe("Preset Library Store (/core/library)", () => {
  it("supports save, favorites, tags, version history, and JSON export/import", () => {
    const lib = new PresetLibraryStore({ persist: false });
    const p1 = createBlankPreset(0, "StudioClean");
    p1.patchLevel = 55;

    const entry = lib.savePreset({
      preset: p1,
      name: "Studio Clean",
      tags: ["clean", "strat"],
      notes: "Neck pickup",
    });
    expect(entry.versions.length).toBe(1);
    expect(lib.list({ tag: "strat" }).length).toBe(1);

    // Toggle favorite
    lib.toggleFavorite(entry.id);
    expect(lib.list({ favoritesOnly: true }).length).toBe(1);

    // Save v2
    const p2 = createBlankPreset(0, "StudioCleanV2");
    p2.patchLevel = 65;
    const updated = lib.savePreset({
      preset: p2,
      existingEntryId: entry.id,
      versionNote: "Brighter chorus",
    });
    expect(updated.versions.length).toBe(2);

    // Restore v1 preset
    const v1Id = updated.versions[1].versionId;
    const restoredV1 = lib.getVersionPreset(entry.id, v1Id);
    expect(restoredV1?.patchLevel).toBe(55);

    // Export and import into a fresh library instance
    const json = lib.exportBundleJson();
    const lib2 = new PresetLibraryStore({ persist: false });
    const res = lib2.importBundleJson(json);
    expect(res.importedCount).toBe(1);
    expect(lib2.list()[0].name).toBe("Studio Clean");
    expect(lib2.list()[0].versions.length).toBe(2);
  });
});
