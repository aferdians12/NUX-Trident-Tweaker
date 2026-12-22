import React from "react";
import { ParameterSpec, SkinBrief } from "@core/index";
import {
  getEnclosureStyle,
  getFaceplateStyle,
  getGrilleStyle,
  getSkinTitleStyle,
} from "./textures";
import { SkinKnob } from "./SkinKnob";
import { CabMicStage } from "../components/CabMicStage";

interface SkinEnclosureProps {
  skin: SkinBrief;
  enabled: boolean;
  specs: ParameterSpec[];
  values: Record<string, number>;
  blockId?: string;
  modelId?: number;
  unknownParamKeys?: string[];
  onRetryUnknown?: () => void;
  onChangeParam: (paramKey: string, nextVal: number) => void;
  onToggleEnabled: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenCabContextMenu?: (x: number, y: number) => void;
  onDropCabIrFile?: (file: File) => void;
}

const LedIndicator: React.FC<{ skin: SkinBrief; active: boolean }> = ({ skin, active }) => {
  const { type, color } = skin.indicators;
  if (type === "none") return null;

  if (type === "bar-meter") {
    return (
      <div className="flex items-center gap-1" aria-label={active ? "Active meter" : "Bypassed"}>
        {[0, 1, 2, 3, 4].map((seg) => (
          <span
            key={seg}
            className="w-2 h-3 rounded-sm transition-opacity motion-reduce:transition-none"
            style={{
              backgroundColor: seg === 4 ? "#EF4444" : seg >= 3 ? "#F59E0B" : color,
              opacity: active ? (seg < 3 ? 0.95 : 0.35) : 0.15,
              boxShadow: active && seg < 3 ? `0 0 6px ${color}` : "none",
            }}
          />
        ))}
      </div>
    );
  }

  const sizeClass = type === "jewel-lamp" ? "w-4 h-4" : "w-2.5 h-2.5";
  return (
    <span
      className={`${sizeClass} rounded-full inline-block border border-black/50 transition-all motion-reduce:transition-none`}
      style={{
        backgroundColor: active ? color : "#2A303C",
        boxShadow: active ? `0 0 10px ${color}, inset 0 1px 2px rgba(255,255,255,0.65)` : "none",
      }}
      title={active ? "Active" : "Bypassed"}
    />
  );
};

/**
 * Full interactive procedural SVG/CSS hardware faceplate renderer.
 * Supports Amp Head, Amp Combo, Pedal Enclosure, 1U Studio Rack, and Classic Fallback.
 */
