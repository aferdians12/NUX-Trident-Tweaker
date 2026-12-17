import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RotateCcw, Undo2, Redo2, Mic } from "lucide-react";
import type { ParameterSpec } from "../../core/schema";
import micMappingRaw from "../cab/micMapping.json";

export interface CabMicSnapPoint {
  value: number;
  label: string;
  xNorm: number;
}

export interface CabMicModelMapping {
  modelId: number;
  nuxName: string;
  layout: string;
  speakerCount: number;
  cols: number;
  rows: number;
  hasMicParams: boolean;
  axis: "horizontal-1d" | "none";
  positionParamKey: string;
  micTypeParamKey: string;
  snapPoints: CabMicSnapPoint[];
}

const MIC_MAPPINGS = micMappingRaw.models as CabMicModelMapping[];
const MIC_MAPPING_BY_ID = new Map<number, CabMicModelMapping>(
  MIC_MAPPINGS.map((m) => [m.modelId, m]),
);

export function getCabMicMapping(modelId?: number): CabMicModelMapping {
  if (typeof modelId === "number") {
    const found = MIC_MAPPING_BY_ID.get(modelId);
    if (found) return found;
  }
  return MIC_MAPPINGS[0];
}

export function xNormToMicPosition(xNorm: number, snapPoints: CabMicSnapPoint[]): number {
  let best = snapPoints[0]?.value ?? 1;
  let bestDist = Infinity;
  for (const pt of snapPoints) {
    const d = Math.abs(xNorm - pt.xNorm);
    if (d < bestDist) {
      bestDist = d;
      best = pt.value;
    }
  }
  return best;
}

export function micPositionToXNorm(value: number, snapPoints: CabMicSnapPoint[]): number {
  const found = snapPoints.find((pt) => pt.value === value);
  return found ? found.xNorm : 0.5;
}

interface CabMicStageProps {
  modelId?: number;
  grilleStyle?: React.CSSProperties;
  labelColor: string;
  accentColor: string;
  specs: ParameterSpec[];
  values: Record<string, number>;
  onChangeParam: (key: string, value: number) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenContextMenu?: (x: number, y: number) => void;
  onDropIrFile?: (file: File) => void;
}

