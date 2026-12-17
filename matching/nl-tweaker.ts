import { z } from "zod";
import {
  applyValidatedParam,
  BLOCK_CATALOG,
  clonePreset,
  createBlankPreset,
  createDefaultBlockState,
  getGearEntry,
  getModelParameters,
  Preset,
  PresetSchema,
  SIGNAL_CHAIN_BLOCKS,
  SignalBlockId,
} from "@core/index";
import { RagMatch, retrieveArtistTones } from "@research/index";
import { resolveGearItem, resolveNearestTridentModel } from "./artist-preset-generator";
import {
  buildConstrainedToolSchema,
  LlmProvider,
  LlmProviderError,
} from "./llm-providers";
import { redactSecrets } from "./safe-fetch";

/**
 * Strict Function-Calling Tool Schema derived from the core schema.
 * No LLM or NL interpreter may mutate a preset except through these three tools.
 */
export const SetParameterToolCallSchema = z.object({
  tool: z.literal("setParameter"),
  args: z.object({
    blockId: z.enum(SIGNAL_CHAIN_BLOCKS),
    paramKey: z.string().min(1),
    value: z.number().finite(),
  }),
  reason: z.string().min(1),
});

export const SetModelToolCallSchema = z.object({
  tool: z.literal("setModel"),
  args: z.object({
    blockId: z.enum(SIGNAL_CHAIN_BLOCKS),
    modelId: z.number().int().min(0),
  }),
  reason: z.string().min(1),
});

export const ToggleBlockToolCallSchema = z.object({
  tool: z.literal("toggleBlock"),
  args: z.object({
    blockId: z.enum(SIGNAL_CHAIN_BLOCKS),
    enabled: z.boolean(),
  }),
  reason: z.string().min(1),
});

export const ToneToolCallSchema = z.discriminatedUnion("tool", [
  SetParameterToolCallSchema,
  SetModelToolCallSchema,
  ToggleBlockToolCallSchema,
]);

export type ToneToolCall = z.infer<typeof ToneToolCallSchema>;

export const ToneIntentSchema = z.enum(["TWEAK", "CREATE_TONE", "CHAT_UNCLEAR"]);
export type ToneIntent = z.infer<typeof ToneIntentSchema>;

export const ToneTweakPlanSchema = z.object({
  intent: ToneIntentSchema.default("TWEAK"),
  summary: z.string().min(1),
  suggestedName: z.string().optional(),
  confidence: z.enum(["HIGH", "MEDIUM", "LOW"]),
  confidenceNote: z.string().optional(),
  toolCalls: z.array(ToneToolCallSchema),
  warnings: z.array(z.string()).default([]),
  clarifyingQuestion: z.string().optional(),
  clarifyingOptions: z.array(z.string()).max(4).optional(),
  whySummary: z.string().optional(),
  disclaimer: z.string().min(1),
});

export type ToneTweakPlan = z.infer<typeof ToneTweakPlanSchema>;

export interface PresetDiffItem {
  index: number;
  blockId: SignalBlockId;
  kind: "param" | "model" | "bypass";
  label: string;
  fromDisplay: string;
  toDisplay: string;
  reason: string;
  toolCall: ToneToolCall;
}

export interface TweakPreviewResult {
  valid: boolean;
  intent: ToneIntent;
  plan: ToneTweakPlan;
  nextPreset: Preset;
  diffs: PresetDiffItem[];
  rejectedCalls: Array<{ call: ToneToolCall; error: string }>;
  providerUsed: string;
  fallbackNotice?: string;
  isUndoRequest?: boolean;
}

export interface ConversationTurnContext {
  prompt: string;
  appliedCalls: ToneToolCall[];
}

export interface TonePlanOptions {
  provider?: LlmProvider | null;
  experimentalUnverified?: boolean;
  history?: ConversationTurnContext[];
  signal?: AbortSignal;
  onProgress?: (step: string) => void;
}

export const TONE_TWEAK_TOOL_DECLARATIONS = [
  {
    name: "setParameter",
    description:
      "Adjust a single validated parameter on a NUX Trident block using its exact schema key (e.g. knob1..knob10) within [min, max].",
    parameters: {
      type: "object",
      properties: {
        blockId: { type: "string", enum: [...SIGNAL_CHAIN_BLOCKS] },
        paramKey: { type: "string" },
        value: { type: "number" },
      },
      required: ["blockId", "paramKey", "value"],
    },
  },
  {
    name: "setModel",
    description:
      "Select a verified NUX Trident model ID for a block from docs/protocol/models.json.",
    parameters: {
      type: "object",
      properties: {
        blockId: { type: "string", enum: [...SIGNAL_CHAIN_BLOCKS] },
        modelId: { type: "integer" },
      },
      required: ["blockId", "modelId"],
    },
  },
  {
    name: "toggleBlock",
    description: "Enable or bypass a NUX Trident signal chain block.",
    parameters: {
      type: "object",
      properties: {
        blockId: { type: "string", enum: [...SIGNAL_CHAIN_BLOCKS] },
        enabled: { type: "boolean" },
      },
      required: ["blockId", "enabled"],
    },
  },
] as const;

const DESCRIPTOR_TABLE_HINT = [
  "Descriptor hints (adapt to actual parameters present in schema):",
  "- brighter / lebih terang: AMP treble +10..20, presence +10..15, EQ 3.2kHz +10..15, CAB high-cut up",
  "- darker / warmer / lebih hangat: AMP treble -12..20, CAB high-cut down",
  "- less fizz / kurangi fizz: CAB high-cut down (-15..25), AMP presence/treble down (-10), EQ 6.4kHz cut (-15..20)",
  "- tighter low end / low lebih ketat: AMP bass down (-10..15), CAB low-cut up (+12..20), EQ 100Hz cut (-12..18), NG sensitivity up",
  "- scooped mids / mid di-scoop: AMP middle down (-18..28), EQ 400Hz & 800Hz cut (-16..24)",
  "- more mids / solo boost: AMP middle up (+12..20), EQ 800Hz up (+12..18)",
  "- more 80s chorus: enable MOD, select CE-2 or CE-1, moderate rate (~42), rich depth (~66)",
  "- shorter/longer delay: adjust DLY time/mix",
  "- relative amounts: 'a bit / sedikit' = ~10%, 'more / lebih' = ~20%, 'a lot / banyak' = ~35%",
].join("\n");

const DEFAULT_DISCLAIMER =
  "Tone edits and artist presets are schema-validated approximations — never an exact clone. Review the diff and confirm before applying.";

function findParamByLabel(
  preset: Preset,
  blockId: SignalBlockId,
  matchers: RegExp[]
): { key: string; label: string; current: number; min: number; max: number } | null {
  const block = preset.blocks[blockId];
  const specs = getModelParameters(blockId, block.modelId);
  for (const m of matchers) {
    const spec = specs.find((s) => m.test(s.label) && s.kind !== "toggle" && s.kind !== "select");
    if (spec) {
      return {
        key: spec.key,
        label: spec.label,
        current: block.params[spec.key] ?? spec.defaultValue,
        min: spec.min,
        max: spec.max,
      };
    }
  }
  return null;
}

