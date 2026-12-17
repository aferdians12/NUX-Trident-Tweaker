import React from "react";
import { SkinBrief } from "@core/index";

/**
 * Pure procedural CSS gradients & micro-patterns (zero bitmaps, crisp at any zoom).
 */
export function getEnclosureStyle(skin: SkinBrief): React.CSSProperties {
  const { enclosure, trim } = skin.palette;
  switch (skin.materials.enclosureTexture) {
    case "tweed-weave":
      return {
        backgroundColor: enclosure,
        backgroundImage: `repeating-linear-gradient(45deg, rgba(124,82,37,0.22) 0px, rgba(124,82,37,0.22) 2px, transparent 2px, transparent 6px), repeating-linear-gradient(-45deg, rgba(255,240,200,0.14) 0px, rgba(255,240,200,0.14) 2px, transparent 2px, transparent 6px)`,
        borderColor: trim,
      };
    case "crinkle-enamel":
      return {
        backgroundColor: enclosure,
        backgroundImage: `radial-gradient(rgba(255,255,255,0.08) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.22) 1px, transparent 0)`,
        backgroundSize: "6px 6px",
        backgroundPosition: "0 0, 3px 3px",
        borderColor: trim,
      };
    case "brushed-steel":
      return {
        backgroundColor: enclosure,
        backgroundImage: `repeating-linear-gradient(90deg, rgba(255,255,255,0.04) 0px, rgba(255,255,255,0.04) 1px, transparent 1px, transparent 3px), linear-gradient(180deg, rgba(255,255,255,0.1), rgba(0,0,0,0.15))`,
        borderColor: trim,
      };
    case "anodized-rack":
      return {
        backgroundColor: enclosure,
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.05) 0%, transparent 45%, rgba(0,0,0,0.25) 100%)`,
        borderColor: trim,
      };
    case "powder-coat":
      return {
        backgroundColor: enclosure,
        backgroundImage: `linear-gradient(145deg, rgba(255,255,255,0.12) 0%, transparent 50%, rgba(0,0,0,0.22) 100%)`,
        borderColor: trim,
      };
    case "black-tolex":
    default:
      return {
        backgroundColor: enclosure,
        backgroundImage: `radial-gradient(rgba(255,255,255,0.045) 1px, transparent 0), radial-gradient(rgba(0,0,0,0.35) 1px, transparent 0)`,
        backgroundSize: "5px 5px",
        backgroundPosition: "0 0, 2px 2px",
        borderColor: trim,
      };
  }
}

export function getFaceplateStyle(skin: SkinBrief): React.CSSProperties {
  const { faceplate } = skin.palette;
  switch (skin.materials.faceplateFinish) {
    case "brushed-gold":
      return {
        backgroundColor: faceplate,
        backgroundImage: `linear-gradient(110deg, rgba(255,255,255,0.22) 0%, transparent 35%, rgba(255,255,255,0.15) 60%, rgba(0,0,0,0.14) 100%), repeating-linear-gradient(0deg, rgba(255,255,255,0.05) 0px, transparent 1px, transparent 2px)`,
      };
    case "silver-face":
      return {
        backgroundColor: faceplate,
        backgroundImage: `linear-gradient(135deg, rgba(255,255,255,0.28) 0%, transparent 50%, rgba(0,0,0,0.12) 100%), repeating-linear-gradient(90deg, rgba(0,0,0,0.03) 0px, transparent 1px, transparent 3px)`,
      };
    case "hammered-metal":
      return {
        backgroundColor: faceplate,
        backgroundImage: `repeating-linear-gradient(45deg, rgba(255,255,255,0.06) 0px, rgba(255,255,255,0.06) 3px, transparent 3px, transparent 9px), repeating-linear-gradient(-45deg, rgba(0,0,0,0.18) 0px, rgba(0,0,0,0.18) 3px, transparent 3px, transparent 9px)`,
      };
    case "black-acrylic":
      return {
        backgroundColor: faceplate,
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.07) 0%, transparent 28%, rgba(0,0,0,0.28) 100%)`,
      };
    case "brushed-dark":
      return {
        backgroundColor: faceplate,
        backgroundImage: `repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, transparent 1px, transparent 3px), linear-gradient(180deg, rgba(255,255,255,0.04), rgba(0,0,0,0.16))`,
      };
    case "powder-coat":
    default:
      return {
        backgroundColor: faceplate,
        backgroundImage: `linear-gradient(180deg, rgba(255,255,255,0.08) 0%, transparent 50%, rgba(0,0,0,0.15) 100%)`,
      };
  }
}

export function getGrilleStyle(pattern: SkinBrief["materials"]["grillePattern"]): React.CSSProperties | null {
  switch (pattern) {
    case "silver-sparkle":
      return {
        backgroundColor: "#262B33",
        backgroundImage: `repeating-linear-gradient(90deg, rgba(226,232,240,0.28) 0px, rgba(226,232,240,0.28) 1px, transparent 1px, transparent 4px), repeating-linear-gradient(0deg, rgba(226,232,240,0.22) 0px, rgba(226,232,240,0.22) 1px, transparent 1px, transparent 4px)`,
      };
    case "diamond-weave":
      return {
        backgroundColor: "#2E1C17",
        backgroundImage: `repeating-linear-gradient(45deg, rgba(212,175,55,0.25) 0px, rgba(212,175,55,0.25) 1px, transparent 1px, transparent 8px), repeating-linear-gradient(-45deg, rgba(185,28,28,0.28) 0px, rgba(185,28,28,0.28) 1px, transparent 1px, transparent 8px)`,
      };
    case "oxblood":
      return {
        backgroundColor: "#3D1719",
        backgroundImage: `repeating-linear-gradient(90deg, rgba(254,226,226,0.12) 0px, transparent 2px, transparent 5px), repeating-linear-gradient(0deg, rgba(0,0,0,0.3) 0px, transparent 2px, transparent 5px)`,
      };
    case "basketweave":
      return {
        backgroundColor: "#292522",
        backgroundImage: `repeating-linear-gradient(90deg, rgba(214,200,175,0.18) 0px, rgba(214,200,175,0.18) 2px, transparent 2px, transparent 6px), repeating-linear-gradient(0deg, rgba(214,200,175,0.14) 0px, rgba(214,200,175,0.14) 2px, transparent 2px, transparent 6px)`,
      };
    case "black-mesh":
      return {
        backgroundColor: "#14161A",
        backgroundImage: `radial-gradient(rgba(255,255,255,0.11) 1px, transparent 0)`,
        backgroundSize: "4px 4px",
      };
    case "none":
    default:
      return null;
  }
}

export function getSkinTitleStyle(skin: SkinBrief): React.CSSProperties {
  const { fontFamily, textTransform, tracking } = skin.typographyVibe;
  return {
    fontFamily: `"${fontFamily}", ui-sans-serif, system-ui, sans-serif`,
    letterSpacing: tracking,
    textTransform: textTransform === "uppercase" ? "uppercase" : "none",
    fontStyle: textTransform === "italic-script-vibe" ? "italic" : "normal",
    color: skin.palette.labelText,
  };
}
