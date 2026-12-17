import React, { useMemo, useState } from "react";
import type { ConfidenceLevel, ParameterSpec } from "../../core/schema";
import tubeGlowConfig from "./tubeGlow.json";

export type TubeGlassTint = "warm-amber" | "cool-smoke" | "clear-vintage";

export interface TubeModelConfig {
  modelId?: number;
  nuxName?: string;
  hasBias: boolean;
  layoutSource: string;
  preampTubes: { count: number; style: string };
  powerTubes: { count: number; style: string };
  glassTint: TubeGlassTint;
}

export interface ComputedTubeGlow {
  active: boolean;
  normalizedBias: number;
  powerGlow: number;
  preampGlow: number;
  isHot: boolean;
  statusHint: string;
}

const MODELS_BY_ID = new Map<number, TubeModelConfig>(
  (tubeGlowConfig.models as TubeModelConfig[]).map((m) => [m.modelId!, m]),
);

export function getTubeModelConfig(modelId?: number): TubeModelConfig {
  if (typeof modelId === "number") {
    const found = MODELS_BY_ID.get(modelId);
    if (found) return found;
  }
  return tubeGlowConfig.classicFallback as TubeModelConfig;
}

export function computeTubeGlow(opts: {
  value: number;
  min: number;
  max: number;
  enabled: boolean;
  hasBias: boolean;
  confidence?: ConfidenceLevel;
  unknown?: boolean;
}): ComputedTubeGlow {
  const { value, min, max, enabled, hasBias, confidence, unknown } = opts;
  if (!enabled) {
    return { active: false, normalizedBias: 0, powerGlow: 0, preampGlow: 0, isHot: false, statusHint: "Bypassed" };
  }
  if (!hasBias) {
    return { active: false, normalizedBias: 0, powerGlow: 0, preampGlow: 0, isHot: false, statusHint: "No Bias control" };
  }
  if (unknown) {
    return { active: false, normalizedBias: 0, powerGlow: 0, preampGlow: 0, isHot: false, statusHint: "Bias unknown" };
  }
  if (confidence === "UNVERIFIED") {
    return { active: false, normalizedBias: 0, powerGlow: 0, preampGlow: 0, isHot: false, statusHint: "Bias not verified" };
  }

  const span = Math.max(1e-6, max - min);
  const b = Math.max(0, Math.min(1, (value - min) / span));
  const { exponent, minFilamentGlow, preampMaxGlow, hotThreshold } = tubeGlowConfig.curve;
  const eased = Math.pow(b, exponent);
  const powerGlow = Math.max(minFilamentGlow, Math.min(1, minFilamentGlow + (1 - minFilamentGlow) * eased));
  const preampGlow = Math.max(
    minFilamentGlow,
    Math.min(preampMaxGlow, minFilamentGlow + (preampMaxGlow - minFilamentGlow) * eased),
  );
  const isHot = b >= hotThreshold;

  return {
    active: true,
    normalizedBias: b,
    powerGlow,
    preampGlow,
    isHot,
    statusHint: `Bias: ${Math.round(value)}%`,
  };
}

const GLASS_TINT_FILL: Record<TubeGlassTint, string> = {
  "warm-amber": "rgba(255, 240, 220, 0.14)",
  "cool-smoke": "rgba(180, 195, 220, 0.13)",
  "clear-vintage": "rgba(255, 250, 245, 0.12)",
};