function findModelIdByName(blockId: SignalBlockId, matcher: RegExp): number | null {
  const models = BLOCK_CATALOG[blockId].models;
  const hit = models.find((m) => matcher.test(m.name));
  return hit ? hit.id : null;
}

function clampInt(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Intent Router: classifies free-form English / Indonesian / typo-tolerant input into
 * TWEAK, CREATE_TONE, or CHAT_UNCLEAR, and detects relative magnitude & follow-ups.
 */
export function classifyToneIntent(
  prompt: string,
  history: ConversationTurnContext[] = []
): {
  intent: ToneIntent;
  relativeScale: number;
  ragMatches: RagMatch[];
  isUndoRequest: boolean;
  isFollowUpLess: boolean;
} {
  const lower = prompt.trim().toLowerCase();

  // Detect explicit undo follow-up
  if (/^(undo|undo that|batalkan|kembalikan|revert)$/i.test(lower)) {
    return {
      intent: "TWEAK",
      relativeScale: 1,
      ragMatches: [],
      isUndoRequest: true,
      isFollowUpLess: false,
    };
  }

  // Relative magnitude scale: "a bit / sedikit" -> 0.55 (~10%), default -> 1.0 (~20%), "a lot / banyak / sangat" -> 1.65 (~35%)
  let relativeScale = 1.0;
  if (/\b(a bit|slightly|little|sedikit|dikit|agak|tipis)\b/.test(lower)) {
    relativeScale = 0.55;
  } else if (/\b(a lot|much|way more|super|extreme|banyak|banget|sangat|ekstrem)\b/.test(lower)) {
    relativeScale = 1.65;
  }

  // Conversational follow-up ("a bit less", "kurangi lagi", "now make it heavier")
  const isFollowUpLess =
    history.length > 0 &&
    /\b(a bit less|less of that|tone it down|kurangi lagi|terlalu banyak|too much)\b/.test(lower);
  if (isFollowUpLess) {
    return {
      intent: "TWEAK",
      relativeScale,
      ragMatches: [],
      isUndoRequest: false,
      isFollowUpLess: true,
    };
  }

  // Check Local Tone Knowledge Base via typo-tolerant RAG
  const ragMatches = retrieveArtistTones(prompt, 3);
  const hasStrongArtistHit = ragMatches.length > 0 && ragMatches[0].score >= 28;

  const hasCreateVerb =
    /\b(create|build|make me|buatkan|bikin|bikinin|guitar tone|tone for|sound for|sound untuk|tone untuk|sound of|tone of|style of|sound|tone|preset|rig|intro|solo|riff|lagu)\b/.test(
      lower
    ) &&
    !/\b(brighter|darker|fizz|tighter|scoop|chorus|reverb|delay|gain|mids|bass|treble|lebih terang|kurangi)\b/.test(
      lower
    );

  const hasTweakCue =
    /\b(bright|brighter|terang|sparkle|chime|crisp|presence|treble|dark|darker|warm|warmer|hangat|fizz|fizzy|harsh|sizzle|tight|tighter|ketat|low end|mud|muddy|flub|boomy|scoop|scooped|mid|mids|solo boost|80s|chorus|gain|drive|heavier|heavy|berat|cleaner|clean up|bersih|reverb|ambient|spacious|hall|dry|delay|echo|shorter|longer|pendek|panjang|gate|noise gate|kurangi|tambah|naikkan|turunkan|bypass|matikan|nyalakan)\b/.test(
      lower
    );

  // If prompt names an artist/band/song OR explicitly asks for a tone/preset/intro/solo/riff
  if (hasStrongArtistHit || hasCreateVerb) {
    if (
      hasStrongArtistHit ||
      /\b(create|build|make me|buatkan|bikin|bikinin|guitar tone|tone for|sound for|sound untuk|tone untuk|sound of|tone of|style of|intro|solo|riff|lagu)\b/.test(
        lower
      )
    ) {
      return {
        intent: "CREATE_TONE",
        relativeScale,
        ragMatches,
        isUndoRequest: false,
        isFollowUpLess: false,
      };
    }
  }

  if (hasTweakCue) {
    return {
      intent: "TWEAK",
      relativeScale,
      ragMatches,
      isUndoRequest: false,
      isFollowUpLess: false,
    };
  }

  return {
    intent: "CHAT_UNCLEAR",
    relativeScale,
    ragMatches,
    isUndoRequest: false,
    isFollowUpLess: false,
  };
}

/**
 * Dry-run & validate a ToneTweakPlan against a preset clone, producing an exact diff
 * preview without mutating the original preset.
 */
export function previewTweakPlan(
  currentPreset: Preset,
  rawPlan: unknown,
  options?: { experimentalUnverified?: boolean; providerUsed?: string; fallbackNotice?: string }
): TweakPreviewResult {
  const plan = ToneTweakPlanSchema.parse(rawPlan);
  const isCreateTone = plan.intent === "CREATE_TONE";
  const next = isCreateTone
    ? createBlankPreset(currentPreset.slot, currentPreset.name)
    : clonePreset(currentPreset);
  if (isCreateTone) {
    // Compensate NUX Trident's aggressive Noise Gate curve (-25% on generated Sensitivity/Decay)
    next.blocks.NG.params.knob1 = 38;
    next.blocks.NG.params.knob2 = 38;
  }
  const diffs: PresetDiffItem[] = [];
  const rejectedCalls: Array<{ call: ToneToolCall; error: string }> = [];
  const allowUnverified = Boolean(options?.experimentalUnverified);
  const bypassDiffBlocks = new Set<SignalBlockId>();

  for (const call of plan.toolCalls) {
    try {
      if (call.tool === "toggleBlock") {
        const { blockId, enabled } = call.args;
        const prevEnabled = currentPreset.blocks[blockId].enabled;
        next.blocks[blockId].enabled = enabled;
        if (prevEnabled !== enabled) {
          bypassDiffBlocks.add(blockId);
          diffs.push({
            index: diffs.length,
            blockId,
            kind: "bypass",
            label: `${BLOCK_CATALOG[blockId].shortName} Power`,
            fromDisplay: prevEnabled ? "Active" : "Bypassed",
            toDisplay: enabled ? "Active" : "Bypassed",
            reason: call.reason,
            toolCall: call,
          });
        }
      } else if (call.tool === "setModel") {
        const { blockId, modelId } = call.args;
        const models = BLOCK_CATALOG[blockId].models;
        const nextModel = models.find((m) => m.id === modelId);
        if (!nextModel) {
          throw new Error(`Model ID ${modelId} does not exist in ${blockId} catalog`);
        }
        const prevModelId = currentPreset.blocks[blockId].modelId;
        const prevModel = models.find((m) => m.id === prevModelId);
        if (next.blocks[blockId].modelId !== modelId) {
          next.blocks[blockId] = createDefaultBlockState(
            blockId,
            modelId,
            next.blocks[blockId].enabled
          );
        }
        if (prevModelId !== modelId) {
          diffs.push({
            index: diffs.length,
            blockId,
            kind: "model",
            label: `${BLOCK_CATALOG[blockId].shortName} Model`,
            fromDisplay: prevModel ? prevModel.name : `#${prevModelId}`,
            toDisplay: nextModel.name,
            reason: call.reason,
            toolCall: call,
          });
        }
      } else if (call.tool === "setParameter") {
        const { blockId, paramKey, value } = call.args;
        const specs = getModelParameters(blockId, next.blocks[blockId].modelId);
        const spec = specs.find((s) => s.key === paramKey);
        if (!spec) {
          throw new Error(`Unknown parameter "${paramKey}" for ${blockId}`);
        }
        if (spec.confidence === "UNVERIFIED" && !allowUnverified) {
          throw new Error(
            `Skipped UNVERIFIED parameter "${spec.label}" on ${blockId} (enable Experimental mode in Settings to allow)`
          );
        }
        const prevVal = currentPreset.blocks[blockId].params[paramKey];
        const effectiveValue =
          isCreateTone && blockId === "NG" && (paramKey === "knob1" || paramKey === "knob2")
            ? Math.round(value * 0.75)
            : value;
        const applied = applyValidatedParam(next.blocks[blockId], paramKey, effectiveValue);
        next.blocks[blockId] = applied.nextBlock;
        if (prevVal !== applied.normalizedValue) {
          const unit = applied.spec.unit ? ` ${applied.spec.unit}` : "";
          diffs.push({
            index: diffs.length,
            blockId,
            kind: "param",
            label: `${BLOCK_CATALOG[blockId].shortName} ${applied.spec.label}`,
            fromDisplay: `${prevVal ?? applied.spec.defaultValue}${unit}`,
            toDisplay: `${applied.normalizedValue}${unit}`,
            reason: call.reason,
            toolCall: call,
          });
        }
      }
    } catch (err) {
      rejectedCalls.push({
        call,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (isCreateTone) {
    for (const blockId of SIGNAL_CHAIN_BLOCKS) {
      if (
        currentPreset.blocks[blockId].enabled &&
        !next.blocks[blockId].enabled &&
        !bypassDiffBlocks.has(blockId)
      ) {
        diffs.push({
          index: diffs.length,
          blockId,
          kind: "bypass",
          label: `${BLOCK_CATALOG[blockId].shortName} Power`,
          fromDisplay: "Active",
          toDisplay: "Bypassed",
          reason: "Bypassed leftover block from previous patch for clean generated tone",
          toolCall: {
            tool: "toggleBlock",
            args: { blockId, enabled: false },
            reason: "Bypassed leftover block from previous patch for clean generated tone",
          },
        });
      }
    }
  }

  if (plan.suggestedName) {
    const cleanSuggested = plan.suggestedName
      .replace(/[^\x20-\x7E]/g, "")
      .trim()
      .slice(0, 16);
    if (cleanSuggested) {
      next.name = cleanSuggested;
    }
  }

  const validatedNext = PresetSchema.parse(next);

  return {
    valid: rejectedCalls.length === 0,
    intent: plan.intent,
    plan,
    nextPreset: validatedNext,
    diffs,
    rejectedCalls,
    providerUsed: options?.providerUsed ?? "keyword",
    fallbackNotice: options?.fallbackNotice,
  };
}

/**
 * Apply ONLY the user-checked diffs from a TweakPreviewResult to a preset clone,
 * ensuring every partial confirmation remains 100% schema-valid.
 */
export function applySelectedDiffs(
  currentPreset: Preset,
  preview: TweakPreviewResult,
  selectedIndices: number[]
): Preset {
  const indexSet = new Set(selectedIndices);
  const selectedCalls = preview.diffs
    .filter((d) => indexSet.has(d.index))
    .map((d) => d.toolCall);

  const partial = previewTweakPlan(currentPreset, {
    ...preview.plan,
    toolCalls: selectedCalls,
  });
  return partial.nextPreset;
}

/**
 * Build a multi-block CREATE_TONE plan from a local RAG artist match (or LOW-confidence
 * general genre fallback when no entry exists in the knowledge base).
 */
function buildCreateTonePlanOffline(
  prompt: string,
  currentPreset: Preset,
  ragMatches: RagMatch[]
): ToneTweakPlan {
  const toolCalls: ToneToolCall[] = [];
  const lower = prompt.toLowerCase();

  if (ragMatches.length > 0) {
    const { entry, matchedEra, confidence } = ragMatches[0];
    const hints = matchedEra.settingsHints;

    // 1. Noise Gate
    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "NG", enabled: hints.gateThreshold >= 35 },
      reason: `Set noise gate for ${entry.artist}'s gain level`,
    });
    if (hints.gateThreshold >= 35) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "NG", paramKey: "knob1", value: hints.gateThreshold },
        reason: "Tighten noise gate threshold for palm mutes",
      });
    }

    // 2. Amp & Cab via gearMap.json
    const ampResolved = matchedEra.amps[0] ? resolveGearItem(matchedEra.amps[0], "amps") : null;
    const cabResolved = matchedEra.cabs[0] ? resolveGearItem(matchedEra.cabs[0], "cabs") : null;

    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "AMP", enabled: true },
      reason: `Engage amplifier block for ${entry.artist}`,
    });
    if (ampResolved) {
      toolCalls.push({
        tool: "setModel",
        args: { blockId: "AMP", modelId: ampResolved.tridentModelId },
        reason: `Select ${ampResolved.tridentModelName} (closest match to ${matchedEra.amps[0]})`,
      });
    }

    // Build a temporary preset with the chosen AMP model so we map real knob keys accurately
    const tempAmpBlock = createDefaultBlockState(
      "AMP",
      ampResolved ? ampResolved.tridentModelId : currentPreset.blocks.AMP.modelId,
      true
    );
    const tempPreset: Preset = {
      ...clonePreset(currentPreset),
      blocks: { ...currentPreset.blocks, AMP: tempAmpBlock },
    };

    const gainP = findParamByLabel(tempPreset, "AMP", [/gain/i, /drive/i, /normal/i]);
    if (gainP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: gainP.key, value: clampInt(hints.gain, gainP.min, gainP.max) },
        reason: `Dial ${entry.artist} saturation level`,
      });
    }
    const bassP = findParamByLabel(tempPreset, "AMP", [/bass/i]);
    if (bassP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: bassP.key, value: clampInt(hints.bass, bassP.min, bassP.max) },
        reason: "Shape low-end weight",
      });
    }
    const midP = findParamByLabel(tempPreset, "AMP", [/mid/i]);
    if (midP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: midP.key, value: clampInt(hints.middle, midP.min, midP.max) },
        reason: "Shape midrange voicing",
      });
    }
    const trebP = findParamByLabel(tempPreset, "AMP", [/treb/i, /tone/i]);
    if (trebP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: trebP.key, value: clampInt(hints.treble, trebP.min, trebP.max) },
        reason: "Dial top-end bite",
      });
    }
    const presP = findParamByLabel(tempPreset, "AMP", [/pres/i, /bright/i]);
    if (presP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: presP.key, value: clampInt(hints.presence, presP.min, presP.max) },
        reason: "Set upper-harmonic cut through the mix",
      });
    }

    // 3. Cabinet
    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "CAB", enabled: true },
      reason: "Enable speaker cabinet simulation",
    });
    if (cabResolved) {
      toolCalls.push({
        tool: "setModel",
        args: { blockId: "CAB", modelId: cabResolved.tridentModelId },
        reason: `Pair ${cabResolved.tridentModelName} (closest to ${matchedEra.cabs[0]})`,
      });
    }

    // 4. Boost / Drive pedal if listed
    const drivePedal = matchedEra.pedals.find((p) =>
      /screamer|boost|bluesbreaker|muff|drive|overdrive|katana/i.test(p)
    );
    if (drivePedal) {
      const bstRes = resolveGearItem(drivePedal, "pedals");
      if (bstRes && bstRes.tridentBlock === "BST") {
        toolCalls.push({
          tool: "toggleBlock",
          args: { blockId: "BST", enabled: true },
          reason: `Engage front-end boost (${drivePedal}) to tighten attack`,
        });
        toolCalls.push({
          tool: "setModel",
          args: { blockId: "BST", modelId: bstRes.tridentModelId },
          reason: `Use ${bstRes.tridentModelName} drive model`,
        });
      }
    }

    // 5. Post-Amp 7-Band EQ shaping
    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "EQ", enabled: true },
      reason: "Enable 7-band EQ to sculpt final tonal curve",
    });
    hints.eqCurve.forEach((val, idx) => {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "EQ", paramKey: `knob${idx + 1}`, value: val },
        reason: `Shape EQ band ${idx + 1} for ${entry.genre}`,
      });
    });

    // 6. Delay & Reverb
    if (hints.delayMix > 0) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "DLY", enabled: true },
        reason: "Add spatial delay depth",
      });
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "DLY", paramKey: "knob3", value: hints.delayMix },
        reason: "Set delay wet blend",
      });
    } else {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "DLY", enabled: false },
        reason: "Keep rhythm signal tight and dry without delay",
      });
    }

    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "RVB", enabled: hints.reverbMix > 0 },
      reason: hints.reverbMix > 0 ? "Add subtle studio ambience" : "Bypass reverb for tight dry attack",
    });
    if (hints.reverbMix > 0) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "RVB", paramKey: "knob1", value: hints.reverbMix },
        reason: "Set reverb mix level",
      });
    }

    const eraOptions =
      entry.eras.length > 1
        ? entry.eras.map((e) => `${entry.artist} — ${e.name}`)
        : undefined;

    return {
      intent: "CREATE_TONE",
      summary: `Draft ${entry.artist} (${matchedEra.name}) multi-block tone`,
      suggestedName: entry.artist.replace(/[^\x20-\x7E]/g, "").trim().slice(0, 16) || undefined,
      confidence,
      confidenceNote: `Matched from local tone knowledge base (${entry.genre})`,
      toolCalls,
      warnings: [],
      clarifyingQuestion: eraOptions
        ? `Want to switch ${entry.artist} era?`
        : undefined,
      clarifyingOptions: eraOptions,
      whySummary: `${entry.artist} (${matchedEra.name}) typically uses ${matchedEra.amps[0] ?? "high-headroom tube amp"} into ${matchedEra.cabs[0] ?? "4x12 cab"}${drivePedal ? ` tightened with ${drivePedal}` : ""}. Mapped to the closest NUX Trident models with matching EQ, gate, and ambience.`,
      disclaimer: DEFAULT_DISCLAIMER,
    };
  }

  // Fallback: artist/tone not in knowledge base -> LOW confidence general genre draft
  const isHeavy = /\b(heavy|metal|djent|chug|shred|high gain|keras|berat)\b/.test(lower);
  const isClean = /\b(clean|jazz|ambient|worship|bersih|jernih)\b/.test(lower);
  const ampId = isHeavy ? 16 : isClean ? 5 : 12; // DUAL RECT / TWIN RVB / BRIT 800
  const cabId = isHeavy ? 16 : isClean ? 5 : 10; // RECT 412 / TWIN 212 / GREEN 412

  toolCalls.push(
    { tool: "toggleBlock", args: { blockId: "AMP", enabled: true }, reason: "Enable amp block" },
    { tool: "setModel", args: { blockId: "AMP", modelId: ampId }, reason: "Select closest genre amp model" },
    { tool: "toggleBlock", args: { blockId: "CAB", enabled: true }, reason: "Enable paired speaker cabinet" },
    { tool: "setModel", args: { blockId: "CAB", modelId: cabId }, reason: "Pair matching speaker cabinet" },
    { tool: "toggleBlock", args: { blockId: "NG", enabled: isHeavy }, reason: isHeavy ? "Enable gate for high gain" : "Keep gate gentle" }
  );

  return {
    intent: "CREATE_TONE",
    summary: `General-knowledge draft preset for "${prompt}"`,
    suggestedName: isHeavy ? "AI Heavy" : isClean ? "AI Clean" : "AI Rock",
    confidence: "LOW",
    confidenceNote: "Confidence: LOW, based on general knowledge (artist not found in local tone KB)",
    toolCalls,
    warnings: [
      "Artist/tone not found in the local knowledge base — built a LOW-confidence starting approximation. Connect a Local/Cloud LLM or refine with follow-up tweaks.",
    ],
    whySummary: `Selected a ${isHeavy ? "modern high-gain" : isClean ? "high-headroom clean" : "classic rock crunch"} Trident amp + cab foundation as a starting point.`,
    disclaimer: DEFAULT_DISCLAIMER,
  };
}

