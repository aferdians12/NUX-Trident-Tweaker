import React, { useRef, useState } from "react";
import { Volume2, GitBranch, ShieldCheck, Terminal, Timer } from "lucide-react";
import { getPlatformFlags } from "@config/platform.android";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

export const GlobalBar: React.FC = () => {
  const isAndroidTarget = getPlatformFlags().target === "android";
  const { isPhone } = useViewportMode();
  const {
    activePreset,
    selectedBlock,
    statusMessage,
    backups,
    protocolLogs,
    protocolLogOpen,
    setPatchLevel,
    setDlyRvbRouting,
    reorderSignalBlock,
    setParameter,
    toggleProtocolLog,
  } = useEditorStore();

  const tapTimesRef = useRef<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);

  const handleTapTempo = () => {
    const now = performance.now();
    const prev = tapTimesRef.current;
    const recent = prev.length > 0 && now - prev[prev.length - 1] > 2000 ? [] : prev.slice(-3);
    recent.push(now);
    tapTimesRef.current = recent;

    if (recent.length >= 2) {
      let sum = 0;
      for (let i = 1; i < recent.length; i++) sum += recent[i] - recent[i - 1];
      const avgMs = Math.max(80, Math.min(1500, sum / (recent.length - 1)));
      const bpm = Math.round(60000 / avgMs);
      setTapBpm(bpm);
      // Map ~80..1200ms -> 0..100 for DLY knob2 (Time)
      const norm = Math.max(0, Math.min(100, Math.round(((avgMs - 80) / (1200 - 80)) * 100)));
      void setParameter("DLY", "knob2", norm);
    }
  };

  // On phone portrait, MobileBottomNav renders the non-clipped Quick Mix strip;
  // on phone landscape, hiding GlobalBar frees 40px of vertical height for knobs.
  if (isPhone) return null;

  return (
    <footer className="h-10 px-4 bg-[#0B0F1E]/90 backdrop-blur-md border-t border-blue-500/20 flex items-center justify-between gap-4 text-xs shrink-0">
      <div className="flex items-center gap-4">
        {/* Patch Level */}
        <div className="flex items-center gap-2 shrink-0">
          <Volume2 className="w-3.5 h-3.5 text-[#7D8798] shrink-0" />
          <label htmlFor="patch-level" className="text-[11px] text-[#8A94A6] whitespace-nowrap">
            Patch Level
          </label>
          <input
            id="patch-level"
            type="range"
            min={0}
            max={100}
            value={activePreset.patchLevel}
            onChange={(e) => setPatchLevel(Number(e.target.value))}
            className="w-20 accent-amber-400 cursor-pointer"
          />
          <span className="font-mono text-[11px] tabular-nums text-[#CBD5E1] w-7">
            {activePreset.patchLevel}%
          </span>
        </div>

        {/* Delay / Reverb Routing */}
        {(() => {
          const routingActive = selectedBlock === "SR" || selectedBlock === "DLY" || selectedBlock === "RVB";
          return (
            <div
              className={`flex items-center gap-2 transition-opacity ${
                routingActive ? "" : "opacity-35 pointer-events-none"
              }`}
              title={routingActive ? "Delay / Reverb routing" : "Available on S/R, DLY, and RVB blocks"}
            >
              <GitBranch className="w-3.5 h-3.5 text-[#7D8798]" />
              <span className="text-[11px] text-[#8A94A6]">DLY/RVB</span>
              <div className="flex rounded-md border border-white/[0.08] overflow-hidden bg-[#141821]">
                {(["serial", "parallel"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    disabled={!routingActive}
                    onClick={() => setDlyRvbRouting(mode)}
                    className={`px-2 py-0.5 text-[10px] capitalize transition-colors ${
                      activePreset.dlyRvbRouting === mode
                        ? "bg-sky-500/20 text-sky-300 font-medium"
                        : "text-[#64748B] hover:text-[#CBD5E1]"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
              {activePreset.dlyRvbRouting === "serial" && (() => {
                const dlyIdx = activePreset.signalOrder.indexOf("DLY");
                const rvbIdx = activePreset.signalOrder.indexOf("RVB");
                const dlyFirst = dlyIdx !== -1 && rvbIdx !== -1 && dlyIdx < rvbIdx;
                return (
                  <button
                    type="button"
                    disabled={!routingActive}
                    title="Swap Delay / Reverb serial order"
                    onClick={() => {
                      if (dlyIdx !== -1 && rvbIdx !== -1) reorderSignalBlock(dlyIdx, rvbIdx);
                    }}
                    className="px-2 py-0.5 rounded-md border border-white/[0.08] bg-[#141821] text-[10px] font-mono text-[#CBD5E1] hover:border-sky-400/40"
                  >
                    {dlyFirst ? "DLY→RVB" : "RVB→DLY"}
                  </button>
                );
              })()}
            </div>
          );
        })()}

        {/* Tap Tempo -> DLY Time (CC row 89) */}
        <button
          type="button"
          onClick={handleTapTempo}
          data-testid="tap-tempo-btn"
          title="Tap repeatedly to set Delay Time"
          className="px-2 py-0.5 rounded-md bg-white/[0.05] hover:bg-amber-500/20 border border-white/[0.1] hover:border-amber-400/40 text-[10.5px] font-medium text-[#CBD5E1] hover:text-amber-200 flex items-center gap-1 shrink-0 transition-colors"
        >
          <Timer className="w-3 h-3" />
          <span>{tapBpm ? `${tapBpm} BPM` : "Tap"}</span>
        </button>
      </div>

      {/* Center One-Line Brand Disclaimer */}
      <div
        data-testid="footer-disclaimer"
        className="hidden xl:block text-[10px] text-[#64748B] truncate"
      >
        Names identify the hardware each model is based on. Not affiliated with or endorsed by any brand.
      </div>

      {/* Right Status + Protocol Log Toggle + Backup Counter */}
      <div className="flex items-center gap-3 text-[11px] text-[#8A94A6] truncate">
        <span className="truncate max-w-[200px]">{statusMessage}</span>
        {!isAndroidTarget && (
          <button
            type="button"
            onClick={toggleProtocolLog}
            aria-pressed={protocolLogOpen}
            className={`px-2 py-0.5 rounded-md border text-[11px] flex items-center gap-1 shrink-0 transition-colors ${
              protocolLogOpen
                ? "bg-sky-500/20 border-sky-500/40 text-sky-300"
                : "bg-white/[0.04] border-white/[0.08] text-[#CBD5E1] hover:bg-white/[0.08]"
            }`}
          >
            <Terminal className="w-3 h-3" />
            <span>Protocol Log ({protocolLogs.length})</span>
          </button>
        )}
        <span className="hidden md:flex items-center gap-1 text-emerald-400/90 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Auto-backup: {backups.length}</span>
        </span>
      </div>
    </footer>
  );
};
