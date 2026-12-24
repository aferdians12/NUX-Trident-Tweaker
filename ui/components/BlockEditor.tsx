import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { Power, Info, Search, ChevronDown, Users, X, Lightbulb, Settings } from "lucide-react";
import {
  BLOCK_CATALOG,
  formatGearDisplay,
  GearCatalogEntry,
  getGearEntry,
  getModelParameters,
  resolveEffectiveSkin,
  resolveGearSearch,
  SkinBrief,
} from "@core/index";
import {
  MiniSkinThumbnail,
  PowerAmpModule,
  SkinEnclosure,
  StudioRigPreview,
} from "@ui/skins/index";
import { BEGINNER_BLOCK_HINTS } from "@ui/theme";
import { useViewportMode } from "@ui/hooks/useViewportMode";
import {
  getStudioAtmosphere,
  StudioBackdropOverlay,
} from "../skins/studioBackdrop";
import {
  CabClipboard,
  CabContextMenu,
  CabPasteDiffModal,
  CabSettingsDrawer,
  buildCabPasteDiff,
  validateCabClipboard,
} from "./CabContextMenu";
import { useEditorStore } from "@ui/store/useEditorStore";
import { findArtistBackdrop, getSlotSignatureBackdrop } from "../../src/data/artistBackdrops";

const LazyCabIrModal = React.lazy(() =>
  import("./CabIrModal").then((m) => ({ default: m.CabIrModal })),
);

