import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createBlankPreset, serializePresetToJson } from "@core/index";
import { MockDeviceAdapter } from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";
import { searchLiteTonePack, LiteToneEntry } from "@ui/components/light/LightMatchTonePanel";
import { validateImportedPatchJson } from "@ui/pwa/patchSharing";
import liteGuitars from "@data/guitars/lite-guitars.json";

describe("Phase 5: Light Extras, Lite Data Packs & Independent Flags", () => {
  it("bundles both owner PRS SE guitars in the small lite-guitars.json file", () => {
    const names = liteGuitars.guitars.map((g) => g.name);
    expect(names.some((n) => /PRS SE Mark Tremonti/i.test(n))).toBe(true);
    expect(names.some((n) => /PRS SE NF3/i.test(n))).toBe(true);
    expect(liteGuitars.guitars.length).toBeLessThanOrEqual(12);
  });

  it("performs typo-tolerant search over the Lite tone pack without embeddings", () => {
    const pack = JSON.parse(
      fs.readFileSync(path.resolve("public/tonedb-lite.json"), "utf8")
    ) as { entries: LiteToneEntry[] };
    expect(pack.entries.length).toBeGreaterThan(50);

    const typoHits = searchLiteTonePack(pack.entries, "metalica");
    expect(typoHits.some((e) => e.band === "Metallica")).toBe(true);

    const songOrArtistHits = searchLiteTonePack(pack.entries, "Kurt Cobain");
    expect(songOrArtistHits.some((e) => e.band === "Nirvana")).toBe(true);

    expect(searchLiteTonePack(pack.entries, "")).toHaveLength(0);
    expect(searchLiteTonePack(pack.entries, "Joe Satriani").some((e) => e.band === "Joe Satriani")).toBe(true);
    expect(searchLiteTonePack(pack.entries, "Steve Vai").some((e) => e.band === "Steve Vai")).toBe(true);
  });

  it("validates imported patch JSON with Zod PresetSchema", () => {
    const preset = createBlankPreset(2, "Shared Tone");
    const json = serializePresetToJson(preset);
    const parsed = validateImportedPatchJson(json);
    expect(parsed.name).toBe("Shared Tone");

    expect(() => validateImportedPatchJson('{"invalid": true}')).toThrow();
  });

  it("keeps the core editor fully usable when all light extras are toggled off", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    store.getState().toggleLightExtra("toneTweaker");
    store.getState().toggleLightExtra("guitarGate");
    store.getState().toggleLightExtra("matchTone");
    store.getState().toggleLightExtra("patchSharing");

    const flags = store.getState().lightExtrasEnabled;
    expect(flags.toneTweaker).toBe(false);
    expect(flags.guitarGate).toBe(false);
    expect(flags.matchTone).toBe(false);
    expect(flags.patchSharing).toBe(false);

    await store.getState().setParameter("AMP", "knob3", 66);
    expect(store.getState().activePreset.blocks.AMP.params.knob3).toBe(66);
  });
});
