import React, { useEffect, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Lock, Power, Sun, Unlock } from "lucide-react";
import { triggerHaptic } from "../utils/haptics";
import {
  BLOCK_CATALOG,
  formatGearDisplay,
  formatSlotLabel,
  getGearEntry,
  resolveEffectiveSkin,
  SignalBlockId,
} from "@core/index";
import { MiniSkinThumbnail } from "@ui/skins/index";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import { useEditorStore } from "@ui/store/useEditorStore";

export const SignalChain: React.FC = () => {
  const {
    activeSlot,
    activePreset,
    slotKnown,
    editBufferStatus,
    savedName,
    draftName,
    fullDraftTitle,
    selectedBlock,
    selectBlock,
    toggleBlockEnabled,
    reorderSignalBlock,
    namingMode,
    stageMode,
    stageLocked,
    setStageLocked,
    keepAwake,
    toggleKeepAwake,
  } = useEditorStore(
    useShallow((s) => ({
      activeSlot: s.activeSlot,
      activePreset: s.activePreset,
      slotKnown: s.slotKnown,
      editBufferStatus: s.editBufferStatus,
      savedName: s.savedName,
      draftName: s.draftName,
      fullDraftTitle: s.fullDraftTitle,
      selectedBlock: s.selectedBlock,
      selectBlock: s.selectBlock,
      toggleBlockEnabled: s.toggleBlockEnabled,
      reorderSignalBlock: s.reorderSignalBlock,
      namingMode: s.namingMode,
      stageMode: s.stageMode,
      stageLocked: s.stageLocked,
      setStageLocked: s.setStageLocked,
      keepAwake: s.keepAwake,
      toggleKeepAwake: s.toggleKeepAwake,
    }))
  );
  const { mode, isTouchLayout, isPhone } = useViewportMode();
  const isPhonePortrait = mode === "phone-portrait";
  const isPhoneLandscape = mode === "phone-landscape";
  const displayPresetName = draftName ?? activePreset.name;
  const isDraftName = draftName !== null && draftName !== savedName;
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [unlockProgress, setUnlockProgress] = useState(false);
  const unlockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const order = activePreset.signalOrder;

  useEffect(() => {
    let cancelled = false;
    const nav = typeof navigator !== "undefined"
      ? (navigator as unknown as {
          wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
        })
      : undefined;

    if (keepAwake && stageMode && nav?.wakeLock) {
      nav.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (cancelled) {
            void sentinel.release().catch(() => {});
          } else {
            wakeLockRef.current = sentinel;
          }
        })
        .catch(() => {});
    } else if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }

    return () => {
      cancelled = true;
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
    };
  }, [keepAwake, stageMode]);

  const startLongPressUnlock = () => {
    if (!stageLocked) {
      setStageLocked(true);
      return;
    }
    setUnlockProgress(true);
    unlockTimerRef.current = setTimeout(() => {
      setUnlockProgress(false);
      setStageLocked(false);
      triggerHaptic(15);
    }, 600);
  };

  const cancelLongPressUnlock = () => {
    setUnlockProgress(false);
    if (unlockTimerRef.current) {
      clearTimeout(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
  };

  const handleKeyNav = (e: React.KeyboardEvent, idx: number, blkId: SignalBlockId) => {
    if (e.key === "ArrowRight" && idx < order.length - 1) {
      e.preventDefault();
      selectBlock(order[idx + 1]);
    } else if (e.key === "ArrowLeft" && idx > 0) {
      e.preventDefault();
      selectBlock(order[idx - 1]);
    } else if (e.key === "b" || e.key === "B") {
      e.preventDefault();
      toggleBlockEnabled(blkId);
    }
  };

  if (isPhoneLandscape) {
    return (
      <aside
        aria-label="Vertical signal chain"
        data-testid="landscape-vertical-signal-chain"
        className="w-[78px] shrink-0 h-full overflow-y-auto overflow-x-hidden bg-[#0A0E1C]/80 backdrop-blur-sm border-r border-blue-500/15 py-1.5 px-1.5 flex flex-col gap-1.5 select-none"
      >
        {order.map((blockId, idx) => ({ blockId, idx })).reverse().map(({ blockId, idx }) => {
          const meta = BLOCK_CATALOG[blockId];
          const state = activePreset.blocks[blockId];
          const isSelected = selectedBlock === blockId;
          const labelShort = blockId === "NG" ? "NR" : blockId === "SR" ? "S/R" : meta.shortName;
          return (
            <div key={blockId} className="relative flex items-center">
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={`${meta.fullName} block, ${state.enabled ? "enabled" : "bypassed"}`}
                onClick={() => selectBlock(blockId)}
                onDoubleClick={() => toggleBlockEnabled(blockId)}
                onKeyDown={(e) => handleKeyNav(e, idx, blockId)}
                className={`w-full py-1.5 px-1.5 rounded-lg border flex items-center justify-between gap-1 text-left transition-all ${
                  isSelected
                    ? "bg-[#1E2A3A] border-[#38BDF8] shadow-[0_0_10px_rgba(56,189,248,0.28)]"
                    : state.enabled
                      ? "bg-[#171B23] border-white/[0.12] hover:border-white/[0.28]"
                      : "bg-[#11141B]/75 border-white/[0.06] opacity-50 hover:opacity-80"
                }`}
              >
                <span
                  className={`text-[10.5px] font-bold tracking-wider truncate ${
                    isSelected ? "text-[#38BDF8]" : state.enabled ? "text-[#F1F5F9]" : "text-[#64748B]"
                  }`}
                >
                  {labelShort}
                </span>
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    state.enabled ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.75)]" : "bg-[#334155]"
                  }`}
                />
              </button>
            </div>
          );
        })}
      </aside>
    );
  }

  return (
    <section
      aria-label="Pedalboard and amp rack signal chain"
      className={`${
        isPhoneLandscape
          ? "px-2.5 pt-1 pb-1.5"
          : isPhonePortrait
            ? "px-2.5 pt-1.5 pb-2"
            : "px-5 pt-2.5 pb-3 overflow-x-auto"
      } bg-[#0A0E1C]/75 backdrop-blur-sm border-b border-blue-500/15 shrink-0`}
    >
      {/* Official Centered Warm Amber Preset Title ("01A Glassy Twin") + Stage Mode Controls */}
      <div className={`text-center ${isPhoneLandscape ? "mb-1" : isPhonePortrait ? "mb-1.5" : "mb-2"} flex flex-wrap items-center justify-center gap-2`}>
        <span
          data-testid="signalchain-preset-title"
          title={fullDraftTitle ?? undefined}
          className={`${isPhoneLandscape || isPhonePortrait ? "text-xs" : "text-[15px]"} font-bold tracking-wide text-amber-400`}
        >
          {slotKnown ? formatSlotLabel(activeSlot) : "Edit Mode"} {displayPresetName}
        </span>
        {slotKnown && editBufferStatus === "modified" && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-300">
            Edited, not saved
          </span>
        )}
        {isDraftName && (
          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            Draft
          </span>
        )}
        {stageMode && (
          <div data-testid="stage-mode-controls" className="flex items-center gap-1.5 ml-2">
            <button
              type="button"
              onClick={toggleKeepAwake}
              aria-pressed={keepAwake}
              className={`min-h-[36px] px-2.5 py-1 rounded text-[11px] font-medium border flex items-center gap-1 ${
                keepAwake
                  ? "bg-sky-500/20 border-sky-400/45 text-sky-200"
                  : "bg-[#1B1F26] border-white/[0.12] text-[#CBD5E1]"
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>{keepAwake ? "Screen Awake" : "Keep Awake"}</span>
            </button>
            <button
              type="button"
              data-testid="stage-lock-btn"
              onPointerDown={startLongPressUnlock}
              onPointerUp={cancelLongPressUnlock}
              onPointerCancel={cancelLongPressUnlock}
              onPointerLeave={cancelLongPressUnlock}
              className={`min-h-[36px] px-2.5 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 select-none ${
                stageLocked
                  ? unlockProgress
                    ? "bg-amber-500/35 border-amber-400 text-white"
                    : "bg-rose-500/20 border-rose-400/50 text-rose-200"
                  : "bg-[#1B1F26] border-white/[0.12] text-[#CBD5E1]"
              }`}
            >
              {stageLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>
                {stageLocked
                  ? unlockProgress
                    ? "Hold to unlock..."
                    : "Locked (Hold to unlock)"
                  : "Lock Edits"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Glowing Cyan Signal Cable + 10 Hardware-Silhouette Blocks (2x5 grid on phone, 1x10 row on tablet/desktop) */}
      <div
        className={`relative w-full max-w-5xl mx-auto ${
          isPhone ? "" : isTouchLayout ? "min-w-max snap-x snap-mandatory px-1" : "min-w-[880px]"
        }`}
      >
        {!isPhone && (
          <div
            aria-hidden="true"
            className="signal-cable-line absolute left-3 right-3 top-[26px] h-[2px] rounded-full pointer-events-none"
          />
        )}

        <div
          className={`relative ${
            isPhone
              ? "grid grid-cols-5 gap-x-1.5 gap-y-2"
              : "flex items-center justify-between gap-2"
          }`}
        >
          {order.map((blockId, idx) => ({ blockId, idx })).reverse().map(({ blockId, idx }) => {
            const meta = BLOCK_CATALOG[blockId];
            const state = activePreset.blocks[blockId];
            const model = meta.models.find((m) => m.id === state.modelId) ?? meta.models[0];
            const gearEntry = getGearEntry(blockId, state.modelId);
            const baseDisplay = gearEntry
              ? formatGearDisplay(gearEntry, namingMode)
              : {
                  primaryName: model.name,
                  secondaryLine: "",
                  confidence: "UNVERIFIED" as const,
                  isUnverified: true,
                };
            const display =
              blockId === "CAB" && state.modelId === 29 && activePreset.irName?.trim()
                ? { ...baseDisplay, primaryName: activePreset.irName.trim() }
                : baseDisplay;
            const skin = resolveEffectiveSkin(gearEntry);
            const isSelected = selectedBlock === blockId;
            const labelShort = blockId === "NG" ? "NR" : meta.shortName;

            return (
              <div
                key={blockId}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null && dragIndex !== idx) {
                    reorderSignalBlock(dragIndex, idx);
                  }
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className="group relative flex flex-col items-center gap-1 select-none"
              >
                <div className={`relative ${isPhone ? "w-full" : ""}`}>
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${meta.fullName} block, ${display.primaryName}, ${state.enabled ? "enabled" : "bypassed"}`}
                    onClick={() => selectBlock(blockId)}
                    onDoubleClick={() => toggleBlockEnabled(blockId)}
                    onKeyDown={(e) => handleKeyNav(e, idx, blockId)}
                    title={`${display.primaryName} — Click to edit, double-click or press B to bypass, drag to reorder`}
                    className={`rounded-lg border flex items-center justify-center transition-all snap-start ${
                      isPhone
                        ? isPhoneLandscape
                          ? "w-full h-[42px]"
                          : "w-full h-[50px]"
                        : stageMode
                          ? "w-[96px] h-[68px]"
                          : isTouchLayout
                            ? "w-[74px] h-[52px]"
                            : "w-[68px] h-[50px]"
                    } ${
                      isSelected
                        ? "bg-[#222936] border-[#38BDF8] shadow-[0_0_16px_rgba(56,189,248,0.35)] scale-105"
                        : state.enabled
                        ? "bg-[#171B23]/95 border-white/[0.14] hover:border-white/[0.35]"
                        : "bg-[#11141B]/75 border-white/[0.06] opacity-40 hover:opacity-75"
                    }`}
                  >
                    <MiniSkinThumbnail
                      skin={skin}
                      active={state.enabled}
                      className={skin.family === "pedal" ? "w-8 h-9" : "w-12 h-8"}
                    />
                  </button>

                  {/* Quick Hover/Focus Bypass Toggle (larger touch target on mobile) */}
                  <button
                    type="button"
                    disabled={stageLocked}
                    aria-label={`Toggle ${meta.fullName} bypass`}
                    title={state.enabled ? `Bypass ${meta.fullName}` : `Enable ${meta.fullName}`}
                    onClick={() => toggleBlockEnabled(blockId)}
                    className={`absolute -top-1.5 -right-1.5 rounded-full border flex items-center justify-center transition-opacity disabled:opacity-40 ${
                      isPhone ? "w-5 h-5" : isTouchLayout ? "w-7 h-7" : "w-4 h-4"
                    } ${
                      state.enabled
                        ? "bg-emerald-500 border-[#0D1016] text-[#08100C] opacity-90 group-hover:opacity-100"
                        : "bg-[#1E2430] border-white/20 text-[#94A3B8] opacity-85 group-hover:opacity-100"
                    }`}
                  >
                    <Power className={isPhone ? "w-2.5 h-2.5" : isTouchLayout ? "w-3.5 h-3.5" : "w-2.5 h-2.5"} />
                  </button>
                </div>

                <span
                  className={`text-[11px] font-semibold tracking-wider ${
                    isSelected
                      ? "text-[#38BDF8]"
                      : state.enabled
                      ? "text-[#E2E8F0]"
                      : "text-[#64748B]"
                  }`}
                >
                  {labelShort}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