export const Tube: React.FC<{
  variant: "preamp" | "power";
  glow: number;
  isHot?: boolean;
  glassTint?: TubeGlassTint;
  index?: number;
}> = ({ variant, glow, isHot = false, glassTint = "clear-vintage", index = 0 }) => {
  const isPower = variant === "power";
  const w = isPower ? 24 : 16;
  const h = isPower ? 42 : 30;
  const gradId = `tube-bloom-${variant}-${index}`;
  const plateColor = isHot ? "#FB923C" : "#EA580C";
  const filamentColor = isHot ? "#FEF08A" : "#FDE68A";

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
      data-testid={`tube-svg-${variant}`}
      data-glow={glow.toFixed(3)}
      style={{ "--glow": glow } as React.CSSProperties}
      className="overflow-visible shrink-0"
    >
      <defs>
        <radialGradient id={gradId} cx="50%" cy="55%" r="55%">
          <stop offset="0%" stopColor={isHot ? "#FDBA74" : "#F97316"} stopOpacity="0.85" />
          <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Outer chassis bloom (hidden on narrow mobile to avoid heavy blur) */}
      <ellipse
        cx={w / 2}
        cy={h * 0.54}
        rx={w * 0.65}
        ry={h * 0.45}
        fill={`url(#${gradId})`}
        className="hidden sm:block transition-opacity duration-200 motion-reduce:transition-none"
        style={{ opacity: "calc(var(--glow) * 0.85)" }}
      />

      {/* Glass envelope */}
      <rect
        x="2"
        y="3"
        width={w - 4}
        height={h - 8}
        rx={isPower ? 9 : 6}
        fill={GLASS_TINT_FILL[glassTint]}
        stroke="rgba(255,255,255,0.34)"
        strokeWidth="1"
      />

      {/* Silver getter top cap */}
      <path
        d={`M4,${isPower ? 9 : 7} Q${w / 2},4 ${w - 4},${isPower ? 9 : 7}`}
        fill="none"
        stroke="rgba(226,232,240,0.45)"
        strokeWidth="1.5"
      />

      {/* Internal anode plate / mesh */}
      <rect
        x={isPower ? 6 : 4}
        y={isPower ? 12 : 9}
        width={w - (isPower ? 12 : 8)}
        height={h - (isPower ? 21 : 17)}
        rx="2"
        fill="#334155"
        fillOpacity="0.65"
      />
      <rect
        x={isPower ? 6 : 4}
        y={isPower ? 12 : 9}
        width={w - (isPower ? 12 : 8)}
        height={h - (isPower ? 21 : 17)}
        rx="2"
        fill={plateColor}
        className="transition-opacity duration-200 motion-reduce:transition-none"
        style={{ opacity: "var(--glow)" }}
      />

      {/* Glowing heater filament */}
      <line
        x1={w / 2}
        y1={isPower ? 14 : 11}
        x2={w / 2}
        y2={h - (isPower ? 11 : 10)}
        stroke={filamentColor}
        strokeWidth={isPower ? 2.2 : 1.6}
        strokeLinecap="round"
        className="transition-opacity duration-200 motion-reduce:transition-none"
        style={{ opacity: "calc(var(--glow) * 0.95)" }}
      />

      {/* Glass shine highlight */}
      <line
        x1={w * 0.28}
        y1="7"
        x2={w * 0.28}
        y2={h - 10}
        stroke="rgba(255,255,255,0.25)"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {/* Tube socket base */}
      <rect x="3" y={h - 6} width={w - 6} height="5" rx="1.5" fill="#1E293B" stroke="#475569" strokeWidth="0.8" />
    </svg>
  );
};

interface TubeRowProps {
  modelId?: number;
  enabled: boolean;
  biasSpec?: ParameterSpec;
  biasValue?: number;
  biasUnknown?: boolean;
}

export const TubeRow: React.FC<TubeRowProps> = ({
  modelId,
  enabled,
  biasSpec,
  biasValue,
  biasUnknown = false,
}) => {
  const [showHint, setShowHint] = useState(false);
  const cfg = useMemo(() => getTubeModelConfig(modelId), [modelId]);
  const hasBias = Boolean(biasSpec) && cfg.hasBias;

  const glow = useMemo(
    () =>
      computeTubeGlow({
        value: biasValue ?? biasSpec?.defaultValue ?? 50,
        min: biasSpec?.min ?? 0,
        max: biasSpec?.max ?? 100,
        enabled,
        hasBias,
        confidence: biasSpec?.confidence,
        unknown: biasUnknown,
      }),
    [biasValue, biasSpec, enabled, hasBias, biasUnknown],
  );

  return (
    <div
      data-testid="tube-row"
      data-active={String(glow.active)}
      data-power-glow={glow.powerGlow.toFixed(3)}
      data-preamp-glow={glow.preampGlow.toFixed(3)}
      data-hot={String(glow.isHot)}
      onMouseEnter={() => setShowHint(true)}
      onMouseLeave={() => setShowHint(false)}
      onFocus={() => setShowHint(true)}
      onBlur={() => setShowHint(false)}
      className="relative inline-flex items-end gap-1.5 px-1.5 py-0.5"
      title={glow.statusHint}
    >
      {/* Preamp tubes (subtle scaled filament glow) */}
      {Array.from({ length: cfg.preampTubes.count }).map((_, i) => (
        <Tube
          key={`pre-${i}`}
          variant="preamp"
          glow={glow.preampGlow}
          isHot={glow.isHot}
          glassTint={cfg.glassTint}
          index={i}
        />
      ))}

      {/* Power tubes (strong bias-driven glow) */}
      {Array.from({ length: cfg.powerTubes.count }).map((_, i) => (
        <Tube
          key={`pwr-${i}`}
          variant="power"
          glow={glow.powerGlow}
          isHot={glow.isHot}
          glassTint={cfg.glassTint}
          index={i}
        />
      ))}

      {showHint && (
        <span
          data-testid="tube-bias-hint"
          className="absolute -top-5 left-1/2 -translate-x-1/2 whitespace-nowrap px-1.5 py-0.5 rounded bg-black/85 border border-white/15 text-[9px] font-mono text-amber-200 pointer-events-none"
        >
          {glow.statusHint}
        </span>
      )}
    </div>
  );
};
