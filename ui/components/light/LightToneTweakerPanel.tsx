import React, { useEffect, useState } from "react";
import { Check, MessageSquare, Sparkles, Undo2 } from "lucide-react";
import { clonePreset, Preset, SignalBlockId } from "@core/index";
import { getPlatformFlags } from "@config/platform.android";
import { useEditorStore } from "@ui/store/useEditorStore";
import { recordExtraLoadCost } from "@ui/store/perfMetrics";
import {
  LightGuitarPickerModal,
  useGuitarSelection,
  LightGuitarGateBar,
  LiteGuitarSelection,
} from "./LightGuitarGateBar";

interface LightTweakChange {
  blockId: SignalBlockId;
  paramKey: string;
  label: string;
  from: number;
  to: number;
}

interface LightTweakPreview {
  prompt: string;
  summary: string;
  changes: LightTweakChange[];
  nextPreset: Preset;
}

const QUICK_CHIPS = [
  "More gain & punch",
  "Brighter & tighter low end",
  "Warm blues lead",
  "Ambient delay & reverb",
  "Clean chorus",
];

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * Offline keyword-mode tweaker + capped guitar compensation (no local LLM, no embeddings).
 */
function buildKeywordTweakPreview(
  basePreset: Preset,
  prompt: string,
  guitarSel: LiteGuitarSelection | null,
  guitarGateEnabled: boolean
): LightTweakPreview {
  const next = clonePreset(basePreset);
  const lower = prompt.toLowerCase();
  const changes: LightTweakChange[] = [];

  const setP = (blockId: SignalBlockId, paramKey: string, label: string, nextVal: number) => {
    const blk = next.blocks[blockId];
    if (!blk || typeof blk.params[paramKey] !== "number") return;
    const clamped = clamp100(nextVal);
    const prev = blk.params[paramKey];
    if (clamped !== prev) {
      blk.params[paramKey] = clamped;
      changes.push({ blockId, paramKey, label, from: prev, to: clamped });
    }
  };

  if (/gain|heavy|metal|punch|drive|crunch/.test(lower)) {
    setP("AMP", "knob3", "Amp Gain", (next.blocks.AMP.params.knob3 ?? 50) + 18);
    next.blocks.BST.enabled = true;
    setP("BST", "knob1", "Boost Drive", (next.blocks.BST.params.knob1 ?? 40) + 15);
  }
  if (/bright|tight|cut|scoop|clear/.test(lower)) {
    setP("AMP", "knob6", "Amp Treble", (next.blocks.AMP.params.knob6 ?? 50) + 12);
    setP("AMP", "knob4", "Amp Bass", (next.blocks.AMP.params.knob4 ?? 50) - 10);
  }
  if (/warm|blues|smooth|fat|lead/.test(lower)) {
    setP("AMP", "knob5", "Amp Middle", (next.blocks.AMP.params.knob5 ?? 50) + 12);
    setP("AMP", "knob6", "Amp Treble", (next.blocks.AMP.params.knob6 ?? 50) - 6);
  }
  if (/delay|reverb|ambient|space|wet/.test(lower)) {
    next.blocks.DLY.enabled = true;
    next.blocks.RVB.enabled = true;
    setP("DLY", "knob3", "Delay Mix", (next.blocks.DLY.params.knob3 ?? 30) + 15);
    setP("RVB", "knob3", "Reverb Mix", (next.blocks.RVB.params.knob3 ?? 25) + 15);
  }
  if (/clean|chorus|sparkle/.test(lower)) {
    setP("AMP", "knob3", "Amp Gain", Math.min(35, next.blocks.AMP.params.knob3 ?? 40));
    next.blocks.MOD.enabled = true;
  }

  // Fallback gentle polish if no keyword matched
  if (changes.length === 0) {
    setP("AMP", "knob3", "Amp Gain", (next.blocks.AMP.params.knob3 ?? 50) + 6);
    setP("AMP", "knob5", "Amp Middle", (next.blocks.AMP.params.knob5 ?? 50) + 4);
  }

  // Capped guitar compensation (toggleable)
  if (guitarGateEnabled && guitarSel && !guitarSel.skipped && guitarSel.applyCompensation) {
    const comp = guitarSel.guitar.compensation;
    setP("AMP", "knob3", "Amp Gain (Guitar Comp)", (next.blocks.AMP.params.knob3 ?? 50) + comp.gainDelta);
    setP("AMP", "knob4", "Amp Bass (Guitar Comp)", (next.blocks.AMP.params.knob4 ?? 50) + comp.bassDelta);
    setP("AMP", "knob6", "Amp Treble (Guitar Comp)", (next.blocks.AMP.params.knob6 ?? 50) + comp.trebleDelta);
  }

  return {
    prompt,
    summary: `Keyword mode (${changes.length} parameter change${changes.length === 1 ? "" : "s"})`,
    changes,
    nextPreset: next,
  };
}

