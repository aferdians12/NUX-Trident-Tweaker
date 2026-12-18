import React from "react";
import {
  AudioWaveform,
  Bookmark,
  GitBranch,
  ListMusic,
  MessageSquare,
  Sliders,
  Volume2,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { getPlatformFlags } from "@config/platform.android";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

type ViewId = "editor" | "tone-match" | "research" | "closed-loop" | "chat" | "library" | "nam";

interface NavItem {
  id: ViewId;
  shortLabel: string;
  ariaLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  beta?: boolean;
}

export const MobileBottomNav: React.FC = () => {
  const { mode } = useViewportMode();
  const flags = getPlatformFlags();

  const {
    activeView,
    setActiveView,
    mobilePresetsOpen,
    setMobilePresetsOpen,
    activePreset,
    setPatchLevel,
    setDlyRvbRouting,
    lightExtrasEnabled,
  } = useEditorStore(
    useShallow((s) => ({
      activeView: s.activeView,
      setActiveView: s.setActiveView,
      mobilePresetsOpen: s.mobilePresetsOpen,
      setMobilePresetsOpen: s.setMobilePresetsOpen,
      activePreset: s.activePreset,
      setPatchLevel: s.setPatchLevel,
      setDlyRvbRouting: s.setDlyRvbRouting,
      lightExtrasEnabled: s.lightExtrasEnabled,
    }))
  );

  if (mode !== "phone-portrait") return null;

  const isAndroid = flags.target === "android";

  const items: NavItem[] = [
    { id: "editor", shortLabel: "Editor", ariaLabel: "Editor", icon: Sliders },
    ...(lightExtrasEnabled.matchTone
      ? [
          {
            id: "tone-match" as ViewId,
            shortLabel: "Match",
            ariaLabel: "Tone Match (Beta)",
            icon: AudioWaveform,
            beta: true,
          },
        ]
      : []),
    ...(lightExtrasEnabled.toneTweaker
      ? [
          {
            id: "chat" as ViewId,
            shortLabel: "Search",
            ariaLabel: "AI Search (Beta)",
            icon: MessageSquare,
            beta: true,
          },
        ]
      : []),
    { id: "library", shortLabel: "Library", ariaLabel: "Library", icon: Bookmark },
    ...(!isAndroid && flags.off.webResearch
      ? [{ id: "research" as ViewId, shortLabel: "Research", ariaLabel: "Research", icon: Sliders }]
      : []),
  ];

  return (
    <div
      data-testid="mobile-bottom-nav"
      className="shrink-0 bg-[#12161F]/95 backdrop-blur-md border-t border-white/[0.1] select-none"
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

          <div className="flex items-center gap-1.5 shrink-0">
            <GitBranch className="w-3 h-3 text-[#7D8798]" />
            <div className="flex rounded-md border border-white/[0.08] overflow-hidden bg-[#0E1118]">
              {(["serial", "parallel"] as const).map((routing) => (
                <button
                  key={routing}
                  type="button"
                  onClick={() => setDlyRvbRouting(routing)}
                  className={`px-2 py-0.5 text-[10px] capitalize transition-colors ${
                    activePreset.dlyRvbRouting === routing
                      ? "bg-sky-500/20 text-sky-300 font-semibold"
                      : "text-[#64748B]"
                  }`}
                >
                  {routing}
                </button>
              ))}
            </div>
          </div>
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
          aria-label="Patches and Presets"
          aria-expanded={mobilePresetsOpen}
          onClick={() => {
            setActiveView("editor");
            setMobilePresetsOpen(true);
          }}
          className={`relative min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
            mobilePresetsOpen
              ? "bg-amber-500/20 text-amber-300 border border-amber-400/35"
              : "text-[#CBD5E1] hover:text-white border border-transparent"
          }`}
        >
          <ListMusic className="w-4 h-4 text-sky-300" />
          <span className="text-[10.5px] font-medium leading-none truncate max-w-full px-1">
            Patches
          </span>
        </button>
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.ariaLabel}
              aria-current={active ? "page" : undefined}
              onClick={() => setActiveView(item.id)}
              className={`relative min-h-[48px] rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors ${
                active
                  ? "bg-[#2B72C6]/20 text-sky-300 border border-sky-400/30"
                  : "text-[#8E98A8] hover:text-[#E2E8F0] border border-transparent"
              }`}
            >
              <div className="relative">
                <Icon className="w-4 h-4" />
                {item.beta && (
                  <span
                    aria-hidden="true"
                    className="absolute -top-1 -right-2 px-1 rounded bg-amber-500/25 text-[7px] font-bold uppercase tracking-tight text-amber-300 leading-tight"
                  >
                    β
                  </span>
                )}
              </div>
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
