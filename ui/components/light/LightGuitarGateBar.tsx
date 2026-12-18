import React, { useState } from "react";
import { Guitar, HelpCircle, SkipForward } from "lucide-react";
import liteGuitarsData from "@data/guitars/lite-guitars.json";

export interface LiteGuitarSpec {
  id: string;
  name: string;
  shortName: string;
  owner: boolean;
  pickupType: string;
  positions: string[];
  defaultPosition: string;
  compensation: {
    gainDelta: number;
    bassDelta: number;
    trebleDelta: number;
  };
}

export interface LiteGuitarSelection {
  guitar: LiteGuitarSpec;
  position: string;
  applyCompensation: boolean;
  skipped: boolean;
}

interface LightGuitarGateBarProps {
  value: LiteGuitarSelection;
  onChange: (next: LiteGuitarSelection) => void;
}

const GUITARS: LiteGuitarSpec[] = liteGuitarsData.guitars;

const STORAGE_KEY = "trident.lite.guitarSelection.v1";

/** Returns the guitar the user previously picked, or null (nothing is preselected). */
export function loadSavedGuitarSelection(): LiteGuitarSelection | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as { guitarId: string; position: string; applyCompensation: boolean; skipped: boolean };
    const guitar = GUITARS.find((g) => g.id === p.guitarId);
    if (!guitar) return null;
    return {
      guitar,
      position: guitar.positions.includes(p.position) ? p.position : guitar.defaultPosition,
      applyCompensation: !!p.applyCompensation,
      skipped: !!p.skipped,
    };
  } catch {
    return null;
  }
}

function saveGuitarSelection(sel: LiteGuitarSelection): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        guitarId: sel.guitar.id,
        position: sel.position,
        applyCompensation: sel.applyCompensation,
        skipped: sel.skipped,
      })
    );
  } catch {
    /* storage unavailable: selection stays in memory only */
  }
}

/** Persisted guitar selection. `null` until the user chooses one. */
export function useGuitarSelection(): [LiteGuitarSelection | null, (next: LiteGuitarSelection) => void] {
  const [sel, setSel] = useState<LiteGuitarSelection | null>(loadSavedGuitarSelection);
  const update = (next: LiteGuitarSelection) => {
    saveGuitarSelection(next);
    setSel(next);
  };
  return [sel, update];
}