export const BlockEditor: React.FC = () => {
  const {
    activeSlot,
    activePreset,
    unitIrSlots,
    patchRevision,
    unknownParamKeys,
    recheckActivePreset,
    selectedBlock,
    selectBlock,
    setParameter,
    toggleBlockEnabled,
    setBlockModel,
    selectUserIr,
    namingMode,
    beginnerHints,
    simpleView,
    stageLocked,
    blockEditorOpen,
    setBlockEditorOpen,
    canUndo,
    canRedo,
    undo,
    redo,
  } = useEditorStore(
    useShallow((s) => ({
      activeSlot: s.activeSlot,
      activePreset: s.activePreset,
      unitIrSlots: s.unitIrSlots,
      patchRevision: s.patchRevision,
      unknownParamKeys: s.unknownParamKeys,
      recheckActivePreset: s.recheckActivePreset,
      selectedBlock: s.selectedBlock,
      selectBlock: s.selectBlock,
      setParameter: s.setParameter,
      toggleBlockEnabled: s.toggleBlockEnabled,
      setBlockModel: s.setBlockModel,
      selectUserIr: s.selectUserIr,
      namingMode: s.namingMode,
      beginnerHints: s.beginnerHints,
      simpleView: s.simpleView,
      stageLocked: s.stageLocked,
      blockEditorOpen: s.blockEditorOpen,
      setBlockEditorOpen: s.setBlockEditorOpen,
      canUndo: s.past.length > 0,
      canRedo: s.future.length > 0,
      undo: s.undo,
      redo: s.redo,
    }))
  );
  const { isTouchLayout, isPhone, mode } = useViewportMode();
  const isPhonePortrait = mode === "phone-portrait";
  const isTouchDevice =
    isTouchLayout ||
    (typeof window !== "undefined" &&
      (navigator.maxTouchPoints > 0 || Boolean(window.matchMedia?.("(pointer: coarse)")?.matches)));

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerSearch, setPickerSearch] = useState("");
  const [inspectedEntry, setInspectedEntry] = useState<GearCatalogEntry | null>(null);
  const [cabMenuPos, setCabMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [cabSettingsOpen, setCabSettingsOpen] = useState(false);
  const [cabClipboard, setCabClipboard] = useState<CabClipboard | null>(null);
  const [pasteDiffOpen, setPasteDiffOpen] = useState(false);
  const [irModalOpen, setIrModalOpen] = useState(false);
  const [droppedIrFile, setDroppedIrFile] = useState<File | null>(null);
  const [detailsExpanded, setDetailsExpanded] = useState(false);

  // Reset transient panel state whenever patchRevision or selectedBlock changes
  useEffect(() => {
    setInspectedEntry(null);
    setPickerOpen(false);
    setPickerSearch("");
    setCabMenuPos(null);
    setDetailsExpanded(false);
  }, [patchRevision, selectedBlock]);

  const meta = BLOCK_CATALOG[selectedBlock];
  const blockState = activePreset.blocks[selectedBlock];
  const currentModel = meta.models.find((m) => m.id === blockState.modelId) ?? meta.models[0];
  const allParams = getModelParameters(selectedBlock, blockState.modelId);

  // Mirror official NUX Trident Editor: split AMP Bias/Level into the floating POWER AMP tube unit
  const isAmpBlock = selectedBlock === "AMP";
  const powerAmpParams = isAmpBlock
    ? allParams.filter((p) => /^(bias|level)$/i.test(p.label.trim()))
    : [];
  const mainFaceplateParams =
    isAmpBlock && powerAmpParams.length > 0
      ? allParams.filter((p) => !/^(bias|level)$/i.test(p.label.trim()))
      : allParams;

  const activeUserIrName =
    activePreset.blocks.CAB.modelId === 29 && activePreset.irName?.trim()
      ? activePreset.irName.trim()
      : "";

  const activeGearEntry = getGearEntry(selectedBlock, blockState.modelId);
  const baseDisplay = activeGearEntry
    ? formatGearDisplay(activeGearEntry, namingMode)
    : {
        primaryName: currentModel.name,
        secondaryLine: `Based on: ${currentModel.name}`,
        confidence: currentModel.confidence,
        isUnverified: currentModel.confidence === "UNVERIFIED",
      };
  const display =
    selectedBlock === "CAB" && activeUserIrName
      ? {
          ...baseDisplay,
          primaryName: activeUserIrName,
          secondaryLine: "User IR · NUX: USER",
        }
      : baseDisplay;

  const baseActiveSkin = resolveEffectiveSkin(activeGearEntry);
  const toClassicSkin = (skin: SkinBrief): SkinBrief => ({
    ...skin,
    family: "classic",
    knobStyle: "fluted-stomp",
    palette: {
      ...skin.palette,
      enclosure: "#181C24",
      faceplate: "#212631",
      accent: "#38BDF8",
      labelText: "#E2E8F0",
      knobBody: "#11151C",
      knobPointer: "#F59E0B",
    },
    materials: {
      ...skin.materials,
      enclosureTexture: "anodized-rack",
      faceplateFinish: "brushed-dark",
      grillePattern: "none",
    },
  });
  const themedSkin =
    selectedBlock === "CAB" && activeUserIrName
      ? {
          ...baseActiveSkin,
          typographyVibe: {
            ...baseActiveSkin.typographyVibe,
            displayTitle: activeUserIrName,
          },
        }
      : baseActiveSkin;
  const activeSkin = simpleView ? toClassicSkin(themedSkin) : themedSkin;

  // Studio Rig Preview always reflects the preset's live AMP + CAB + Mic
  const ampEntry = getGearEntry("AMP", activePreset.blocks.AMP.modelId);
  const cabEntry = getGearEntry("CAB", activePreset.blocks.CAB.modelId);
  const ampSkin = resolveEffectiveSkin(ampEntry);
  const baseCabSkin = resolveEffectiveSkin(cabEntry);
  const cabSkin = activeUserIrName
    ? {
        ...baseCabSkin,
        typographyVibe: {
          ...baseCabSkin.typographyVibe,
          displayTitle: activeUserIrName,
        },
      }
    : baseCabSkin;
  const ampDisp = ampEntry ? formatGearDisplay(ampEntry, namingMode).primaryName : "AMP";
  const cabDisp =
    activeUserIrName || (cabEntry ? formatGearDisplay(cabEntry, namingMode).primaryName : "CAB");
  const cabSpecs = getModelParameters("CAB", activePreset.blocks.CAB.modelId);
  const micSpec = cabSpecs.find((s) => /mic\s*type/i.test(s.label));
  const micPosSpec = cabSpecs.find((s) => /mic\s*pos/i.test(s.label));
  const micVal = micSpec ? activePreset.blocks.CAB.params[micSpec.key] ?? micSpec.defaultValue : 1;
  const micPosVal = micPosSpec
    ? activePreset.blocks.CAB.params[micPosSpec.key] ?? micPosSpec.defaultValue
    : 0;
  const micLabel = micSpec?.enumValues?.[micVal - (micSpec.min ?? 1)] ?? "SM57";
  const micPosLabel = micPosSpec?.enumValues?.[micPosVal - (micPosSpec.min ?? 0)] ?? "CENTER";

  const filteredModels = useMemo(() => {
    return resolveGearSearch(pickerSearch, selectedBlock);
  }, [pickerSearch, selectedBlock]);

  const detailEntry =
    inspectedEntry && inspectedEntry.blockId === selectedBlock
      ? inspectedEntry
      : activeGearEntry;
  const detailDisplay = detailEntry ? formatGearDisplay(detailEntry, namingMode) : display;
  const detailParams = detailEntry
    ? getModelParameters(detailEntry.blockId, detailEntry.modelId)
    : allParams;

  const detailsCardRef = useRef<HTMLDivElement | null>(null);
  const studioAtmosphere = useMemo(() => getStudioAtmosphere(ampEntry), [ampEntry]);

  useEffect(() => {
    if (detailsExpanded || inspectedEntry) {
      const id = window.requestAnimationFrame(() => {
        detailsCardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [detailsExpanded, inspectedEntry]);

  const detailsCard = detailEntry ? (
    <div
      ref={detailsCardRef}
      data-testid="model-details-panel"
      className="rounded-xl bg-[#12151C]/90 backdrop-blur-md border border-white/[0.09] text-xs overflow-hidden"
    >
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          data-testid="model-details-toggle"
          aria-expanded={detailsExpanded || Boolean(inspectedEntry)}
          onClick={() => setDetailsExpanded((v) => !v)}
          className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Info className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" strokeWidth={1.7} />
            <span className="font-medium text-[#F3F4F6] truncate">
              Model Details: {detailDisplay.primaryName}
            </span>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-[#94A3B8] shrink-0 transition-transform ${
              detailsExpanded || inspectedEntry ? "rotate-180" : ""
            }`}
          />
        </button>
        {inspectedEntry &&
          inspectedEntry.blockId === selectedBlock &&
          inspectedEntry.modelId !== blockState.modelId && (
            <button
              type="button"
              onClick={() => setInspectedEntry(null)}
              className="text-[11px] text-[#94A3B8] hover:text-white flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" />
              <span>Active</span>
            </button>
          )}
      </div>

      {(detailsExpanded || Boolean(inspectedEntry)) && (
        <div className="px-3.5 pb-3 pt-2 border-t border-white/[0.07] grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="text-[#94A3B8] text-[11px]">{detailDisplay.secondaryLine}</div>
            <div className="text-[#CBD5E1]">
              <span className="text-[#8A94A6]">Era:</span> {detailEntry.era} ·{" "}
              <span className="text-[#8A94A6]">Type:</span>{" "}
              <span className="capitalize">{detailEntry.type}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {detailEntry.genre.map((g) => (
                <span
                  key={g}
                  className="px-2 py-0.5 rounded-full bg-white/[0.05] border border-white/[0.08] text-[10px] text-[#CBD5E1]"
                >
                  {g}
                </span>
              ))}
            </div>
            <div className="text-[11px] text-[#94A3B8]">
              <span className="text-[#E2E8F0] font-medium">
                Controls ({detailParams.length}):
              </span>{" "}
              {detailParams.map((p) => p.label).join(", ")}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-[11px] font-medium text-[#94A3B8] flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-sky-400" />
              <span>Notable Users</span>
            </div>
            <div className="text-[#CBD5E1]">
              {detailEntry.knownUsers.length > 0
                ? detailEntry.knownUsers.join(", ")
                : "No specific artist reference listed for this model."}
            </div>
          </div>
        </div>
      )}
    </div>
  ) : null;

  const modelPickerNode = pickerOpen ? (
    <div
      data-testid="searchable-model-picker"
      className={
        isTouchDevice
          ? "fixed inset-0 z-50 bg-[#12161E] flex flex-col p-3.5 space-y-2.5"
          : "absolute right-0 mt-1.5 w-80 sm:w-96 rounded-xl bg-[#161B24]/98 backdrop-blur-xl border border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.75)] z-50 p-2.5 space-y-2"
      }
    >
      {isTouchDevice && (
        <div className="flex items-center justify-between pb-1 border-b border-white/[0.08]">
          <span className="text-sm font-semibold text-[#F8FAFC]">
            Select {meta.fullName} Model
          </span>
          <button
            type="button"
            aria-label="Close model picker"
            onClick={() => setPickerOpen(false)}
            className="min-w-[44px] min-h-[44px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
      <div className="relative shrink-0">
        <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-3" />
        <input
          type="text"
          aria-label="Search models by real name, NUX name, brand, or alias"
          value={pickerSearch}
          onChange={(e) => setPickerSearch(e.target.value)}
          placeholder="Search real name, NUX name, alias..."
          autoFocus={!isTouchDevice}
          className="w-full min-h-[44px] lg:min-h-0 pl-8 pr-2.5 py-2 rounded-lg bg-[#0D1016] border border-white/[0.08] text-xs text-[#F1F5F9] focus:outline-none focus:border-amber-400"
        />
      </div>

      <div
        className={`overflow-y-auto space-y-1 pr-0.5 ${
          isTouchDevice ? "flex-1" : "max-h-72"
        }`}
      >
        {filteredModels.length === 0 ? (
          <div className="p-3 text-center text-xs text-[#64748B]">
            No models match &ldquo;{pickerSearch}&rdquo;
          </div>
        ) : (
          filteredModels.map((entry) => {
            const fmt = formatGearDisplay(entry, namingMode);
            const thumbSkin = resolveEffectiveSkin(entry);
            const selected = entry.modelId === blockState.modelId;
            return (
              <div
                key={entry.modelId}
                className={`rounded-lg border flex items-center gap-1 transition-colors ${
                  selected
                    ? "bg-[#2B72C6]/25 border-[#2B72C6]"
                    : "bg-white/[0.02] border-transparent hover:bg-white/[0.06]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    void setBlockModel(selectedBlock, entry.modelId);
                    setInspectedEntry(null);
                    setPickerOpen(false);
                    setPickerSearch("");
                  }}
                  className="flex-1 min-w-0 text-left p-2 flex items-center gap-2.5"
                >
                  <MiniSkinThumbnail skin={thumbSkin} className="w-9 h-6" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-[#F1F5F9] truncate">
                        {entry.modelId}. {fmt.primaryName}
                      </span>
                    </div>
                    <div className="text-[10px] text-[#94A3B8] truncate">
                      {fmt.secondaryLine}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`View details for ${fmt.primaryName}`}
                  title="View Model Details"
                  onClick={() => {
                    setInspectedEntry(entry);
                    setPickerOpen(false);
                  }}
                  className="p-2 mr-1 rounded text-[#8A94A6] hover:text-amber-300 hover:bg-white/[0.08] shrink-0"
                >
                  <Info className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  ) : null;

  const signatureBackdrop =
    findArtistBackdrop(activePreset.name) ?? getSlotSignatureBackdrop(activeSlot);

  return (
    <section
      aria-label={`${meta.fullName} editor`}
      className={`flex-1 min-w-0 min-h-0 transition-colors duration-300 motion-reduce:transition-none ${
        isPhonePortrait && !detailsExpanded && !inspectedEntry
          ? "overflow-hidden"
          : "overflow-y-auto"
      }`}
      style={{ background: simpleView ? "#12151C" : studioAtmosphere.wallBg }}
    >
      <div className="relative h-full min-h-full flex flex-col">
        {!simpleView && (
          signatureBackdrop ? (
            <div
              data-testid="editor-signature-backdrop"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            >
              <img
                src={signatureBackdrop.src}
                alt={signatureBackdrop.alt}
                className="w-full h-full object-cover object-[50%_18%] opacity-35 scale-[1.02]"
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    "linear-gradient(180deg, rgba(10,15,29,0.58) 0%, rgba(10,15,29,0.38) 32%, rgba(10,15,29,0.80) 75%, rgba(10,15,29,0.96) 100%)",
                }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background:
                    "radial-gradient(ellipse at 50% 25%, rgba(10,15,29,0.08) 0%, rgba(10,15,29,0.65) 68%, rgba(10,15,29,0.94) 100%)",
                }}
              />
            </div>
          ) : (
            <StudioBackdropOverlay atmosphere={studioAtmosphere} />
          )
        )}
      {/* Upper Studio Wall (desktop/tablet/landscape inline; on portrait phone hidden until user taps a block or amp/cab) */}
      {!isPhonePortrait && (
      <div className="relative z-10 px-3 lg:px-5 pt-3 lg:pt-4 pb-4 lg:pb-5 max-w-5xl w-full mx-auto space-y-3 lg:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2.5 lg:gap-3">
          <div className="flex items-center gap-2.5 lg:gap-3 min-w-0">
            <button
              type="button"
              disabled={stageLocked}
              onClick={() => toggleBlockEnabled(selectedBlock)}
              className={`min-h-[44px] lg:min-h-0 px-3 py-1 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 disabled:opacity-40 ${
                blockState.enabled
                  ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                  : "bg-white/[0.04] border-white/[0.12] text-[#8A94A6] hover:text-white"
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{blockState.enabled ? "Active" : "Bypassed"}</span>
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  data-testid="active-model-primary-name"
                  className="text-base font-semibold tracking-tight text-[#F8FAFC] truncate"
                >
                  {display.primaryName}
                </h2>
                <span
                  data-testid="studio-atmosphere-badge"
                  data-atmosphere={studioAtmosphere.id}
                  className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${studioAtmosphere.badgeClass}`}
                  title="Studio room visual theme follows the active Amp character"
                >
                  {studioAtmosphere.label}
                </span>
              </div>
              <p
                data-testid="active-model-based-on"
                className="text-[11px] text-[#94A3B8] truncate"
              >
                {display.secondaryLine}
              </p>
            </div>
          </div>

          {/* Searchable Model Picker + Cab Options Gear */}
          {(meta.models.length > 1 || selectedBlock === "CAB") && (
            <div className="relative shrink-0 flex items-center gap-2">
              {meta.models.length > 1 && (
                <button
                  type="button"
                  disabled={stageLocked}
                  aria-expanded={pickerOpen}
                  aria-label="Open model picker"
                  onClick={() => setPickerOpen((o) => !o)}
                  className="min-h-[44px] lg:min-h-0 px-3 py-1.5 rounded-lg bg-[#1A1F29] hover:bg-[#232A38] border border-white/[0.12] text-xs font-medium text-[#F1F5F9] flex items-center gap-2 min-w-[200px] sm:min-w-[215px] justify-between transition-colors disabled:opacity-45"
                >
                  <span className="flex items-center gap-2 truncate">
                    <MiniSkinThumbnail skin={activeSkin} active={blockState.enabled} className="w-6 h-4" />
                    <span className="truncate">
                      {blockState.modelId}. {display.primaryName}
                    </span>
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#8A94A6] shrink-0" />
                </button>
              )}

              {selectedBlock === "CAB" && (
                <button
                  type="button"
                  data-testid="cab-options-btn"
                  disabled={stageLocked}
                  aria-label="Cabinet options"
                  title="Cabinet options & settings"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setCabMenuPos({ x: rect.left, y: rect.bottom + 6 });
                  }}
                  className="min-w-[44px] min-h-[44px] lg:min-w-0 lg:min-h-0 p-2 lg:p-1.5 rounded-lg bg-[#1A1F29] hover:bg-[#232A38] border border-white/[0.12] text-[#CBD5E1] hover:text-amber-300 flex items-center justify-center transition-colors disabled:opacity-45"
                >
                  <Settings className="w-4 h-4" />
                </button>
              )}

              {modelPickerNode}
            </div>
          )}
        </div>

        {/* Optional Beginner Hint Strip */}
        {beginnerHints && BEGINNER_BLOCK_HINTS[selectedBlock] && (
          <div className="px-3 py-2 rounded-lg bg-amber-500/12 border border-amber-500/30 text-xs text-amber-100 flex items-center gap-2">
            <Lightbulb className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>{BEGINNER_BLOCK_HINTS[selectedBlock]}</span>
          </div>
        )}

        {/* Cab Status & Global Cab-Sim Routing Notice removed per user request */}

        {/* Wide Procedural Control Faceplate */}
        <SkinEnclosure
          key={`${selectedBlock}:${blockState.modelId}:${patchRevision}`}
          skin={activeSkin}
          enabled={blockState.enabled}
          specs={mainFaceplateParams}
          values={blockState.params}
          blockId={selectedBlock}
          modelId={blockState.modelId}
          unknownParamKeys={unknownParamKeys}
          onRetryUnknown={() => void recheckActivePreset()}
          onChangeParam={(key, nextVal) => {
            if (!stageLocked) void setParameter(selectedBlock, key, nextVal);
          }}
          onToggleEnabled={() => {
            if (!stageLocked) void toggleBlockEnabled(selectedBlock);
          }}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={undo}
          onRedo={redo}
          onOpenCabContextMenu={
            selectedBlock === "CAB"
              ? (x, y) => setCabMenuPos({ x, y })
              : undefined
          }
          onDropCabIrFile={
            selectedBlock === "CAB"
              ? (file) => {
                  setDroppedIrFile(file);
                  setIrModalOpen(true);
                }
              : undefined
          }
        />
      </div>
      )}

      {/* Lower Studio Hardwood Floor Stage: POWER AMP Tube Module + Live Studio Rig Preview + Model Details */}
      <div
        className={`relative z-10 flex-1 border-t border-black/60 ${
          isPhone ? "px-3 py-1.5 flex flex-col justify-between" : "px-5 py-5"
        } transition-colors duration-300 motion-reduce:transition-none`}
        style={{ background: isPhone ? "transparent" : studioAtmosphere.floorBg }}
      >
        <div className="max-w-5xl mx-auto w-full space-y-2 lg:space-y-5">
          {/* Studio Floor Scene: Left POWER AMP Tube Unit + Right Amp/Cab/Mic Rig */}
          <div className="flex flex-col lg:flex-row flex-wrap items-center lg:items-end justify-between gap-2 lg:gap-6">
            {!isPhonePortrait && (powerAmpParams.length > 0 || isAmpBlock) && (
              <div className="flex flex-col gap-3 w-full lg:w-auto items-center lg:items-start">
                <PowerAmpModule
                  key={`poweramp:${blockState.modelId}:${patchRevision}`}
                  specs={powerAmpParams}
                  values={blockState.params}
                  skin={activeSkin}
                  enabled={blockState.enabled}
                  blockId={selectedBlock}
                  modelId={blockState.modelId}
                  unknownParamKeys={unknownParamKeys}
                  onRetryUnknown={() => void recheckActivePreset()}
                  onChangeParam={(key, nextVal) => {
                    if (!stageLocked) void setParameter(selectedBlock, key, nextVal);
                  }}
                />
              </div>
            )}

            {(!simpleView || isPhone) && (
              <div className={isPhone ? "w-full flex flex-col items-center gap-0.5 scale-[0.92] origin-top -mb-4" : ""}>
                {isPhone && (
                  <div className="text-[10px] text-[#CBD5E1]/85 bg-black/45 px-2.5 py-0.5 rounded-full border border-white/[0.1]">
                    Tap Amp, Cab, or any block above to edit
                  </div>
                )}
                <StudioRigPreview
                  key={`rig:${activePreset.blocks.AMP.modelId}:${activePreset.blocks.CAB.modelId}:${patchRevision}`}
                  ampSkin={ampSkin}
                  cabSkin={cabSkin}
                  ampDisplayName={ampDisp}
                  cabDisplayName={cabDisp}
                  micLabel={micLabel}
                  micPositionLabel={micPosLabel}
                  micPosValue={activePreset.blocks.CAB.params.knob2 ?? 1}
                  onChangeMicPosition={(nextVal) => {
                    if (!stageLocked) void setParameter("CAB", "knob2", nextVal);
                  }}
                  ampEnabled={activePreset.blocks.AMP.enabled}
                  cabEnabled={activePreset.blocks.CAB.enabled}
                  onSelectAmp={() => selectBlock("AMP")}
                  onSelectCab={() => selectBlock("CAB")}
                />
              </div>
            )}
          </div>

          {detailsCard}
        </div>
      </div>
      </div>

      {/* Mobile Portrait On-Demand Block Settings Popup (triggered by tapping any block, Amp, or Cab) */}
      {isPhonePortrait && blockEditorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${meta.fullName} settings`}
          data-testid="mobile-block-editor-popup"
          className="fixed inset-0 z-40 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setBlockEditorOpen(false);
          }}
        >
          <div className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-2xl bg-[#131720] border border-white/[0.14] shadow-2xl overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[#1B202C] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded bg-sky-500/20 border border-sky-400/35 text-[10px] font-bold text-sky-200 shrink-0">
                  {selectedBlock === "NG" ? "NR" : meta.shortName}
                </span>
                <span className="text-xs font-semibold text-[#F8FAFC] truncate">
                  {display.primaryName}
                </span>
              </div>
              <button
                type="button"
                aria-label="Close block settings"
                data-testid="close-block-popup-btn"
                onClick={() => setBlockEditorOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[#94A3B8] hover:text-white hover:bg-white/[0.08]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={stageLocked}
                  onClick={() => toggleBlockEnabled(selectedBlock)}
                  className={`min-h-[40px] px-3 py-1 rounded-full border text-xs font-semibold flex items-center gap-1.5 shrink-0 disabled:opacity-40 ${
                    blockState.enabled
                      ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-300"
                      : "bg-white/[0.04] border-white/[0.12] text-[#8A94A6]"
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{blockState.enabled ? "Active" : "Bypassed"}</span>
                </button>

                <div className="flex items-center gap-1.5 flex-1 justify-end min-w-0">
                  {meta.models.length > 1 && (
                    <button
                      type="button"
                      disabled={stageLocked}
                      aria-expanded={pickerOpen}
                      aria-label="Open model picker"
                      onClick={() => setPickerOpen((o) => !o)}
                      className="min-h-[40px] px-2.5 py-1 rounded-lg bg-[#1A1F29] border border-white/[0.12] text-xs font-medium text-[#F1F5F9] flex items-center gap-2 max-w-[210px] justify-between"
                    >
                      <span className="truncate">
                        {blockState.modelId}. {display.primaryName}
                      </span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#8A94A6] shrink-0" />
                    </button>
                  )}
                  {selectedBlock === "CAB" && (
                    <button
                      type="button"
                      data-testid="cab-options-btn"
                      disabled={stageLocked}
                      aria-label="Cabinet options"
                      onClick={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setCabMenuPos({ x: rect.left, y: rect.bottom + 6 });
                      }}
                      className="min-w-[40px] min-h-[40px] p-2 rounded-lg bg-[#1A1F29] border border-white/[0.12] text-[#CBD5E1] hover:text-amber-300 flex items-center justify-center shrink-0"
                    >
                      <Settings className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              <SkinEnclosure
                key={`popup:${selectedBlock}:${blockState.modelId}:${patchRevision}`}
                skin={activeSkin}
                enabled={blockState.enabled}
                specs={mainFaceplateParams}
                values={blockState.params}
                blockId={selectedBlock}
                modelId={blockState.modelId}
                unknownParamKeys={unknownParamKeys}
                onRetryUnknown={() => void recheckActivePreset()}
                onChangeParam={(key, nextVal) => {
                  if (!stageLocked) void setParameter(selectedBlock, key, nextVal);
                }}
                onToggleEnabled={() => {
                  if (!stageLocked) void toggleBlockEnabled(selectedBlock);
                }}
                canUndo={canUndo}
                canRedo={canRedo}
                onUndo={undo}
                onRedo={redo}
                onOpenCabContextMenu={
                  selectedBlock === "CAB"
                    ? (x, y) => setCabMenuPos({ x, y })
                    : undefined
                }
              />

              {(powerAmpParams.length > 0 || isAmpBlock) && (
                <div className="flex justify-center">
                  <PowerAmpModule
                    key={`popup-poweramp:${blockState.modelId}:${patchRevision}`}
                    specs={powerAmpParams}
                    values={blockState.params}
                    skin={activeSkin}
                    enabled={blockState.enabled}
                    blockId={selectedBlock}
                    modelId={blockState.modelId}
                    unknownParamKeys={unknownParamKeys}
                    onRetryUnknown={() => void recheckActivePreset()}
                    onChangeParam={(key, nextVal) => {
                      if (!stageLocked) void setParameter(selectedBlock, key, nextVal);
                    }}
                  />
                </div>
              )}

              {detailsCard}
            </div>
          </div>
        </div>
      )}

      {isPhonePortrait && modelPickerNode}

      {/* Phase 3: Cabinet Context Menu, Settings Drawer & Paste Diff Preview */}
      {selectedBlock === "CAB" && cabMenuPos && (
        <CabContextMenu
          x={cabMenuPos.x}
          y={cabMenuPos.y}
          cabEnabled={blockState.enabled}
          modelId={blockState.modelId}
          irName={activePreset.irName}
          unitUserIrs={[
            ...unitIrSlots
              .filter((u) => u.irName.trim().length > 0)
              .map((u) => ({
                irIdx: u.irIdx,
                slotLabel: `IR ${String(u.irIdx + 1).padStart(2, "0")}`,
                irName: u.irName,
                isCurrent: Boolean(
                  blockState.modelId === 29 && activePreset.irName && u.irName === activePreset.irName,
                ),
              })),
            ...(activePreset.irName &&
            !unitIrSlots.some((u) => u.irName === activePreset.irName)
              ? [{ irIdx: -1, slotLabel: "Preset", irName: activePreset.irName, isCurrent: blockState.modelId === 29 }]
              : []),
          ]}
          irUploadVerified={false}
          specs={allParams}
          values={blockState.params}
          hasClipboard={cabClipboard !== null}
          onClose={() => setCabMenuPos(null)}
          onOpenLoadIr={() => {
            setDroppedIrFile(null);
            setIrModalOpen(true);
          }}
          onSelectUserIr={(item) => void selectUserIr(item.irIdx, item.irName)}
          onOpenCabSettings={() => setCabSettingsOpen(true)}
          onOpenChangeModel={() => setPickerOpen(true)}
          onResetMicPosition={() => {
            const posSpec = allParams.find((s) => /mic\s*pos/i.test(s.label));
            if (posSpec) void setParameter("CAB", posSpec.key, posSpec.defaultValue);
          }}
          onSelectMicType={(idx) => {
            const micSpec = allParams.find((s) => /mic\s*type/i.test(s.label));
            if (micSpec) void setParameter("CAB", micSpec.key, idx);
          }}
          onToggleBypass={() => void toggleBlockEnabled("CAB")}
          onCopyCabSettings={() => {
            const valid = validateCabClipboard({
              modelId: blockState.modelId,
              enabled: blockState.enabled,
              params: { ...blockState.params },
            });
            if (valid) setCabClipboard(valid);
          }}
          onPasteCabSettings={() => setPasteDiffOpen(true)}
          onResetToDefaults={async () => {
            for (const spec of allParams) {
              const cur = blockState.params[spec.key] ?? spec.defaultValue;
              if (cur !== spec.defaultValue) {
                await setParameter("CAB", spec.key, spec.defaultValue);
              }
            }
          }}
          onRemoveIr={() => void setBlockModel("CAB", 1)}
        />
      )}

      {selectedBlock === "CAB" && (
        <>
          <CabSettingsDrawer
            open={cabSettingsOpen}
            modelId={blockState.modelId}
            enabled={blockState.enabled}
            specs={allParams}
            values={blockState.params}
            namingMode={namingMode}
            onClose={() => setCabSettingsOpen(false)}
            onChangeModel={(mId) => void setBlockModel("CAB", mId)}
            onToggleEnabled={() => void toggleBlockEnabled("CAB")}
            onChangeParam={(key, val) => void setParameter("CAB", key, val)}
          />
          <CabPasteDiffModal
            open={pasteDiffOpen && cabClipboard !== null}
            diffItems={
              cabClipboard
                ? buildCabPasteDiff(cabClipboard, blockState.modelId, blockState.enabled, blockState.params)
                : []
            }
            onCancel={() => setPasteDiffOpen(false)}
            onConfirm={async () => {
              if (!cabClipboard) return;
              setPasteDiffOpen(false);
              if (cabClipboard.enabled !== blockState.enabled) {
                await toggleBlockEnabled("CAB");
              }
              for (const spec of allParams) {
                const v = cabClipboard.params[spec.key];
                if (typeof v === "number") {
                  const clamped = Math.max(spec.min, Math.min(spec.max, Math.round(v)));
                  const cur = blockState.params[spec.key] ?? spec.defaultValue;
                  if (cur !== clamped) {
                    await setParameter("CAB", spec.key, clamped);
                  }
                }
              }
            }}
          />
          {irModalOpen && (
            <Suspense fallback={null}>
              <LazyCabIrModal
                open={irModalOpen}
                initialFile={droppedIrFile}
                onClose={() => {
                  setIrModalOpen(false);
                  setDroppedIrFile(null);
                }}
              />
            </Suspense>
          )}
        </>
      )}
    </section>
  );
};
