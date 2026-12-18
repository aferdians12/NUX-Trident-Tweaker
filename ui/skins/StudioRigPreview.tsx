import React, { useRef, useState } from "react";
import { SkinBrief } from "@core/index";

interface StudioRigPreviewProps {
  ampSkin: SkinBrief;
  cabSkin: SkinBrief;
  ampDisplayName: string;
  cabDisplayName: string;
  micLabel: string;
  micPositionLabel: string;
  micPosValue?: number;
  onChangeMicPosition?: (nextVal: number) => void;
  ampEnabled: boolean;
  cabEnabled: boolean;
  onSelectAmp: () => void;
  onSelectCab: () => void;
}

/**
 * 100% original procedural SVG studio rig preview (amp head + speaker cabinet + studio
 * condenser mic on a boom stand) standing on the hardwood studio floor — zero copied photos
 * or third-party logos. Clicking the head selects AMP; clicking the cab selects CAB.
 */
export const StudioRigPreview: React.FC<StudioRigPreviewProps> = ({
  ampSkin,
  cabSkin,
  ampDisplayName,
  cabDisplayName,
  micLabel,
  micPositionLabel,
  micPosValue,
  onChangeMicPosition,
  ampEnabled,
  cabEnabled,
  onSelectAmp,
  onSelectCab,
}) => {
  const resolvedPos =
    typeof micPosValue === "number"
      ? micPosValue
      : /edge/i.test(micPositionLabel)
        ? 0
        : /middle/i.test(micPositionLabel)
          ? 1
          : 2;
  const controlledX = resolvedPos === 0 ? 148 : resolvedPos === 1 ? 168 : 186;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragX, setDragX] = useState<number | null>(null);
  const dragRef = useRef<{ active: boolean; pointerId: number; lastVal: number } | null>(null);

  const micOffsetX = dragX !== null ? dragX : controlledX;

  const xToPos = (svgX: number): number => {
    if (svgX < 158) return 0; // MIC EDGE
    if (svgX < 177) return 1; // MIC MIDDLE
    return 2; // MIC CENTER
  };

  const clientToSvgX = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return controlledX;
    const rect = svg.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const svgX = ((clientX - rect.left) / width) * 320;
    return Math.max(144, Math.min(190, svgX));
  };

  const handleMicPointerDown = (e: React.PointerEvent<SVGGElement>) => {
    if (!onChangeMicPosition) return;
    e.preventDefault();
    e.stopPropagation();
    if (typeof e.currentTarget.setPointerCapture === "function") {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore in synthetic tests
      }
    }
    dragRef.current = { active: true, pointerId: e.pointerId, lastVal: resolvedPos };
    setDragX(controlledX);
  };

  const handleMicPointerMove = (e: React.PointerEvent<SVGGElement>) => {
    const st = dragRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId || !onChangeMicPosition) return;
    e.preventDefault();
    const nextSvgX = clientToSvgX(e.clientX);
    setDragX(nextSvgX);
    const nextPos = xToPos(nextSvgX);
    if (nextPos !== st.lastVal) {
      st.lastVal = nextPos;
      onChangeMicPosition(nextPos);
    }
  };

  const handleMicPointerUp = (e: React.PointerEvent<SVGGElement>) => {
    const st = dragRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    if (onChangeMicPosition) {
      const finalPos = xToPos(clientToSvgX(e.clientX));
      if (finalPos !== st.lastVal) {
        onChangeMicPosition(finalPos);
      }
    }
    dragRef.current = null;
    setDragX(null);
  };

  const handleMicKeyDown = (e: React.KeyboardEvent<SVGGElement>) => {
    if (!onChangeMicPosition) return;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      onChangeMicPosition(Math.min(2, resolvedPos + 1));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      onChangeMicPosition(Math.max(0, resolvedPos - 1));
    }
  };

  return (
    <div className="relative flex flex-col items-center lg:items-end w-full lg:w-auto select-none">
      <svg
        ref={svgRef}
        viewBox="0 0 320 220"
        className="w-full max-w-[225px] sm:max-w-[300px] h-auto drop-shadow-[0_18px_28px_rgba(0,0,0,0.75)]"
        role="img"
        aria-label={`Studio rig preview: ${ampDisplayName} head over ${cabDisplayName} cabinet with ${micLabel} microphone`}
      >
        {/* Floor contact shadow */}
        <ellipse cx="185" cy="204" rx="108" ry="11" fill="rgba(0,0,0,0.6)" />

        {/* === AMP HEAD (Clickable -> selects AMP) === */}
        <g
          onClick={onSelectAmp}
          className="cursor-pointer transition-opacity hover:opacity-95"
          opacity={ampEnabled ? 1 : 0.45}
        >
          {/* Carry handle */}
          <rect x="166" y="10" width="40" height="6" rx="3" fill="#0E1014" stroke="#334155" strokeWidth="1" />
          {/* Head enclosure */}
          <rect
            x="104"
            y="16"
            width="164"
            height="50"
            rx="5"
            fill={ampSkin.palette.enclosure}
            stroke={ampSkin.palette.trim}
            strokeWidth="1.5"
          />
          {/* Top vent / grille strip */}
          <rect x="112" y="22" width="148" height="16" rx="2" fill="#0B0D11" fillOpacity="0.65" />
          <text
            x="186"
            y="33"
            textAnchor="middle"
            fill="#E2E8F0"
            fontSize="8.5"
            fontFamily="Inter, sans-serif"
            fontWeight="600"
            letterSpacing="0.06em"
          >
            {ampSkin.typographyVibe.displayTitle.slice(0, 16)}
          </text>
          {/* Faceplate strip */}
          <rect
            x="112"
            y="41"
            width="148"
            height="18"
            rx="2"
            fill={ampSkin.palette.faceplate}
            stroke={ampSkin.palette.accent}
            strokeOpacity="0.5"
            strokeWidth="0.9"
          />
          {/* Power LED */}
          <circle
            cx="121"
            cy="50"
            r="2.6"
            fill={ampEnabled ? ampSkin.indicators.color : "#334155"}
          />
          {/* Mini knobs row */}
          {[138, 154, 170, 186, 202, 218, 234].map((kx) => (
            <circle
              key={kx}
              cx={kx}
              cy="50"
              r="3.8"
              fill={ampSkin.palette.knobBody}
              stroke={ampSkin.palette.knobPointer}
              strokeWidth="0.9"
            />
          ))}
        </g>

        {/* === SPEAKER CABINET (Clickable -> selects CAB) === */}
        <g
          onClick={onSelectCab}
          className="cursor-pointer transition-opacity hover:opacity-95"
          opacity={cabEnabled ? 1 : 0.45}
        >
          <rect
            x="92"
            y="70"
            width="188"
            height="130"
            rx="6"
            fill={cabSkin.palette.enclosure}
            stroke={cabSkin.palette.trim}
            strokeWidth="1.8"
          />
          {/* Speaker baffle / grille cloth */}
          <rect
            x="102"
            y="80"
            width="168"
            height="110"
            rx="3"
            fill={cabSkin.palette.faceplate}
            stroke="rgba(0,0,0,0.6)"
            strokeWidth="1.2"
          />
          {/* Subtle speaker cones behind grille */}
          {[
            [144, 112],
            [228, 112],
            [144, 158],
            [228, 158],
          ].map(([cx, cy], idx) => (
            <g key={idx}>
              <circle cx={cx} cy={cy} r="22" fill="#07080B" fillOpacity="0.48" />
              <circle cx={cx} cy={cy} r="7.5" fill="#181C24" fillOpacity="0.7" />
            </g>
          ))}
          {/* Plain generic cab label (no brand logo) */}
          <rect
            x="148"
            y="126"
            width="76"
            height="16"
            rx="2"
            fill="rgba(10,12,16,0.78)"
            stroke={cabSkin.palette.accent}
            strokeOpacity="0.45"
            strokeWidth="0.8"
          />
          <text
            x="186"
            y="137"
            textAnchor="middle"
            fill="#F1F5F9"
            fontSize="8"
            fontFamily="Inter, sans-serif"
            fontWeight="600"
            letterSpacing="0.06em"
          >
            {cabSkin.typographyVibe.displayTitle.slice(0, 12)}
          </text>
        </g>

        {/* === STUDIO MICROPHONE ON BOOM STAND (Draggable) === */}
        <g>
          {/* Tripod base */}
          <line x1="92" y1="204" x2="118" y2="188" stroke="#64748B" strokeWidth="2.5" strokeLinecap="round" pointerEvents="none" />
          <line x1="144" y1="204" x2="118" y2="188" stroke="#64748B" strokeWidth="2.5" strokeLinecap="round" pointerEvents="none" />
          <line x1="118" y1="164" x2="118" y2="205" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" pointerEvents="none" />
          {/* Boom arm pointing toward speaker cone */}
          <line
            x1="96"
            y1="146"
            x2={micOffsetX - 6}
            y2="162"
            stroke="#CBD5E1"
            strokeWidth="2.6"
            strokeLinecap="round"
            pointerEvents="none"
          />
          {/* Draggable Condenser / Dynamic Mic Capsule + Tag */}
          <g
            data-testid="studio-rig-mic-handle"
            role={onChangeMicPosition ? "slider" : undefined}
            tabIndex={onChangeMicPosition ? 0 : undefined}
            aria-label={onChangeMicPosition ? "Studio Rig Mic Position" : undefined}
            aria-valuemin={onChangeMicPosition ? 0 : undefined}
            aria-valuemax={onChangeMicPosition ? 2 : undefined}
            aria-valuenow={onChangeMicPosition ? resolvedPos : undefined}
            aria-valuetext={onChangeMicPosition ? `${micPositionLabel} (${micLabel})` : undefined}
            onPointerDown={handleMicPointerDown}
            onPointerMove={handleMicPointerMove}
            onPointerUp={handleMicPointerUp}
            onPointerCancel={handleMicPointerUp}
            onKeyDown={handleMicKeyDown}
            className={onChangeMicPosition ? "cursor-grab active:cursor-grabbing focus:outline-none" : undefined}
            style={{ touchAction: "none" }}
          >
            {/* Generous invisible hit area for smooth drag */}
            <rect x={micOffsetX - 18} y="138" width="76" height="44" fill="transparent" />
            <rect
              x={micOffsetX - 6}
              y="148"
              width="12"
              height="22"
              rx="5"
              fill="#CBD5E1"
              stroke={dragX !== null ? "#FBBF24" : "#475569"}
              strokeWidth={dragX !== null ? "1.6" : "1"}
            />
            <rect
              x={micOffsetX - 4}
              y="150"
              width="8"
              height="9"
              rx="3"
              fill="#475569"
            />
            {/* Mic tag pill */}
            <rect x={micOffsetX + 10} y="152" width="44" height="14" rx="3" fill="rgba(15,23,42,0.88)" stroke="#38BDF8" strokeOpacity="0.5" strokeWidth="0.7" />
            <text
              x={micOffsetX + 32}
              y="161.5"
              textAnchor="middle"
              fill="#BAE6FD"
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {micLabel}
            </text>
          </g>
        </g>
      </svg>

      {/* Plain-text real gear identity caption + easy tap mic position controls */}
      <div className="flex flex-wrap items-center justify-center gap-2 -mt-1">
        <div className="text-[10px] text-[#CBD5E1]/90 bg-black/45 px-2.5 py-1 rounded border border-white/[0.08]">
          {ampDisplayName} → {cabDisplayName} ({micLabel})
        </div>
        {onChangeMicPosition && (
          <div
            role="group"
            aria-label="Mic position"
            className="inline-flex items-center rounded-lg bg-[#10141D] border border-white/[0.1] p-0.5 text-[10px]"
          >
            {[
              { val: 0, label: "Edge" },
              { val: 1, label: "Mid" },
              { val: 2, label: "Center" },
            ].map((opt) => (
              <button
                key={opt.val}
                type="button"
                onClick={() => onChangeMicPosition(opt.val)}
                className={`min-h-[28px] px-2 rounded-md font-medium transition-colors ${
                  resolvedPos === opt.val
                    ? "bg-sky-500/25 text-sky-200 border border-sky-400/40"
                    : "text-[#94A3B8] hover:text-white border border-transparent"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
