# TridentAI — Master Plan

## Scope & Architecture
An independent, schema-driven desktop editor and AI tone-matching assistant for the **NUX Trident (NME-5)** guitar multi-effects processor.
- Stack: TypeScript, React, Vite, Tailwind CSS, Zustand, Tauri v2 (Windows/macOS), Vitest, Playwright.
- Core modules: `/core`, `/device`, `/analysis`, `/research`, `/matching`, `/ui`, `/server`, `/docs`, `/tests`, `/e2e`, `/src-tauri`.

## Milestones
1. **Protocol Reverse Engineering (Static Only)**: Evidence-backed spec in `docs/protocol/` (`PROTOCOL.md`, `parameters.json`, `models.json`, `preset-format.md`, `UNKNOWNS.md`, hardware capture-and-diff kit).
2. **Milestone 1 — Core Schema, Mock Device & Editor UI**: Single-source-of-truth Zod schemas, `MockDeviceAdapter`, Signal Chain Editor, Preset Manager (JSON + `.tridentpatch` v2), Undo/Redo, A/B compare.
3. **Milestone 2 — Real Trident MIDI Adapter**:
   - **Phase A (Read-Only)**: Web MIDI discovery, handshake, `0x0F` CC table, preset read, live echo, Protocol Log panel.
   - **Phase B (Hardware Writes)**: Gated behind user hardware verification of Phase A.
4. **Milestone 3 — Reference Audio Analysis & Preset Generator**: Pure-TS FFT/1/3-octave spectrum, gain/crest, RT60, delay autocorrelation, modulation LFO, rules-based Trident preset generator.
5. **Milestone 4 — Artist / Rig Research Pipeline**: Compliant web research (`robots.txt`, rate limit, TTL cache, public text only), strict source-citation hallucination guard, editable `gearMap.json`, server-side proxy.
6. **Milestone 5 — Closed-Loop Tone Matching**: LUFS-normalized Log-Spectral Distance (LSD) + MFCC distance, `AudioIOAdapter` + `MockAudioSimulator`, bounded Bayesian/coordinate optimizer with hard output limits & clip abort.
7. **Milestone 6 — NL Tweaking, Library & Release Polish**: Function-calling tone tweaker (`setParameter`, `setModel`, `toggleBlock`) with diff preview + confirmation, Preset Library (favorites, tags, version history, JSON export/import), Tauri v2 scaffold, `README.md`, Playwright E2E suite.
8. **Milestone 7 — NAM Catalog, Offline Rendering & Tone Matching**: Manual `.nam` drag-drop + TONE3000 official-API-only catalog (`docs/nam-sources.md`), deterministic WaveNet/LSTM/Linear runtime + royalty-free DI suite, NAM-to-Trident matching & Library attribution.
9. **Milestone 8 — Real Gear Naming ("Based on") & Original Procedural Skins**: 98-model `gearCatalog.json`, procedural SVG/CSS amp/pedal/rack skins, `RELEASE_MODE = personal | public` IP safety valve (`docs/ip-notes.md`), searchable model picker, Model Details panel.

## Permanent UI Guidelines
- **Never create `Skins` (Skin Gallery), `About`, or `Hardware Skin` menus/pages.**
- **Never render source or skin provenance text** (`source`, `descriptionSource`, `Trident.exe`, `Provenance`) anywhere in the UI; keep those fields strictly internal in `core/gear/gearCatalog.json` for auditing.
- Keep the **Naming Display Mode** (`Real names` / `NUX names` / `Both`) inside **Settings**, and keep the one-line brand disclaimer in the footer (`GlobalBar`) and Settings popover.
