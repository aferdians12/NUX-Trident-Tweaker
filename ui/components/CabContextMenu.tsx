import React, { useEffect, useRef, useState } from "react";
import { X, Check, ChevronRight, RotateCcw, Copy, ClipboardPaste, Sliders, Disc, Power, Trash2 } from "lucide-react";
import { z } from "zod";
import {
  BLOCK_CATALOG,
  formatGearDisplay,
  formatParameterDisplayValue,
  getGearEntry,
  getModelParameters,
  type ParameterSpec,
} from "../../core/index";

type NamingMode = NonNullable<Parameters<typeof formatGearDisplay>[1]>;

export const CabClipboardSchema = z.object({
  modelId: z.number().int().min(1).max(29),
  enabled: z.boolean(),
  params: z.record(z.string(), z.number()),
});

export type CabClipboard = z.infer<typeof CabClipboardSchema>;

export interface CabPasteDiffItem {
  key: string;
  label: string;
  oldValue: number | boolean | string;
  newValue: number | boolean | string;
}

export function validateCabClipboard(raw: unknown): CabClipboard | null {
  const parsed = CabClipboardSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function isCabIrLoaded(modelId: number, irName?: string): boolean {
  return modelId === 29 || Boolean(irName && irName.trim().length > 0);
}

export function buildCabPasteDiff(
  clipboard: CabClipboard,
  targetModelId: number,
  targetEnabled: boolean,
  targetParams: Record<string, number>,
): CabPasteDiffItem[] {
  const targetSpecs = getModelParameters("CAB", targetModelId);
  const items: CabPasteDiffItem[] = [];

  if (clipboard.enabled !== targetEnabled) {
    items.push({
      key: "enabled",
      label: "Cab Enable",
      oldValue: targetEnabled ? "ON" : "BYPASSED",
      newValue: clipboard.enabled ? "ON" : "BYPASSED",
    });
  }

  for (const spec of targetSpecs) {
    if (typeof clipboard.params[spec.key] !== "number") continue;
    const nextRaw = Math.max(spec.min, Math.min(spec.max, Math.round(clipboard.params[spec.key])));
    const curRaw = targetParams[spec.key] ?? spec.defaultValue;
    if (nextRaw !== curRaw) {
      items.push({
        key: spec.key,
        label: spec.label,
        oldValue: spec.enumValues?.[curRaw] ?? curRaw,
        newValue: spec.enumValues?.[nextRaw] ?? nextRaw,
      });
    }
  }
  return items;
}

export interface UnitUserIrItem {
  irIdx: number;
  slotLabel: string;
  irName: string;
  isCurrent: boolean;
}

interface CabContextMenuProps {
  x: number;
  y: number;
  cabEnabled: boolean;
  modelId: number;
  irName?: string;
  unitUserIrs?: UnitUserIrItem[];
  irUploadVerified: boolean;
  specs: ParameterSpec[];
  values: Record<string, number>;
  hasClipboard: boolean;
  onClose: () => void;
  onOpenLoadIr?: () => void;
  onSelectUserIr?: (item: UnitUserIrItem) => void;
  onOpenCabSettings: () => void;
  onOpenChangeModel: () => void;
  onResetMicPosition: () => void;
  onSelectMicType: (micIdx: number) => void;
  onToggleBypass: () => void;
  onCopyCabSettings: () => void;
  onPasteCabSettings: () => void;
  onResetToDefaults: () => void;
  onRemoveIr: () => void;
}

export const CabContextMenu: React.FC<CabContextMenuProps> = ({
  x,
  y,
  cabEnabled,
  modelId,
  irName,
  unitUserIrs = [],
  irUploadVerified,
  specs,
  values,
  hasClipboard,
  onClose,
  onOpenLoadIr,
  onSelectUserIr,
  onOpenCabSettings,
  onOpenChangeModel,
  onResetMicPosition,
  onSelectMicType,
  onToggleBypass,
  onCopyCabSettings,
  onPasteCabSettings,
  onResetToDefaults,
  onRemoveIr,
}) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [micSubOpen, setMicSubOpen] = useState(false);
  const [userIrSubOpen, setUserIrSubOpen] = useState(false);
  const userIrCloseTimerRef = useRef<number | null>(null);
  const micCloseTimerRef = useRef<number | null>(null);

  const clearHoverTimers = () => {
    if (userIrCloseTimerRef.current !== null) {
      window.clearTimeout(userIrCloseTimerRef.current);
      userIrCloseTimerRef.current = null;
    }
    if (micCloseTimerRef.current !== null) {
      window.clearTimeout(micCloseTimerRef.current);
      micCloseTimerRef.current = null;
    }
  };

  useEffect(() => () => clearHoverTimers(), []);

  const micSpec = specs.find((s) => /mic\s*type/i.test(s.label));
  const posSpec = specs.find((s) => /mic\s*pos/i.test(s.label));
  const hasMic = Boolean(micSpec || posSpec);
  const irLoaded = isCabIrLoaded(modelId, irName);
  const currentMicVal = micSpec ? (values[micSpec.key] ?? micSpec.defaultValue) : 0;

  // Center on touch/mobile viewports so menu is never cropped; clamp at (x, y) on desktop
  const isCompactViewport = typeof window !== "undefined" && (window.innerWidth < 1024 || navigator.maxTouchPoints > 0);
  const left = Math.max(8, Math.min(x, (typeof window !== "undefined" ? window.innerWidth : 1280) - 252));
  const top = Math.max(8, Math.min(y, (typeof window !== "undefined" ? window.innerHeight : 800) - 340));

  useEffect(() => {
    const firstBtn = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
    firstBtn?.focus();

    const handleDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("mousedown", handleDocClick);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleDocClick);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [onClose]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>(':scope > [role="menuitem"], :scope > div > [role="menuitem"]') ?? [],
    );
    if (items.length === 0) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      items[(idx + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      items[(idx - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  const menuBody = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Cabinet options"
      data-testid="cab-context-menu"
      onKeyDown={handleMenuKeyDown}
      className={
        isCompactViewport
          ? "w-full max-w-xs max-h-[82dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#12161F] shadow-2xl py-2 text-xs text-slate-200 select-none"
          : "fixed z-50 w-60 max-h-[80dvh] overflow-y-auto rounded-lg border border-white/15 bg-[#12161F] shadow-2xl py-1.5 text-xs text-slate-200 select-none"
      }
      style={isCompactViewport ? undefined : { left, top }}
    >
      {isCompactViewport && (
        <div className="px-3.5 pb-2 mb-1 border-b border-white/10 flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-100">Cabinet Options</span>
          <button
            type="button"
            aria-label="Close cabinet options"
            onClick={onClose}
            className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {/* User IR Submenu (Unit IR list + Upload IR) */}
      <div
        className="relative"
        onMouseEnter={() => {
          if (isCompactViewport) return;
          if (userIrCloseTimerRef.current !== null) {
            window.clearTimeout(userIrCloseTimerRef.current);
            userIrCloseTimerRef.current = null;
          }
          setUserIrSubOpen(true);
          setMicSubOpen(false);
        }}
        onMouseLeave={() => {
          if (isCompactViewport) return;
          if (userIrCloseTimerRef.current !== null) {
            window.clearTimeout(userIrCloseTimerRef.current);
          }
          userIrCloseTimerRef.current = window.setTimeout(() => {
            setUserIrSubOpen(false);
            userIrCloseTimerRef.current = null;
          }, 180);
        }}
      >
        <button
          type="button"
          role="menuitem"
          aria-haspopup="menu"
          aria-expanded={userIrSubOpen}
          data-testid="cab-menu-user-ir"
          onClick={() => setUserIrSubOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") {
              e.preventDefault();
              setUserIrSubOpen(true);
            } else if (e.key === "ArrowLeft") {
              e.preventDefault();
              setUserIrSubOpen(false);
            }
          }}
          className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
        >
          <span className="flex items-center gap-2">
            <Disc className="w-3.5 h-3.5 text-amber-400" />
            <span>User IR</span>
          </span>
          <ChevronRight className="w-3.5 h-3.5 opacity-60" />
        </button>

        {userIrSubOpen && (
          <div className={isCompactViewport ? "pl-3 pr-1.5 py-1 border-l border-white/15 ml-3 my-0.5" : "absolute left-full top-0 pl-1.5 z-50"}>
            <div
              role="menu"
              aria-label="User IR options"
              data-testid="cab-menu-user-ir-submenu"
              className={isCompactViewport ? "w-full rounded-md bg-white/[0.03] py-1" : "w-60 rounded-lg border border-white/15 bg-[#12161F] shadow-2xl py-1.5"}
            >
            <div className="px-3 py-0.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
              User IR on Unit
            </div>
            {unitUserIrs.length > 0 ? (
              <div className="max-h-36 overflow-y-auto">
                {unitUserIrs.map((item) => (
                  <button
                    key={`${item.slotLabel}-${item.irName}`}
                    type="button"
                    role="menuitemradio"
                    aria-checked={item.isCurrent}
                    data-testid={`cab-menu-user-ir-item-${item.irIdx}`}
                    onClick={() => {
                      onSelectUserIr?.(item);
                      onClose();
                    }}
                    className="w-full px-3 py-1 flex items-center justify-between gap-2 text-left text-[11px] text-slate-200 hover:bg-white/10 focus:outline-none focus:bg-white/10"
                  >
                    <span className="truncate">
                      <span className="font-mono text-slate-400 mr-1.5">{item.slotLabel}</span>
                      {item.irName}
                    </span>
                    {item.isCurrent && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-3 py-1 text-[11px] text-slate-400">
                No user IRs stored on unit (0x6C / 0x09)
              </div>
            )}
            <div className="my-1 border-t border-white/10" />
            <button
              type="button"
              role="menuitem"
              data-testid="cab-menu-load-ir"
              disabled={!irUploadVerified && !onOpenLoadIr}
              title={
                irUploadVerified
                  ? "Upload .wav IR to device"
                  : "Hardware upload unverified — opens Prepare & Export"
              }
              onClick={() => {
                if (onOpenLoadIr) {
                  onOpenLoadIr();
                  onClose();
                }
              }}
              className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/10 disabled:opacity-45 disabled:cursor-not-allowed focus:outline-none focus:bg-white/10"
            >
              <span className="flex items-center gap-2">
                <Disc className="w-3.5 h-3.5 text-amber-400" />
                <span>Upload IR...</span>
              </span>
              {!irUploadVerified && (
                <span className="text-[9px] font-mono text-amber-300/80">Prepare</span>
              )}
            </button>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-settings"
        onClick={() => {
          onOpenCabSettings();
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
      >
        <Sliders className="w-3.5 h-3.5 text-sky-400" />
        <span>Cab settings...</span>
      </button>

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-change-model"
        onClick={() => {
          onOpenChangeModel();
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
      >
        <span className="w-3.5 h-3.5 inline-flex items-center justify-center text-[10px] font-mono text-emerald-300">⇄</span>
        <span>Change cab model...</span>
      </button>

      <div className="my-1 border-t border-white/10" />

      {hasMic && (
        <div
          className="relative"
          onMouseEnter={() => {
            if (isCompactViewport) return;
            if (micCloseTimerRef.current !== null) {
              window.clearTimeout(micCloseTimerRef.current);
              micCloseTimerRef.current = null;
            }
            setMicSubOpen(true);
            setUserIrSubOpen(false);
          }}
          onMouseLeave={() => {
            if (isCompactViewport) return;
            if (micCloseTimerRef.current !== null) {
              window.clearTimeout(micCloseTimerRef.current);
            }
            micCloseTimerRef.current = window.setTimeout(() => {
              setMicSubOpen(false);
              micCloseTimerRef.current = null;
            }, 180);
          }}
        >
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={micSubOpen}
            data-testid="cab-menu-mic"
            onClick={() => setMicSubOpen((v) => !v)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                setMicSubOpen(true);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                setMicSubOpen(false);
              }
            }}
            className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
          >
            <span>Mic</span>
            <ChevronRight className="w-3.5 h-3.5 opacity-60" />
          </button>

          {micSubOpen && (
            <div className={isCompactViewport ? "pl-3 pr-1.5 py-1 border-l border-white/15 ml-3 my-0.5" : "absolute left-full top-0 pl-1.5 z-50"}>
              <div
                role="menu"
                aria-label="Mic options"
                data-testid="cab-menu-mic-submenu"
                className={isCompactViewport ? "w-full rounded-md bg-white/[0.03] py-1" : "w-48 rounded-lg border border-white/15 bg-[#12161F] shadow-2xl py-1.5"}
              >
              {posSpec && (
                <button
                  type="button"
                  role="menuitem"
                  data-testid="cab-menu-mic-reset"
                  onClick={() => {
                    onResetMicPosition();
                    onClose();
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
                >
                  <RotateCcw className="w-3 h-3 text-amber-300" />
                  <span>Reset mic position</span>
                </button>
              )}
              {micSpec && (
                <>
                  <div className="my-1 border-t border-white/10" />
                  <div className="px-3 py-0.5 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Mic Type
                  </div>
                  {(micSpec.enumValues ?? []).map((lbl, idx) => (
                    <button
                      key={lbl}
                      type="button"
                      role="menuitemradio"
                      aria-checked={currentMicVal === idx}
                      data-testid={`cab-menu-mic-type-${lbl}`}
                      onClick={() => {
                        onSelectMicType(idx);
                        onClose();
                      }}
                      className="w-full px-3 py-1 flex items-center justify-between text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
                    >
                      <span>{lbl}</span>
                      {currentMicVal === idx && <Check className="w-3 h-3 text-emerald-400" />}
                    </button>
                  ))}
                </>
              )}
              </div>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-bypass"
        onClick={() => {
          onToggleBypass();
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
      >
        <Power className={`w-3.5 h-3.5 ${cabEnabled ? "text-emerald-400" : "text-slate-400"}`} />
        <span>{cabEnabled ? "Bypass cab (Off)" : "Enable cab (On)"}</span>
      </button>

      <div className="my-1 border-t border-white/10" />

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-copy"
        onClick={() => {
          onCopyCabSettings();
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
      >
        <Copy className="w-3.5 h-3.5 text-slate-300" />
        <span>Copy cab settings</span>
      </button>

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-paste"
        disabled={!hasClipboard}
        title={hasClipboard ? "Preview & paste copied cab settings" : "Copy cab settings first"}
        onClick={() => {
          if (hasClipboard) {
            onPasteCabSettings();
            onClose();
          }
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:bg-white/10"
      >
        <ClipboardPaste className="w-3.5 h-3.5 text-slate-300" />
        <span>Paste cab settings</span>
      </button>

      <button
        type="button"
        role="menuitem"
        data-testid="cab-menu-reset-defaults"
        onClick={() => {
          onResetToDefaults();
          onClose();
        }}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/10 focus:outline-none focus:bg-white/10"
      >
        <RotateCcw className="w-3.5 h-3.5 text-slate-300" />
        <span>Reset cab to model defaults</span>
      </button>

      {irLoaded && (
        <>
          <div className="my-1 border-t border-white/10" />
          <button
            type="button"
            role="menuitem"
            data-testid="cab-menu-remove-ir"
            onClick={() => {
              onRemoveIr();
              onClose();
            }}
            className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-rose-300 hover:bg-rose-500/15 focus:outline-none focus:bg-rose-500/15"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove IR / use factory cab</span>
          </button>
        </>
      )}
    </div>
  );

  if (isCompactViewport) {
    return (
      <div
        className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {menuBody}
      </div>
    );
  }

  return menuBody;
};

interface CabSettingsDrawerProps {
  open: boolean;
  modelId: number;
  enabled: boolean;
  specs: ParameterSpec[];
  values: Record<string, number>;
  namingMode: NamingMode;
  onClose: () => void;
  onChangeModel: (modelId: number) => void;
  onToggleEnabled: () => void;
  onChangeParam: (key: string, val: number) => void;
}

export const CabSettingsDrawer: React.FC<CabSettingsDrawerProps> = ({
  open,
  modelId,
  enabled,
  specs,
  values,
  namingMode,
  onClose,
  onChangeModel,
  onToggleEnabled,
  onChangeParam,
}) => {
  if (!open) return null;

  const cabModels = BLOCK_CATALOG.CAB.models;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cabinet Settings"
      data-testid="cab-settings-drawer"
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[86dvh] flex flex-col rounded-2xl bg-[#11151E] border border-white/15 text-slate-100 shadow-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-white/10 flex items-center justify-between bg-[#161B26] shrink-0">
          <div>
            <h3 className="text-sm font-semibold">Cabinet Settings</h3>
            <p className="text-[11px] text-slate-400">Schema-bound controls (synced to store &amp; device)</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cab settings"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">

        <div className="flex items-center justify-between gap-3 bg-white/[0.03] p-3 rounded-lg border border-white/10">
          <span className="text-xs font-medium">Cabinet Bypass</span>
          <button
            type="button"
            onClick={onToggleEnabled}
            className={`px-3 py-1 rounded text-xs font-semibold border ${
              enabled
                ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-200"
                : "bg-amber-500/15 border-amber-500/40 text-amber-200"
            }`}
          >
            {enabled ? "Active (ON)" : "Bypassed (OFF)"}
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300">Cabinet Model</label>
          <select
            aria-label="Cabinet Model"
            value={modelId}
            onChange={(e) => onChangeModel(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-black/50 border border-white/15 text-xs text-slate-100"
          >
            {cabModels.map((m) => {
              const entry = getGearEntry("CAB", m.id);
              const disp = entry ? formatGearDisplay(entry, namingMode).primaryName : m.name;
              return (
                <option key={m.id} value={m.id} className="bg-[#11151E]">
                  {m.id}. {disp}
                </option>
              );
            })}
          </select>
        </div>

        <div className="space-y-3 pt-1">
          {specs.map((spec) => {
            const val = values[spec.key] ?? spec.defaultValue;
            return (
              <div key={spec.key} className="space-y-1 bg-white/[0.02] p-2.5 rounded-lg border border-white/[0.07]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{spec.label}</span>
                  <span className="font-mono text-amber-300">
                    {formatParameterDisplayValue(spec, val)}
                  </span>
                </div>
                {spec.enumValues ? (
                  <select
                    aria-label={spec.label}
                    value={val}
                    onChange={(e) => onChangeParam(spec.key, Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded bg-black/50 border border-white/15 text-xs text-slate-100"
                  >
                    {spec.enumValues.map((lbl, idx) => (
                      <option key={lbl} value={idx} className="bg-[#11151E]">
                        {lbl}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="range"
                    aria-label={spec.label}
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={val}
                    onChange={(e) => onChangeParam(spec.key, Number(e.target.value))}
                    className="w-full accent-amber-400"
                  />
                )}
              </div>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
};

interface CabPasteDiffModalProps {
  open: boolean;
  diffItems: CabPasteDiffItem[];
  onConfirm: () => void;
  onCancel: () => void;
}

export const CabPasteDiffModal: React.FC<CabPasteDiffModalProps> = ({
  open,
  diffItems,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paste Cab Settings Preview"
      data-testid="cab-paste-diff-modal"
      className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-[#12161F] p-5 space-y-4 text-slate-100 shadow-2xl">
        <h3 className="text-sm font-semibold">Paste Cab Settings</h3>
        {diffItems.length === 0 ? (
          <p className="text-xs text-slate-400">No parameter differences to apply for this cabinet model.</p>
        ) : (
          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {diffItems.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded bg-white/[0.04] border border-white/[0.06]"
              >
                <span className="font-medium text-slate-200">{item.label}</span>
                <span className="font-mono text-slate-300">
                  {String(item.oldValue)} → <span className="text-amber-300">{String(item.newValue)}</span>
                </span>
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 rounded border border-white/15 text-xs text-slate-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            data-testid="cab-paste-confirm"
            disabled={diffItems.length === 0}
            onClick={onConfirm}
            className="px-3 py-1.5 rounded bg-amber-500 text-black font-semibold text-xs disabled:opacity-40 hover:bg-amber-400"
          >
            Apply ({diffItems.length})
          </button>
        </div>
      </div>
    </div>
  );
};
