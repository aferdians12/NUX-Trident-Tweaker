import React, { useRef, useState } from "react";

interface RotaryKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  accent?: "amber" | "cyan" | "emerald" | "violet" | "rose" | "slate";
  disabled?: boolean;
  onChange: (value: number) => void;
}

const ACCENT_STROKE: Record<NonNullable<RotaryKnobProps["accent"]>, string> = {
  amber: "#F59E0B",
  cyan: "#38BDF8",
  emerald: "#10B981",
  violet: "#A78BFA",
  rose: "#FB7185",
  slate: "#94A3B8",
};

const START_ANGLE = -135;
const END_ANGLE = 135;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? "0" : "1";
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y}`;
}

export const RotaryKnob: React.FC<RotaryKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 1,
  defaultValue,
  unit = "",
  accent = "amber",
  disabled = false,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const range = Math.max(1, max - min);
  const ratio = Math.min(1, Math.max(0, (value - min) / range));
  const angle = START_ANGLE + ratio * (END_ANGLE - START_ANGLE);
  const strokeColor = disabled ? "#475569" : ACCENT_STROKE[accent];

  const emitValue = (next: number) => {
    const clamped = Math.min(max, Math.max(min, Math.round(next / step) * step));
    if (clamped !== value) onChange(clamped);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
    setDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || disabled) return;
    const dy = dragRef.current.startY - e.clientY;
    const sensitivity = e.shiftKey ? 0.15 : 0.65;
    const delta = (dy * sensitivity * range) / 100;
    emitValue(dragRef.current.startVal + delta);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const dir = e.deltaY < 0 ? 1 : -1;
    emitValue(value + dir * step * (e.shiftKey ? 1 : 2));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    switch (e.key) {
      case "ArrowUp":
      case "ArrowRight":
        e.preventDefault();
        emitValue(value + step);
        break;
      case "ArrowDown":
      case "ArrowLeft":
        e.preventDefault();
        emitValue(value - step);
        break;
      case "PageUp":
        e.preventDefault();
        emitValue(value + step * 10);
        break;
      case "PageDown":
        e.preventDefault();
        emitValue(value - step * 10);
        break;
      case "Home":
        e.preventDefault();
        emitValue(min);
        break;
      case "End":
        e.preventDefault();
        emitValue(max);
        break;
    }
  };

  const handleDoubleClick = () => {
    if (disabled) return;
    emitValue(defaultValue ?? Math.round((min + max) / 2));
  };

  const indicatorStart = polarToCartesian(40, 40, 10, angle);
  const indicatorEnd = polarToCartesian(40, 40, 21, angle);

  return (
    <div className="flex flex-col items-center gap-1.5 select-none">
      <div
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-disabled={disabled}
        title={`${label}: ${value}${unit === "%" ? "%" : ""} (Drag, scroll, arrows, or double-click to reset)`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
        onDoubleClick={handleDoubleClick}
        className={`relative w-[76px] h-[76px] rounded-full flex items-center justify-center transition-transform ${
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-ns-resize"
        } ${dragging ? "scale-[1.03]" : ""}`}
      >
        <svg viewBox="0 0 80 80" className="w-full h-full overflow-visible">
          {/* Track background arc */}
          <path
            d={describeArc(40, 40, 31, START_ANGLE, END_ANGLE)}
            fill="none"
            stroke="#272F3C"
            strokeWidth="4.5"
            strokeLinecap="round"
          />
          {/* Value arc */}
          {ratio > 0.005 && (
            <path
              d={describeArc(40, 40, 31, START_ANGLE, angle)}
              fill="none"
              stroke={strokeColor}
              strokeWidth="4.5"
              strokeLinecap="round"
            />
          )}
          {/* Machined knob cap */}
          <circle
            cx="40"
            cy="40"
            r="23"
            fill="url(#knobGrad)"
            stroke={dragging ? strokeColor : "#364152"}
            strokeWidth="1.5"
          />
          <defs>
            <radialGradient id="knobGrad" cx="35%" cy="30%" r="70%">
              <stop offset="0%" stopColor="#333C4A" />
              <stop offset="100%" stopColor="#181D25" />
            </radialGradient>
          </defs>
          {/* Pointer line */}
          <line
            x1={indicatorStart.x}
            y1={indicatorStart.y}
            x2={indicatorEnd.x}
            y2={indicatorEnd.y}
            stroke={strokeColor}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      </div>

      <div className="text-center leading-tight">
        <div className="text-[12px] font-medium text-[#D5DCE6] truncate max-w-[96px]">{label}</div>
        <div className="text-[11px] font-mono tabular-nums text-[#8E98A8]">
          {value}
          {unit === "%" ? "%" : ""}
        </div>
      </div>
    </div>
  );
};
