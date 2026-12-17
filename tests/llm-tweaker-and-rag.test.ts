import { describe, expect, it } from "vitest";
import { createBlankPreset, PresetSchema } from "@core/index";
import { retrieveArtistTones } from "@research/index";
import {
  applySelectedDiffs,
  buildConstrainedToolSchema,
  classifyToneIntent,
  interpretNaturalLanguageTweak,
  LlmProvider,
  LocalLlmProvider,
  planToneWithLlm,
} from "@matching/index";

describe("Intent Router & Local RAG (/matching/nl-tweaker + /research/knowledge/rag)", () => {
  it("classifies TWEAK, CREATE_TONE, and CHAT_UNCLEAR including typos and Indonesian phrases", () => {
    expect(classifyToneIntent("brighter").intent).toBe("TWEAK");
    expect(classifyToneIntent("kurangi fizz sedikit").intent).toBe("TWEAK");
    expect(classifyToneIntent("kurangi fizz sedikit").relativeScale).toBeLessThan(0.7);
    expect(classifyToneIntent("more scooped mids").intent).toBe("TWEAK");

    // Typo-tolerant artist recognition: "Mark trimonti" -> Mark Tremonti
    const tremonti = classifyToneIntent("create me a Mark trimonti heavy sound");
    expect(tremonti.intent).toBe("CREATE_TONE");
    expect(tremonti.ragMatches[0].entry.artist).toBe("Mark Tremonti");

    expect(classifyToneIntent("buatkan tone Metallica rhythm").intent).toBe("CREATE_TONE");
    expect(classifyToneIntent("make it purple dinosaur").intent).toBe("CHAT_UNCLEAR");
  });

  it("retrieves artist tones from local KB with typo tolerance", () => {
    const hits = retrieveArtistTones("Mark trimonti heavy sound");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].entry.id).toBe("mark-tremonti");
    expect(hits[0].confidence).toBe("HIGH");
  });

  it("produces a multi-block draft preset for 'create me a Mark Tremonti heavy sound' and valid diffs for Indonesian/English tweaks", () => {
    const base = createBlankPreset(0, "CleanBase");

    const tremonti = interpretNaturalLanguageTweak("create me a Mark Tremonti heavy sound", base);
    expect(tremonti.valid).toBe(true);
    expect(tremonti.intent).toBe("CREATE_TONE");
    expect(tremonti.diffs.length).toBeGreaterThanOrEqual(5);
    expect(tremonti.plan.whySummary).toContain("Mark Tremonti");
    expect(() => PresetSchema.parse(tremonti.nextPreset)).not.toThrow();

    // Indonesian free-form tweak
    const fizz = interpretNaturalLanguageTweak("kurangi fizz sedikit", base);
    expect(fizz.valid).toBe(true);
    expect(fizz.diffs.length).toBeGreaterThanOrEqual(2);

    // Scooped mids
    const scoop = interpretNaturalLanguageTweak("more scooped mids", base);
    expect(scoop.valid).toBe(true);
    expect(scoop.diffs.some((d) => d.blockId === "EQ")).toBe(true);

    // Partial checkbox apply
    const partial = applySelectedDiffs(base, scoop, [scoop.diffs[0].index]);
    expect(() => PresetSchema.parse(partial)).not.toThrow();
  });

  it("returns LOW-confidence draft for unknown artist not in local KB and clarifying chips for vague input", () => {
    const base = createBlankPreset(0, "Base");

    const unknownArtist = interpretNaturalLanguageTweak("create me a Zorgblax 9000 heavy sound", base);
    expect(unknownArtist.intent).toBe("CREATE_TONE");
    expect(unknownArtist.plan.confidence).toBe("LOW");
    expect(unknownArtist.plan.confidenceNote?.toLowerCase()).toContain("general knowledge");

    const unclear = interpretNaturalLanguageTweak("make it purple dinosaur", base);
    expect(unclear.intent).toBe("CHAT_UNCLEAR");
    expect(unclear.plan.clarifyingQuestion).toBeTruthy();
    expect((unclear.plan.clarifyingOptions ?? []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("LLM Provider Abstraction, Constrained Schema, Retry & Fallback", () => {
  it("clamps out-of-range values, rejects unknown keys, and retries once on invalid JSON", async () => {
    const base = createBlankPreset(0, "LlmTest");
    let calls = 0;

    const mockProvider: LlmProvider = {
      mode: "local",
      label: "local (mock-3b)",
      async checkHealth() {
        return { available: true, badgeText: "AI: local (mock-3b)" };
      },
      async completeJson() {
        calls++;
        if (calls === 1) {
          return "{broken json from small model";
        }
        return JSON.stringify({
          summary: "Boosted treble and clamped extreme value",
          confidence: "HIGH",
          toolCalls: [
            {
              tool: "setParameter",
              args: { blockId: "AMP", paramKey: "knob5", value: 999 }, // clamped to 100
              reason: "Make brighter",
            },
          ],
        });
      },
    };

    const res = await planToneWithLlm("brighter", base, { provider: mockProvider });
    expect(calls).toBe(2); // Retried once automatically!
    expect(res.valid).toBe(true);
    expect(res.nextPreset.blocks.AMP.params.knob5).toBeLessThanOrEqual(100);
    expect(() => PresetSchema.parse(res.nextPreset)).not.toThrow();
  });

  it("falls back cleanly from Local LLM to offline RAG/keyword mode when Ollama server is down", async () => {
    const base = createBlankPreset(0, "FallbackTest");
    const unreachableFetch: typeof fetch = async () => {
      throw new Error("ECONNREFUSED 127.0.0.1:11434");
    };

    const localProvider = new LocalLlmProvider({
      endpoint: "http://localhost:11434",
      model: "qwen2.5:3b",
      fetchImpl: unreachableFetch,
    });

    const health = await localProvider.checkHealth();
    expect(health.available).toBe(false);
    expect(health.fixHint).toContain("Ollama");

    const res = await planToneWithLlm("kurangi fizz sedikit", base, { provider: localProvider });
    expect(res.valid).toBe(true);
    expect(res.diffs.length).toBeGreaterThan(0);
    expect(res.fallbackNotice).toContain("unavailable");
  });

  it("generates a compact constrained JSON Schema scoped to relevant blocks", () => {
    const base = createBlankPreset(0, "SchemaTest");
    const schema = buildConstrainedToolSchema(base, ["AMP", "EQ"]);
    expect(schema.type).toBe("object");
    expect(JSON.stringify(schema)).toContain("AMP");
    expect(JSON.stringify(schema)).toContain("EQ");
  });

  it("retries when LLM returns empty toolCalls and falls back to RAG/keyword engine instead of blank card", async () => {
    const base = createBlankPreset(0, "EmptyReplyTest");
    let calls = 0;
    const emptyProvider = {
      mode: "cloud" as const,
      label: "MockEmptyCloud",
      checkHealth: async () => ({ available: true, badgeText: "ok" }),
      completeJson: async (req: { systemPrompt: string }) => {
        calls += 1;
        expect(req.systemPrompt).toContain('"toolCalls"');
        expect(req.systemPrompt).toContain('"suggestedName"');
        return "{}";
      },
    };

    const res = await planToneWithLlm("create me a Mark Tremonti heavy sound", base, {
      provider: emptyProvider,
    });
    expect(calls).toBe(2);
    expect(res.diffs.length).toBeGreaterThan(0);
    expect(res.fallbackNotice).toContain("no actionable tone toolCalls");
  });

  it("CREATE_TONE starts from clean slate and bypasses leftover active blocks from previous patch", () => {
    const dirtyBase = createBlankPreset(0, "DirtyOldPatch");
    dirtyBase.blocks.FX.enabled = true;
    dirtyBase.blocks.MOD.enabled = true;
    dirtyBase.blocks.DLY.enabled = true;
    dirtyBase.blocks.DLY.params.knob1 = 99;
    dirtyBase.blocks.EQ.enabled = true;
    dirtyBase.blocks.EQ.params.knob1 = 95;
    dirtyBase.blocks.SR.enabled = true;

    const res = interpretNaturalLanguageTweak("create me a Mark Tremonti heavy sound", dirtyBase);
    expect(res.intent).toBe("CREATE_TONE");
    expect(res.nextPreset.blocks.FX.enabled).toBe(false);
    expect(res.nextPreset.blocks.MOD.enabled).toBe(false);
    expect(res.nextPreset.blocks.SR.enabled).toBe(false);
    // DLY and EQ are enabled by Tremonti's tone recipe, not dirtyBase's old knob values
    expect(res.nextPreset.blocks.EQ.params.knob1).not.toBe(95);
    expect(res.nextPreset.blocks.DLY.params.knob1).not.toBe(99);
    expect(res.diffs.some((d) => d.blockId === "FX" && d.kind === "bypass" && d.toDisplay === "Bypassed")).toBe(true);
  });

  it("normalizes flat LLM toolCalls (without args/reason) into valid ToneToolCalls", async () => {
    const base = createBlankPreset(0, "FlatTest");
    const flatProvider = {
      mode: "cloud" as const,
      label: "MockFlatGemini",
      checkHealth: async () => ({ available: true, badgeText: "ok" }),
      completeJson: async () =>
        JSON.stringify({
          summary: "Clean chorus tone",
          suggestedName: "My Sacrifice",
          confidence: "HIGH",
          toolCalls: [
            { tool: "toggleBlock", block: "AMP", enabled: true },
            { tool: "setModel", block: "AMP", modelId: 2 },
            { tool: "setParameter", block: "AMP", param: "knob2", value: 35 },
          ],
          warnings: [],
        }),
    };

    const res = await planToneWithLlm("mark tremonti clean guitar", base, {
      provider: flatProvider,
    });
    expect(res.valid).toBe(true);
    expect(res.providerUsed).toBe("MockFlatGemini");
    expect(res.nextPreset.blocks.AMP.params.knob2).toBe(35);
  });

  it("includes AMP, CAB, BST, FX, MOD, DLY, RVB catalogs with real names even when RAG matches exist", async () => {
    const base = createBlankPreset(0, "CatalogTest");
    let capturedPrompt = "";
    const spyProvider = {
      mode: "cloud" as const,
      label: "SpyCloud",
      checkHealth: async () => ({ available: true, badgeText: "ok" }),
      completeJson: async (req: { systemPrompt: string }) => {
        capturedPrompt = req.systemPrompt;
        return JSON.stringify({
          summary: "JC-120 clean with CE-1 chorus",
          suggestedName: "My Sacrifice",
          confidence: "HIGH",
          toolCalls: [
            { tool: "setModel", args: { blockId: "AMP", modelId: 1 }, reason: "JC-120 clean amp" },
          ],
          warnings: [],
        });
      },
    };

    await planToneWithLlm("mark tremonti clean guitar on my sacrifice", base, {
      provider: spyProvider,
    });
    expect(capturedPrompt).toContain("Available Trident AMP models:");
    expect(capturedPrompt).toContain("Available Trident CAB models:");
    expect(capturedPrompt).toContain("Available Trident MOD models:");
    expect(capturedPrompt).toContain("Available Trident FX models:");
    expect(capturedPrompt).toContain("Available Trident RVB models:");
    expect(capturedPrompt).toContain("Roland");
  });

  it("resolves non-Trident amp/pedal names from AI output to the nearest similar Trident model", async () => {
    const base = createBlankPreset(0, "NearestTest");
    const nonTridentProvider = {
      mode: "cloud" as const,
      label: "MockNearestCloud",
      checkHealth: async () => ({ available: true, badgeText: "ok" }),
      completeJson: async () =>
        JSON.stringify({
          summary: "Peavey 5150 high gain rhythm approximated on Trident",
          suggestedName: "5150 Rhythm",
          confidence: "MEDIUM",
          toolCalls: [
            { tool: "setModel", args: { blockId: "AMP", modelId: "Peavey 5150" as unknown as number }, reason: "High gain" },
            { tool: "setModel", args: { blockId: "BST", modelId: "Ibanez TS808" as unknown as number }, reason: "Tight boost" },
          ],
          warnings: [],
        }),
    };

    const res = await planToneWithLlm("create me a Peavey 5150 metal tone", base, {
      provider: nonTridentProvider,
    });
    expect(res.valid).toBe(true);
    expect(res.nextPreset.blocks.AMP.modelId).toBeGreaterThanOrEqual(1);
    expect(res.nextPreset.blocks.BST.modelId).toBeGreaterThanOrEqual(1);
    expect(res.diffs.some((d) => d.blockId === "AMP" && d.kind === "model")).toBe(true);
  });

  it("scales generated Noise Gate Sensitivity/Decay down by 25% in CREATE_TONE without affecting manual TWEAK", async () => {
    const base = createBlankPreset(0, "NgScaleTest");
    const ngProvider = {
      mode: "cloud" as const,
      label: "MockNgCloud",
      checkHealth: async () => ({ available: true, badgeText: "ok" }),
      completeJson: async () =>
        JSON.stringify({
          summary: "High-gain metal tone with Noise Gate",
          suggestedName: "Metal Gate",
          confidence: "HIGH",
          toolCalls: [
            { tool: "toggleBlock", args: { blockId: "NG", enabled: true }, reason: "Enable gate" },
            { tool: "setParameter", args: { blockId: "NG", paramKey: "knob1", value: 60 }, reason: "Gate sens" },
            { tool: "setParameter", args: { blockId: "NG", paramKey: "knob2", value: 40 }, reason: "Gate decay" },
          ],
          warnings: [],
        }),
    };

    const created = await planToneWithLlm("create me a tight metal tone", base, {
      provider: ngProvider,
    });
    expect(created.nextPreset.blocks.NG.params.knob1).toBe(45); // 60 * 0.75
    expect(created.nextPreset.blocks.NG.params.knob2).toBe(30); // 40 * 0.75

    // Explicit TWEAK keeps exact requested value
    const tweaked = await planToneWithLlm("reduce noise gate sensitivity", base, {
      provider: {
        ...ngProvider,
        completeJson: async () =>
          JSON.stringify({
            summary: "Tweak gate",
            confidence: "HIGH",
            toolCalls: [
              { tool: "setParameter", args: { blockId: "NG", paramKey: "knob1", value: 60 }, reason: "Exact tweak" },
            ],
            warnings: [],
          }),
      },
    });
    expect(tweaked.nextPreset.blocks.NG.params.knob1).toBe(60);
  });
});
