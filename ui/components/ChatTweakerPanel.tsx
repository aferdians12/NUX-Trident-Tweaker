import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Info,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  Square,
  Undo2,
  X,
} from "lucide-react";
import {
  applySelectedDiffs,
  CloudProxyLlmProvider,
  ConversationTurnContext,
  getAiStatusBadgeText,
  LlmProvider,
  LocalLlmProvider,
  planToneWithLlm,
  TweakPreviewResult,
} from "@matching/index";
import { useEditorStore } from "@ui/store/useEditorStore";
import { GuitarGateBar } from "./GuitarGateBar";
import { useGuitarStore } from "../state/guitarStore";
import { applyGuitarCompensation } from "../../matching/guitar/compensate";
import { savePromptResultToOfflineDb } from "@data/index";

interface ChatTurn {
  id: string;
  prompt: string;
  preview: TweakPreviewResult;
  selectedDiffIndices: number[];
  status: "pending" | "applied" | "cancelled";
}

const QUICK_PROMPTS = [
  "Brighter",
  "More 80s chorus",
  "Less fizz",
  "Tighter low end",
  "More scooped mids",
  "Create me a Mark Tremonti heavy sound",
];

export const ChatTweakerPanel: React.FC = () => {
  const {
    activePreset,
    requestExternalPresetApply,
    undo,
    past,
    llmConfig,
    setLlmConfig,
    trainingOptIn,
  } = useEditorStore();

  useEffect(() => {
    if (llmConfig.mode !== "cloud") return;
    let cancelled = false;
    fetch(`${llmConfig.proxyBaseUrl.replace(/\/+$/, "")}/health`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { configuredVendors?: string[] } | null) => {
        if (cancelled || !data) return;
        const hasKey = (data.configuredVendors ?? []).includes(llmConfig.cloudVendor);
        if (hasKey !== llmConfig.hasCloudApiKey) {
          setLlmConfig({ hasCloudApiKey: hasKey });
        }
      })
      .catch(() => {
        // Proxy offline
      });
    return () => {
      cancelled = true;
    };
  }, [llmConfig.mode, llmConfig.cloudVendor, llmConfig.proxyBaseUrl, llmConfig.hasCloudApiKey, setLlmConfig]);

  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [progressStep, setProgressStep] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<ConversationTurnContext[]>([]);

  const abortRef = useRef<AbortController | null>(null);

  const activeProvider: LlmProvider | null = useMemo(() => {
    if (llmConfig.mode === "local") {
      return new LocalLlmProvider({
        endpoint: llmConfig.localEndpoint,
        model: llmConfig.localModel,
      });
    }
    if (llmConfig.mode === "cloud" && llmConfig.hasCloudApiKey) {
      return new CloudProxyLlmProvider({
        proxyBaseUrl: llmConfig.proxyBaseUrl,
        vendor: llmConfig.cloudVendor,
        model: llmConfig.cloudModel,
      });
    }
    return null;
  }, [llmConfig]);

  const statusBadge = getAiStatusBadgeText(llmConfig);

  const submitPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setErrorMsg(null);
    setLoading(true);
    setProgressStep("Routing intent...");
    setInput("");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const preview = await planToneWithLlm(trimmed, activePreset, {
        provider: activeProvider,
        experimentalUnverified: llmConfig.experimentalUnverified,
        history,
        signal: controller.signal,
        onProgress: (step) => setProgressStep(step),
      });

      if (preview.isUndoRequest) {
        if (past.length > 0) undo();
        setLoading(false);
        return;
      }

      // Automatically save every valid AI prompt tone result into the local offline user.db
      if (preview.valid && preview.diffs.length > 0) {
        savePromptResultToOfflineDb(
          {
            prompt: trimmed,
            title: trimmed.slice(0, 80),
            intent: preview.intent,
            provider: preview.providerUsed,
            confidence: preview.plan.confidence,
            summary: preview.plan.summary,
            presetSnapshot: preview.nextPreset as unknown as Record<string, unknown>,
            toolCalls: preview.plan.toolCalls as unknown as Array<Record<string, unknown>>,
            status: "pending_review",
          },
          llmConfig.proxyBaseUrl
        );
      }

      const turn: ChatTurn = {
        id: `turn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        prompt: trimmed,
        preview,
        selectedDiffIndices: preview.diffs.map((d) => d.index),
        status: "pending",
      };
      setTurns((prev) => [turn, ...prev]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
      setProgressStep("");
      abortRef.current = null;
    }
  };

  const handleToggleDiffCheckbox = (turnId: string, diffIdx: number) => {
    setTurns((prev) =>
      prev.map((t) => {
        if (t.id !== turnId || t.status !== "pending") return t;
        const exists = t.selectedDiffIndices.includes(diffIdx);
        return {
          ...t,
          selectedDiffIndices: exists
            ? t.selectedDiffIndices.filter((i) => i !== diffIdx)
            : [...t.selectedDiffIndices, diffIdx],
        };
      })
    );
  };

  const handleConfirm = async (turnId: string) => {
    const target = turns.find((t) => t.id === turnId);
    if (!target || target.status !== "pending") return;

    const basePreset = applySelectedDiffs(
      activePreset,
      target.preview,
      target.selectedDiffIndices
    );
    const { activeGuitar, applyCompensation } = useGuitarStore.getState();
    const finalPreset =
      applyCompensation && target.preview.intent === "CREATE_TONE"
        ? applyGuitarCompensation(basePreset, activeGuitar.profile).preset
        : basePreset;
    requestExternalPresetApply({
      preset: finalPreset,
      sourceLabel: "AI Search",
      writeToDevice: true,
      fromTweaker: true,
    });

    const appliedCalls = target.preview.diffs
      .filter((d) => target.selectedDiffIndices.includes(d.index))
      .map((d) => d.toolCall);

    setHistory((prev) => [{ prompt: target.prompt, appliedCalls }, ...prev].slice(0, 10));

    // Mark the saved offline DB entry as approved once user confirms & applies
    savePromptResultToOfflineDb(
      {
        prompt: target.prompt,
        title: target.prompt.slice(0, 80),
        intent: target.preview.intent,
        provider: target.preview.providerUsed,
        confidence: target.preview.plan.confidence,
        summary: target.preview.plan.summary,
        presetSnapshot: finalPreset as unknown as Record<string, unknown>,
        toolCalls: appliedCalls as unknown as Array<Record<string, unknown>>,
        status: "approved",
      },
      llmConfig.proxyBaseUrl
    );

    if (trainingOptIn) {
      void fetch(`${llmConfig.proxyBaseUrl}/api/training/log`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          timestamp: new Date().toISOString(),
          prompt: target.prompt,
          intent: target.preview.intent,
          toolCalls: appliedCalls,
        }),
      }).catch(() => {});
    }

    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, status: "applied" } : t))
    );
  };

  const handleCancelTurn = (turnId: string) => {
    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, status: "cancelled" } : t))
    );
  };

  return (
    <main className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 bg-[#12151B]">
      <div className="max-w-4xl mx-auto space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold text-[#F1F5F9] flex flex-wrap items-center gap-2">
              <MessageSquare className="w-5 h-5 text-violet-400" />
              <span>AI Search (Beta)</span>
              <span
                data-testid="ai-provider-status-badge"
                className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/35 text-violet-200"
              >
                {statusBadge}
              </span>
              <a
                href={
                  llmConfig.cloudVendor === "openai"
                    ? "https://platform.openai.com/docs/quickstart"
                    : llmConfig.cloudVendor === "claude"
                      ? "https://docs.anthropic.com/en/api/getting-started"
                      : "https://ai.google.dev/gemini-api/docs/api-key"
                }
                target="_blank"
                rel="noopener noreferrer"
                data-testid="chat-how-to-get-api-key-link"
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-sky-500/12 hover:bg-sky-500/20 border border-sky-400/30 text-sky-300 transition-colors"
                title="Open official API documentation to generate an API key"
              >
                <span>How to get API key</span>
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </h1>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Ask for relative tweaks (&ldquo;kurangi fizz sedikit&rdquo;, &ldquo;more scooped mids&rdquo;) or full artist tones (&ldquo;Mark Tremonti heavy sound&rdquo;). Every edit is Zod-validated and reversible.
            </p>
          </div>

          <button
            type="button"
            onClick={() => undo()}
            disabled={past.length === 0}
            className="px-3 py-1.5 rounded-md bg-[#1A202B] hover:bg-[#242C3B] border border-[#323C4D] text-xs text-[#E2E8F0] flex items-center gap-1.5 disabled:opacity-40"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Undo Last Edit ({past.length})</span>
          </button>
        </div>

        <GuitarGateBar contextLabel="AI Chat" compact />

        <div className="px-3.5 py-2 rounded-lg bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 flex items-center gap-2">
          <Info className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Tone edits and artist drafts are schema-validated approximations — never an exact clone. Untick any row you want to skip before clicking <strong>Confirm &amp; Apply</strong>.
          </span>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="px-3.5 py-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between"
          >
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              {errorMsg}
            </span>
            <button type="button" onClick={() => setErrorMsg(null)} className="underline ml-3">
              Dismiss
            </button>
          </div>
        )}

        {/* Prompt Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPrompt(input);
          }}
          className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3"
        >
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="Tone tweak prompt"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder='Try: "create me a Mark Tremonti heavy sound", "kurangi fizz sedikit", "more scooped mids"...'
              className="flex-1 px-3 py-2 rounded-lg bg-[#101318] border border-[#2C3545] text-sm text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-violet-400 disabled:opacity-50"
            />
            {!loading ? (
              <button
                type="submit"
                disabled={!input.trim()}
                className="px-4 py-2 rounded-lg bg-violet-500 hover:bg-violet-400 text-white font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-40"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Preview Diff</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white font-semibold text-xs flex items-center gap-1.5"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Cancel</span>
              </button>
            )}
          </div>

          {loading && (
            <div className="flex items-center gap-2 text-xs text-violet-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{progressStep || "Planning changes..."}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#8E98A8] mr-1 flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-violet-400" />
              Quick tweaks:
            </span>
            {QUICK_PROMPTS.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={loading}
                onClick={() => void submitPrompt(qp)}
                className="px-2.5 py-1 rounded-full bg-[#101318] hover:bg-violet-500/20 border border-[#2A3240] hover:border-violet-500/40 text-xs text-[#CBD5E1] hover:text-violet-200 transition-colors disabled:opacity-40"
              >
                {qp}
              </button>
            ))}
          </div>
        </form>

        {/* Empty State or Diff Preview History */}
        {turns.length === 0 ? (
          <div className="p-8 rounded-xl bg-[#161B22] border border-dashed border-[#2B3444] text-center space-y-1.5">
            <MessageSquare className="w-7 h-7 text-[#64748B] mx-auto" />
            <p className="text-sm font-medium text-[#CBD5E1]">Ready for tone tweaks or artist presets</p>
            <p className="text-xs text-[#8E98A8]">
              Works offline in English &amp; Indonesian via local RAG + schema-validated tools, or connect Ollama / Cloud LLM in Settings.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {turns.map((turn) => {
              const { preview } = turn;
              return (
                <article
                  key={turn.id}
                  data-testid="chat-diff-card"
                  className="p-4 rounded-xl bg-[#161B22] border border-[#262E3B] space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-[#F1F5F9]">
                      &ldquo;{turn.prompt}&rdquo;
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-[#101318] border border-[#2A3240] text-[#94A3B8] font-mono">
                        {preview.intent}
                      </span>
                      {turn.status === "applied" && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-medium">
                          Applied (Undoable)
                        </span>
                      )}
                      {turn.status === "cancelled" && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">
                          Cancelled
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#CBD5E1]">{preview.plan.summary}</p>

                  {preview.plan.whySummary && (
                    <div className="px-3 py-2 rounded-lg bg-[#101318] border border-[#232A36] text-xs text-[#94A3B8]">
                      <strong className="text-[#E2E8F0]">Why these settings: </strong>
                      {preview.plan.whySummary}
                    </div>
                  )}

                  {preview.fallbackNotice && (
                    <div className="px-3 py-1.5 rounded bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
                      {preview.fallbackNotice}
                    </div>
                  )}

                  {preview.plan.warnings.length > 0 && (
                    <div className="px-3 py-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>{preview.plan.warnings.join(" ")}</span>
                    </div>
                  )}

                  {/* Clarifying Question + Tappable Option Chips */}
                  {preview.plan.clarifyingQuestion &&
                    preview.plan.clarifyingOptions &&
                    preview.plan.clarifyingOptions.length > 0 && (
                      <div className="p-3 rounded-lg bg-violet-500/10 border border-violet-500/30 space-y-2">
                        <div className="text-xs font-medium text-violet-200">
                          {preview.plan.clarifyingQuestion}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {preview.plan.clarifyingOptions.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => void submitPrompt(opt)}
                              className="px-2.5 py-1 rounded-full bg-[#161B22] hover:bg-violet-500/25 border border-violet-500/40 text-xs text-violet-100 transition-colors"
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Per-Change Checkable Diff Table */}
                  {preview.diffs.length > 0 && (
                    <div className="rounded-lg border border-[#232A36] overflow-hidden">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#101318] text-[#8E98A8]">
                          <tr>
                            <th className="px-2.5 py-1.5 w-8">Apply</th>
                            <th className="px-3 py-1.5">Block / Control</th>
                            <th className="px-3 py-1.5">Before</th>
                            <th className="px-3 py-1.5">After</th>
                            <th className="px-3 py-1.5">Reason</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1E2532]">
                          {preview.diffs.map((d) => {
                            const checked = turn.selectedDiffIndices.includes(d.index);
                            return (
                              <tr
                                key={`${d.blockId}-${d.label}-${d.index}`}
                                className={checked ? "" : "opacity-45"}
                              >
                                <td className="px-2.5 py-1.5">
                                  <input
                                    type="checkbox"
                                    aria-label={`Apply ${d.label}`}
                                    checked={checked}
                                    disabled={turn.status !== "pending"}
                                    onChange={() => handleToggleDiffCheckbox(turn.id, d.index)}
                                  />
                                </td>
                                <td className="px-3 py-1.5 font-medium text-[#E2E8F0]">
                                  {d.label}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-[#94A3B8]">
                                  {d.fromDisplay}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-emerald-300 font-semibold">
                                  {d.toDisplay}
                                </td>
                                <td className="px-3 py-1.5 text-[#94A3B8]">{d.reason}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {turn.status === "pending" && preview.diffs.length > 0 && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={turn.selectedDiffIndices.length === 0}
                        onClick={() => void handleConfirm(turn.id)}
                        className="px-3.5 py-1.5 rounded-md bg-emerald-500 hover:bg-emerald-400 text-[#0B0F14] font-semibold text-xs flex items-center gap-1.5 transition-colors disabled:opacity-40"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>
                          Confirm &amp; Apply ({turn.selectedDiffIndices.length}/{preview.diffs.length})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelTurn(turn.id)}
                        className="px-3 py-1.5 rounded-md bg-[#1F2633] hover:bg-[#283142] border border-[#323C4D] text-xs text-[#CBD5E1] flex items-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
};
