import React, { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  Search,
  CopyPlus,
  Download,
  Upload,
  FileCode2,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  X,
} from "lucide-react";
import {
  BLOCK_CATALOG,
  formatGearDisplay,
  formatSlotLabel,
  getGearEntry,
} from "@core/index";
import { exportBackupViaAndroidSaf, isAndroidNativeBridgeAvailable } from "@device/index";
import { getPlatformFlags } from "@config/platform.android";
import { sharePresetJson } from "@ui/pwa/patchSharing";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

export const PresetManager: React.FC = () => {
  const {
    presetList,
    activeSlot,
    activePreset,
    namingMode,
    slotKnown,
    savedName,
    draftName,
    fullDraftTitle,
    backups,
    selectPreset,
    retryReadPresetSlot,
    duplicatePreset,
    exportJson,
    importJson,
    exportNativePatch,
    importNativePatch,
    restoreBackup,
    mobilePresetsOpen,
    setMobilePresetsOpen,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    lightExtrasEnabled,
  } = useEditorStore(
    useShallow((s) => ({
      presetList: s.presetList,
      activeSlot: s.activeSlot,
      activePreset: s.activePreset,
      namingMode: s.namingMode,
      slotKnown: s.slotKnown,
      savedName: s.savedName,
      draftName: s.draftName,
      fullDraftTitle: s.fullDraftTitle,
      backups: s.backups,
      selectPreset: s.selectPreset,
      retryReadPresetSlot: s.retryReadPresetSlot,
      duplicatePreset: s.duplicatePreset,
      exportJson: s.exportJson,
      importJson: s.importJson,
      exportNativePatch: s.exportNativePatch,
      importNativePatch: s.importNativePatch,
      restoreBackup: s.restoreBackup,
      mobilePresetsOpen: s.mobilePresetsOpen,
      setMobilePresetsOpen: s.setMobilePresetsOpen,
      sidebarCollapsed: s.sidebarCollapsed,
      toggleSidebarCollapsed: s.toggleSidebarCollapsed,
      lightExtrasEnabled: s.lightExtrasEnabled,
    }))
  );
  const { isTouchLayout } = useViewportMode();

  const [query, setQuery] = useState("");
  const [showBackups, setShowBackups] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!slotKnown || !listContainerRef.current) return;
    const activeBtn = listContainerRef.current.querySelector<HTMLElement>(
      `[data-slot="${activeSlot}"]`
    );
    activeBtn?.scrollIntoView?.({ block: "nearest" });
  }, [activeSlot, slotKnown, presetList.length]);

  const filtered = [...presetList]
    .sort((a, b) => a.slot - b.slot)
    .filter((p) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        formatSlotLabel(p.slot).toLowerCase().includes(q)
      );
    });

  const handleDuplicate = async () => {
    const nextSlot = (activeSlot + 1) % Math.max(1, presetList.length);
    await duplicatePreset(nextSlot);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    const json = exportJson();
    const safeName = activePreset.name.replace(/[^a-zA-Z0-9_\- ]/g, "_");
    if (isAndroidNativeBridgeAvailable() && exportBackupViaAndroidSaf(`${safeName}.json`, json)) {
      return;
    }
    const flags = getPlatformFlags();
    if (flags.light.patchSharing && lightExtrasEnabled.patchSharing) {
      void sharePresetJson(activePreset.name, json);
      return;
    }
    triggerDownload(new Blob([json], { type: "application/json" }), `${safeName}.json`);
  };

  const handleExportNative = () => {
    const bytes = exportNativePatch();
    const safeName = activePreset.name.replace(/[^a-zA-Z0-9_\- ]/g, "_");
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    triggerDownload(
      new Blob([copy], { type: "application/octet-stream" }),
      `${safeName}.tridentpatch`
    );
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportError(null);
    try {
      if (file.name.toLowerCase().endsWith(".tridentpatch")) {
        const buf = new Uint8Array(await file.arrayBuffer());
        importNativePatch(buf);
      } else {
        const text = await file.text();
        importJson(text);
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Failed to import preset file");
    }
  };

  if (isTouchLayout && !mobilePresetsOpen) {
    return null;
  }

  if (!isTouchLayout && sidebarCollapsed) {
    return (
      <aside
        aria-label="Preset manager collapsed"
        className="w-10 bg-[#13161B] border-r border-black/75 flex flex-col items-center py-2.5 shrink-0"
      >
        <button
          type="button"
          data-testid="expand-sidebar-btn"
          aria-label="Expand preset panel"
          title="Show Presets & Backups"
          onClick={toggleSidebarCollapsed}
          className="w-8 h-8 rounded-lg bg-[#1A1F29] hover:bg-white/[0.1] border border-white/[0.08] text-[#CBD5E1] flex items-center justify-center"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      </aside>
    );
  }

  const innerContent = (
    <>
      {isTouchLayout && (
        <div className="px-4 pt-2.5 pb-2 border-b border-white/[0.08] flex items-center justify-between bg-[#1A1E26]">
          <div className="flex items-center gap-2">
            <span className="w-8 h-1 rounded-full bg-white/25 inline-block" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#F8FAFC]">Presets &amp; Backups</span>
          </div>
          <button
            type="button"
            aria-label="Close preset list"
            onClick={() => setMobilePresetsOpen(false)}
            className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {/* Header Tabs */}
      <div className="px-3 py-2.5 border-b border-white/[0.07] flex items-center gap-1.5">
        <div className="flex-1 grid grid-cols-2 gap-1 bg-[#151922] p-1 rounded-lg border border-white/[0.06]">
          <button
            type="button"
            onClick={() => setShowBackups(false)}
            className={`px-2 py-1 rounded-md text-xs font-medium transition-colors ${
              !showBackups ? "bg-white/[0.09] text-white" : "text-[#8A94A6] hover:text-white"
            }`}
          >
            Presets ({presetList.length})
          </button>
          <button
            type="button"
            onClick={() => setShowBackups(true)}
            className={`px-1.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap flex items-center justify-center gap-1 transition-colors ${
              showBackups ? "bg-white/[0.09] text-white" : "text-[#8A94A6] hover:text-white"
            }`}
          >
            <History className="w-3 h-3" />
            <span>Backups ({backups.length})</span>
          </button>
        </div>
        {!isTouchLayout && (
          <button
            type="button"
            data-testid="collapse-sidebar-btn"
            aria-label="Minimize preset panel"
            title="Minimize preset panel"
            onClick={toggleSidebarCollapsed}
            className="w-7 h-7 rounded-md bg-[#1A1F29] hover:bg-white/[0.1] border border-white/[0.08] text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0"
          >
            <PanelLeftClose className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact Action Toolbar */}
      <div className="px-2.5 py-2 border-b border-white/[0.07] grid grid-cols-4 gap-1">
        <button
          type="button"
          onClick={handleDuplicate}
          title="Duplicate current preset to next slot"
          className="px-1.5 py-1 rounded bg-white/[0.04] hover:bg-white/[0.09] text-[10px] text-[#CBD5E1] flex items-center justify-center gap-1 transition-colors"
        >
          <CopyPlus className="w-3 h-3 shrink-0" />
          <span>Dup</span>
        </button>

        <button
          type="button"
          onClick={handleExportJson}
          title="Export preset as JSON"
          className="px-1.5 py-1 rounded bg-white/[0.04] hover:bg-white/[0.09] text-[10px] text-[#CBD5E1] flex items-center justify-center gap-1 transition-colors"
        >
          <FileCode2 className="w-3 h-3 shrink-0" />
          <span>JSON</span>
        </button>

        <button
          type="button"
          onClick={handleExportNative}
          title="Export native .tridentpatch"
          className="px-1.5 py-1 rounded bg-white/[0.04] hover:bg-white/[0.09] text-[10px] text-[#CBD5E1] flex items-center justify-center gap-1 transition-colors"
        >
          <Download className="w-3 h-3 shrink-0" />
          <span>.patch</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title="Import JSON or .tridentpatch"
          className="px-1.5 py-1 rounded bg-white/[0.04] hover:bg-white/[0.09] text-[10px] text-[#CBD5E1] flex items-center justify-center gap-1 transition-colors"
        >
          <Upload className="w-3 h-3 shrink-0" />
          <span>Imp</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.tridentpatch"
          onChange={handleImportFile}
          className="hidden"
        />
      </div>

      {importError && (
        <div className="px-3 py-2 bg-rose-500/15 border-b border-rose-500/30 text-[11px] text-rose-200">
          {importError}
        </div>
      )}

      {!showBackups ? (
        <>
          <div className="p-2.5 border-b border-white/[0.06]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-2" />
              <input
                type="text"
                aria-label="Filter presets"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search slot (01A) or name..."
                className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#151922] border border-white/[0.07] text-xs text-[#F1F5F9] placeholder-[#64748B] focus:outline-none focus:border-amber-500/60"
              />
            </div>
          </div>

          <div ref={listContainerRef} className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#94A3B8] space-y-1">
                <div className="font-medium text-[#CBD5E1]">
                  {presetList.length === 0 ? "No presets loaded yet" : `No presets match "${query}"`}
                </div>
                {presetList.length === 0 && (
                  <p className="text-[11px] text-[#64748B]">
                    Connect your NUX Trident via USB OTG to load all 96 presets, or tap Imp above to open a .json / .tridentpatch file.
                  </p>
                )}
              </div>
            ) : (
            filtered.map((p) => {
              const isActive = slotKnown && p.slot === activeSlot;
              const isDraft = isActive && draftName !== null && draftName !== savedName;
              const shownName = isActive && draftName ? draftName : p.name;
              const ampEntry = getGearEntry("AMP", p.ampModelId);
              const ampModel = BLOCK_CATALOG.AMP.models.find((m) => m.id === p.ampModelId);
              const ampDisplayName = ampEntry
                ? formatGearDisplay(ampEntry, namingMode).primaryName
                : ampModel?.name ?? "AMP";
              const cabEntry = getGearEntry("CAB", p.cabModelId);
              const cabModel = BLOCK_CATALOG.CAB.models.find((m) => m.id === p.cabModelId);
              const cabDisplayName =
                p.cabModelId === 29
                  ? "User IR"
                  : cabEntry
                    ? formatGearDisplay(cabEntry, namingMode).primaryName
                    : cabModel?.name ?? "CAB";
              return (
                <div key={p.slot} data-slot={p.slot} className="flex items-center gap-1">
                  <button
                    type="button"
                    title={isActive && fullDraftTitle ? fullDraftTitle : undefined}
                    onClick={() => {
                      void selectPreset(p.slot);
                      if (isTouchLayout) setMobilePresetsOpen(false);
                    }}
                    className={`flex-1 min-w-0 min-h-[48px] px-2.5 py-2 rounded-lg text-left flex items-center gap-2.5 border transition-colors ${
                      isActive
                        ? "bg-[#245BA0] border-[#4B8CE0]/60 text-white shadow-sm"
                        : "bg-[#151922]/70 hover:bg-[#1B212E] border-white/[0.04] text-[#D1D7E0]"
                    }`}
                  >
                    <span
                      className={`font-mono text-[10.5px] tabular-nums px-1.5 py-0.5 rounded border shrink-0 ${
                        isActive
                          ? "bg-white/15 border-white/25 text-white font-bold"
                          : "bg-[#0E1218] border-white/[0.08] text-[#94A3B8]"
                      }`}
                    >
                      {formatSlotLabel(p.slot)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate flex items-center gap-1.5">
                        <span className="truncate">{shownName}</span>
                        {isDraft && (
                          <span
                            data-testid="preset-list-draft-badge"
                            className="px-1 py-0.2 rounded bg-amber-400/25 border border-amber-300/40 text-[9px] font-semibold uppercase tracking-wider text-amber-100 shrink-0"
                          >
                            Draft
                          </span>
                        )}
                      </div>
                      <div className={`text-[10px] truncate mt-0.5 ${isActive ? "text-blue-100/85" : "text-[#64748B]"}`}>
                        {ampDisplayName} → {cabDisplayName}
                      </div>
                    </div>
                  </button>
                  {p.unreadableName && (
                    <button
                      type="button"
                      onClick={() => void retryReadPresetSlot(p.slot)}
                      className="px-1.5 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-[10px] text-amber-200 hover:bg-amber-500/30 shrink-0"
                      title="Retry reading slot name from device"
                    >
                      Retry
                    </button>
                  )}
                </div>
              );
            })
            )}
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          {backups.length === 0 ? (
            <div className="p-4 text-center text-xs text-[#64748B]">
              No backups yet. Saving a preset automatically backs up the previous slot state first.
            </div>
          ) : (
            backups.map((b) => (
              <div
                key={b.id}
                className="p-2.5 rounded-xl bg-[#151922] border border-white/[0.07] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-amber-300">
                    {formatSlotLabel(b.slot)} · {b.preset.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => restoreBackup(b.id)}
                    className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-[10px] font-medium text-amber-200 flex items-center gap-1"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>Restore</span>
                  </button>
                </div>
                <div className="text-[10px] text-[#7D8798]">
                  {new Date(b.timestamp).toLocaleTimeString()}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </>
  );

  if (isTouchLayout) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Preset list"
        data-testid="preset-bottom-sheet"
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex flex-col justify-end"
        onClick={(e) => {
          if (e.target === e.currentTarget) setMobilePresetsOpen(false);
        }}
      >
        <div className="w-full max-h-[85dvh] rounded-t-2xl bg-[#13161B] border-t border-white/[0.15] shadow-[0_-20px_50px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden">
          {innerContent}
        </div>
      </div>
    );
  }

  return (
    <aside
      aria-label="Preset manager"
      className="w-56 xl:w-60 bg-[#13161B] border-r border-black/75 flex flex-col shrink-0"
    >
      {innerContent}
    </aside>
  );
};
