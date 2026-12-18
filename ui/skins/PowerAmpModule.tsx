import React from "react";
import { ParameterSpec, SkinBrief } from "@core/index";
import { SkinKnob } from "./SkinKnob";
import { TubeRow } from "./TubeRow";

interface PowerAmpModuleProps {
  specs: ParameterSpec[];
  values: Record<string, number>;
  skin: SkinBrief;
  enabled: boolean;
  blockId?: string;
  modelId?: number;
  unknownParamKeys?: string[];
  onRetryUnknown?: () => void;
  onChangeParam: (paramKey: string, nextVal: number) => void;
}

/**
 * Floating POWER AMP sub-module mirroring the official NUX Trident Editor's
 * glowing vacuum-tube Bias & Level chassis sitting on the studio stage.
 */
export const PowerAmpModule: React.FC<PowerAmpModuleProps> = ({
  specs,
  values,
  skin,
  enabled,
  blockId,
  modelId,
  unknownParamKeys = [],
  onRetryUnknown,
  onChangeParam,
}) => {
  if (specs.length === 0) return null;

  const biasSpec = specs.find((s) => /bias/i.test(s.label));
  const hasBias = Boolean(biasSpec);
  const isBiasUnknown = Boolean(
    biasSpec && blockId && unknownParamKeys.includes(`${blockId}.${biasSpec.key}`),
  );
  const biasValue = biasSpec && !isBiasUnknown ? values[biasSpec.key] ?? biasSpec.defaultValue : undefined;

  const powerSkin: SkinBrief = {
    ...skin,
    palette: {
      ...skin.palette,
      faceplate: "#1E222A",
      labelText: "#F1F5F9",
      knobBody: "#E7DFD1",
      knobPointer: "#111317",
      accent: "#F59E0B",
    },
    knobStyle: "fluted-stomp",
  };

  return (
    <div
      data-testid="power-amp-module"
      className={`inline-flex flex-col items-start select-none transition-opacity ${
        enabled ? "opacity-100" : "opacity-50"
      }`}
    >
      {/* Procedural Transformers + Bias-Driven TubeRow (only when amp model has Bias) */}
      {hasBias && (
        <div data-testid="power-amp-tubes" className="flex items-end gap-2 ml-3 -mb-0.5">
          <svg viewBox="0 0 32 36" width="32" height="36" aria-hidden="true">
            <rect x="0" y="6" width="32" height="30" rx="2" fill="#171A20" stroke="#334155" strokeWidth="1" />
          </svg>
          <TubeRow
            modelId={modelId}
            enabled={enabled}
            biasSpec={biasSpec}
            biasValue={biasValue}
            biasUnknown={isBiasUnknown}
          />
          <svg viewBox="0 0 32 36" width="32" height="36" aria-hidden="true">
            <rect x="0" y="6" width="32" height="30" rx="2" fill="#171A20" stroke="#334155" strokeWidth="1" />
          </svg>
        </div>
      )}

      {/* Dark Brushed Chassis Box */}
      <div className="px-4 py-3 rounded-lg bg-[#1C2028] border border-white/[0.14] shadow-[0_14px_28px_rgba(0,0,0,0.65)] flex items-center gap-4">
        <div className="text-[11px] font-bold tracking-widest uppercase text-[#CBD5E1] leading-tight pr-1">
          POWER
          <br />
          AMP
        </div>
        {specs.map((spec) => {
          const isUnknown = Boolean(blockId && unknownParamKeys.includes(`${blockId}.${spec.key}`));
          return (
            <SkinKnob
              key={spec.key}
              spec={spec}
              value={values[spec.key] ?? spec.defaultValue}
              skin={powerSkin}
              unknown={isUnknown}
              onRetry={onRetryUnknown}
              onChange={(next) => onChangeParam(spec.key, next)}
            />
          );
        })}
      </div>
    </div>
  );
};
