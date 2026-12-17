/**
 * Centralized TridentAI Studio Theme Tokens.
 * Edit colors, radii, spacing, and typography here without touching component code.
 */
export const STUDIO_THEME = {
  colors: {
    topBarBg: "#262B33",
    topBarBorder: "#14171C",
    presetListBg: "#13161B",
    presetActiveBlue: "#2B72C6",
    presetHoverBg: "rgba(255, 255, 255, 0.05)",
    studioWallTop: "#111317",
    studioWallMid: "#181B21",
    studioFloorWoodDark: "#24170F",
    studioFloorWoodLight: "#3D2618",
    signalCableCyan: "#38BDF8",
    titleAmber: "#F59E0B",
    textPrimary: "#F1F5F9",
    textSecondary: "#94A3B8",
    textMuted: "#64748B",
    statusBarBg: "#111419",
  },
  radii: {
    sm: "4px",
    md: "8px",
    lg: "12px",
    xl: "16px",
  },
  spacing: {
    topBarHeight: "44px",
    presetSidebarWidth: "236px",
    statusBarHeight: "30px",
  },
  typography: {
    uiFont: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
    monoFont: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
  },
} as const;

/**
 * Concise 1-line beginner explanations shown when "Beginner Hints" is toggled on in Settings.
 */
export const BEGINNER_BLOCK_HINTS: Record<string, string> = {
  NG: "Noise Gate mutes hum and hiss between notes without cutting off sustain when set gently.",
  BST: "Boost / Drive pushes the front of your amp for tighter pick attack, midrange bite, or extra saturation.",
  FX: "Pre-amp effects (Compressor, Wah, Filter, Pitch) shape dynamics and frequency sweep before distortion.",
  SR: "Send / Return patches external physical pedals into your signal chain.",
  AMP: "Amplifier shapes core tone & distortion — Gain sets breakup, Bass/Mid/Treble sculpt EQ, Presence adds upper sparkle.",
  CAB: "Cabinet & Mic simulate the guitar speaker enclosure — Low Cut removes mud, High Cut tames fizz.",
  EQ: "Post-amp EQ fine-tunes the final frequency balance to sit cleanly in a mix.",
  MOD: "Modulation (Chorus, Phaser, Flanger, Vibe, Tremolo) adds movement and stereo width.",
  DLY: "Delay creates rhythmic echoes — adjust Time for tempo, Feedback for repeats, Mix for blend.",
  RVB: "Reverb places your guitar in a physical acoustic space (Spring, Plate, Room, Hall, Shimmer).",
};
