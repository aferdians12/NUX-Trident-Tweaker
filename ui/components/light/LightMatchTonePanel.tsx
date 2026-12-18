import React, { useEffect, useMemo, useState } from "react";
import { AudioWaveform, Check, Search } from "lucide-react";
import { clonePreset, createDefaultBlockState } from "@core/index";
import { getPlatformFlags } from "@config/platform.android";
import { useEditorStore } from "@ui/store/useEditorStore";
import { recordExtraLoadCost } from "@ui/store/perfMetrics";
import {
  LightGuitarPickerModal,
  useGuitarSelection,
  LightGuitarGateBar,
} from "./LightGuitarGateBar";

export interface LiteToneEntry {
  slug: string;
  band: string;
  guitarists: string[];
  songs: string[];
  gainLevel: "clean" | "crunch" | "high-gain";
  toneSummary: string;
  trident: {
    ampModelId: number;
    ampName: string;
    cabModelId: number;
    cabName: string;
  };
}

let cachedLitePack: LiteToneEntry[] | null = null;

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = tmp;
    }
  }
  return dp[b.length];
}

export function searchLiteTonePack(entries: LiteToneEntry[], query: string): LiteToneEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);

  const scored: Array<{ entry: LiteToneEntry; score: number }> = [];
  for (const entry of entries) {
    const haystack = [entry.band, ...entry.guitarists, ...entry.songs, entry.toneSummary]
      .join(" ")
      .toLowerCase();
    if (haystack.includes(q)) {
      scored.push({ entry, score: entry.band.toLowerCase().includes(q) ? 100 : 80 });
      continue;
    }
    const words = haystack.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
    let hits = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) {
        hits += 2;
      } else if (tok.length >= 4 && words.some((w) => editDistance(tok, w) <= 2)) {
        hits += 1;
      }
    }
    if (hits > 0) scored.push({ entry, score: hits * 10 });
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map((s) => s.entry);
}

interface LightMatchTonePanelProps {
  guitarGateEnabled?: boolean;
}

export const LightMatchTonePanel: React.FC<LightMatchTonePanelProps> = ({
  guitarGateEnabled = true,
}) => {
  const isAndroid = getPlatformFlags().target === "android";
  const { activePreset, requestExternalPresetApply } = useEditorStore();
  const [entries, setEntries] = useState<LiteToneEntry[]>(cachedLitePack ?? []);
  const [loading, setLoading] = useState(!cachedLitePack);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [guitarSel, setGuitarSel] = useGuitarSelection();
  const [loadInfo, setLoadInfo] = useState<string | null>(null);

  useEffect(() => {
    const t0 = performance.now();
    if (cachedLitePack) {
      const rep = recordExtraLoadCost("light-match-tone", t0);
      setLoadInfo(`${rep.loadMs} ms`);
      return;
    }
    let cancelled = false;
    fetch("/tonedb-lite.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<{ entries: LiteToneEntry[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        cachedLitePack = data.entries ?? [];
        setEntries(cachedLitePack);
        setLoading(false);
        const rep = recordExtraLoadCost("light-match-tone", t0);
        setLoadInfo(`${rep.loadMs} ms Â· ${cachedLitePack.length} bands`);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        setError(err instanceof Error ? err.message : "Failed to load Lite pack");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const results = useMemo(() => searchLiteTonePack(entries, query), [entries, query]);

  const handleApplyTone = async (entry: LiteToneEntry) => {
    const next = clonePreset(activePreset);
    next.name = entry.band.slice(0, 16);
    next.blocks.AMP = createDefaultBlockState("AMP", entry.trident.ampModelId, true);
    next.blocks.CAB = createDefaultBlockState("CAB", entry.trident.cabModelId, true);
    if (guitarGateEnabled && guitarSel && !guitarSel.skipped && guitarSel.applyCompensation) {
      const c = guitarSel.guitar.compensation;
      if (typeof next.blocks.AMP.params.knob3 === "number") {
        next.blocks.AMP.params.knob3 = Math.max(0, Math.min(100, next.blocks.AMP.params.knob3 + c.gainDelta));
      }
    }
    requestExternalPresetApply({
      preset: next,
      sourceLabel: "Tone Match",
      writeToDevice: true,
      fromTweaker: true,
    });
  };

  return (
    <div
      data-testid="light-match-tone-panel"
      className="flex-1 overflow-y-auto p-3.5 lg:p-5 max-w-2xl w-full mx-auto space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AudioWaveform className="w-4 h-4 text-sky-300" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Match Tone (Beta)</h2>
        </div>
        {!isAndroid && loadInfo && <span className="text-[10px] font-mono text-[#64748B]">{loadInfo}</span>}
      </div>

      {guitarGateEnabled &&
        (guitarSel ? (
          <LightGuitarGateBar value={guitarSel} onChange={setGuitarSel} />
        ) : (
          <LightGuitarPickerModal onSelect={setGuitarSel} />
        ))}

      <div className="relative">
        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-3.5" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search band, guitarist, or song (typo-tolerant)..."
          className="w-full min-h-[44px] pl-9 pr-3 rounded-lg bg-[#0D1016] border border-white/[0.12] text-xs text-[#F8FAFC] focus:outline-none focus:border-sky-400"
        />
      </div>

      {loading ? (
        <div className="p-4 text-center text-xs text-[#94A3B8]">Loading Lite tone pack...</div>
      ) : error ? (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
          Lite pack unavailable offline ({error}). The core editor continues to work normally.
        </div>
      ) : query.trim().length === 0 ? (
        <div className="p-6 rounded-xl bg-[#161A23] border border-dashed border-white/[0.1] text-center space-y-1">
          <div className="text-xs font-medium text-[#CBD5E1]">Search for a band, guitarist, or song</div>
          <p className="text-[11px] text-[#64748B]">
            Type an artist (e.g. Joe Satriani, Steve Vai, Metallica, John Mayer) to find matching Trident amp &amp; cab settings.
          </p>
        </div>
      ) : results.length === 0 ? (
        <div className="p-4 rounded-xl bg-[#161A23] border border-white/[0.08] text-center text-xs text-[#94A3B8]">
          No tones found for &ldquo;{query.trim()}&rdquo;.
        </div>
      ) : (
        <div className="space-y-2">
          {results.map((entry) => (
            <div
              key={entry.slug}
              className="p-3 rounded-xl bg-[#161A23] border border-white/[0.08] space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-[#F8FAFC] truncate">{entry.band}</div>
                  {entry.guitarists.length > 0 && (
                    <div className="text-[11px] text-[#94A3B8] truncate">
                      {entry.guitarists.join(", ")}
                    </div>
                  )}
                </div>
                <span className="px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[10px] font-mono text-sky-200 shrink-0">
                  {entry.gainLevel}
                </span>
              </div>

              <div className="text-[11px] text-[#CBD5E1] line-clamp-2">{entry.toneSummary}</div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[10px] font-mono text-amber-300/90 truncate">
                  Trident: {entry.trident.ampName} + {entry.trident.cabName}
                </span>
                <button
                  type="button"
                  onClick={() => void handleApplyTone(entry)}
                  className="min-h-[40px] px-3 rounded-lg bg-[#2B72C6] hover:bg-[#3582DE] text-white text-[11px] font-semibold flex items-center gap-1 shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
