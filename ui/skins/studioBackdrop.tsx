import React from "react";
import type { GearCatalogEntry } from "../../core/gear/schema";

export type StudioAtmosphereId =
  | "metal"
  | "hair-metal"
  | "rock"
  | "blues"
  | "clean-jazz"
  | "acoustic";

export interface StudioAtmosphere {
  id: StudioAtmosphereId;
  label: string;
  accentHex: string;
  wallBg: string;
  floorBg: string;
  badgeClass: string;
}

const ATMOSPHERES: Record<StudioAtmosphereId, StudioAtmosphere> = {
  metal: {
    id: "metal",
    label: "Metal / High-Gain Studio",
    accentHex: "#EF4444",
    wallBg:
      "radial-gradient(ellipse at 22% 0%, rgba(220,38,38,0.22) 0%, transparent 55%), radial-gradient(ellipse at 80% 10%, rgba(234,88,12,0.16) 0%, transparent 50%), linear-gradient(180deg, #0D0E12 0%, #151216 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(12,10,12,0.52) 0%, rgba(18,16,20,0.42) 45%, rgba(8,8,10,0.72) 100%), repeating-linear-gradient(90deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 1px, transparent 64px)",
    badgeClass: "border-red-500/35 bg-red-950/40 text-red-200",
  },
  "hair-metal": {
    id: "hair-metal",
    label: "80s Arena / Hair Metal",
    accentHex: "#D946EF",
    wallBg:
      "radial-gradient(ellipse at 18% 0%, rgba(217,70,239,0.22) 0%, transparent 52%), radial-gradient(ellipse at 82% 5%, rgba(56,189,248,0.18) 0%, transparent 52%), linear-gradient(180deg, #100D1B 0%, #161124 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(16,13,27,0.54) 0%, rgba(22,16,36,0.44) 45%, rgba(9,7,16,0.74) 100%), repeating-linear-gradient(90deg, rgba(217,70,239,0.06) 0px, rgba(217,70,239,0.06) 2px, transparent 2px, transparent 72px)",
    badgeClass: "border-fuchsia-500/35 bg-fuchsia-950/40 text-fuchsia-200",
  },
  rock: {
    id: "rock",
    label: "Classic Rock Live Room",
    accentHex: "#F59E0B",
    wallBg:
      "radial-gradient(ellipse at 50% 0%, rgba(245,158,11,0.18) 0%, transparent 58%), linear-gradient(180deg, #181410 0%, #1F1914 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(18,12,8,0.50) 0%, rgba(43,27,17,0.34) 45%, rgba(12,7,4,0.68) 100%), repeating-linear-gradient(90deg, rgba(12,7,4,0.35) 0px, rgba(12,7,4,0.35) 2px, rgba(84,52,30,0.22) 2px, rgba(60,36,20,0.24) 44px)",
    badgeClass: "border-amber-500/35 bg-amber-950/40 text-amber-200",
  },
  blues: {
    id: "blues",
    label: "Vintage Blues Club",
    accentHex: "#EA580C",
    wallBg:
      "radial-gradient(ellipse at 25% 5%, rgba(234,88,12,0.20) 0%, transparent 55%), radial-gradient(ellipse at 75% 15%, rgba(251,191,36,0.14) 0%, transparent 50%), linear-gradient(180deg, #1A120D 0%, #24170F 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(20,12,7,0.50) 0%, rgba(56,33,18,0.32) 45%, rgba(14,8,4,0.70) 100%), repeating-linear-gradient(90deg, rgba(16,9,4,0.35) 0px, rgba(16,9,4,0.35) 2px, rgba(98,58,30,0.22) 2px, rgba(72,42,22,0.24) 52px)",
    badgeClass: "border-orange-500/35 bg-orange-950/40 text-orange-200",
  },
  "clean-jazz": {
    id: "clean-jazz",
    label: "Late-Night Jazz Lounge",
    accentHex: "#38BDF8",
    wallBg:
      "radial-gradient(ellipse at 30% 0%, rgba(56,189,248,0.18) 0%, transparent 55%), radial-gradient(ellipse at 78% 12%, rgba(99,102,241,0.14) 0%, transparent 50%), linear-gradient(180deg, #0D131F 0%, #121A2A 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(11,16,26,0.54) 0%, rgba(16,23,36,0.42) 45%, rgba(8,11,18,0.74) 100%), repeating-linear-gradient(90deg, rgba(56,189,248,0.04) 0px, rgba(56,189,248,0.04) 1px, transparent 1px, transparent 68px)",
    badgeClass: "border-sky-500/35 bg-sky-950/40 text-sky-200",
  },
  acoustic: {
    id: "acoustic",
    label: "Cedar Acoustic Booth",
    accentHex: "#D97706",
    wallBg:
      "radial-gradient(ellipse at 50% 0%, rgba(251,191,36,0.20) 0%, transparent 60%), linear-gradient(180deg, #1E160F 0%, #2B1E14 100%)",
    floorBg:
      "linear-gradient(180deg, rgba(24,16,10,0.48) 0%, rgba(72,45,24,0.30) 45%, rgba(16,10,5,0.68) 100%), repeating-linear-gradient(90deg, rgba(22,13,6,0.32) 0px, rgba(22,13,6,0.32) 2px, rgba(115,72,38,0.22) 2px, rgba(88,52,26,0.24) 48px)",
    badgeClass: "border-amber-400/35 bg-amber-900/35 text-amber-100",
  },
};

