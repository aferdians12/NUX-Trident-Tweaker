import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Check, HelpCircle } from "lucide-react";
import { PickupIcon } from "./PickupIcon";
import ownerProfile from "../../data/seed/owner-guitars.profile.json";
import {
  resolveGuitar,
  searchPickupsMini,
  type GuitarCatalogEntry,
  type PickupCatalogEntry,
  type ResolveGuitarResult,
} from "../../matching/guitar/resolveGuitar";
import {
  advancePickupQuestionnaire,
  type QuestionnaireQuestion,
  type QuestionnaireState,
} from "../../matching/guitar/questionnaire";
import {
  getGuitarCatalog,
  getPickupCatalog,
  useGuitarStore,
} from "../state/guitarStore";

interface GuitarGateBarProps {
  contextLabel?: string;
  compact?: boolean;
}

export const GuitarGateBar: React.FC<GuitarGateBarProps> = ({ contextLabel, compact = false }) => {
  const {
    activeGuitar,
    applyCompensation,
    ownerHints,
    ownerGuitarsImportedToDb,
    setApplyCompensation,
    selectCatalogGuitar,
    setCustomProfile,
    selectOwnerGuitarById,
    markOwnerGuitarsImported,
  } = useGuitarStore();

  const catalog = useMemo(() => getGuitarCatalog(), []);
  const pickups = useMemo(() => getPickupCatalog(), []);

  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [resolution, setResolution] = useState<ResolveGuitarResult | null>(null);
  const [selectedPosition, setSelectedPosition] = useState<string>(
    activeGuitar.profile.selectedPosition ?? "bridge"
  );
  const [selectedMode, setSelectedMode] = useState<string>("");
  const [swapQuery, setSwapQuery] = useState("");
  const [swappedPickup, setSwappedPickup] = useState<PickupCatalogEntry | null>(null);
  const [qState, setQState] = useState<QuestionnaireState | null>(null);
  const [qCurrent, setQCurrent] = useState<QuestionnaireQuestion | null>(null);

  const pickupHits = useMemo(
    () => (swapQuery.trim().length >= 2 ? searchPickupsMini(swapQuery, pickups, 4) : []),
    [swapQuery, pickups]
  );

  const handleSearch = (e?: React.FormEvent) => {
    e?.preventDefault();
    const res = resolveGuitar(query, catalog, ownerHints);
    setResolution(res);
    if (res.status === "questionnaire") {
      setQState(res.state);
      setQCurrent(res.currentQuestion);
    } else if (res.status === "resolved") {
      setQState(null);
      setQCurrent(null);
      const pos = res.selectorOptions[0] ?? "bridge";
      setSelectedPosition(pos);
      setSelectedMode("");
      selectCatalogGuitar(res.guitar, {
        selectedPosition: pos,
        swappedPickup,
      });
    }
  };

  const handlePickChoice = (guitarId: string, variantLabel?: string) => {
    const g = catalog.find((item) => item.id === guitarId);
    if (!g) return;
    setResolution({
      status: "resolved",
      guitar: g,
      activeVariant: g.variants[0] ?? null,
      selectorOptions: ["bridge", "neck", "middle", "neck+bridge"],
      coilSplitModes: (g.alternatePickupConfigs ?? []).map((c) => c.name),
      supportsSwappedPickups: true,
      ownerProfileMatched: false,
    });
    selectCatalogGuitar(g, {
      selectedPosition,
      variantLabel,
      swappedPickup,
    });
  };

  const handleQuestionnaireAnswer = (answer: string) => {
    if (!qState) return;
    const step = advancePickupQuestionnaire(qState, answer);
    setQState(step.state);
    setQCurrent(step.nextQuestion);
    if (step.profile) {
      setCustomProfile(step.profile);
      setResolution(null);
      setExpanded(false);
    }
  };

  const applyResolvedOptions = (g: GuitarCatalogEntry, pos: string, mode: string, swapped: PickupCatalogEntry | null) => {
    setSelectedPosition(pos);
    setSelectedMode(mode);
    setSwappedPickup(swapped);
    selectCatalogGuitar(g, {
      selectedPosition: pos,
      modeName: mode || undefined,
      swappedPickup: swapped,
    });
  };

  return (
    <div className="rounded-xl border border-white/[0.1] bg-[#0D161E]/80 backdrop-blur-md text-xs text-zinc-200 overflow-hidden">
      {/* Row 1: Active guitar summary + Change button */}
      <div className="flex items-start justify-between gap-2.5 px-3 py-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg bg-[#1C1F26] border border-white/[0.1] flex items-center justify-center shrink-0 mt-0.5 text-[#F59E0B]">
            <PickupIcon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[10.5px] text-zinc-400 leading-tight">
              {contextLabel ? `${contextLabel} · Your guitar` : "Your guitar"}
            </div>
            <div className="text-[12.5px] font-semibold text-[#F3F4F6] leading-snug break-words mt-0.5">
              {activeGuitar.profile.label}
            </div>
            <div className="text-[10.5px] text-zinc-400 leading-tight mt-0.5 capitalize">
              {activeGuitar.profile.selectedPosition ?? "bridge"} · {activeGuitar.profile.tuning ?? "E Standard"}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.1] px-2.5 py-1.5 text-[11px] font-medium text-[#E5E7EB] shrink-0 transition-colors"
        >
          <span>{expanded ? "Done" : "Change"}</span>
          {expanded ? <ChevronUp className="h-3.5 w-3.5 text-zinc-400" /> : <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />}
        </button>
      </div>

      {/* Row 2: Clean pickup compensation toggle */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-white/[0.07] bg-black/20">
        <span className="text-[11px] text-zinc-300">
          Match tone to pickup
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={applyCompensation}
          onClick={() => setApplyCompensation(!applyCompensation)}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
            applyCompensation ? "bg-[#F59E0B]" : "bg-white/[0.14]"
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
              applyCompensation ? "translate-x-[18px]" : "translate-x-[3px]"
            }`}
          />
        </button>
      </div>

      {!compact && (
        <div className="px-3 py-2 border-t border-white/[0.07] flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-zinc-500">My guitars:</span>
          {ownerProfile.ownerGuitars.map((og) => {
            const isActive = activeGuitar.profile.label === og.name;
            return (
              <button
                key={og.id}
                type="button"
                onClick={() => selectOwnerGuitarById(og.id)}
                className={`rounded-full px-2 py-0.5 border transition ${
                  isActive
                    ? "border-amber-400 bg-amber-500/20 text-amber-200"
                    : "border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                {og.name}
              </button>
            );
          })}
          {!ownerGuitarsImportedToDb && (
            <button
              type="button"
              onClick={markOwnerGuitarsImported}
              className="ml-auto rounded border border-emerald-600/40 bg-emerald-950/40 px-2 py-0.5 text-[10px] text-emerald-300 hover:bg-emerald-900/50"
            >
              Import my guitars
            </button>
          )}
          {ownerGuitarsImportedToDb && (
            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-emerald-400">
              <Check className="h-3 w-3" /> Saved to user.db
            </span>
          )}
        </div>
      )}

      {expanded && (
        <div className="mt-2.5 space-y-2 border-t border-zinc-800 pt-2.5">
          <form onSubmit={handleSearch} className="flex gap-1.5">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search guitar (e.g. "strat", "ibanez rg", "prs se nf3", or "other")'
              className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded bg-amber-600 px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-amber-500"
            >
              Find
            </button>
            <button
              type="button"
              onClick={() => {
                setQuery("other");
                const res = resolveGuitar("other", catalog, ownerHints);
                setResolution(res);
                if (res.status === "questionnaire") {
                  setQState(res.state);
                  setQCurrent(res.currentQuestion);
                }
              }}
              className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-zinc-500"
            >
              Other
            </button>
          </form>

          {resolution?.status === "needs_clarification" && (
            <div className="rounded border border-amber-500/30 bg-zinc-950/70 p-2 space-y-1.5">
              <div className="text-[11px] font-medium text-amber-300">{resolution.question}</div>
              <div className="flex flex-wrap gap-1.5">
                {resolution.choices.map((c, i) => (
                  <button
                    key={`${c.guitarId}-${i}`}
                    type="button"
                    onClick={() => handlePickChoice(c.guitarId, c.label)}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-amber-400"
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {resolution?.status === "resolved" && (
            <div className="rounded border border-zinc-800 bg-zinc-950/70 p-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-zinc-400">Selector:</span>
                {resolution.selectorOptions.map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => applyResolvedOptions(resolution.guitar, pos, selectedMode, swappedPickup)}
                    className={`rounded px-2 py-0.5 text-[11px] border ${
                      selectedPosition === pos
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-zinc-700 bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {pos}
                  </button>
                ))}
              </div>

              {resolution.coilSplitModes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-zinc-400">Mode:</span>
                  <button
                    type="button"
                    onClick={() => applyResolvedOptions(resolution.guitar, selectedPosition, "", swappedPickup)}
                    className={`rounded px-2 py-0.5 text-[11px] border ${
                      selectedMode === ""
                        ? "border-amber-400 bg-amber-500/20 text-amber-200"
                        : "border-zinc-700 bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    Stock Full
                  </button>
                  {resolution.coilSplitModes.map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => applyResolvedOptions(resolution.guitar, selectedPosition, mode, swappedPickup)}
                      className={`rounded px-2 py-0.5 text-[11px] border ${
                        selectedMode === mode
                          ? "border-amber-400 bg-amber-500/20 text-amber-200"
                          : "border-zinc-700 bg-zinc-800 text-zinc-300"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-zinc-400">Pickups swapped?</span>
                <input
                  type="text"
                  value={swapQuery}
                  onChange={(e) => setSwapQuery(e.target.value)}
                  placeholder="Optional: search pickup (e.g. JB SH-4)"
                  className="flex-1 min-w-[180px] rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-200"
                />
                {pickupHits.map((ph) => (
                  <button
                    key={ph.item.id}
                    type="button"
                    onClick={() => {
                      applyResolvedOptions(resolution.guitar, selectedPosition, selectedMode, ph.item);
                      setSwapQuery(ph.item.canonicalName);
                    }}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-amber-300 hover:border-amber-400"
                  >
                    {ph.item.canonicalName}
                  </button>
                ))}
              </div>
            </div>
          )}

          {qCurrent && (
            <div className="rounded border border-sky-500/30 bg-zinc-950/80 p-2.5 space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-sky-300">
                <HelpCircle className="h-3.5 w-3.5" />
                Step {qCurrent.step}/{qCurrent.maxSteps}: {qCurrent.prompt}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {qCurrent.options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => handleQuestionnaireAnswer(opt.value)}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-sky-400"
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => handleQuestionnaireAnswer("I don't know")}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                >
                  {qCurrent.skipLabel}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
