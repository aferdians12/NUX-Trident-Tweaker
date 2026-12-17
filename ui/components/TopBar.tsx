import React, { useState } from "react";
import {
  Undo2,
  Redo2,
  Save,
  Copy,
  RefreshCw,
  Plug,
  PlugZap,
  Lock,
  Settings,
  Sliders,
  AudioWaveform,
  Search,
  Activity,
  MessageSquare,
  Bookmark,
  Cpu,
  Loader2,
  ListMusic,
  Maximize2,
  RotateCw,
} from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { formatSlotLabel } from "@core/index";
import { getPlatformFlags } from "@config/platform.android";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";
import { SettingsModal } from "./SettingsModal";

type ViewId = "editor" | "tone-match" | "research" | "closed-loop" | "chat" | "library" | "nam";

const WORKSPACE_TABS: Array<{
  id: ViewId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "editor", label: "Editor", icon: Sliders },
  { id: "tone-match", label: "Tone Match (Beta)", icon: AudioWaveform },
  { id: "research", label: "Research", icon: Search },
  { id: "closed-loop", label: "Closed-Loop", icon: Activity },
  { id: "chat", label: "AI Chat (Beta)", icon: MessageSquare },
  { id: "library", label: "Library", icon: Bookmark },
  { id: "nam", label: "NAM", icon: Cpu },
];