interface LightToneTweakerPanelProps {
  guitarGateEnabled?: boolean;
}

export const LightToneTweakerPanel: React.FC<LightToneTweakerPanelProps> = ({
  guitarGateEnabled = true,
}) => {
  const isAndroid = getPlatformFlags().target === "android";
  const { activePreset, requestExternalPresetApply, undo, past } = useEditorStore();
  const [input, setInput] = useState("");
  const [preview, setPreview] = useState<LightTweakPreview | null>(null);
  const [guitarSel, setGuitarSel] = useGuitarSelection();
  const [loadInfo, setLoadInfo] = useState<string | null>(null);

  useEffect(() => {
    const t0 = performance.now();
    const rep = recordExtraLoadCost("light-tone-tweaker", t0);
    setLoadInfo(`${rep.loadMs} ms${rep.heapMb ? ` Â· ${rep.heapMb} MB heap` : ""}`);
  }, []);

  const handleGenerate = (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed) return;
    setPreview(buildKeywordTweakPreview(activePreset, trimmed, guitarSel, guitarGateEnabled));
  };

  const handleConfirmApply = async () => {
    if (!preview) return;
    requestExternalPresetApply({
      preset: preview.nextPreset,
      sourceLabel: "AI Search",
      writeToDevice: true,
      fromTweaker: true,
    });
    setPreview(null);
  };

  return (
    <div
      data-testid="light-tone-tweaker-panel"
      className="flex-1 overflow-y-auto p-3.5 lg:p-5 max-w-2xl w-full mx-auto space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-violet-300" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">AI Search (Beta)</h2>
        </div>
        <div className="flex items-center gap-2">
          {!isAndroid && loadInfo && (
            <span className="text-[10px] font-mono text-[#64748B]">{loadInfo}</span>
          )}
          <span className="px-2 py-0.5 rounded bg-violet-500/15 border border-violet-500/35 text-[10px] text-violet-200">
            Offline Keyword Mode
          </span>
        </div>
      </div>

      {guitarGateEnabled && (
        guitarSel ? (
          <LightGuitarGateBar value={guitarSel} onChange={setGuitarSel} />
        ) : (
          <LightGuitarPickerModal onSelect={setGuitarSel} />
        )
      )}

      {/* Quick Chips */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => {
              setInput(chip);
              handleGenerate(chip);
            }}
            className="min-h-[40px] px-3 py-1 rounded-full bg-[#191E28] hover:bg-[#232A38] border border-white/[0.1] text-xs text-[#E2E8F0]"
          >
            {chip}
          </button>
        ))}
      </div>

      {/* Chat Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleGenerate(input);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Describe tweak (e.g. brighter & tighter)..."
          className="flex-1 min-h-[44px] px-3 rounded-lg bg-[#0D1016] border border-white/[0.12] text-xs text-[#F8FAFC] focus:outline-none focus:border-violet-400"
        />
        <button
          type="submit"
          className="min-h-[44px] px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Preview</span>
        </button>
      </form>

      {/* Diff Preview + Confirm & Apply + Undo */}
      {preview && (
        <div
          data-testid="light-tweak-diff"
          className="p-3.5 rounded-xl bg-[#161A23] border border-violet-500/35 space-y-2.5 text-xs"
        >
          <div className="font-semibold text-violet-200">{preview.summary}</div>
          <ul className="space-y-1 font-mono text-[11px]">
            {preview.changes.map((c, idx) => (
              <li key={idx} className="flex items-center justify-between text-[#CBD5E1]">
                <span>
                  {c.blockId} Â· {c.label}
                </span>
                <span>
                  {c.from} â†’ <strong className="text-emerald-300">{c.to}</strong>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              data-testid="light-tweak-apply-btn"
              onClick={() => void handleConfirmApply()}
              className="min-h-[44px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Confirm &amp; Apply</span>
            </button>
            <button
              type="button"
              disabled={past.length === 0}
              onClick={undo}
              className="min-h-[44px] px-3 rounded-lg bg-[#1F242E] hover:bg-[#2A303D] border border-white/[0.1] text-[#E2E8F0] flex items-center gap-1.5 disabled:opacity-40"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
