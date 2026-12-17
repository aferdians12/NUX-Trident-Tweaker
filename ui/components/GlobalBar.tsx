import React from "react";
import { Volume2, GitBranch, ShieldCheck, Terminal } from "lucide-react";
import { getPlatformFlags } from "@config/platform.android";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

export const GlobalBar: React.FC = () => {
  const isAndroidTarget = getPlatformFlags().target === "android";
  const { isPhone } = useViewportMode();
  const {
    activePreset,
    statusMessage,
    backups,
    protocolLogs,
    protocolLogOpen,
    setPatchLevel,
    setDlyRvbRouting,
    toggleProtocolLog,
  } = useEditorStore();

  // On phone portrait, MobileBottomNav renders the non-clipped Quick Mix strip;
  // on phone landscape, hiding GlobalBar frees 40px of vertical height for knobs.
  if (isPhone) return null;

  return (
    <footer className="h-10 px-4 bg-[#0F1218] border-t border-white/[0.07] flex items-center justify-between gap-4 text-xs shrink-0">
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
        <div className="flex items-center gap-2">
          <GitBranch className="w-3.5 h-3.5 text-[#7D8798]" />
          <span className="text-[11px] text-[#8A94A6]">DLY/RVB</span>
          <div className="flex rounded-md border border-white/[0.08] overflow-hidden bg-[#141821]">
            {(["serial", "parallel"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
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
        </div>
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