export const TopBar: React.FC = () => {
  const {
    connected,
    connecting,
    deviceMode,
    deviceName,
    readOnly,
    syncStatus,
    experimentalWrites,
    activeSlot,
    activePreset,
    syncingDevice,
    slotKnown,
    editBufferStatus,
    recheckActivePreset,
    savedName,
    draftName,
    fullDraftTitle,
    nameSavedInAppOnly,
    dirty,
    past,
    future,
    abActive,
    setPatchLevel,
    renamePreset,
    undo,
    redo,
    switchAB,
    copyActiveToOtherAB,
    savePreset,
    disconnectDevice,
    switchToHardwareLive,
    resyncActivePreset,
    activeView,
    setActiveView,
    mobilePresetsOpen,
    setMobilePresetsOpen,
    stageMode,
    toggleStageMode,
    orientationLock,
    toggleOrientationLock,
    stageLocked,
    lightExtrasEnabled,
    usbTridentDetected,
    setConnectModalOpen,
  } = useEditorStore(
    useShallow((s) => ({
      connected: s.connected,
      connecting: s.connecting,
      deviceMode: s.deviceMode,
      deviceName: s.deviceName,
      readOnly: s.readOnly,
      syncStatus: s.syncStatus,
      experimentalWrites: s.experimentalWrites,
      activeSlot: s.activeSlot,
      activePreset: s.activePreset,
      syncingDevice: s.syncingDevice,
      slotKnown: s.slotKnown,
      editBufferStatus: s.editBufferStatus,
      recheckActivePreset: s.recheckActivePreset,
      savedName: s.savedName,
      draftName: s.draftName,
      fullDraftTitle: s.fullDraftTitle,
      nameSavedInAppOnly: s.nameSavedInAppOnly,
      dirty: s.dirty,
      past: s.past,
      future: s.future,
      abActive: s.abActive,
      setPatchLevel: s.setPatchLevel,
      renamePreset: s.renamePreset,
      undo: s.undo,
      redo: s.redo,
      switchAB: s.switchAB,
      copyActiveToOtherAB: s.copyActiveToOtherAB,
      savePreset: s.savePreset,
      disconnectDevice: s.disconnectDevice,
      switchToHardwareLive: s.switchToHardwareLive,
      resyncActivePreset: s.resyncActivePreset,
      activeView: s.activeView,
      setActiveView: s.setActiveView,
      mobilePresetsOpen: s.mobilePresetsOpen,
      setMobilePresetsOpen: s.setMobilePresetsOpen,
      stageMode: s.stageMode,
      toggleStageMode: s.toggleStageMode,
      orientationLock: s.orientationLock,
      toggleOrientationLock: s.toggleOrientationLock,
      stageLocked: s.stageLocked,
      lightExtrasEnabled: s.lightExtrasEnabled,
      usbTridentDetected: s.usbTridentDetected,
      setConnectModalOpen: s.setConnectModalOpen,
    }))
  );
  const { mode, isTouchLayout, isLandscape } = useViewportMode();
  const isPhonePortrait = mode === "phone-portrait";
  const isPhoneLandscape = mode === "phone-landscape";
  const platformFlags = getPlatformFlags();
  const visibleTabs = WORKSPACE_TABS.filter((tab) => {
    if (tab.id === "chat" && (!platformFlags.light.toneTweaker || !lightExtrasEnabled.toneTweaker)) {
      return false;
    }
    if (tab.id === "tone-match" && (!platformFlags.light.matchToneLite || !lightExtrasEnabled.matchTone)) {
      return false;
    }
    if (platformFlags.target !== "android") return true;
    if (tab.id === "closed-loop") return platformFlags.off.closedLoop;
    if (tab.id === "research") return platformFlags.off.webResearch;
    if (tab.id === "nam") return platformFlags.off.namRuntime;
    return true;
  });
  const displayPresetName = draftName ?? activePreset.name;
  const isDraftName = draftName !== null && draftName !== savedName;
  const [settingsOpen, setSettingsOpen] = useState(false);

  const syncBadgeLabel =
    syncStatus === "synced"
      ? "Synced"
      : syncStatus === "sending"
        ? "Sending"
        : syncStatus === "reconnecting"
          ? "Reconnecting"
          : syncStatus === "out_of_sync"
            ? "Out of sync"
            : syncStatus === "read_only"
              ? "Read-only"
              : "Disconnected";

  const syncBadgeClass =
    syncStatus === "synced"
      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-200"
      : syncStatus === "sending"
        ? "bg-sky-500/15 border-sky-500/35 text-sky-200"
        : syncStatus === "reconnecting"
          ? "bg-amber-500/20 border-amber-500/45 text-amber-200 animate-pulse"
          : syncStatus === "out_of_sync"
            ? "bg-amber-500/20 border-amber-500/45 text-amber-200"
            : syncStatus === "read_only"
              ? "bg-indigo-500/15 border-indigo-500/35 text-indigo-200"
              : "bg-slate-500/15 border-slate-500/35 text-slate-300";

  return (
    <>
      <header className="bg-[#20252E] border-b border-black/80 shrink-0 select-none">
        {/* Row 1: Official NUX Trident Editor Top Bar (Brand | Preset | PL | Save | Settings | USB) */}
        <div
          className={`${
            isPhoneLandscape
              ? "min-h-[40px] px-1.5 py-0.5 flex-nowrap gap-1 overflow-x-auto"
              : isPhonePortrait
                ? "px-2 pt-1.5 pb-1 flex-wrap gap-1.5"
                : "min-h-[46px] px-2 lg:px-3 py-1 lg:py-0 flex-wrap lg:flex-nowrap gap-1.5 lg:gap-2.5"
          } flex items-center justify-between border-b border-black/40`}
        >
          {/* Left: Brand aligned over Left Preset Sidebar (compact on phone/tablet + Presets trigger) */}
          <div className="flex items-center gap-1.5 lg:gap-2 shrink-0 lg:w-60">
            {isTouchLayout && (
              <button
                type="button"
                data-testid="mobile-presets-btn"
                aria-label="Open preset list"
                aria-expanded={mobilePresetsOpen}
                onClick={() => setMobilePresetsOpen(true)}
                className={`${
                  isPhoneLandscape
                    ? "min-h-[34px] px-2"
                    : isPhonePortrait
                      ? "min-h-[40px] px-2.5"
                      : "min-w-[44px] min-h-[44px] px-2"
                } rounded-lg bg-[#161A22] hover:bg-white/[0.1] border border-white/[0.12] text-[#E2E8F0] flex items-center justify-center gap-1.5`}
              >
                <ListMusic className="w-4 h-4 text-sky-300 shrink-0" />
                <span className="text-[11px] font-semibold">
                  {isPhonePortrait || isPhoneLandscape ? "Patches" : "Presets"}
                </span>
              </button>
            )}
            <img
              src="/trident-logo.png"
              alt="TRIDENT TWEAKER logo"
              className={`w-7 h-7 object-contain shrink-0 drop-shadow-[0_0_8px_rgba(245,158,11,0.5)] ${
                isPhoneLandscape ? "hidden" : "hidden sm:block"
              }`}
            />
            <span className="text-[12.5px] font-bold tracking-wider text-[#F1F5F9] whitespace-nowrap hidden lg:inline">
              TRIDENT <span className="text-amber-400">TWEAKER</span>
            </span>
              <button
                type="button"
                data-testid="usb-connection-badge"
                onClick={() => {
                  if (!connected || deviceMode !== "hardware") {
                    setConnectModalOpen(true);
                  }
                }}
                className={`${isPhoneLandscape || isPhonePortrait ? "hidden" : "flex"} lg:ml-auto items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${
                  connected && deviceMode === "hardware"
                    ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-200"
                    : "bg-slate-500/15 border-white/[0.12] text-[#CBD5E1] hover:border-amber-400/40 hover:text-amber-200"
                }`}
                title={
                  connected && deviceMode === "hardware"
                    ? `Connected to ${deviceName}`
                    : "Click to connect your NUX Trident via USB"
                }
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    connected && deviceMode === "hardware" ? "bg-emerald-400" : "bg-slate-400"
                  }`}
                />
                <span>{connected && deviceMode === "hardware" ? "USB" : "Offline"}</span>
                {readOnly && <Lock className="w-2.5 h-2.5 text-sky-300" />}
              </button>
          </div>

          {/* Center-Left: Active Preset Name + Undo/Redo + A/B */}
          <div className={`flex items-center gap-1.5 min-w-0 ${isPhonePortrait ? "flex-1" : ""}`}>
            <div className={`bg-[#141820] border border-white/[0.1] rounded-lg px-2.5 py-1 flex items-center gap-1.5 min-w-0 ${isPhonePortrait ? "flex-1 min-h-[40px]" : isPhoneLandscape ? "min-h-[36px]" : ""}`}>
              <span
                data-testid="topbar-slot-label"
                className="font-mono text-xs font-bold text-[#38BDF8] tabular-nums shrink-0"
              >
                {slotKnown ? formatSlotLabel(activeSlot) : "??"}
              </span>
              <input
                type="text"
                aria-label="Preset name"
                maxLength={16}
                value={displayPresetName}
                title={fullDraftTitle ?? undefined}
                onChange={(e) => renamePreset(e.target.value)}
                className={`bg-transparent text-xs font-semibold text-[#F8FAFC] focus:outline-none min-w-0 ${
                  isPhonePortrait ? "flex-1 w-auto" : isPhoneLandscape ? "w-16" : "w-32 sm:w-40"
                }`}
              />
              {syncingDevice && (
                <span
                  data-testid="syncing-device-badge"
                  className="hidden xl:inline-flex px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-[9px] font-semibold text-sky-200 shrink-0"
                >
                  Syncing...
                </span>
              )}
              {!slotKnown && (
                <span
                  data-testid="unknown-slot-badge"
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-semibold text-amber-200 shrink-0 flex items-center gap-1"
                >
                  <span>Slot unknown (unit in edit mode)</span>
                  <button
                    type="button"
                    onClick={() => void recheckActivePreset()}
                    className="underline hover:text-white ml-1"
                  >
                    Re-check
                  </button>
                </span>
              )}
              {slotKnown && editBufferStatus === "modified" && (
                <span
                  data-testid="edit-buffer-modified-badge"
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-semibold text-amber-300 shrink-0"
                >
                  Edited, not saved
                </span>
              )}
              {isDraftName && (
                <span
                  data-testid="topbar-draft-badge"
                  title={fullDraftTitle ? `Draft (${fullDraftTitle})` : "Draft name (not saved to slot yet)"}
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/40 text-[9px] font-semibold uppercase tracking-wider text-amber-300 shrink-0"
                >
                  Draft
                </span>
              )}
              {nameSavedInAppOnly && (
                <span
                  data-testid="name-saved-app-only-badge"
                  className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/35 text-[9px] font-medium text-sky-300 shrink-0"
                >
                  Name saved in app only
                </span>
              )}
              {dirty && (
                <span
                  title="Unsaved changes"
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                  aria-label="Unsaved changes"
                />
              )}
            </div>

            <div className="flex items-center rounded border border-white/[0.1] bg-[#1B1F26] overflow-hidden shrink-0">
              <button
                type="button"
                onClick={undo}
                disabled={past.length === 0 || stageLocked}
                aria-label="Undo"
                title="Undo (Ctrl+Z)"
                className={`${
                  isPhoneLandscape ? "min-w-[30px] min-h-[32px] px-1.5" : "min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 px-2 py-1"
                } text-[#CBD5E1] hover:bg-white/[0.08] disabled:opacity-30 flex items-center justify-center`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={future.length === 0 || stageLocked}
                aria-label="Redo"
                title="Redo (Ctrl+Y)"
                className={`${
                  isPhoneLandscape ? "min-w-[30px] min-h-[32px] px-1.5" : "min-w-[40px] min-h-[40px] lg:min-w-0 lg:min-h-0 px-2 py-1"
                } text-[#CBD5E1] hover:bg-white/[0.08] disabled:opacity-30 border-l border-white/[0.08] flex items-center justify-center`}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="hidden lg:flex items-center rounded border border-white/[0.1] bg-[#1B1F26] overflow-hidden">
              <button
                type="button"
                onClick={switchAB}
                title="Toggle A/B compare buffer"
                className="px-2 py-1 text-[11px] font-mono font-bold text-[#E2E8F0] hover:bg-white/[0.08] flex items-center gap-1"
              >
                <span className={abActive === "A" ? "text-amber-400" : "text-[#64748B]"}>A</span>
                <span className="text-[#475569]">/</span>
                <span className={abActive === "B" ? "text-sky-400" : "text-[#64748B]"}>B</span>
              </button>
              <button
                type="button"
                onClick={copyActiveToOtherAB}
                title={`Copy ${abActive} to ${abActive === "A" ? "B" : "A"}`}
                className="px-1.5 py-1 text-[10px] text-[#94A3B8] hover:text-white hover:bg-white/[0.08] border-l border-white/[0.08] flex items-center gap-0.5"
              >
                <Copy className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Inline compact tabs for phone landscape (saves 40px vertical space) */}
          {isPhoneLandscape && (
            <nav
              aria-label="Workspace tabs"
              className="flex items-center gap-1 bg-[#141820] border border-white/[0.08] rounded-lg p-0.5 shrink-0"
            >
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                const active = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-label={tab.label}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveView(tab.id)}
                    className={`min-h-[32px] px-2 rounded-md text-[10.5px] font-medium flex items-center gap-1 transition-colors shrink-0 ${
                      active
                        ? "bg-[#2B72C6] text-white font-semibold"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {active && <span>{tab.id === "tone-match" ? "Match" : tab.id === "chat" ? "Chat" : tab.label}</span>}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Right: Official PL Slider + Save + Mode + Settings + USB */}
          <div className={`flex items-center ${isPhonePortrait ? "w-full justify-between gap-1" : "gap-1.5 lg:gap-2.5"} shrink-0`}>

            {/* PL (Patch Level) Slider (mirrors official "PL [==●--]") */}
            <div className="hidden xl:flex items-center gap-1.5 text-xs">
              <span className="text-[11px] font-medium text-[#94A3B8]">PL</span>
              <input
                type="range"
                aria-label="Top bar Patch Level"
                min={0}
                max={100}
                value={activePreset.patchLevel}
                onChange={(e) => setPatchLevel(Number(e.target.value))}
                className="w-20 accent-[#38BDF8] cursor-pointer"
              />
            </div>

            {/* Save Button */}
            <button
              type="button"
              onClick={() => void savePreset()}
              disabled={!connected || readOnly || stageLocked}
              title={
                readOnly
                  ? "Read-Only hardware mode — writes locked"
                  : "Save preset to device (auto-backs up previous slot)"
              }
              className={`${isPhonePortrait ? "min-h-[36px] px-2" : isPhoneLandscape ? "min-h-[34px] px-2.5" : "min-h-[40px] lg:min-h-0 px-2.5 py-1"} rounded text-xs font-semibold flex items-center gap-1 transition-colors disabled:opacity-40 ${
                dirty
                  ? "bg-[#2B72C6] hover:bg-[#3582DE] text-white"
                  : "bg-[#1B1F26] hover:bg-[#313846] text-[#E2E8F0] border border-white/[0.1]"
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>

            {/* USB MIDI connection button */}
            <div className={`${isPhoneLandscape ? "hidden" : "hidden sm:flex"} items-center rounded border border-white/[0.1] bg-[#1B1F26] overflow-hidden text-[11px]`}>
              <button
                type="button"
                data-testid="usb-midi-connect-btn"
                disabled={connecting || syncingDevice}
                onClick={() => {
                  if (!connected || deviceMode !== "hardware") {
                    setConnectModalOpen(true);
                  } else {
                    void switchToHardwareLive();
                  }
                }}
                title="Connect to NUX Trident over USB MIDI (Live Two-Way Sync)"
                className={`px-2.5 py-1 transition-colors inline-flex items-center gap-1.5 disabled:opacity-75 ${
                  connected && deviceMode === "hardware"
                    ? "bg-emerald-500/15 text-emerald-200 font-semibold"
                    : "text-[#CBD5E1] hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                {(connecting || syncingDevice) && (
                  <Loader2 className="w-3 h-3 animate-spin" />
                )}
                <span>
                  {connecting
                    ? "Connecting..."
                    : syncingDevice
                      ? "Syncing..."
                      : connected && deviceMode === "hardware"
                        ? "USB Connected"
                        : usbTridentDetected
                          ? "Trident Ready"
                          : "Connect USB"}
                </span>
              </button>
            </div>

            {/* Live Sync Status Pill + Stage Mode + Resync Button */}
            <span
              data-testid="sync-status-badge"
              className={`${isPhoneLandscape ? "hidden sm:hidden md:inline-flex" : "inline-flex"} items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${syncBadgeClass}`}
              title={
                experimentalWrites
                  ? `Sync status: ${syncBadgeLabel} (Experimental writes ON)`
                  : `Sync status: ${syncBadgeLabel}`
              }
            >
              <span>{syncBadgeLabel}</span>
              {experimentalWrites && <span className="text-amber-300">· EXP</span>}
            </span>

            {(isTouchLayout || isLandscape) && (
              <>
                <button
                  type="button"
                  data-testid="orientation-toggle-btn"
                  onClick={toggleOrientationLock}
                  title={`Orientation: ${orientationLock} (tap to rotate)`}
                  aria-label={`Rotate screen orientation (currently ${orientationLock})`}
                  className={`lg:hidden ${isPhoneLandscape ? "min-h-[34px] px-2" : "min-h-[36px] px-2"} py-1 rounded text-[11px] font-medium border flex items-center gap-1 bg-[#1B1F26] border-white/[0.1] text-[#CBD5E1] hover:text-white`}
                >
                  <RotateCw className="w-3.5 h-3.5 text-sky-300" />
                </button>
                <button
                  type="button"
                  data-testid="stage-mode-toggle-btn"
                  aria-pressed={stageMode}
                  onClick={toggleStageMode}
                  title="Toggle Landscape Stage Mode"
                  className={`lg:hidden ${isPhoneLandscape ? "min-h-[34px]" : "min-h-[36px]"} px-2 py-1 rounded text-[11px] font-medium border flex items-center gap-1 ${
                    stageMode
                      ? "bg-amber-500/20 border-amber-500/45 text-amber-200"
                      : "bg-[#1B1F26] border-white/[0.1] text-[#CBD5E1]"
                  }`}
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  {!isPhoneLandscape && <span className="hidden sm:inline">Stage</span>}
                </button>
              </>
            )}

            <button
              type="button"
              disabled={!connected}
              onClick={() => void resyncActivePreset()}
              title="Resync active preset from device (overwrites local unsaved state)"
              aria-label="Resync from device"
              className={`${isPhoneLandscape || (isPhonePortrait && !connected) ? "hidden" : "p-1.5"} rounded bg-[#1B1F26] hover:bg-white/[0.1] disabled:opacity-40 border border-white/[0.1] text-[#CBD5E1] hover:text-white transition-colors`}
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            {/* Settings Gear (opens official-style Settings Modal) */}
            <button
              type="button"
              aria-expanded={settingsOpen}
              aria-label="Settings"
              title="Settings"
              onClick={() => setSettingsOpen(true)}
              className="p-1.5 rounded bg-[#1B1F26] hover:bg-white/[0.1] border border-white/[0.1] text-[#CBD5E1] hover:text-white transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            {/* USB Connection Indicator (far right, mirroring official green-check USB icon) */}
            <button
              type="button"
              onClick={() =>
                connected && deviceMode === "hardware"
                  ? void disconnectDevice()
                  : setConnectModalOpen(true)
              }
              className="p-1.5 rounded bg-[#1B1F26] hover:bg-white/[0.1] border border-white/[0.1] transition-colors"
              title={connected && deviceMode === "hardware" ? "Disconnect Device" : "Connect NUX Trident"}
              aria-label={connected && deviceMode === "hardware" ? "Disconnect Device" : "Connect NUX Trident"}
            >
              {connected && deviceMode === "hardware" ? (
                <PlugZap className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Plug className="w-3.5 h-3.5 text-slate-400" />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Slim Integrated TridentAI Tools Strip (hidden on phone-portrait: moved to sticky bottom bar; hidden on phone-landscape: inline in Row 1) */}
        {!isPhonePortrait && !isPhoneLandscape && (
          <nav
            aria-label="Workspace tabs"
            className="h-8 px-3 bg-[#1B1F26] flex items-center gap-1 overflow-x-auto"
          >
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveView(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={`px-2.5 h-6 rounded text-[11px] font-medium flex items-center gap-1.5 transition-colors shrink-0 ${
                    active
                      ? "bg-[#2B72C6] text-white font-semibold"
                      : "text-[#94A3B8] hover:text-white hover:bg-white/[0.06]"
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </header>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </>
  );
};
