import React, { useEffect, useRef, useState } from "react";
import { ParameterSpec, SkinBrief } from "@core/index";

interface SkinKnobProps {
  spec: ParameterSpec;
  value: number;
  skin: SkinBrief;
  disabled?: boolean;
  unknown?: boolean;
  onRetry?: () => void;
  onChange: (nextVal: number) => void;
}

/**
 * Procedural SVG rotary knob rendered in the active SkinBrief's knobStyle
 * (skirted-vintage, gold-cap-marshall, chicken-head, fluted-stomp, bakelite-mxr, rack-aluminum).
 * Strictly bound to ParameterSpec (min/max/step) from parameters.json.
 */
export const SkinKnob: React.FC<SkinKnobProps> = ({
  spec,
  value,
  skin,
  disabled = false,
  unknown = false,
  onRetry,
  onChange,
}) => {
  const [dragging, setDragging] = useState(false);
  const [fineMode, setFineMode] = useState(false);
  const [editingValue, setEditingValue] = useState(false);
  const [draftInput, setDraftInput] = useState(String(value));
  const dragStartRef = useRef<{
    x: number;
    y: number;
    startVal: number;
    activated: boolean;
    fine: boolean;
  } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDragging(false);
    setFineMode(false);
    setEditingValue(false);
    dragStartRef.current = null;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, [spec.key, skin.skinId]);

  useEffect(() => {
    if (!editingValue) setDraftInput(String(value));
  }, [value, editingValue]);

  const span = Math.max(1e-6, spec.max - spec.min);
  const ratio = Math.max(0, Math.min(1, (value - spec.min) / span));
  const angleDeg = -135 + ratio * 270;

  const clampStep = (v: number) => {
    const stepped = Math.round((v - spec.min) / spec.step) * spec.step + spec.min;
    return Math.max(spec.min, Math.min(spec.max, Math.round(stepped * 1000) / 1000));
  };

  const triggerHaptic = (ms = 6) => {
    try {
      const androidBridge = (
        window as unknown as { __TRIDENT_ANDROID__?: { hapticTick?: () => void } }
      ).__TRIDENT_ANDROID__;
      if (androidBridge?.hapticTick) {
        androidBridge.hapticTick();
        return;
      }
      navigator.vibrate?.(ms);
    } catch {
      // Ignore unsupported vibration
    }
  };

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (disabled || editingValue) return;
    setDragging(true);
    setFineMode(e.shiftKey);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      startVal: value,
      activated: false,
      fine: e.shiftKey,
    };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      if (dragStartRef.current && !dragStartRef.current.activated) {
        dragStartRef.current.fine = true;
        setFineMode(true);
        triggerHaptic(10);
      }
    }, 350);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragging || !dragStartRef.current || disabled) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = dragStartRef.current.y - e.clientY;

    if (!dragStartRef.current.activated) {
      // Avoid hijacking horizontal scroll gestures before vertical activation threshold
      if (Math.abs(dx) > 12 && Math.abs(dy) < 6) {
        clearLongPress();
        setDragging(false);
        setFineMode(false);
        dragStartRef.current = null;
        return;
      }
      if (Math.abs(dy) < 6) return;
      dragStartRef.current.activated = true;
      dragStartRef.current.y = e.clientY;
      dragStartRef.current.startVal = value;
      clearLongPress();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic test environments
      }
      return;
    }

    e.preventDefault();
    const isFine = dragStartRef.current.fine || e.shiftKey;
    if (isFine !== fineMode) setFineMode(isFine);
    const sensitivityPx = isFine ? 420 : 140;
    const delta = (dy / sensitivityPx) * span;
    const next = clampStep(dragStartRef.current.startVal + delta);
    if (next !== value) {
      triggerHaptic(4);
      onChange(next);
    }
  };

  const handlePointerUp = () => {
    clearLongPress();
    setDragging(false);
    setFineMode(false);
    dragStartRef.current = null;
  };

  const nudge = (dir: -1 | 1) => {
    if (disabled) return;
    const next = clampStep(value + dir * spec.step);
    if (next !== value) {
      triggerHaptic(6);
      onChange(next);
    }
  };

  const commitTypedValue = () => {
    setEditingValue(false);
    const parsed = Number(draftInput);
    if (Number.isFinite(parsed)) {
      const next = clampStep(parsed);
      if (next !== value) onChange(next);
    } else {
      setDraftInput(String(value));
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (disabled) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    const next = clampStep(value + dir * Math.max(spec.step, span / 50));
    if (next !== value) {
      triggerHaptic();
      onChange(next);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    let next = value;
    const fine = spec.step;
    const coarse = Math.max(spec.step * 5, span / 10);
    if (e.key === "ArrowUp" || e.key === "ArrowRight") next = value + fine;
    else if (e.key === "ArrowDown" || e.key === "ArrowLeft") next = value - fine;
    else if (e.key === "PageUp") next = value + coarse;
    else if (e.key === "PageDown") next = value - coarse;
    else if (e.key === "Home") next = spec.min;
    else if (e.key === "End") next = spec.max;
    else return;
    e.preventDefault();
    const clamped = clampStep(next);
    if (clamped !== value) {
      triggerHaptic();
      onChange(clamped);
    }
  };

  const { knobBody, knobPointer, accent, labelText } = skin.palette;

  return (
    <div
      className={`flex flex-col items-center gap-1 select-none min-w-[76px] ${
        unknown ? "opacity-60" : ""
      }`}
    >
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={`${spec.label}, ${value}${spec.unit}`}
        aria-valuemin={spec.min}
        aria-valuemax={spec.max}
        aria-valuenow={value}
        aria-valuetext={`${value}${spec.unit}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        style={{ touchAction: dragging ? "none" : "pan-x" }}
        className={`relative w-14 h-14 flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
          disabled ? "opacity-45 cursor-not-allowed" : "cursor-ns-resize"
        }`}
      >
        {fineMode && (
          <span className="absolute -top-2 px-1 rounded bg-amber-500 text-[#0D1015] text-[8px] font-bold tracking-wider z-10 pointer-events-none">
            FINE
          </span>
        )}
        <svg viewBox="0 0 64 64" className="w-14 h-14 overflow-visible">
          {/* Dial tick marks around 270 deg sweep */}
          {Array.from({ length: 11 }, (_, idx) => {
            const a = ((-135 + idx * 27 - 90) * Math.PI) / 180;
            const x1 = 32 + Math.cos(a) * 26;
            const y1 = 32 + Math.sin(a) * 26;
            const x2 = 32 + Math.cos(a) * 29.5;
            const y2 = 32 + Math.sin(a) * 29.5;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={labelText}
                strokeOpacity={idx / 10 <= ratio ? 0.9 : 0.35}
                strokeWidth={idx % 5 === 0 ? 1.8 : 1.1}
                strokeLinecap="round"
              />
            );
          })}

          {/* Rotating knob body */}
          <g
            transform={`rotate(${angleDeg} 32 32)`}
            className="transition-transform duration-75 motion-reduce:transition-none"
          >
            {skin.knobStyle === "chicken-head" ? (
              <>
                <circle cx="32" cy="32" r="16" fill={knobBody} stroke={accent} strokeWidth="1.2" />
                <polygon
                  points="32,9 37,24 35,44 29,44 27,24"
                  fill={knobBody}
                  stroke={knobPointer}
                  strokeWidth="1.2"
                />
                <line
                  x1="32"
                  y1="11"
                  x2="32"
                  y2="23"
                  stroke={knobPointer}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </>
            ) : skin.knobStyle === "gold-cap-marshall" ? (
              <>
                <circle cx="32" cy="32" r="20" fill={knobBody} stroke="#090A0C" strokeWidth="1.5" />
                <circle cx="32" cy="32" r="14.5" fill={knobPointer} fillOpacity="0.92" />
                <circle cx="32" cy="32" r="13" fill="none" stroke="#141416" strokeWidth="0.8" strokeOpacity="0.4" />
                <line
                  x1="32"
                  y1="13"
                  x2="32"
                  y2="24"
                  stroke="#111317"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </>
            ) : skin.knobStyle === "skirted-vintage" ? (
              <>
                <circle cx="32" cy="32" r="21" fill={knobBody} stroke="#334155" strokeWidth="1.2" />
                <circle cx="32" cy="32" r="14" fill="#1F242D" stroke={knobPointer} strokeWidth="1.1" />
                <circle cx="32" cy="32" r="10" fill={knobPointer} fillOpacity="0.85" />
                <line
                  x1="32"
                  y1="11"
                  x2="32"
                  y2="22"
                  stroke={knobPointer}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </>
            ) : skin.knobStyle === "bakelite-mxr" ? (
              <>
                <circle cx="32" cy="32" r="20" fill={knobBody} stroke="#000000" strokeWidth="1.4" />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                  <line
                    key={deg}
                    x1="32"
                    y1="12"
                    x2="32"
                    y2="16"
                    stroke="#3F4856"
                    strokeWidth="2"
                    transform={`rotate(${deg} 32 32)`}
                  />
                ))}
                <line
                  x1="32"
                  y1="13"
                  x2="32"
                  y2="26"
                  stroke={knobPointer}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </>
            ) : skin.knobStyle === "rack-aluminum" ? (
              <>
                <circle cx="32" cy="32" r="19" fill={knobBody} stroke="#475569" strokeWidth="1.5" />
                <circle cx="32" cy="32" r="15" fill="none" stroke="#94A3B8" strokeWidth="1" strokeDasharray="2 2" />
                <line
                  x1="32"
                  y1="14"
                  x2="32"
                  y2="25"
                  stroke={knobPointer}
                  strokeWidth="2.6"
                  strokeLinecap="round"
                />
              </>
            ) : (
              /* fluted-stomp */
              <>
                <circle cx="32" cy="32" r="19.5" fill={knobBody} stroke={accent} strokeWidth="1.2" strokeOpacity="0.65" />
                <circle cx="32" cy="32" r="13.5" fill="#1C212A" />
                <line
                  x1="32"
                  y1="13"
                  x2="32"
                  y2="24"
                  stroke={knobPointer}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              </>
            )}
          </g>
        </svg>
      </div>

      <span
        className="text-[11px] font-semibold tracking-wide text-center leading-tight max-w-[84px] truncate"
        style={{ color: labelText }}
        title={spec.label}
      >
        {spec.label}
      </span>
      <div
        className="text-[10px] font-mono opacity-90 tabular-nums flex items-center gap-1"
        style={{ color: labelText }}
      >
        {unknown ? (
          <>
            <span data-testid={`knob-unknown-${spec.key}`} className="text-amber-300">
              Unknown
            </span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="underline text-[9px] text-sky-300 hover:text-white"
              >
                Retry
              </button>
            )}
          </>
        ) : editingValue ? (
          <input
            type="number"
            inputMode="decimal"
            aria-label={`Enter ${spec.label} value`}
            min={spec.min}
            max={spec.max}
            step={spec.step}
            value={draftInput}
            autoFocus
            onChange={(e) => setDraftInput(e.target.value)}
            onBlur={commitTypedValue}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitTypedValue();
              if (e.key === "Escape") {
                setDraftInput(String(value));
                setEditingValue(false);
              }
            }}
            className="w-14 px-1 py-0.5 rounded bg-[#0D1015] border border-amber-400/60 text-center text-[11px] font-mono text-white focus:outline-none"
          />
        ) : (
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              disabled={disabled || value <= spec.min}
              aria-label={`Decrease ${spec.label}`}
              onClick={() => nudge(-1)}
              className="lg:hidden min-w-[28px] min-h-[28px] rounded bg-white/[0.08] active:bg-white/[0.2] text-xs font-bold flex items-center justify-center disabled:opacity-30"
            >
              -
            </button>
            <button
              type="button"
              disabled={disabled}
              aria-label={`Edit ${spec.label} value`}
              onClick={() => {
                if (!disabled) {
                  setDraftInput(String(value));
                  setEditingValue(true);
                }
              }}
              className="min-h-[28px] px-1.5 rounded hover:bg-white/[0.08] active:bg-white/[0.15] cursor-text"
              title="Tap to type exact value"
            >
              {value}
              {spec.unit}
            </button>
            <button
              type="button"
              disabled={disabled || value >= spec.max}
              aria-label={`Increase ${spec.label}`}
              onClick={() => nudge(1)}
              className="lg:hidden min-w-[28px] min-h-[28px] rounded bg-white/[0.08] active:bg-white/[0.2] text-xs font-bold flex items-center justify-center disabled:opacity-30"
            >
              +
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