export function getStudioAtmosphere(ampEntry?: GearCatalogEntry): StudioAtmosphere {
  if (!ampEntry) return ATMOSPHERES.rock;
  const genres = ampEntry.genre.map((g) => g.toLowerCase()).join(" ");
  const name = `${ampEntry.realName} ${ampEntry.nuxName}`.toLowerCase();

  if (genres.includes("acoustic") || genres.includes("fingerstyle")) {
    return ATMOSPHERES.acoustic;
  }
  if (
    genres.includes("modern metal") ||
    genres.includes("nu-metal") ||
    genres.includes("progressive metal") ||
    genres.includes("drop-tuned") ||
    genres.includes("hardcore") ||
    /rectifier|vh4|uberschall|5150/.test(name)
  ) {
    return ATMOSPHERES.metal;
  }
  if (
    genres.includes("80s metal") ||
    genres.includes("shred") ||
    /slo-100|jcm800|jcm2000|mark series/.test(name)
  ) {
    return ATMOSPHERES["hair-metal"];
  }
  if (genres.includes("jazz") || /jc-120/.test(name)) {
    return ATMOSPHERES["clean-jazz"];
  }
  if (genres.includes("blues") || genres.includes("country") || genres.includes("americana") || genres.includes("surf")) {
    return ATMOSPHERES.blues;
  }
  return ATMOSPHERES.rock;
}