export const SkinEnclosure: React.FC<SkinEnclosureProps> = ({
  skin,
  enabled,
  specs,
  values,
  blockId,
  modelId,
  unknownParamKeys = [],
  onRetryUnknown,
  onChangeParam,
  onToggleEnabled,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onOpenCabContextMenu,
  onDropCabIrFile,
}) => {
  const enclosureStyle = getEnclosureStyle(skin);
  const faceplateStyle = getFaceplateStyle(skin);
  const grilleStyle = getGrilleStyle(skin.materials.grillePattern);
  const titleStyle = getSkinTitleStyle(skin);

  const isRack = skin.family === "rack";
  const isPedal = skin.family === "pedal";
  const isCab = skin.family === "cab";

  return (
    <div
      data-testid="skinned-enclosure"
      data-skin-id={skin.skinId}
      data-skin-family={skin.family}
      className={`relative border-2 shadow-2xl overflow-hidden transition-opacity motion-reduce:transition-none ${
        enabled ? "opacity-100" : "opacity-65"
      } ${isPedal ? "max-w-xl mx-auto" : "w-full"}`}
      style={{
        ...enclosureStyle,
        borderRadius: `${skin.silhouette.cornerRadiusPx}px`,
      }}
    >
      {/* Rack Ears for 1U Studio Rack Units */}
      {isRack && (
        <>
          <div className="absolute left-0 top-0 bottom-0 w-5 bg-black/35 border-r border-white/10 flex flex-col justify-between items-center py-3 pointer-events-none">
            <span className="w-2.5 h-1.5 rounded-full bg-[#0A0C10] border border-white/20" />
            <span className="w-2.5 h-1.5 rounded-full bg-[#0A0C10] border border-white/20" />
          </div>
          <div className="absolute right-0 top-0 bottom-0 w-5 bg-black/35 border-l border-white/10 flex flex-col justify-between items-center py-3 pointer-events-none">
            <span className="w-2.5 h-1.5 rounded-full bg-[#0A0C10] border border-white/20" />
            <span className="w-2.5 h-1.5 rounded-full bg-[#0A0C10] border border-white/20" />
          </div>
        </>
      )}

      {/* Inner Faceplate */}
      <div
        className={`m-2.5 rounded-md border border-black/35 ${isRack ? "mx-7" : ""}`}
        style={faceplateStyle}
      >
        {/* Top Faceplate Header Strip: Generic Model Title + Jewel/LED Indicator */}
        <div
          className="px-4 py-2.5 flex items-center justify-between border-b"
          style={{ borderColor: `${skin.palette.accent}44` }}
        >
          <div className="flex items-center gap-2.5">
            <LedIndicator skin={skin} active={enabled} />
            <span className="text-sm sm:text-base font-bold" style={titleStyle}>
              {skin.typographyVibe.displayTitle}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Decorative 1/4" input jack bezel for amp/rack realism */}
            {skin.controlLayout.jackPlacement !== "none" && !isPedal && (
              <span
                aria-hidden="true"
                className="w-4 h-4 rounded-full bg-[#0B0D11] border-2 border-[#CBD5E1] inline-block shadow-inner"
                title="Input Jack"
              />
            )}
            <button
              type="button"
              onClick={onToggleEnabled}
              className="px-2.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider border transition-colors"
              style={{
                borderColor: skin.palette.accent,
                color: skin.palette.labelText,
                backgroundColor: enabled ? "rgba(0,0,0,0.22)" : "rgba(0,0,0,0.45)",
              }}
            >
              {enabled ? "Power On" : "Bypassed"}
            </button>
          </div>
        </div>

        {/* Dedicated Cabinet Front Family (Speaker Layout + Interactive Draggable Mic Stage; hidden for Custom/User IR modelId 29) */}
        {blockId === "CAB" && modelId !== 29 && (
          <CabMicStage
            modelId={modelId}
            grilleStyle={getGrilleStyle(skin.materials.grillePattern) ?? undefined}
            labelColor={skin.palette.labelText}
            accentColor={skin.palette.accent}
            specs={specs}
            values={values}
            onChangeParam={onChangeParam}
            canUndo={canUndo}
            canRedo={canRedo}
            onUndo={onUndo}
            onRedo={onRedo}
            onOpenContextMenu={onOpenCabContextMenu}
            onDropIrFile={onDropCabIrFile}
          />
        )}

        {/* Schema-Driven Controls Grid (100% bound to parameters.json) */}
        <div className="p-4 sm:p-5 flex flex-wrap items-start justify-center gap-4 sm:gap-5">
          {specs
            .filter((spec) => !(blockId === "CAB" && modelId === 29 && (spec.key === "knob1" || spec.key === "knob2")))
            .map((spec) => {
            const val = values[spec.key] ?? spec.defaultValue;
            if (spec.kind === "toggle") {
              const isOn = val > spec.min;
              return (
                <div
                  key={spec.key}
                  className="flex flex-col items-center justify-center gap-1.5 min-w-[76px] pt-1"
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={isOn}
                    aria-label={spec.label}
                    disabled={spec.readOnly}
                    title={spec.readOnly ? "Fixed Input jack (not MIDI-controllable on hardware)" : undefined}
                    onClick={() => {
                      if (!spec.readOnly) {
                        onChangeParam(spec.key, isOn ? spec.min : spec.max);
                      }
                    }}
                    className={`w-10 h-6 rounded-full p-0.5 border transition-colors flex items-center ${
                      spec.readOnly ? "opacity-50 cursor-not-allowed" : ""
                    }`}
                    style={{
                      backgroundColor: isOn ? skin.palette.accent : "#111317",
                      borderColor: skin.palette.labelText,
                    }}
                  >
                    <span
                      className={`w-4 h-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${
                        isOn ? "translate-x-4" : "translate-x-0"
                      }`}
                    />
                  </button>
                  <span
                    className="text-[11px] font-semibold text-center"
                    style={{ color: skin.palette.labelText }}
                  >
                    {spec.label}
                  </span>
                  <span
                    className="text-[10px] font-mono opacity-80"
                    style={{ color: skin.palette.labelText }}
                  >
                    {spec.enumValues ? spec.enumValues[val] ?? val : isOn ? "On" : "Off"}
                  </span>
                </div>
              );
            }

            if (spec.kind === "select") {
              const options =
                spec.enumValues ??
                Array.from({ length: spec.max - spec.min + 1 }, (_, i) => String(spec.min + i));
              return (
                <div
                  key={spec.key}
                  className="flex flex-col items-center justify-center gap-1.5 min-w-[116px] pt-1"
                >
                  <label
                    htmlFor={`skin-param-${spec.key}`}
                    className="text-[11px] font-semibold"
                    style={{ color: skin.palette.labelText }}
                  >
                    {spec.label}
                  </label>
                  <select
                    id={`skin-param-${spec.key}`}
                    value={val}
                    onChange={(e) => onChangeParam(spec.key, Number(e.target.value))}
                    className="px-2.5 py-1 rounded text-xs font-medium bg-black/45 border focus:outline-none focus:ring-1 focus:ring-amber-400"
                    style={{
                      color: skin.palette.labelText,
                      borderColor: skin.palette.accent,
                    }}
                  >
                    {options.map((opt, idx) => (
                      <option key={opt} value={spec.min + idx} className="bg-[#151921] text-[#F1F5F9]">
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              );
            }

            if (spec.kind === "fader") {
              return (
                <div
                  key={spec.key}
                  className="flex flex-col items-center gap-1.5 min-w-[54px]"
                >
                  <span
                    className="text-[10px] font-semibold tracking-wide"
                    style={{ color: skin.palette.labelText }}
                  >
                    {spec.label}
                  </span>
                  <div className="h-24 flex items-center justify-center">
                    <input
                      type="range"
                      aria-label={spec.label}
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      value={val}
                      onChange={(e) => onChangeParam(spec.key, Number(e.target.value))}
                      className="w-20 -rotate-90 accent-amber-400 cursor-pointer"
                    />
                  </div>
                  <span
                    className="text-[10px] font-mono tabular-nums opacity-85"
                    style={{ color: skin.palette.labelText }}
                  >
                    {val}
                  </span>
                </div>
              );
            }

            const isUnknown = Boolean(blockId && unknownParamKeys.includes(`${blockId}.${spec.key}`));
            return (
              <SkinKnob
                key={spec.key}
                spec={spec}
                value={val}
                skin={skin}
                unknown={isUnknown}
                onRetry={onRetryUnknown}
                onChange={(next) => onChangeParam(spec.key, next)}
              />
            );
          })}
        </div>

        {/* Pedal Footswitch Pad */}
        {isPedal && (
          <div className="pb-4 pt-1 flex justify-center">
            <button
              type="button"
              onClick={onToggleEnabled}
              aria-label={`Footswitch ${enabled ? "bypass" : "engage"}`}
              className="w-11 h-11 rounded-full border-4 border-[#94A3B8] bg-gradient-to-b from-[#E2E8F0] to-[#64748B] shadow-lg active:scale-95 transition-transform motion-reduce:transition-none flex items-center justify-center"
              title="Click to toggle bypass"
            >
              <span className="w-4 h-4 rounded-full bg-[#CBD5E1] border border-[#475569]" />
            </button>
          </div>
        )}
      </div>

      {/* Lower Grille Cloth Band for Combos & Speaker Cabinets */}
      {grilleStyle && (
        <div
          aria-hidden="true"
          className={`${isCab ? "h-16" : "h-8"} mx-2.5 mb-2.5 rounded-b border border-black/40 relative overflow-hidden flex items-center justify-around px-6`}
          style={grilleStyle}
        >
          {isCab && (
            <>
              <span className="w-12 h-12 rounded-full border-2 border-black/35 bg-black/25 shadow-inner" />
              <span className="w-12 h-12 rounded-full border-2 border-black/35 bg-black/25 shadow-inner" />
            </>
          )}
        </div>
      )}
    </div>
  );
};

/**
 * Lightweight procedural mini skin thumbnail for the pedalboard signal chain,
 * searchable model picker, and Skin Gallery.
 */
export const MiniSkinThumbnail: React.FC<{
  skin: SkinBrief;
  active?: boolean;
  className?: string;
}> = ({ skin, active = true, className = "w-10 h-7" }) => {
  const { enclosure, faceplate, accent, knobBody, knobPointer } = skin.palette;
  const isPedal = skin.family === "pedal";
  const isCab = skin.family === "cab";
  return (
    <svg
      viewBox={isPedal ? "0 0 36 44" : "0 0 56 32"}
      className={`${className} shrink-0`}
      aria-hidden="true"
    >
      <rect
        x="1"
        y="1"
        width={isPedal ? "34" : "54"}
        height={isPedal ? "42" : "30"}
        rx={isPedal ? "5" : "4"}
        fill={enclosure}
        stroke={accent}
        strokeWidth="1.4"
      />
      <rect
        x="4"
        y="4"
        width={isPedal ? "28" : "48"}
        height={isPedal ? "24" : isCab ? "24" : "20"}
        rx="2"
        fill={faceplate}
      />
      {/* Mini knobs or speaker cones */}
      {isPedal ? (
        <>
          <circle cx="12" cy="14" r="4" fill={knobBody} stroke={knobPointer} strokeWidth="0.8" />
          <circle cx="24" cy="14" r="4" fill={knobBody} stroke={knobPointer} strokeWidth="0.8" />
          <circle cx="18" cy="35" r="4" fill="#CBD5E1" stroke="#475569" strokeWidth="1" />
        </>
      ) : isCab ? (
        <>
          <circle cx="18" cy="16" r="7.5" fill="#0B0D11" fillOpacity="0.45" stroke={accent} strokeWidth="0.9" />
          <circle cx="18" cy="16" r="2.5" fill={accent} fillOpacity="0.4" />
          <circle cx="38" cy="16" r="7.5" fill="#0B0D11" fillOpacity="0.45" stroke={accent} strokeWidth="0.9" />
          <circle cx="38" cy="16" r="2.5" fill={accent} fillOpacity="0.4" />
        </>
      ) : (
        <>
          {[12, 22, 32, 42].map((cx) => (
            <circle key={cx} cx={cx} cy="14" r="3.2" fill={knobBody} stroke={knobPointer} strokeWidth="0.8" />
          ))}
        </>
      )}
      {/* Status LED */}
      <circle
        cx={isPedal ? "18" : "48"}
        cy={isPedal ? "7" : "8"}
        r="2"
        fill={active ? skin.indicators.color : "#334155"}
      />
    </svg>
  );
};