export const CabMicStage: React.FC<CabMicStageProps> = ({
  modelId,
  grilleStyle,
  labelColor,
  accentColor,
  specs,
  values,
  onChangeParam,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onOpenContextMenu,
  onDropIrFile,
}) => {
  const mapping = useMemo(() => getCabMicMapping(modelId), [modelId]);
  const micSpec = specs.find((s) => s.key === mapping.micTypeParamKey) ?? specs.find((s) => /mic\s*type/i.test(s.label));
  const posSpec = specs.find((s) => s.key === mapping.positionParamKey) ?? specs.find((s) => /mic\s*pos/i.test(s.label));

  const [snapEnabled, setSnapEnabled] = useState(true);
  const [draggingXNorm, setDraggingXNorm] = useState<number | null>(null);
  const [fineMode, setFineMode] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef(false);
  const touchMenuTimerRef = useRef<number | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startXNorm: number;
    stageWidth: number;
    lastSentVal: number;
    hasMoved: boolean;
    longPressTimer: number | null;
    rafId: number | null;
    pendingVal: number | null;
  } | null>(null);

  // Reset transient drag state when model changes
  useEffect(() => {
    setDraggingXNorm(null);
    setFineMode(false);
  }, [modelId]);

  const posVal = posSpec ? (values[posSpec.key] ?? posSpec.defaultValue) : 1;
  const micVal = micSpec ? (values[micSpec.key] ?? micSpec.defaultValue) : 0;
  const posName = posSpec?.enumValues?.[posVal] ?? `Step ${posVal}`;
  const micName = micSpec?.enumValues?.[micVal] ?? "SM57";
  const isReadOnly = posSpec?.confidence === "UNVERIFIED" || micSpec?.confidence === "UNVERIFIED";

  const controlledXNorm = micPositionToXNorm(posVal, mapping.snapPoints);
  const displayXNorm = draggingXNorm !== null ? draggingXNorm : controlledXNorm;

  const commitPosValue = useCallback(
    (nextVal: number) => {
      if (!posSpec || isReadOnly) return;
      const clamped = Math.max(posSpec.min, Math.min(posSpec.max, Math.round(nextVal)));
      onChangeParam(posSpec.key, clamped);
    },
    [posSpec, isReadOnly, onChangeParam],
  );

  const clearTimers = () => {
    const st = dragStateRef.current;
    if (!st) return;
    if (st.longPressTimer !== null) {
      window.clearTimeout(st.longPressTimer);
      st.longPressTimer = null;
    }
    if (st.rafId !== null) {
      window.cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
  };

  useEffect(() => () => clearTimers(), []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!posSpec || !mapping.hasMicParams || isReadOnly) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    if (typeof target.setPointerCapture === "function") {
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic jsdom pointer tests
      }
    }
    const startXNorm = controlledXNorm;
    const timer = window.setTimeout(() => {
      if (dragStateRef.current && !dragStateRef.current.hasMoved) {
        setFineMode(true);
      }
    }, 450);

    const rectWidth = Math.max(stageRef.current?.getBoundingClientRect().width ?? 176, 80);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startXNorm,
      stageWidth: rectWidth,
      lastSentVal: posVal,
      hasMoved: false,
      longPressTimer: timer,
      rafId: null,
      pendingVal: null,
    };
    setDraggingXNorm(startXNorm);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId || !posSpec) return;
    e.preventDefault();

    const width = st.stageWidth;
    const deltaPx = e.clientX - st.startClientX;
    if (Math.abs(deltaPx) > 4 && !st.hasMoved) {
      st.hasMoved = true;
      if (st.longPressTimer !== null) {
        window.clearTimeout(st.longPressTimer);
        st.longPressTimer = null;
      }
    }
    const speed = fineMode ? 0.4 : 1.0;
    const rawX = Math.max(0.12, Math.min(0.88, st.startXNorm + (deltaPx * speed) / width));
    const nextVal = xNormToMicPosition(rawX, mapping.snapPoints);
    const visualX = snapEnabled ? micPositionToXNorm(nextVal, mapping.snapPoints) : rawX;
    setDraggingXNorm(visualX);

    if (nextVal !== st.lastSentVal) {
      st.pendingVal = nextVal;
      if (st.rafId === null) {
        st.rafId = window.requestAnimationFrame(() => {
          const cur = dragStateRef.current;
          if (!cur) return;
          cur.rafId = null;
          if (cur.pendingVal !== null && cur.pendingVal !== cur.lastSentVal) {
            cur.lastSentVal = cur.pendingVal;
            commitPosValue(cur.pendingVal);
          }
        });
      }
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    clearTimers();
    if (stageRef.current && posSpec) {
      const rect = stageRef.current.getBoundingClientRect();
      const width = Math.max(rect.width, 80);
      const deltaPx = e.clientX - st.startClientX;
      const speed = fineMode ? 0.4 : 1.0;
      const rawX = Math.max(0.12, Math.min(0.88, st.startXNorm + (deltaPx * speed) / width));
      const finalVal = xNormToMicPosition(rawX, mapping.snapPoints);
      if (finalVal !== st.lastSentVal || st.hasMoved) {
        commitPosValue(finalVal);
      }
    }
    if (st.hasMoved) {
      justDraggedRef.current = true;
      window.setTimeout(() => {
        justDraggedRef.current = false;
      }, 120);
    }
    dragStateRef.current = null;
    setDraggingXNorm(null);
    setFineMode(false);
  };

  const handleMarkerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!posSpec || isReadOnly) return;
    // Left/Up moves toward MIC CENTER (2); Right/Down moves toward MIC EDGE (0)
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      commitPosValue(e.shiftKey ? posSpec.max : posVal + posSpec.step);
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      commitPosValue(e.shiftKey ? posSpec.min : posVal - posSpec.step);
    } else if (e.key === "Home") {
      e.preventDefault();
      commitPosValue(posSpec.max);
    } else if (e.key === "End") {
      e.preventDefault();
      commitPosValue(posSpec.min);
    }
  };

  const clearTouchMenuTimer = () => {
    if (touchMenuTimerRef.current !== null) {
      window.clearTimeout(touchMenuTimerRef.current);
      touchMenuTimerRef.current = null;
    }
  };

  return (
    <div
      data-testid="cab-speaker-front"
      onContextMenu={(e) => {
        if (!onOpenContextMenu) return;
        e.preventDefault();
        if (justDraggedRef.current) return;
        onOpenContextMenu(e.clientX, e.clientY);
      }}
      onPointerDown={(e) => {
        if (!onOpenContextMenu || e.pointerType !== "touch") return;
        const cx = e.clientX;
        const cy = e.clientY;
        clearTouchMenuTimer();
        touchMenuTimerRef.current = window.setTimeout(() => {
          if (!justDraggedRef.current && !dragStateRef.current?.hasMoved) {
            onOpenContextMenu(cx, cy);
          }
        }, 550);
      }}
      onPointerMove={clearTouchMenuTimer}
      onPointerUp={clearTouchMenuTimer}
      onPointerCancel={clearTouchMenuTimer}
      onKeyDown={(e) => {
        if (!onOpenContextMenu) return;
        if ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu") {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          onOpenContextMenu(rect.left + rect.width / 2, rect.top + rect.height / 2);
        }
      }}
      onDragOver={(e) => {
        if (onDropIrFile) e.preventDefault();
      }}
      onDrop={(e) => {
        if (!onDropIrFile) return;
        const f = e.dataTransfer.files?.[0];
        if (f && /\.wav$/i.test(f.name)) {
          e.preventDefault();
          onDropIrFile(f);
        }
      }}
      className="mx-4 mt-3 px-4 py-3 rounded border border-black/45 flex flex-col md:flex-row items-center justify-between gap-4"
      style={grilleStyle}
    >
      {/* Left: Cabinet Layout & Active Mic Summary */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="text-[10px] font-mono space-y-0.5" style={{ color: labelColor }}>
          <div className="font-semibold">
            {mapping.layout.replace("x", "×")}
          </div>
          <div className="opacity-80">
            {micName} · {posName}
          </div>
        </div>
      </div>

      {/* Center: Interactive 1D Speaker Cone + Draggable Mic Marker */}
      {mapping.hasMicParams && posSpec ? (
        <div className="flex flex-col items-center gap-1.5">
          <div
            ref={stageRef}
            data-testid="cab-mic-cone-stage"
            className="relative w-44 h-28 rounded-lg border border-white/15 bg-black/55 overflow-hidden select-none"
            style={{ touchAction: "none" }}
          >
            {/* Speaker Cone SVG */}
            <svg viewBox="0 0 176 112" className="w-full h-full pointer-events-none" aria-hidden="true">
              <circle cx="88" cy="56" r="48" fill="#12161F" stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
              <circle cx="88" cy="56" r="36" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="3 3" />
              <circle cx="88" cy="56" r="16" fill="#1C2230" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
              {/* Snap point ticks (Center=0.14? Wait: Center is at speaker center 50%, Edge is outer rim) */}
              {snapEnabled &&
                mapping.snapPoints.map((pt) => {
                  const cx = pt.xNorm * 176;
                  return (
                    <g key={pt.value}>
                      <line x1={cx} y1="10" x2={cx} y2="102" stroke="rgba(251,191,36,0.22)" strokeWidth="1" strokeDasharray="2 2" />
                      <circle cx={cx} cy="56" r="2.5" fill={pt.value === posVal ? "#FBBF24" : "rgba(255,255,255,0.3)"} />
                    </g>
                  );
                })}
            </svg>

            {/* Draggable Mic Marker (>= 48dp hit target) */}
            <div
              role="slider"
              tabIndex={isReadOnly ? -1 : 0}
              data-testid="cab-mic-marker"
              aria-label="Mic Position"
              aria-valuemin={posSpec.min}
              aria-valuemax={posSpec.max}
              aria-valuenow={posVal}
              aria-valuetext={`${posName} (${micName})`}
              aria-disabled={isReadOnly}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUpOrCancel}
              onPointerCancel={handlePointerUpOrCancel}
              onKeyDown={handleMarkerKeyDown}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-14 h-14 sm:w-12 sm:h-12 rounded-full flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 motion-reduce:transition-none ${
                isReadOnly ? "cursor-not-allowed opacity-70" : "cursor-grab active:cursor-grabbing"
              }`}
              style={{
                left: `${displayXNorm * 100}%`,
                touchAction: "none",
              }}
            >
              <span
                className="w-8 h-8 rounded-full border-2 shadow-lg flex items-center justify-center bg-[#0F131A]/95 text-amber-300"
                style={{ borderColor: accentColor }}
              >
                <Mic className="w-3.5 h-3.5" />
              </span>
            </div>

            {fineMode && (
              <span className="absolute top-1 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-[9px] font-mono text-amber-200">
                Fine
              </span>
            )}
            {isReadOnly && (
              <span
                data-testid="cab-mic-not-verified"
                className="absolute top-1 right-1.5 px-1.5 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-[9px] font-mono text-rose-200"
              >
                Not verified
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[10px] font-mono" style={{ color: labelColor }}>
            <span data-testid="cab-mic-live-label" className="font-semibold">
              {posName}
            </span>
            <span className="opacity-60">·</span>
            <label className="inline-flex items-center gap-1 cursor-pointer select-none">
              <input
                type="checkbox"
                data-testid="cab-mic-snap-toggle"
                checked={snapEnabled}
                onChange={(e) => setSnapEnabled(e.target.checked)}
                className="accent-amber-400 w-3 h-3"
              />
              <span>Snap</span>
            </label>
          </div>
        </div>
      ) : null}

      {/* Right: Mic Type, Fine Nudges, Reset, Undo/Redo */}
      {mapping.hasMicParams && posSpec && (
        <div className="flex flex-col gap-1.5 items-end text-[10px]" style={{ color: labelColor }}>
          {micSpec && (
            <div className="flex items-center gap-1.5">
              <span className="opacity-75 font-mono">Mic</span>
              <select
                data-testid="cab-mic-type-select"
                aria-label="Mic Type"
                value={micVal}
                disabled={isReadOnly}
                onChange={(e) => onChangeParam(micSpec.key, Number(e.target.value))}
                className="px-2 py-1 rounded bg-black/55 border border-white/20 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-amber-400"
              >
                {(micSpec.enumValues ?? []).map((lbl, idx) => (
                  <option key={lbl} value={idx} className="bg-[#11161F] text-slate-100">
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="cab-mic-nudge-minus"
              aria-label="Decrease mic position"
              disabled={isReadOnly || posVal <= posSpec.min}
              onClick={() => commitPosValue(posVal - posSpec.step)}
              className="px-2 py-0.5 rounded bg-black/50 border border-white/20 font-mono text-slate-100 disabled:opacity-35 hover:border-amber-400"
            >
              -
            </button>
            <span className="px-1.5 font-mono text-slate-100 min-w-[2.2rem] text-center">
              {posVal}/{posSpec.max}
            </span>
            <button
              type="button"
              data-testid="cab-mic-nudge-plus"
              aria-label="Increase mic position"
              disabled={isReadOnly || posVal >= posSpec.max}
              onClick={() => commitPosValue(posVal + posSpec.step)}
              className="px-2 py-0.5 rounded bg-black/50 border border-white/20 font-mono text-slate-100 disabled:opacity-35 hover:border-amber-400"
            >
              +
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="cab-mic-reset"
              disabled={isReadOnly}
              onClick={() => commitPosValue(posSpec.defaultValue)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/50 border border-white/20 text-[10px] text-slate-100 disabled:opacity-35 hover:border-amber-400"
              title="Reset mic position"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
            {onUndo && (
              <button
                type="button"
                data-testid="cab-mic-undo"
                aria-label="Undo mic change"
                disabled={!canUndo}
                onClick={onUndo}
                className="p-1 rounded bg-black/50 border border-white/20 text-slate-100 disabled:opacity-35 hover:border-amber-400"
                title="Undo"
              >
                <Undo2 className="w-3 h-3" />
              </button>
            )}
            {onRedo && (
              <button
                type="button"
                data-testid="cab-mic-redo"
                aria-label="Redo mic change"
                disabled={!canRedo}
                onClick={onRedo}
                className="p-1 rounded bg-black/50 border border-white/20 text-slate-100 disabled:opacity-35 hover:border-amber-400"
                title="Redo"
              >
                <Redo2 className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