/** Full-screen first-use picker: choose a guitar, answer the questionnaire, or skip. */
export const LightGuitarPickerModal: React.FC<{ onSelect: (s: LiteGuitarSelection) => void }> = ({ onSelect }) => {
  const [quizPickup, setQuizPickup] = useState<"single" | "humbucker" | "p90">("humbucker");
  const [quizPosition, setQuizPosition] = useState<"bridge" | "neck" | "middle">("bridge");
  const pick = (g: LiteGuitarSpec) =>
    onSelect({ guitar: g, position: g.defaultPosition, applyCompensation: true, skipped: false });
  const owner = GUITARS.filter((g) => g.owner);
  const others = GUITARS.filter((g) => !g.owner);
  const chip = (active: boolean) =>
    `min-h-[44px] px-3 py-1 rounded-lg border text-xs ${
      active ? "bg-amber-500/20 border-amber-400 text-amber-200" : "bg-[#11141B] border-white/[0.1] text-[#CBD5E1]"
    }`;
  const applyQuiz = () => {
    const matched =
      quizPickup === "single"
        ? GUITARS.find((g) => g.id === "fender-player-strat-sss") ?? GUITARS[0]
        : GUITARS.find((g) => !g.owner && g.pickupType === quizPickup) ?? GUITARS[0];
    onSelect({
      guitar: matched,
      position: matched.positions.includes(quizPosition) ? quizPosition : matched.defaultPosition,
      applyCompensation: true,
      skipped: false,
    });
  };
  return (
    <div
      data-testid="guitar-picker-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Choose your guitar"
      className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-3"
    >
      <div className="w-full max-w-lg max-h-full overflow-y-auto rounded-2xl bg-[#161A23] border border-white/[0.1] p-4 space-y-3 text-xs">
        <div className="flex items-center gap-2">
          <Guitar className="w-5 h-5 text-amber-400" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Which guitar are you playing?</h3>
        </div>
        <p className="text-[#94A3B8]">Pick once. Your choice is saved and used to fine-tune gain and EQ.</p>
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[#8A94A6]">My guitars</div>
          <div className="flex flex-wrap gap-1.5">
            {owner.map((g) => (
              <button key={g.id} type="button" onClick={() => pick(g)} className={chip(false)}>
                {g.shortName}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wide text-[#8A94A6]">Common models</div>
          <div className="flex flex-wrap gap-1.5">
            {others.map((g) => (
              <button key={g.id} type="button" onClick={() => pick(g)} className={chip(false)}>
                {g.name}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5 p-2.5 rounded-lg bg-[#11141B] border border-white/[0.08]">
          <div className="text-[11px] font-semibold text-[#F8FAFC]">Not listed? Quick questionnaire</div>
          <div className="flex flex-wrap gap-1.5">
            {(["humbucker", "single", "p90"] as const).map((p) => (
              <button key={p} type="button" onClick={() => setQuizPickup(p)} className={chip(quizPickup === p)}>
                {p}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["bridge", "middle", "neck"] as const).map((p) => (
              <button key={p} type="button" onClick={() => setQuizPosition(p)} className={chip(quizPosition === p)}>
                {p}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={applyQuiz}
            className="min-h-[44px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
          >
            Use this guitar
          </button>
        </div>
        <button
          type="button"
          onClick={() => onSelect({ guitar: GUITARS[0], position: GUITARS[0].defaultPosition, applyCompensation: false, skipped: true })}
          className="w-full min-h-[44px] rounded-lg bg-[#1F242E] border border-white/[0.1] text-[#94A3B8]"
        >
          Skip for now
        </button>
      </div>
    </div>
  );
};

export const LightGuitarGateBar: React.FC<LightGuitarGateBarProps> = ({ value, onChange }) => {
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizPickup, setQuizPickup] = useState<"single" | "humbucker" | "p90">("humbucker");
  const [quizPosition, setQuizPosition] = useState<"bridge" | "neck" | "middle">("bridge");

  const ownerGuitars = GUITARS.filter((g) => g.owner);

  const applyQuiz = () => {
    const matched =
      quizPickup === "single"
        ? GUITARS.find((g) => g.id === "fender-player-strat-sss") ?? GUITARS[2]
        : GUITARS[0];
    onChange({
      guitar: matched,
      position: matched.positions.includes(quizPosition) ? quizPosition : matched.defaultPosition,
      applyCompensation: true,
      skipped: false,
    });
    setQuizOpen(false);
  };

  return (
    <div
      data-testid="light-guitar-gate"
      className="p-3 rounded-xl bg-[#161A23] border border-white/[0.08] space-y-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Guitar className="w-4 h-4 text-amber-400 shrink-0" />
          <span className="font-semibold text-[#F8FAFC] truncate">
            {value.skipped ? "Guitar Gate: Skipped" : `${value.guitar.shortName} (${value.position})`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setQuizOpen((o) => !o)}
            className="min-h-[36px] px-2 py-1 rounded bg-[#1F242E] hover:bg-[#2A303D] border border-white/[0.1] text-[11px] text-[#CBD5E1] flex items-center gap-1"
          >
            <HelpCircle className="w-3 h-3" />
            <span>Questionnaire</span>
          </button>
          <button
            type="button"
            onClick={() => onChange({ ...value, skipped: !value.skipped, applyCompensation: value.skipped })}
            className="min-h-[36px] px-2 py-1 rounded bg-[#1F242E] hover:bg-[#2A303D] border border-white/[0.1] text-[11px] text-[#94A3B8] flex items-center gap-1"
          >
            <SkipForward className="w-3 h-3" />
            <span>{value.skipped ? "Enable" : "Skip"}</span>
          </button>
        </div>
      </div>

      {!value.skipped && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-[#8A94A6] mr-1">My guitars:</span>
            {ownerGuitars.map((g) => {
              const active = value.guitar.id === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...value,
                      guitar: g,
                      position: g.defaultPosition,
                      skipped: false,
                    })
                  }
                  className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
                    active
                      ? "bg-amber-500/20 border-amber-500/45 text-amber-200"
                      : "bg-[#11141B] border-white/[0.08] text-[#CBD5E1]"
                  }`}
                >
                  {g.shortName}
                </button>
              );
            })}
            <select
              aria-label="Other common guitar"
              value={value.guitar.id}
              onChange={(e) => {
                const found = GUITARS.find((g) => g.id === e.target.value);
                if (found) {
                  onChange({
                    ...value,
                    guitar: found,
                    position: found.defaultPosition,
                    skipped: false,
                  });
                }
              }}
              className="w-full max-w-full min-w-0 min-h-[36px] px-2 py-1 rounded-lg bg-[#11141B] border border-white/[0.08] text-[11px] text-[#E2E8F0]"
            >
              {GUITARS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {value.guitar.positions.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => onChange({ ...value, position: pos })}
                  className={`min-h-[32px] px-2 py-0.5 rounded border text-[10px] font-mono ${
                    value.position === pos
                      ? "bg-sky-500/20 border-sky-500/45 text-sky-200"
                      : "bg-[#11141B] border-white/[0.07] text-[#94A3B8]"
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={value.applyCompensation}
                onChange={(e) => onChange({ ...value, applyCompensation: e.target.checked })}
              />
              <span>Capped compensation</span>
            </label>
          </div>
        </>
      )}

      {quizOpen && (
        <div className="p-2.5 rounded-lg bg-[#11141B] border border-white/[0.08] space-y-2">
          <div className="text-[11px] font-semibold text-[#F8FAFC]">Quick Pickup Questionnaire</div>
          <div className="flex flex-wrap gap-1.5">
            {(["humbucker", "single", "p90"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setQuizPickup(p)}
                className={`px-2 py-1 rounded border text-[10px] ${
                  quizPickup === p
                    ? "bg-amber-500/20 border-amber-400 text-amber-200"
                    : "bg-[#161A23] border-white/[0.08] text-[#94A3B8]"
                }`}
              >
                {p}
              </button>
            ))}
            {(["bridge", "middle", "neck"] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => setQuizPosition(pos)}
                className={`px-2 py-1 rounded border text-[10px] ${
                  quizPosition === pos
                    ? "bg-sky-500/20 border-sky-400 text-sky-200"
                    : "bg-[#161A23] border-white/[0.08] text-[#94A3B8]"
                }`}
              >
                {pos}
              </button>
            ))}
            <button
              type="button"
              onClick={applyQuiz}
              className="ml-auto px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
            >
              Use Guitar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