const GuitaristSilhouette: React.FC<{ id: StudioAtmosphereId; color: string }> = ({
  id,
  color,
}) => {
  // 100% original procedural SVG guitarist silhouettes per studio genre
  if (id === "metal" || id === "hair-metal") {
    // Aggressive wide-stance metal/shred silhouette with angled V / superstrat guitar
    return (
      <g opacity="0.22" fill={color}>
        {/* Head & hair */}
        <circle cx="96" cy="74" r="14" />
        <path d="M80,72 Q72,95 78,118 L114,118 Q120,95 112,72 Z" />
        {/* Torso & wide stance legs */}
        <path d="M74,94 L118,94 L126,154 L142,248 L122,248 L104,174 L88,174 L70,248 L50,248 L66,154 Z" />
        {/* Angled Flying-V / Superstrat guitar body + neck */}
        <polygon points="62,138 118,118 106,156 54,158" fill="#0B0D12" fillOpacity="0.65" stroke={color} strokeWidth="1.2" />
        <line x1="114" y1="122" x2="176" y2="82" stroke={color} strokeWidth="3.5" strokeLinecap="round" />
      </g>
    );
  }
  if (id === "blues") {
    // Vintage blues guitarist silhouette with hat & Strat-style guitar
    return (
      <g opacity="0.22" fill={color}>
        {/* Fedora hat + head */}
        <ellipse cx="96" cy="66" rx="22" ry="4" />
        <path d="M82,66 L86,52 L106,52 L110,66 Z" />
        <circle cx="96" cy="76" r="12" />
        {/* Torso & relaxed stance */}
        <path d="M76,94 L116,94 L118,162 L126,248 L108,248 L98,172 L94,172 L84,248 L66,248 L74,162 Z" />
        {/* Guitar body + neck */}
        <ellipse cx="96" cy="142" rx="24" ry="15" transform="rotate(-12 96 142)" fill="#0B0D12" fillOpacity="0.6" stroke={color} strokeWidth="1.2" />
        <line x1="116" y1="134" x2="170" y2="104" stroke={color} strokeWidth="3.2" strokeLinecap="round" />
      </g>
    );
  }
  // Classic Rock / Jazz / Acoustic silhouette
  return (
    <g opacity="0.20" fill={color}>
      <circle cx="96" cy="74" r="13" />
      <path d="M74,94 L118,94 L122,162 L132,248 L112,248 L100,174 L92,174 L80,248 L60,248 L70,162 Z" />
      <ellipse cx="98" cy="144" rx="25" ry="16" transform="rotate(-16 98 144)" fill="#0B0D12" fillOpacity="0.6" stroke={color} strokeWidth="1.2" />
      <line x1="118" y1="134" x2="174" y2="96" stroke={color} strokeWidth="3.4" strokeLinecap="round" />
    </g>
  );
};

const GENERATED_ART_MAP: Record<StudioAtmosphereId, string> = {
  metal: "/studio-art/metal.webp",
  "hair-metal": "/studio-art/hair-metal.webp",
  rock: "/studio-art/rock.webp",
  blues: "/studio-art/blues.webp",
  "clean-jazz": "/studio-art/clean-jazz.webp",
  acoustic: "/studio-art/acoustic.webp",
};