/**
 * Deterministic offline natural-language tone interpreter supporting:
 * - Relative tweaks in English & Indonesian ("kurangi fizz sedikit", "more scooped mids", etc.)
 * - Multi-block CREATE_TONE via local BM25/fuzzy RAG ("Mark trimonti heavy sound")
 * - Conversational follow-ups ("a bit less", "undo that")
 * - Actionable clarifying questions with 2-4 tappable options when ambiguous
 */
export function interpretNaturalLanguageTweak(
  userPrompt: string,
  currentPreset: Preset,
  options?: { history?: ConversationTurnContext[]; experimentalUnverified?: boolean }
): TweakPreviewResult {
  const prompt = userPrompt.trim();
  const lower = prompt.toLowerCase();
  const routed = classifyToneIntent(prompt, options?.history);

  if (routed.isUndoRequest) {
    return {
      valid: true,
      intent: "TWEAK",
      plan: {
        intent: "TWEAK",
        summary: "Undo previous applied tweak",
        confidence: "HIGH",
        toolCalls: [],
        warnings: [],
        disclaimer: DEFAULT_DISCLAIMER,
      },
      nextPreset: clonePreset(currentPreset),
      diffs: [],
      rejectedCalls: [],
      providerUsed: "keyword",
      isUndoRequest: true,
    };
  }

  // CREATE_TONE flow via local RAG
  if (routed.intent === "CREATE_TONE") {
    const plan = buildCreateTonePlanOffline(prompt, currentPreset, routed.ragMatches);
    return previewTweakPlan(currentPreset, plan, {
      experimentalUnverified: options?.experimentalUnverified,
      providerUsed: routed.ragMatches.length > 0 ? "local-rag" : "keyword",
    });
  }

  // Conversational "a bit less" -> nudge previous parameter edits back halfway
  if (routed.isFollowUpLess && options?.history && options.history.length > 0) {
    const prevCalls = options.history[0].appliedCalls;
    const revertCalls: ToneToolCall[] = [];
    for (const c of prevCalls) {
      if (c.tool === "setParameter") {
        const cur = currentPreset.blocks[c.args.blockId].params[c.args.paramKey];
        if (typeof cur === "number") {
          const delta = Math.round(8 * routed.relativeScale);
          const nudged = clampInt(cur > 50 ? cur - delta : cur + delta, 0, 100);
          revertCalls.push({
            tool: "setParameter",
            args: { blockId: c.args.blockId, paramKey: c.args.paramKey, value: nudged },
            reason: "Dial back previous adjustment slightly",
          });
        }
      }
    }
    if (revertCalls.length > 0) {
      return previewTweakPlan(
        currentPreset,
        {
          intent: "TWEAK",
          summary: "Dialed back the previous tweak slightly",
          confidence: "MEDIUM",
          toolCalls: revertCalls,
          warnings: [],
          disclaimer: DEFAULT_DISCLAIMER,
        },
        { experimentalUnverified: options?.experimentalUnverified, providerUsed: "keyword" }
      );
    }
  }

  const toolCalls: ToneToolCall[] = [];
  const summaryParts: string[] = [];
  const scale = routed.relativeScale;

  // 1. Brighter / lebih terang
  if (/\b(bright|brighter|terang|sparkle|chime|crisp|airy|presence|more treble|tambah treble)\b/.test(lower)) {
    const treb = findParamByLabel(currentPreset, "AMP", [/treb/i, /tone/i]);
    if (treb) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: treb.key, value: clampInt(treb.current + 14 * scale, treb.min, treb.max) },
        reason: "Boost AMP treble for clearer upper-mid bite",
      });
    }
    const pres = findParamByLabel(currentPreset, "AMP", [/pres/i, /bright/i]);
    if (pres) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: pres.key, value: clampInt(pres.current + 12 * scale, pres.min, pres.max) },
        reason: "Add presence sheen on top end",
      });
    }
    if (!currentPreset.blocks.EQ.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "EQ", enabled: true },
        reason: "Enable 7-band EQ for upper-frequency lift",
      });
    }
    const eqHigh = currentPreset.blocks.EQ.params.knob6 ?? 50;
    toolCalls.push({
      tool: "setParameter",
      args: { blockId: "EQ", paramKey: "knob6", value: clampInt(eqHigh + 12 * scale, 0, 100) },
      reason: "Lift 3.2 kHz presence band for extra sparkle",
    });
    summaryParts.push("Brightened top end (AMP Treble/Presence + EQ 3.2 kHz)");
  }

  // 2. Darker / warmer / lebih hangat
  if (/\b(darker|warmer|warm|hangat|mellow|gelap|roll off highs)\b/.test(lower)) {
    const treb = findParamByLabel(currentPreset, "AMP", [/treb/i, /tone/i]);
    if (treb) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: treb.key, value: clampInt(treb.current - 14 * scale, treb.min, treb.max) },
        reason: "Soften AMP treble for a warmer top end",
      });
    }
    const highCut = findParamByLabel(currentPreset, "CAB", [/high\s*cut/i, /lpf/i, /knob 3/i]);
    if (highCut) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "CAB", paramKey: highCut.key, value: clampInt(highCut.current - 12 * scale, highCut.min, highCut.max) },
        reason: "Lower CAB high-cut to smooth upper harmonics",
      });
    }
    summaryParts.push("Warmed tone (reduced Treble & CAB high-cut)");
  }

  // 3. Less fizz / kurangi fizz
  if (/\b(fizz|fizzy|harsh|ice pick|sizzle|cempreng|kasar)\b/.test(lower)) {
    const highCut = findParamByLabel(currentPreset, "CAB", [/high\s*cut/i, /lpf/i, /knob 3/i]);
    if (highCut) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "CAB", paramKey: highCut.key, value: clampInt(highCut.current - 18 * scale, highCut.min, highCut.max) },
        reason: "Lower CAB high-cut to remove 5–8 kHz distortion fizz",
      });
    }
    const pres = findParamByLabel(currentPreset, "AMP", [/pres/i, /treb/i]);
    if (pres) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: pres.key, value: clampInt(pres.current - 10 * scale, pres.min, pres.max) },
        reason: "Tame upper presence harshness",
      });
    }
    if (!currentPreset.blocks.EQ.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "EQ", enabled: true },
        reason: "Enable EQ to notch top-end sizzle",
      });
    }
    const eq64 = currentPreset.blocks.EQ.params.knob7 ?? 50;
    toolCalls.push({
      tool: "setParameter",
      args: { blockId: "EQ", paramKey: "knob7", value: clampInt(eq64 - 18 * scale, 0, 100) },
      reason: "Cut 6.4 kHz band to tame fizzy overtones",
    });
    summaryParts.push("Reduced top-end fizz (CAB High Cut, Presence & EQ 6.4 kHz)");
  }

  // 4. Scooped mids / mid di-scoop
  if (/\b(scoop|scooped|kurangi mid|potong mid|less mids|v-shape)\b/.test(lower)) {
    const mid = findParamByLabel(currentPreset, "AMP", [/mid/i]);
    if (mid) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: mid.key, value: clampInt(mid.current - 20 * scale, mid.min, mid.max) },
        reason: "Scoop AMP midrange for modern heavy rhythm contour",
      });
    }
    if (!currentPreset.blocks.EQ.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "EQ", enabled: true },
        reason: "Enable 7-band EQ for precise mid scoop",
      });
    }
    const eq800 = currentPreset.blocks.EQ.params.knob4 ?? 50;
    toolCalls.push({
      tool: "setParameter",
      args: { blockId: "EQ", paramKey: "knob4", value: clampInt(eq800 - 18 * scale, 0, 100) },
      reason: "Cut 800 Hz midrange band",
    });
    summaryParts.push("Scooped midrange (AMP Middle + EQ 800 Hz cut)");
  }

  // 5. More mids / solo boost
  if (/\b(more mids|boost mids|tambah mid|solo boost|cut through)\b/.test(lower)) {
    const mid = findParamByLabel(currentPreset, "AMP", [/mid/i]);
    if (mid) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: mid.key, value: clampInt(mid.current + 16 * scale, mid.min, mid.max) },
        reason: "Push AMP midrange so leads cut through the mix",
      });
    }
    summaryParts.push("Boosted midrange for lead presence");
  }

  // 6. Tighter low end / low lebih ketat
  if (/\b(tight|tighter|ketat|low end|less mud|muddy|flub|boomy|chug|kurangi bass)\b/.test(lower)) {
    const bass = findParamByLabel(currentPreset, "AMP", [/bass/i]);
    if (bass) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: bass.key, value: clampInt(bass.current - 12 * scale, bass.min, bass.max) },
        reason: "Trim AMP bass before saturation to tighten palm mutes",
      });
    }
    const lowCut = findParamByLabel(currentPreset, "CAB", [/low\s*cut/i, /hpf/i, /knob 2/i]);
    if (lowCut) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "CAB", paramKey: lowCut.key, value: clampInt(lowCut.current + 16 * scale, lowCut.min, lowCut.max) },
        reason: "Raise CAB low-cut (HPF) to clean up sub-100 Hz rumble",
      });
    }
    if (!currentPreset.blocks.EQ.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "EQ", enabled: true },
        reason: "Enable EQ to tighten 100 Hz mud",
      });
    }
    const eq100 = currentPreset.blocks.EQ.params.knob1 ?? 50;
    toolCalls.push({
      tool: "setParameter",
      args: { blockId: "EQ", paramKey: "knob1", value: clampInt(eq100 - 14 * scale, 0, 100) },
      reason: "Attenuate 100 Hz band for tighter low-end punch",
    });
    summaryParts.push("Tightened low end (AMP Bass trim, CAB Low Cut, EQ 100 Hz cut)");
  }

  // 7. 80s chorus
  if (/\b(80s|chorus|lush|shimmering mod)\b/.test(lower)) {
    const chorusId = findModelIdByName("MOD", /ce-2|ce-1|st\.?chorus|sch-1|chorus/i);
    if (!currentPreset.blocks.MOD.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "MOD", enabled: true },
        reason: "Enable MOD block for 80s stereo chorus texture",
      });
    }
    if (chorusId !== null && currentPreset.blocks.MOD.modelId !== chorusId) {
      toolCalls.push({
        tool: "setModel",
        args: { blockId: "MOD", modelId: chorusId },
        reason: "Select classic analog chorus model for 80s shimmer",
      });
    }
    toolCalls.push(
      { tool: "setParameter", args: { blockId: "MOD", paramKey: "knob1", value: 44 }, reason: "Set lush medium-slow chorus rate" },
      { tool: "setParameter", args: { blockId: "MOD", paramKey: "knob2", value: 66 }, reason: "Set rich 80s chorus depth" }
    );
    summaryParts.push("Dialed in classic 80s Chorus on MOD block");
  }

  // 8. More gain / heavier / tambah gain
  if (/\b(more gain|heavier|more drive|crunchier|higher gain|tambah gain|lebih berat|lebih distorsi)\b/.test(lower)) {
    const gain = findParamByLabel(currentPreset, "AMP", [/gain/i, /drive/i, /normal/i]);
    if (gain) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: gain.key, value: clampInt(gain.current + 18 * scale, gain.min, gain.max) },
        reason: "Increase AMP gain for stronger saturation",
      });
    }
    summaryParts.push("Increased AMP gain");
  }

  // 9. Cleaner / less gain / kurangi gain
  if (/\b(less gain|cleaner|clean up|reduce gain|kurangi gain|lebih bersih)\b/.test(lower)) {
    const gain = findParamByLabel(currentPreset, "AMP", [/gain/i, /drive/i, /normal/i]);
    if (gain) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "AMP", paramKey: gain.key, value: clampInt(gain.current - 20 * scale, gain.min, gain.max) },
        reason: "Lower AMP gain for cleaner headroom",
      });
    }
    summaryParts.push("Lowered AMP gain for cleaner tone");
  }

  // 10. Delay shorter / longer / more delay
  if (/\b(delay|echo)\b/.test(lower)) {
    const timeP = findParamByLabel(currentPreset, "DLY", [/time/i, /knob 1/i]);
    const mixP = findParamByLabel(currentPreset, "DLY", [/mix/i, /level/i, /knob 3/i]);
    if (/\b(shorter|faster|pendek|cepat|slapback)\b/.test(lower) && timeP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "DLY", paramKey: timeP.key, value: clampInt(timeP.current - 20 * scale, timeP.min, timeP.max) },
        reason: "Shorten delay time for tighter repeats",
      });
      summaryParts.push("Shortened delay time");
    } else if (/\b(longer|slower|panjang|lambat)\b/.test(lower) && timeP) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "DLY", paramKey: timeP.key, value: clampInt(timeP.current + 20 * scale, timeP.min, timeP.max) },
        reason: "Lengthen delay time for wider repeats",
      });
      summaryParts.push("Lengthened delay time");
    } else if (mixP) {
      if (!currentPreset.blocks.DLY.enabled) {
        toolCalls.push({ tool: "toggleBlock", args: { blockId: "DLY", enabled: true }, reason: "Enable Delay block" });
      }
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "DLY", paramKey: mixP.key, value: clampInt(mixP.current + 16 * scale, mixP.min, mixP.max) },
        reason: "Increase delay mix",
      });
      summaryParts.push("Increased delay mix");
    }
  }

  // 11. Reverb / ambience / dry
  if (/\b(dry|no reverb|bypass reverb|turn off reverb|matikan reverb)\b/.test(lower)) {
    toolCalls.push({
      tool: "toggleBlock",
      args: { blockId: "RVB", enabled: false },
      reason: "Bypass Reverb for a tighter dry signal",
    });
    summaryParts.push("Bypassed Reverb");
  } else if (/\b(more reverb|tambah reverb|ambient|spacious|hall|bigger room)\b/.test(lower)) {
    if (!currentPreset.blocks.RVB.enabled) {
      toolCalls.push({
        tool: "toggleBlock",
        args: { blockId: "RVB", enabled: true },
        reason: "Enable Reverb block for spatial depth",
      });
    }
    const rvbMix = findParamByLabel(currentPreset, "RVB", [/mix/i, /level/i, /knob 1/i]);
    if (rvbMix) {
      toolCalls.push({
        tool: "setParameter",
        args: { blockId: "RVB", paramKey: rvbMix.key, value: clampInt(rvbMix.current + 18 * scale, rvbMix.min, rvbMix.max) },
        reason: "Increase Reverb mix for wider ambience",
      });
    }
    summaryParts.push("Increased Reverb ambience");
  }

  // Ambiguous / CHAT_UNCLEAR -> Ask ONE clarifying question with 3-4 tappable options!
  if (toolCalls.length === 0) {
    return previewTweakPlan(
      currentPreset,
      {
        intent: "CHAT_UNCLEAR",
        summary: `I need a quick clarification to dial in "${prompt}".`,
        confidence: "LOW",
        toolCalls: [],
        warnings: [
          "Request is ambiguous — pick one of the clarifying options below or mention a specific artist/effect.",
        ],
        clarifyingQuestion: "Which direction would you like to take this tone?",
        clarifyingOptions: [
          "Brighter & clearer",
          "Tighter low end & less fizz",
          "Heavier high-gain metal",
          "Mark Tremonti heavy sound",
        ],
        disclaimer: DEFAULT_DISCLAIMER,
      },
      { experimentalUnverified: options?.experimentalUnverified, providerUsed: "keyword" }
    );
  }

  const plan: ToneTweakPlan = {
    intent: "TWEAK",
    summary: summaryParts.join("; "),
    confidence: toolCalls.length >= 2 ? "HIGH" : "MEDIUM",
    toolCalls,
    warnings: [],
    disclaimer: DEFAULT_DISCLAIMER,
  };

  return previewTweakPlan(currentPreset, plan, {
    experimentalUnverified: options?.experimentalUnverified,
    providerUsed: "keyword",
  });
}

