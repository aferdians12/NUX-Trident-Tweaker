# Intellectual Property, Naming & Visual Skin Policy

This document describes TridentAI's clean-room approach to real-world gear naming and original hardware-inspired skins, and provides a pre-release checklist before any public distribution or commercial release.

> **Not legal advice**: Before any public distribution, app-store submission, or commercial sale, consult a qualified intellectual property attorney in your target jurisdictions.

---

## 1. Clean-Room Design Approach
1. **Nominative Reference Only ("Based on")**:
   - Real-world amplifier, cabinet, and effect names are used strictly in plain application UI typography with `"Based on:"` / `"Inspired by:"` phrasing to identify the hardware architecture each NUX Trident model emulates.
   - Uncertain mappings are marked `UNVERIFIED` and display the official NUX name as primary with `"Possibly based on ..."` as secondary.
   - The About dialog and README explicitly state: *"Names are used only to identify the hardware each model is based on. TridentAI is not affiliated with or endorsed by any brand mentioned."*
2. **100% Original Procedural SVG + CSS Artwork**:
   - Every skin is generated procedurally from text-only `SkinBrief` data in `core/gear/gearCatalog.json` using SVG gradients, patterns, and CSS.
   - **Zero** third-party logos, trademarked wordmarks, custom brand lettering, emblem shapes, badges, serial plates, slogans, or official product photographs exist anywhere in this repository.
   - Faceplate titles display the real brand and model name as plain text (or NUX names when `UNVERIFIED`) in permissive open-license generic fonts (Google Fonts SIL OFL) with deliberate inspired-by styling — never official logotypes or emblems.
3. **Zero Impact on Device Behavior**:
   - Skins and naming display modes are purely presentational. Every parameter range, step, default, and MIDI/SysEx mapping continues to come strictly from `docs/protocol/parameters.json` and `models.json`.

---

## 2. `RELEASE_MODE` IP Safety Valve
TridentAI includes a build-time flag (`VITE_RELEASE_MODE`):
- **`personal` (default in local development)**: Enables `"Real names"` default mode and renders the original hardware-inspired procedural skins.
- **`public`**: Automatically switches the entire application into conservative public-release mode:
  - Primary model names fall back to official NUX names (`nuxName`) with plain-text `"Based on:"` secondary labels.
  - All blocks render exclusively using the neutral **Classic Skin** (no trade-dress-evocative color/layout skins).

Build in public safety mode:
```bash
VITE_RELEASE_MODE=public npm run build
```

---

## 3. Pre-Release Legal Review Checklist
Before publishing binaries or offering TridentAI publicly:
- [ ] **Counsel review**: Have IP counsel review trade dress risk for each approved skin in `core/gear/gearCatalog.json`, or ship with `VITE_RELEASE_MODE=public`.
- [ ] **Trademark audit**: Verify no third-party brand logos, custom wordmarks, or trademarked slogans appear in SVG artwork, app icons, screenshots, or marketing copy.
- [ ] **Font license audit**: Confirm all bundled/linked fonts carry permissive licenses (SIL OFL / Apache-2.0 / MIT) and are attributed in `README.md`.
- [ ] **Source citation audit**: Verify every `CONFIRMED` entry in `gearCatalog.json` cites official NUX documentation or verifiable public sources, and uncertain items remain `INFERRED` or `UNVERIFIED`.
- [ ] **Disclaimer visibility**: Verify the About disclaimer is visible in-app and in store/release descriptions.