export const StudioBackdropOverlay: React.FC<{
  atmosphere: StudioAtmosphere;
}> = ({ atmosphere }) => {
  const artSrc = GENERATED_ART_MAP[atmosphere.id];
  return (
    <div
      aria-hidden="true"
      data-testid="studio-artist-backdrop"
      data-atmosphere={atmosphere.id}
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      <img
        key={artSrc}
        src={artSrc}
        alt=""
        onError={(e) => {
          e.currentTarget.style.display = "none";
        }}
        className="w-full h-full object-cover object-center opacity-35 transition-opacity duration-300 motion-reduce:transition-none"
      />
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(10,12,16,0.58) 0%, rgba(10,12,16,0.35) 45%, rgba(10,12,16,0.72) 100%)",
        }}
      />
      <svg
        data-testid="studio-backdrop-svg"
        data-atmosphere={atmosphere.id}
        viewBox="0 0 1200 280"
        preserveAspectRatio="none"
        className="absolute inset-0 w-full h-full opacity-45"
      >
      {atmosphere.id === "metal" && (
        <g>
          {/* Industrial truss & dark acoustic wedge panels */}
          <line x1="0" y1="22" x2="1200" y2="22" stroke="#334155" strokeWidth="3" strokeOpacity="0.45" />
          {[140, 420, 780, 1060].map((x) => (
            <g key={x}>
              <polygon points={`${x},22 ${x - 95},280 ${x + 95},280`} fill="rgba(239,68,68,0.06)" />
              <circle cx={x} cy="22" r="5" fill="#EF4444" fillOpacity="0.55" />
            </g>
          ))}
          {Array.from({ length: 16 }).map((_, i) => (
            <rect
              key={i}
              x={i * 75 + 12}
              y="48"
              width="48"
              height="150"
              rx="2"
              fill="rgba(15,23,42,0.45)"
              stroke="rgba(148,163,184,0.08)"
              strokeWidth="1"
            />
          ))}
        </g>
      )}

      {atmosphere.id === "hair-metal" && (
        <g>
          {/* 80s Sunset Strip neon vertical bars & arena stage beams */}
          {[180, 1020].map((x, idx) => (
            <polygon
              key={x}
              points={`${x},0 ${x - 160},280 ${x + 160},280`}
              fill={idx === 0 ? "rgba(217,70,239,0.08)" : "rgba(56,189,248,0.08)"}
            />
          ))}
          {[80, 130, 1070, 1120].map((x, idx) => (
            <line
              key={x}
              x1={x}
              y1="16"
              x2={x}
              y2="220"
              stroke={idx % 2 === 0 ? "#D946EF" : "#38BDF8"}
              strokeWidth="2.5"
              strokeOpacity="0.35"
            />
          ))}
          <line x1="0" y1="210" x2="1200" y2="210" stroke="rgba(217,70,239,0.18)" strokeWidth="1" />
        </g>
      )}

      {atmosphere.id === "rock" && (
        <g>
          {/* Classic wood acoustic diffuser slats + warm tungsten studio lamps */}
          {Array.from({ length: 24 }).map((_, i) => (
            <rect
              key={i}
              x={i * 50 + 8}
              y="28"
              width="22"
              height="180"
              rx="2"
              fill="rgba(120,72,32,0.16)"
              stroke="rgba(245,158,11,0.08)"
              strokeWidth="0.8"
            />
          ))}
          {[260, 600, 940].map((x) => (
            <g key={x}>
              <line x1={x} y1="0" x2={x} y2="28" stroke="#78350F" strokeWidth="2" />
              <circle cx={x} cy="32" r="6" fill="#F59E0B" fillOpacity="0.55" />
            </g>
          ))}
        </g>
      )}

      {atmosphere.id === "blues" && (
        <g>
          {/* Vintage blues club warm wood paneling & filament sconces */}
          <rect x="0" y="150" width="1200" height="4" fill="rgba(234,88,12,0.16)" />
          {[200, 600, 1000].map((x) => (
            <g key={x}>
              <circle cx={x} cy="64" r="32" fill="rgba(251,191,36,0.08)" />
              <circle cx={x} cy="64" r="5" fill="#FB923C" fillOpacity="0.65" />
            </g>
          ))}
        </g>
      )}

      {atmosphere.id === "clean-jazz" && (
        <g>
          {/* Sleek midnight acoustic baffles + cool cyan rim light */}
          {Array.from({ length: 12 }).map((_, i) => (
            <rect
              key={i}
              x={i * 100 + 18}
              y="32"
              width="64"
              height="168"
              rx="4"
              fill="rgba(30,41,59,0.45)"
              stroke="rgba(56,189,248,0.12)"
              strokeWidth="1"
            />
          ))}
        </g>
      )}

      {atmosphere.id === "acoustic" && (
        <g>
          {/* Cedar wood acoustic booth slats */}
          {Array.from({ length: 30 }).map((_, i) => (
            <rect
              key={i}
              x={i * 40 + 6}
              y="20"
              width="16"
              height="196"
              rx="2"
              fill="rgba(180,105,45,0.18)"
            />
          ))}
        </g>
      )}

      {/* Subtle ambient silhouettes on outer flanks */}
      <g transform="translate(8, 18)">
        <GuitaristSilhouette id={atmosphere.id} color={atmosphere.accentHex} />
      </g>
      <g transform="translate(1192, 18) scale(-1, 1)">
        <GuitaristSilhouette id={atmosphere.id} color={atmosphere.accentHex} />
      </g>
    </svg>
    </div>
  );
};