function selectRelevantBlocks(prompt: string, intent: ToneIntent): SignalBlockId[] {
  if (intent === "CREATE_TONE") {
    return ["NG", "BST", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB"];
  }
  const lower = prompt.toLowerCase();
  const blocks = new Set<SignalBlockId>(["AMP", "EQ"]);
  if (/cab|fizz|harsh|low end|tight|warm|dark/.test(lower)) blocks.add("CAB");
  if (/chorus|phaser|flang|vibe|trem|mod|80s/.test(lower)) blocks.add("MOD");
  if (/delay|echo|shorter|longer/.test(lower)) blocks.add("DLY");
  if (/reverb|ambient|hall|room|spring|dry/.test(lower)) blocks.add("RVB");
  if (/boost|drive|screamer|heavy|gain/.test(lower)) blocks.add("BST");
  if (/gate|tight|noise/.test(lower)) blocks.add("NG");
  return Array.from(blocks);
}

function formatModelCatalogLine(blockId: SignalBlockId): string {
  return BLOCK_CATALOG[blockId].models
    .map((m) => {
      const entry = getGearEntry(blockId, m.id);
      const real = entry?.realName && entry.realName !== m.name ? ` (${entry.realName})` : "";
      return `${m.id}:${m.name}${real}`;
    })
    .join(", ");
}

function buildCompactSchemaPrompt(
  preset: Preset,
  blocks: SignalBlockId[],
  ragMatches: RagMatch[],
  intent: ToneIntent = "TWEAK"
): string {
  const lines: string[] = [
    "You are TridentAI, a NUX Trident guitar tone planner.",
    "Respond ONLY with a single valid JSON object (no markdown, no prose) with this exact structure:",
    '{ "summary": "1-2 sentence tone description naming the chosen Amp, Cab, and Effects", "suggestedName": "Short<=16chars", "confidence": "HIGH"|"MEDIUM"|"LOW", "toolCalls": [ { "tool": "toggleBlock", "args": { "blockId": "AMP", "enabled": true }, "reason": "Enable amp" }, { "tool": "setModel", "args": { "blockId": "AMP", "modelId": 16 }, "reason": "Select amp" }, { "tool": "setParameter", "args": { "blockId": "AMP", "paramKey": "knob1", "value": 65 }, "reason": "Set gain" } ], "warnings": [] }',
    "Allowed tool objects in toolCalls: toggleBlock(args:{blockId,enabled}, reason), setModel(args:{blockId,modelId}, reason), setParameter(args:{blockId,paramKey,value}, reason). Never invent parameter keys or out-of-range values.",
    intent === "CREATE_TONE"
      ? "CREATE_TONE rules: Always emit setModel + toggleBlock for AMP and CAB, plus any needed BST/FX/MOD/DLY/RVB/NG blocks, BEFORE any setParameter calls on those blocks. If the artist/song uses gear not in NUX Trident, pick the closest-sounding Trident model from the catalog and note the approximation in summary/reason."
      : "TWEAK rules: Adjust only the blocks needed to fulfill the tweak request.",
    DESCRIPTOR_TABLE_HINT,
    "Current active blocks & real parameter schema:",
  ];

  for (const b of blocks) {
    const st = preset.blocks[b];
    const specs = getModelParameters(b, st.modelId);
    const paramDesc = specs
      .map((s) => `${s.key}(${s.label}:${st.params[s.key] ?? s.defaultValue} [${s.min}-${s.max}${s.unit}])`)
      .join(", ");
    lines.push(`- ${b} [enabled=${st.enabled}, modelId=${st.modelId}]: ${paramDesc}`);
  }

  if (ragMatches.length > 0) {
    const top = ragMatches[0];
    lines.push(
      `Retrieved artist tone KB: ${top.entry.artist} (${top.matchedEra.name}) — amps: ${top.matchedEra.amps.join(", ")}; cabs: ${top.matchedEra.cabs.join(", ")}; pedals: ${top.matchedEra.pedals.join(", ")}; hints: gain=${top.matchedEra.settingsHints.gain}, bass=${top.matchedEra.settingsHints.bass}, mid=${top.matchedEra.settingsHints.middle}, treb=${top.matchedEra.settingsHints.treble}.`
    );
  }

  if (intent === "CREATE_TONE" || ragMatches.length === 0) {
    // Always provide compact Trident model ID catalog (with real-world gear names) so the LLM picks exact AMP/CAB/FX/MOD/DLY/RVB models
    for (const blk of ["AMP", "CAB", "BST", "FX", "MOD", "DLY", "RVB"] as SignalBlockId[]) {
      lines.push(`Available Trident ${blk} models: ${formatModelCatalogLine(blk)}`);
    }
  }
  return lines.join("\n");
}

/**
 * Full async LLM-backed tone planner:
 * 1. Routes intent (TWEAK / CREATE_TONE / CHAT_UNCLEAR) + retrieves local RAG context.
 * 2. If a Local or Cloud LLM provider is configured, requests schema-constrained JSON
 *    with automatic 1x retry on invalid JSON/schema, and clamps/validates with Zod.
 * 3. If no provider is configured or the server is unreachable, falls back seamlessly to
 *    the local RAG + multilingual keyword engine with a clear notice.
 */
export async function planToneWithLlm(
  userPrompt: string,
  currentPreset: Preset,
  options: TonePlanOptions = {}
): Promise<TweakPreviewResult> {
  const routed = classifyToneIntent(userPrompt, options.history);

  if (routed.isUndoRequest) {
    return interpretNaturalLanguageTweak(userPrompt, currentPreset, options);
  }

  const provider = options.provider;
  if (!provider || provider.mode === "keyword") {
    if (routed.intent === "CREATE_TONE") {
      options.onProgress?.("Searching local tone knowledge base...");
      options.onProgress?.("Mapping gear to NUX Trident models...");
      options.onProgress?.("Building schema-validated draft preset...");
    }
    return interpretNaturalLanguageTweak(userPrompt, currentPreset, options);
  }

  const relevantBlocks = selectRelevantBlocks(userPrompt, routed.intent);
  const jsonSchema = buildConstrainedToolSchema(currentPreset, relevantBlocks);
  const systemPrompt = buildCompactSchemaPrompt(
    currentPreset,
    relevantBlocks,
    routed.ragMatches,
    routed.intent
  );

  if (routed.intent === "CREATE_TONE") {
    options.onProgress?.("Searching local tone knowledge base...");
  } else {
    options.onProgress?.(`Planning edits with ${provider.label}...`);
  }

  let lastValidationError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const promptWithFeedback =
      attempt === 0
        ? userPrompt
        : `${userPrompt}\n\nPrevious JSON output failed validation: ${lastValidationError}. Fix and return valid JSON using only listed parameter keys.`;

    try {
      const rawJson = await provider.completeJson({
        systemPrompt,
        userPrompt: promptWithFeedback,
        jsonSchema,
        signal: options.signal,
      });

      const parsedObj = JSON.parse(rawJson) as Record<string, unknown>;
      const rawCalls = Array.isArray(parsedObj.toolCalls) ? parsedObj.toolCalls : [];
      const returnedCalls = rawCalls.map((item) => {
        if (!item || typeof item !== "object") return item;
        const tc = item as Record<string, unknown>;
        const existingArgs =
          tc.args && typeof tc.args === "object" ? (tc.args as Record<string, unknown>) : null;
        const blockId = existingArgs?.blockId ?? existingArgs?.block ?? tc.blockId ?? tc.block;
        const reason =
          typeof tc.reason === "string" && tc.reason.trim().length > 0
            ? tc.reason.trim()
            : "AI tone setting";
        if (tc.tool === "toggleBlock") {
          return {
            tool: "toggleBlock",
            args: { blockId, enabled: existingArgs?.enabled ?? tc.enabled },
            reason,
          };
        }
        if (tc.tool === "setModel") {
          const rawModel = existingArgs?.modelId ?? existingArgs?.modelName ?? tc.modelId ?? tc.modelName;
          let resolvedModelId: unknown = rawModel;
          let resolvedReason = reason;
          if (typeof blockId === "string" && SIGNAL_CHAIN_BLOCKS.includes(blockId as SignalBlockId)) {
            const nearest = resolveNearestTridentModel(
              blockId as SignalBlockId,
              rawModel as string | number
            );
            if (nearest) {
              resolvedModelId = nearest.modelId;
              if (!nearest.exact) {
                resolvedReason = `${reason} (${nearest.note})`;
              }
            }
          }
          return {
            tool: "setModel",
            args: { blockId, modelId: resolvedModelId },
            reason: resolvedReason,
          };
        }
        if (tc.tool === "setParameter") {
          return {
            tool: "setParameter",
            args: {
              blockId,
              paramKey: existingArgs?.paramKey ?? existingArgs?.param ?? tc.paramKey ?? tc.param,
              value: existingArgs?.value ?? tc.value,
            },
            reason,
          };
        }
        return item;
      });
      const effectiveIntent =
        routed.intent === "CHAT_UNCLEAR" && returnedCalls.length > 0
          ? returnedCalls.length >= 3
            ? "CREATE_TONE"
            : "TWEAK"
          : routed.intent;
      const planInput = {
        intent: effectiveIntent,
        summary: typeof parsedObj.summary === "string" ? parsedObj.summary : "LLM tone adjustment",
        suggestedName:
          typeof parsedObj.suggestedName === "string"
            ? parsedObj.suggestedName
            : effectiveIntent === "CREATE_TONE"
              ? (routed.ragMatches[0]?.entry.artist ?? userPrompt.slice(0, 16))
              : undefined,
        confidence:
          parsedObj.confidence === "HIGH" || parsedObj.confidence === "MEDIUM" || parsedObj.confidence === "LOW"
            ? parsedObj.confidence
            : "MEDIUM",
        toolCalls: returnedCalls,
        warnings: Array.isArray(parsedObj.warnings) ? parsedObj.warnings : [],
        clarifyingQuestion:
          typeof parsedObj.clarifyingQuestion === "string" ? parsedObj.clarifyingQuestion : undefined,
        clarifyingOptions: Array.isArray(parsedObj.clarifyingOptions)
          ? parsedObj.clarifyingOptions.slice(0, 4)
          : undefined,
        disclaimer: DEFAULT_DISCLAIMER,
      };

      const preview = previewTweakPlan(currentPreset, planInput, {
        experimentalUnverified: options.experimentalUnverified,
        providerUsed: provider.label,
      });

      if (effectiveIntent !== "CHAT_UNCLEAR" && returnedCalls.length === 0) {
        if (attempt === 0) {
          lastValidationError =
            "toolCalls array was empty or missing. Return at least one valid toggleBlock, setModel, or setParameter call plus a non-empty summary.";
          continue;
        }
        const fallback = interpretNaturalLanguageTweak(userPrompt, currentPreset, options);
        return {
          ...fallback,
          fallbackNotice: `${provider.label} returned no actionable tone toolCalls. Local RAG/keyword engine took over.`,
        };
      }

      if (!preview.valid && attempt === 0) {
        lastValidationError = preview.rejectedCalls.map((r) => r.error).join("; ");
        continue;
      }
      return preview;
    } catch (err) {
      if (options.signal?.aborted) {
        throw new Error("Request cancelled.");
      }
      const msg = redactSecrets(err instanceof Error ? err.message : String(err));
      // JSON parse / Zod schema failure -> retry once with feedback
      if (attempt === 0 && /json|unexpected token|schema|zod|invalid model output/i.test(msg)) {
        lastValidationError = msg;
        continue;
      }
      // Classify reason clearly so UI badge & notice report what failed and which provider took over
      let reasonTag = "network/CORS error";
      if (err instanceof LlmProviderError) {
        const tagMap: Record<LlmProviderError["code"], string> = {
          no_api_key: "no API key",
          invalid_api_key: "invalid API key",
          rate_limit: "rate limit (429)",
          network_cors: "network/CORS error",
          invalid_model_output: "invalid model output",
        };
        reasonTag = tagMap[err.code];
      } else if (/json|unexpected token|schema|zod/i.test(msg)) {
        reasonTag = "invalid model output";
      } else if (/429|rate limit/i.test(msg)) {
        reasonTag = "rate limit (429)";
      } else if (/401|403|invalid.*key/i.test(msg)) {
        reasonTag = "invalid API key";
      } else if (/no api key/i.test(msg)) {
        reasonTag = "no API key";
      }

      const fallback = interpretNaturalLanguageTweak(userPrompt, currentPreset, options);
      return {
        ...fallback,
        providerUsed: `offline RAG/keyword (${provider.label}: ${reasonTag})`,
        fallbackNotice: `${provider.label} unavailable — ${reasonTag} (${msg}). Offline RAG/keyword engine took over.`,
      };
    }
  }

  return interpretNaturalLanguageTweak(userPrompt, currentPreset, options);
}
