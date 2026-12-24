import React from "react";
import {
  AudioWaveform,
  GitBranch,
  Layers,
  Library,
  SlidersHorizontal,
  Volume2,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

type ViewId = "editor" | "tone-match" | "closed-loop" | "chat" | "library" | "nam";

interface NavItem {
  id: ViewId;
  shortLabel: string;
  ariaLabel: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number | string }>;
  beta?: boolean;
}

export const MobileBottomNav: React.FC = () => {
  const { mode } = useViewportMode();

  const {
    activeView,
    setActiveView,
    mobilePresetsOpen,
    setMobilePresetsOpen,
    activePreset,
    setPatchLevel,
    setDlyRvbRouting,
    reorderSignalBlock,
    selectedBlock,
  } = useEditorStore(
    useShallow((s) => ({
      activeView: s.activeView,
      setActiveView: s.setActiveView,
      mobilePresetsOpen: s.mobilePresetsOpen,
      setMobilePresetsOpen: s.setMobilePresetsOpen,
      activePreset: s.activePreset,
      setPatchLevel: s.setPatchLevel,
      setDlyRvbRouting: s.setDlyRvbRouting,
      reorderSignalBlock: s.reorderSignalBlock,
      selectedBlock: s.selectedBlock,
    }))
  );

  if (mode !== "phone-portrait") return null;

  const items: NavItem[] = [
    { id: "editor", shortLabel: "Editor", ariaLabel: "Editor", icon: SlidersHorizontal },
    { id: "chat", shortLabel: "Smart Tone", ariaLabel: "Smart Tone", icon: AudioWaveform },
    { id: "library", shortLabel: "Library", ariaLabel: "Library", icon: Library },
  ];

  return (
    <div
      data-testid="mobile-bottom-nav"
      className="shrink-0 bg-[#0A131A]/92 backdrop-blur-md border-t border-white/[0.08] select-none"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {/* Compact Quick Mix strip (Patch Level + DLY/RVB routing) when editing */}
      {activeView === "editor" && (
        <div className="h-9 px-3 border-b border-white/[0.06] flex items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Volume2 className="w-3.5 h-3.5 text-[#7D8798] shrink-0" />
            <span className="text-[#8A94A6] shrink-0">PL</span>
            <input
              id="mobile-patch-level"
              aria-label="Patch Level"
              type="range"
              min={0}
              max={100}
              value={activePreset.patchLevel}
              onChange={(e) => setPatchLevel(Number(e.target.value))}
              className="flex-1 min-w-[60px] max-w-[130px] accent-amber-400 cursor-pointer"
            />
            <span className="font-mono tabular-nums text-[#CBD5E1] w-8 text-right shrink-0">
              {activePreset.patchLevel}%
            </span>
          </div>

          {(() => {
            const routingActive = selectedBlock === "SR" || selectedBlock === "DLY" || selectedBlock === "RVB";
            return (
              <div
                className={`flex items-center gap-1.5 shrink-0 transition-opacity ${
                  routingActive ? "" : "opacity-35 pointer-events-none"
                }`}
                title={routingActive ? "Delay / Reverb routing" : "Available on S/R, DLY, and RVB blocks"}
              >
                <GitBranch className="w-3 h-3 text-[#7D8798]" />
                <div className="flex rounded-md border border-white/[0.08] overflow-hidden bg-[#0E1118]">
                  {(["serial", "parallel"] as const).map((routing) => (
                    <button
                      key={routing}
                      type="button"
                      disabled={!routingActive}
                      onClick={() => setDlyRvbRouting(routing)}
                      className={`px-2 py-0.5 text-[10px] capitalize transition-colors ${
                        activePreset.dlyRvbRouting === routing
                          ? "bg-[#23272F] text-[#F3F4F6] font-medium"
                          : "text-[#7A8290]"
                      }`}
                    >
                      {routing}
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
                      className="px-1.5 py-0.5 rounded-md border border-white/[0.08] bg-[#0E1118] text-[9.5px] font-mono text-[#CBD5E1] active:bg-[#23272F]"
                    >
                      {dlyFirst ? "D→R" : "R→D"}
                    </button>
                  );
                })()}
              </div>
            );
          })()}
        </div>
      )}

      {/* Sticky Bottom Navigation Tabs */}
      <nav
        aria-label="Mobile workspace navigation"
        className="grid gap-1 px-2 py-1"
        style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}
      >
        <button
          type="button"
          data-testid="bottom-nav-presets-btn"
          aria-label="Preset"
          aria-expanded={mobilePresetsOpen}
          onClick={() => {
            setActiveView("editor");
            setMobilePresetsOpen(true);
          }}
          className={`relative min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-1 transition-colors ${
            mobilePresetsOpen
              ? "bg-[#1A1D23] text-[#F59E0B]"
              : "text-[#8C93A0] hover:text-[#E5E7EB]"
          }`}
        >
          {mobilePresetsOpen && (
            <span aria-hidden="true" className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-full bg-[#F59E0B]" />
          )}
          <Layers className="w-[18px] h-[18px]" strokeWidth={1.65} />
          <span className="text-[10.5px] font-medium leading-none truncate max-w-full px-1">
            Presets
          </span>
        </button>
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id && !mobilePresetsOpen;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.ariaLabel}
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveView(item.id)}
              className={`relative min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-1 transition-colors ${
                active
                  ? "bg-[#1A1D23] text-[#F59E0B]"
                  : "text-[#8C93A0] hover:text-[#E5E7EB]"
              }`}
            >
              {active && (
                <span aria-hidden="true" className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2px] rounded-full bg-[#F59E0B]" />
              )}
              <Icon className="w-[18px] h-[18px]" strokeWidth={1.65} />
              <span className="text-[10.5px] font-medium leading-none truncate max-w-full px-1">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
