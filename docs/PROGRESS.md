# TridentAI — Implementation Progress

| Milestone | Status | Verification |
|---|---|---|
| Protocol Reverse Engineering (Static) | Done | `docs/protocol/` complete + capture-and-diff kit |
| Milestone 1: Core, Mock Device & Editor UI | Done | Vitest + Browser verified |
| Milestone 2 (Phase A): `TridentMidiAdapter` Read-Only | Done | Vitest + Protocol Log verified |
| Milestone 2 (Phase B): Device Write & Bidirectional Two-Way Sync | Done | `encodeWirePresetBlob` (byte-exact 182 B round-trip), `TridentMidiAdapter` live write/sync (capability gating, auto-backup before first write & save, ~45 Hz knob rate-limit/coalesce, `setBlockModel` ordering, echo suppression, conflict banner, Resync, Mock hardware simulation). Verified via `tests/device-write-sync.test.ts` + full suite. |
| Milestone 3: Reference Audio Analysis & Matching | Done | Synthetic DSP tests + Browser verified |
| Milestone 4: Artist / Rig Research Pipeline | Done | Hallucination guard + compliance tests + Browser verified |
| Milestone 5: Closed-Loop Tone Matching | Done | LUFS/LSD/MFCC + Mock convergence + safety abort tests + Browser verified |
| Milestone 6: NL Tweaker, Library, Tauri & E2E | Done | Function-calling diff/undo + Library + Playwright E2E + `README.md` |
| Milestone 7: NAM Catalog, Runtime & Matching | Done | `docs/nam-sources.md` + deterministic render + license flagging + E2E |
| Milestone 8: Real Gear Naming & Procedural Skins | Done | 98/98 (100%) models mapped & skinned across all batches (Amps, Drives, FX, Mod, Delay, Reverb, Cabs, Utility), WCAG AA `>= 4.5:1` verified |
| UI Cleanup (Remove Skins/About/Hardware Skin & Provenance) | Done | Removed `SkinGalleryModal.tsx`, `Hardware Skin` toggle, and `Source & Skin Provenance` UI; moved Naming Mode to `Settings` popover; added one-line footer disclaimer; re-balanced 2-column Model Details reachable from Signal Chain & Model Picker |
| Official Studio Room UI Mirror | Done | Mirrored official NUX Trident Editor layout (left preset list, top bar with custom logo/BPM/PL/Settings modal, glowing cyan chain cable, wooden studio floor, glowing tube Power Amp, procedural `StudioRigPreview`) |
| LLM Tone Tweaker + Local LLM & RAG | Done | Intent router (`TWEAK`/`CREATE_TONE`/`CHAT`), `LocalLlmProvider` (Ollama + constrained JSON), `CloudProxyLlmProvider` (AES-256-GCM encrypted keys), `/training` JSONL dataset & eval |
| Offline Tone Database (v0.3.0 — 150 Artists, 50 Bands, 65 Songs) | Done | 8-stage resumable Data Builder (`/tools/databuilder`), `tonedb-0.3.0.sqlite` (`npm run db:check` 100% pass: 0 FK orphans, 0 unsourced, 606 gear rows, 50 bands, 65 songs, Golden Set 20/20 + tricky 10/10), local `sql.js` `/data` layer (`searchArtists`, `searchBands`, `searchSongs`) + separate `user.db` + auto-bootstrap in `ui/App.tsx` |
| Collections & Smart Typo Search — **Phase 1: Schema** | Done | New migration `data/migrations/004_collections_and_typo_schema.ts` (seed: `collections`, `band_collections`, `guitarists`, `guitarist_aliases`, `ambiguous_terms`, extended `bands`/`band_aliases`/`artists`/`artist_aliases`/`songs`/`song_aliases`/`artist_gear` with `phonetic_key`, `gain_level`, `source`, plus FTS5 `search_index` prefix + `search_index_trigram`; `user.db` only: `learned_aliases`). Up/Down/Up verified on both `sql.js` (Vitest) and `node:sqlite` (FTS5). |
| Collections & Smart Typo Search — **Phase 2: Seed Lists** | Done | Created `data/seed/collections/{top-rock,top-metal,top-grunge,top-early-2000s-rock}.json` (33 / 32 / 18 / 34 = 117 entries, 114 unique bands, 0 duplicates, all ranked) and `data/seed/abbreviations.json` (16 confirmed + 8 `needsReview`). Validated via `tests/phase2-seed-lists.test.ts`. |
| Collections & Smart Typo Search — **Phase 3: Enrichment (12/12 Batches)** | Done | Enriched all `114/114` unique bands into `data/seed/enriched/<slug>.json` + `_progress.json` (100% sourced gear with verbatim `<=20`-word evidence; MusicBrainz-verified studio songs; empty fields kept honestly when unsourced). |
| Collections & Smart Typo Search — **Phase 4: Importer & Auto-Aliases** | Done | Idempotent `npm run db:import-seed` (`tools/databuilder/import-seed.mjs` + `phonetics.mjs`) built `tonedb-0.4.0.sqlite` (`3.26 MB`, schema v4): 4 collections, 127 bands, 71 guitarists, 193 artists, 811 songs, 989 gear links (`9.6%` CONFIRMED / `90.4%` INFERRED), 4,807 aliases (`band_seed`: 81, `band_auto`: 359, `guitarist_auto`: 145, `song_auto`: 4,187 + 35) with Double Metaphone `phonetic_key`, FTS5 `search_index` + `search_index_trigram`. `npm run db:check` & 95/95 Vitest passed. Awaiting `"next"` for Phase 5. |
| Guitar Gate & Compensation — **Phase 1: Schema & Data Model** | Done | New migration `data/migrations/005_guitar_models_and_compensation.ts` (seed: `guitar_models`, `guitar_variants`, `guitar_model_aliases`, `guitar_pickup_configs`, `pickup_models`, `pickup_aliases`, `compensation_rules`, reused `artist_gear` + `guitar_model_id`/`pickup_model_id`, FTS5 `guitar_search_index` prefix + `guitar_search_index_trigram`; `user.db` only: `user_guitars`, `guitar_calibrations`). UP/DOWN/UP verified on both `sql.js` (Vitest) and `node:sqlite` (FTS5). |
| Guitar Gate & Compensation — **Phase 2: Seed Lists** | Done | Created `data/seed/guitars/guitars.seed.json` (**69** models across 16 brands; both owner guitars `PRS SE Mark Tremonti Signature` & `PRS SE NF3` flagged `owner: true, priority: 0`; SE vs Core PRS kept strictly separate) and `data/seed/guitars/pickups.seed.json` (**36** pickup models across 9 brands). Validated via `tests/phase2-guitar-seeds.test.ts`. |
| Guitar Gate & Compensation — **Phase 3 Batch 0: Owner Guitars** | Done | Enriched both owner guitars (`prs-se-mark-tremonti-signature.json` 2021 Korea + `prs-se-nf3.json` 2025) from PRS official specs + Guitar World/Sweetwater/Ultimate Guitar (`CONFIRMED`), variants kept separate, sourced trait sets derived, `_progress.json` saved. |
| Guitar Gate & Compensation — **Phase 3 Batch 1 (12/69)** | Done | Enriched 10 PRS Core/SE & Stratocaster models (`prs-core-mark-tremonti`, `prs-core-nf3`, `prs-custom-24`, `prs-mccarty`, `prs-se-custom-24`, `prs-se-standard-24`, `fender-player-stratocaster`, `fender-am-pro-stratocaster`, `fender-standard-mex-stratocaster`, `squier-cv-stratocaster`), all `CONFIRMED` with separate year/tier variants & coil-split configs. |
| Guitar Gate & Compensation — **Phase 3 Batch 2 (22/69)** | Done | Enriched 10 models (`squier-affinity-stratocaster`, `fender-player-telecaster`, `fender-am-pro-telecaster`, `fender-standard-mex-telecaster`, `squier-cv-telecaster`, `squier-affinity-telecaster`, `fender-jazzmaster`, `fender-jaguar`, `fender-mustang`, `gibson-les-paul-standard`), all `CONFIRMED` across 2+ independent sources with separate SSS/HSS, push-push series, Lead/Rhythm circuit, '50s vs '60s variants. |
| Guitar Gate & Compensation — **Phase 3 Batch 3 (32/69)** | Done | Enriched 10 models (`gibson-les-paul-studio`, `epiphone-les-paul-standard`, `epiphone-les-paul-special`, `gibson-sg-standard`, `gibson-flying-v`, `gibson-explorer`, `gibson-es-335`, `gibson-firebird`, `ibanez-rg-series`, `ibanez-s-series`), all `CONFIRMED` across 2+ independent sources with separate P-90 vs humbucker, '50s vs '60s, coil-tap, and HSH/HH split configs. |
| Guitar Gate & Compensation — **Phase 3 Batch 4 (42/69)** | Done | Enriched 10 models (`ibanez-az-series`, `ibanez-iron-label`, `ibanez-rg-prestige`, `ibanez-jem`, `esp-eclipse`, `esp-horizon`, `ltd-ec-1000`, `ltd-m-1000`, `ltd-viper`, `esp-ltd-iron-cross`), all `CONFIRMED` across 2+ independent sources with separate EMG/SD/Fishman, dyna-MIX Power Tap, JEM7V vs JEMJR, and Viper-256 vs 1000 variants. Awaiting `"next batch"`. |
| Guitar Gate & Compensation — **Phase 3 Batch 5 (52/69)** | Done | Enriched 10 models (`esp-ltd-kh-series`, `jackson-soloist`, `jackson-dinky`, `jackson-king-v`, `jackson-rhoads`, `charvel-promod-san-dimas`, `schecter-c1`, `schecter-hellraiser`, `schecter-omen`, `schecter-damien`), all `CONFIRMED` across 2+ independent sources with separate active/passive & coil-split pickup configs. Awaiting `"next batch"`. |
| Guitar Gate & Compensation — **Phase 3 Batch 6 (62/70)** | Done | Enriched 10 models (`yamaha-pacifica`, `yamaha-revstar`, `cort-g-series`, `squier-sonic-stratocaster`, `harley-benton-st-20`, `harley-benton-sc-450`, `gretsch-g5420t`, `gretsch-duo-jet`, `gretsch-white-falcon`, `rickenbacker-330`), all `CONFIRMED` across 2+ independent sources with separate Focus/Dry switch, Filter'Tron/DynaSonic, and Hi-Gain/Toaster variants. Awaiting `"next batch"`. |
| Guitar Gate & Compensation — **Phase 3 Batch 7 (70/70 COMPLETE)** | Done | Enriched final 8 models (`rickenbacker-360`, `danelectro-59m`, `fender-jag-stang`, `gibson-slash-les-paul-standard`, `evh-wolfgang`, `music-man-majesty`, `fender-jim-root-telecaster`, `fender-tom-delonge-stratocaster`), all `CONFIRMED` across 2+ independent sources. Phase 3 enrichment 100% complete (`70/70`, 0 bad evidence rows). Awaiting `"next"` for Phase 4. |
| Guitar Gate & Compensation — **Phase 4 (Import, Traits, Compensation Rules & Owner Profile)** | Done | Added `npm run db:import-guitars` (`tonedb-0.5.0.sqlite`: `70` guitars, `109` variants, `36` pickups, `1037` guitar aliases, `515` pickup aliases, `19` heuristic rules), `deriveGuitarTraits`, `GUITAR_COMPENSATION_CONFIG`, `owner-guitars.profile.json` + idempotent `importOwnerGuitarsToUserDb`, and `tests/phase4-guitar-import-and-traits.test.ts` (`4/4` pass; full suite green). Awaiting `"next"` for Phase 5. |
| Guitar Gate & Compensation — **Phase 5 (Guitar Resolver & Pickup Questionnaire)** | Done | Added layered typo search (`typoSearch.ts`, L0–L6), skippable 6-step `Pickup Questionnaire` (`questionnaire.ts`), and `resolveGuitar.ts` (uses stored owner variant without asking, asks "Did you mean ...?" up to 4 choices for ambiguous families/variants, supports pickup swap mini-search). `tests/phase5-guitar-resolver.test.ts` (`5/5` pass). Awaiting `"next"` for Phase 6. |
| Guitar Gate & Compensation — **Phase 6 (Compensation Engine & UI Gate Integration)** | Done | Built `compensate.ts` + `catalog.ts` + `guitarStore.ts` (pre-selecting owner's `PRS SE Mark Tremonti Signature (2021 MIK)` & `PRS SE NF3 (2025)`) + `GuitarGateBar.tsx` integrated into `ToneMatchPanel.tsx`, `ArtistResearchPanel.tsx`, `ClosedLoopPanel.tsx`, and `ChatTweakerPanel.tsx`. `npm run build` (`tsc --noEmit && vite build`) & Phase 4–6 Vitest suites (`12/12`) pass. |

## Current Test & Build Health
- **Vitest**: 95/95 tests (20 test files)
- **Offline Tone DB Quality Gates (`npm run db:check`)**: 100% Pass (v0.4.0 — 127 Bands, 71 Guitarists, 811 Songs)
- **Playwright E2E**: 6/6 scenarios (Mock Mode)
- **Production Build**: `tsc --noEmit && vite build` clean

## Milestone 2 Phase B — Device Sync Operation Matrix

| Operation | Wire Protocol (`PROTOCOL.md`) | Status | Sync Mode |
|---|---|---|---|
| `selectPreset(slot)` | `C0 <slot>` (`0x00..0x5F`) + `7E 02 0B 00` | **Enabled** (`CONFIRMED`) | **push-synced** (both ways) |
| `setParameter` (CONFIRMED CC rows) | `B0 <cc> <val>` via `0x0F` table (14-bit Hi/Lo for EQ) | **Enabled** (`CONFIRMED`) | **push-synced** (rate-limited ~45 Hz, echo-suppressed) |
| `toggleBlock` (NG, BST, FX, AMP, CAB, EQ, MOD, DLY, RVB) | `B0 <cc> 0x00\|0x7F` (rows `0..9` except row `3`) | **Enabled** (`CONFIRMED`) | **push-synced** (both ways) |
| `setBlockModel(blockId, modelId)` | `0B 01` (`+0x0E..+0x17`) FIRST, then parameter CCs | **Enabled** (`CONFIRMED`) | **push-synced** + **polled** (2.5 s light fallback on HW) |
| `setSignalOrder(order)` | `F0 43 58 70 0D 01 <10 B> F7` + `7E 02 0D 00` | **Enabled** (`CONFIRMED`) | **push-synced** (both ways) |
| `renamePreset(slot, name)` | `0B 01` preserving raw 182 B blob, patching `+0x9F..+0xAE` | **Enabled** (`CONFIRMED`) | **write-only** (auto-backup + full resync available) |
| `toggleBlock("SR")` (row 3) | `B0 <cc> 0x00\|0x7F` (row 3 `INFERRED`) | **Locked** (Experimental toggle unlocks & logs) | **locked** |
| `writePreset(slot, preset)` (full 182 B blob) | `F0 43 58 70 0B 01 <slot> <182 B> F7` (non-EQ knob offsets `INFERRED`) | **Locked** (Experimental toggle unlocks & logs, auto-backup mandatory) | **locked** |
| Global / Factory / Firmware writes (`0x12`, `0x14`, `0x15`, `0x16`, `0x17`, `0x75`) | Forbidden | **Permanently Forbidden** | **locked** |

### Remaining `UNVERIFIED` / `INFERRED` Protocol Items
- USB VID/PID (OS enumerates class-compliant USB MIDI port by name `"Trident"` / `"NUX NME-5"`).
- Non-EQ internal knob byte offsets inside the 182-byte `0x0B` preset blob (`INFERRED`; preserved untouched from hardware baseline blob during `encodeWirePresetBlob`).
- `SR Enable` CC row 3 (`INFERRED` in `parameters.json`).
- Trailing zero-padding length on `0x0B 0x00` read requests (`INFERRED`) and store/copy action commands `0x06`/`0x07` (`INFERRED`).

## Visual Sync Fix & Draft Patch Name (Phase 1 & Phase 2)

### Confirmed Root Causes (Phase 1)
1. **Unkeyed faceplate/rig skins (`ui/components/BlockEditor.tsx`)**: `<SkinEnclosure>`, `<PowerAmpModule>`, and `<StudioRigPreview>` had no `key` incorporating `blockId`, `modelId`, or `patchRevision`. Switching models or patches could leave transient knob/panel state stale, and `inspectedEntry`, `pickerOpen`, and `pickerSearch` in `BlockEditor.tsx` were never reset on patch switches.
2. **Generated patch name not preserved as a draft**: `ToneTweakPlanSchema` and `previewTweakPlan` in `matching/nl-tweaker.ts` did not attach a `suggestedName` for `CREATE_TONE` patches, `useEditorStore.ts` lacked `savedName` / `draftName` separation, `PresetManager.tsx` always read `p.name` from `presetList`, and `selectPreset()` had no unsaved-changes (`Save` / `Discard` / `Cancel`) guard.

### Phase 2 Implementation & Verification
- **Unified Store Transaction (`ui/store/useEditorStore.ts`)**: Added `loadPatchIntoEditor(patch, { origin })` (`apply-generated`, `switch-patch`, `device-sync`, `undo`, `restore`) bumping `patchRevision`, maintaining `savedName` vs `draftName`, `manualNameEdited`, `pendingSwitchSlot`, `normalizeDevicePresetName` (ASCII, max 16 chars, collision suffix `" 2"`), `resolveSwitchConflict("save" | "discard" | "cancel")`, `activeApplyRevision` guard against live-sync interleaving, and `"Name saved in app only"` fallback on `CapabilityLockError`.
- **Controlled UI Views**: Updated `TopBar.tsx`, `SignalChain.tsx`, `PresetManager.tsx`, `BlockEditor.tsx`, `SkinKnob.tsx`, and `App.tsx` with `useShallow` selectors, `key={`${selectedBlock}:${blockState.modelId}:${patchRevision}`}`, transient state resets on `[patchRevision, selectedBlock]`, live `Draft` badges, and the `[Save] [Discard] [Cancel]` unsaved-changes dialog.
- **Checks**: `npm run typecheck` passed, `npm test` passed (21 files, 101 tests including `tests/phase2-visual-sync-and-draft-name.test.ts`), `npm run build` passed, and `npx playwright test` passed (8/8 E2E tests including `e2e/phase1-visual-desync.spec.ts`).

## Active Patch Sync, Edit Buffer & Knob Audit (Phases 1–4)

- **Root Causes Confirmed**:
  1. `0x0C 0x02` (*Current Active Preset Buffer*) is the Trident's edit buffer (`cb_0x0C@0x43ed40`) and returns `reply[6] = 0x00`; `initDevice()` previously forced `selectPreset(0)`, jumping to `1A`.
  2. Block header offsets in the 182-byte `"TR02"` blob follow `Trident.exe` `0x448a20` (`NG=0x0E`, `BST=0x0F`, `FX=0x10..0x12`, `SR=0x13`, `AMP=0x14`, `CAB=0x15`, `EQ=0x16`, `MOD=0x17..0x19`, `DLY=0x1A..0x1C`, `RVB=0x1D..0x1F`), not contiguous `0x0E + idx`.
  3. Non-EQ knob offsets (`0x20..0x57`, `0x70..0x9E`) were unmapped in `encodeWirePresetBlob` / `decodeWirePresetBlob`, causing `NR` (`NG.knob1`, offset `0x27`) and other knobs to fall back to `50` on read-back/save.
- **Fixes**:
  - Added **Sync Trace** + **Export Trace** in `ui/components/ProtocolLogPanel.tsx`.
  - Created `core/slotMap.ts` (`slotToInfo`, `labelToSlot`, `formatSlotLabel`) covering User `0..95` (`01A..32C`) and Factory `96..127` (`F01A..F11B`).
  - Added `getActiveSnapshot()` (`clean` / `modified` / `unknown_slot`), post-connect verification query, recoverable local draft preservation, and `"Slot unknown (unit in edit mode)"` + **Re-check** UI.
  - Added unified `getKnobBlobOffset()` (`NG`, `BST`, `FX`, `SR`, `CAB`, `MOD`, `DLY`, `RVB` confirmed from `Trident.exe` `0x446d00..0x447900`), `rawToDisplay`/`displayToRaw`, post-save `readPreset()` reconciliation, value-aware echo suppression, unmapped event logging, and explicit `"Unknown"` + **Retry** knob UI for unmapped `AMP` blob offsets.
- **Knob Audit (`npm run audit:knobs`)**: Audited **488** parameters across all 10 blocks and all models in `reports/knob-audit.md` and `reports/knob-audit.json` (**284 OK**, **204 unknown hardware blob offsets** on `AMP` pending `.tridentpatch` diff, **0 mismatches**).

## 4-Issue Fix & Phase 5 Real-Name Skin Rollout (Phases 1–5)

- **Preset List Order & Names (Phase 2)**:
  - Fixed preset list ordering via `core/slotMap.ts` (`01A..32C` user slots, `F01A..F11B` factory slots); active preset highlight no longer reorders or overwrites slot 1 (`0x0C` isolated from `presetCache`).
  - Added `decodePresetName()` with fallback `"Slot XX (unreadable name)"` + Retry on decode failure.
- **Cabinet Fixes (Phase 3)**:
  - Updated `docs/protocol/parameters.json` and `core/schema.ts`: `CAB Enable` (row `5`) marked `CONFIRMED` and `CAB` rows `49..53` fixed to `["Mic Type", "Mic Position", "Level", "Low (Low Cut)", "High (High Cut)"]`.
  - Mapped `CAB` blob offsets (`0x51..0x55`) in `device/protocol-codec.ts` and added visible `Cab: ON/BYPASSED` status strip + `CAB` speaker-layout front in `ui/skins/SkinEnclosure.tsx`.
- **Amp Knobs & Live CC Fix (Phase 4)**:
  - Mapped `AMP` blob offsets (`0x45..0x4F` from `Trident.exe` `0x4472f1..0x44730d`) in `device/protocol-codec.ts` and unified `PowerAmpModule.tsx` / `BlockEditor.tsx` on the store-driven `SkinKnob` path.
  - Updated `device/trident-midi-adapter.ts` `handleIncomingCC` to ignore knob indices absent from the active model (fixing `JAZZ CLEAN` `knob8..11` ZodError).
  - **Knob Audit (`npm run audit:knobs`)**: **488 / 488 OK** (`0` unknown, `0` mismatches).
- **Real Names & Brand-Inspired Skins (Phase 5, Batches 1–20)**:
  - Enforced `UNVERIFIED` safety in `core/gear/schema.ts` (`resolveEffectiveSkin`): `UNVERIFIED` models keep `nuxName` on skin artwork and show `"Possibly based on ..."` in the UI.
  - Updated all **98 / 98** models in `core/gear/gearCatalog.json` across 20 batches (`AMP` #1–28, `CAB` #1–29, `BST` #1–7, `MOD` #1–13, `DLY` #1–5, `RVB` #1–5, `NG` #1, `FX` #1–7, `SR` #1, `EQ` #1–2): **65 `CONFIRMED`**, **27 `INFERRED`**, **6 `UNVERIFIED`**, all `status: "approved"`.
  - Updated `reports/asset-audit.md`: **98 / 98** models audited, **0** skin title mismatches, **6 `UNVERIFIED`** models listed for owner confirmation.
- **Latest Verification**:
  - `npm test`: **30 test files passed, 130 tests passed**.
  - `npm run build`: `tsc --noEmit && vite build` clean.

## Cabinet Features: Draggable Mic, Studio Backdrops, Context Menu & IR Prepare/Export (Phases 1–5)

- **Phase 1 (Capability Discovery)**:
  - Audited `docs/protocol/parameters.json`, `models.json`, `PROTOCOL.md`, `preset-format.md`, and `UNKNOWNS.md`: `CAB` exposes `Mic Type` (row 49, `0..3` `SM57`/`E906`/`U87`/`C414`), `Mic Position` (row 50, `0..2` `MIC EDGE`/`MIC MIDDLE`/`MIC CENTER`), `Level` (row 51), `Low Cut` (row 52), `High Cut` (row 53), and `CAB Enable` (row 5). Hardware IR upload framing (`0x10`/`0x6A` 4-byte chunk header & 1,200 B trailer) and collection slot count (`0x6C`) remain `UNVERIFIED`.
- **Phase 2 (Draggable Mic Position & Two-Way Studio Rig Sync)**:
  - Created `ui/cab/micMapping.json` for all 29 CAB models (`1D` radial mapping on `knob2`).
  - Created `ui/components/CabMicStage.tsx` (minimum `48–56 dp` hit target, `requestAnimationFrame` coalescing with cached `stageWidth`, `Snap` toggle, two-speed fine adjust, `Mic Type` selector, `-`/`+` nudges, `Reset`, `Undo`/`Redo`, keyboard `Arrow`/`Shift`/`Home`/`End` support) and made `ui/skins/StudioRigPreview.tsx` boom-stand mic draggable in two-way sync via the store.
- **Studio Atmosphere Backdrops (`ui/skins/studioBackdrop.tsx`)**:
  - Added 6 dynamic studio themes (`metal`, `hair-metal`, `rock`, `blues`, `clean-jazz`, `acoustic`) driven by active amp genre/era, with full-bleed background illustrations in `public/studio-art/`.
- **Phase 3 (Right-Click Menu & Cab Settings)**:
  - Created `ui/components/CabContextMenu.tsx`: `CabContextMenu` (`right-click`, `touch` 550 ms long-press, `Shift+F10` / `ContextMenu`), `CabSettingsDrawer`, and `CabPasteDiffModal` with `CabClipboardSchema` validation and sequential `await` apply.
- **Phase 4 (Load IR — Library, Validation, Preparation & Export)**:
  - Created `core/ir/irProcessor.ts` (WAV parser, stereo-to-mono, `48 kHz` resample, `2,048`-sample trim + fade-out, `-1 dBFS` normalization, 16-band spectrum, `24-bit` Mono WAV encoder) and `data/irLibrary.ts`.
  - Created lazy-loaded `ui/components/CabIrModal.tsx` (`17.24 kB` split chunk) with one-time rights notice, `UNVERIFIED` hardware upload banner + capture task, backup scope notice (`0x09` vs `0x10`), A/B Web Audio preview, and **Prepare & Export .wav**.
- **Phase 5 (Touch/Android Adaptation & Performance)**:
  - Added mobile bottom-sheet presentation (`<640px`) to `CabSettingsDrawer` and `CabIrModal`, `56×56 px` (`w-14 h-14`) touch hit area on `cab-mic-marker`, and cached `stageWidth` on `pointerdown` for zero-layout-thrash 60 fps drag.

## Tube Glow Visual (Phases 1–3) & User IR Hardware Selection

- **User IR Hardware Selection (`selectUserIrSlot`)**:
  - Added `TridentWriteRequests.setPresetIrName(slot, irActiveFlag, irName)` (`0x09 0x01`, `CONFIRMED` at `Trident.exe 0x441160`) in `device/protocol-codec.ts`.
  - Implemented `TridentMidiAdapter.selectUserIrSlot(slot, irIdx, irName)` in `device/trident-midi-adapter.ts` sending `Cab Type` CC (`29 + irIdx`, capped at `63`, gated by `assertWriteAllowed("setBlockModel", ...)`), followed by `0x09 0x01`, and wrapped `selectUserIr` in `ui/store/useEditorStore.ts` to surface `CapabilityLockError` cleanly when `Experimental Writes` is OFF.
- **Tube Glow Phase 1–2 (Discovery & Component)**:
  - Audited all 28 AMP models in `parameters.json` (19 with `Bias`, 9 without) and created data-driven `ui/skins/tubeGlow.json` (`layoutSource: "generic"`, monotonic curve, `minFilamentGlow: 0.08`, `hotThreshold: 0.80`).
  - Built `Tube` and `TubeRow` SVG/CSS-variable (`--glow`) components in `ui/skins/TubeRow.tsx` and integrated them into `ui/skins/PowerAmpModule.tsx` (dimming on bypass, neutral on `No Bias control` / `Bias unknown` / `Bias not verified`).
- **Tube Glow Phase 3 (Live Sync, Save Read-Back & Audit)**:
  - Verified two-way live sync (`app -> unit` via `setParameter`, `unit -> app` via `simulateDeviceKnobMove`), post-save `readPreset()` reconciliation, `AMP` bypass dimming, `unknown` Bias neutrality, and monotonic glow across all 19 Bias-equipped AMP models (`tests/phase3-tube-glow-sync.test.ts`).

## Android PWA & Touch-First Mobile Controller (Phases 1–3, 5–6)

- **Phase 1 (PWA & Web MIDI Diagnostics)**: Added `config/platform.android.ts` (`CORE` / `LIGHT` / `OFF` flags), `public/manifest.webmanifest`, `public/icons/`, app-shell `public/sw.js` for offline Mock Mode boot, and **Settings → Connection check** (`device/webmidi-diagnostics.ts`) with SysEx/port/identity probe & JSON report export (`tests/phase1-pwa-and-diagnostics.test.ts`, `e2e/phase1-pwa-offline.spec.ts`).
- **Phase 2 (Touch-First Editor UI)**: Added `ui/hooks/useViewportMode.ts` (`phone-portrait`, `phone-landscape`, `small-tablet`, `desktop`), responsive TopBar/SignalChain/PresetManager bottom sheet/full-height Model Picker, touch knobs (`6 px` activation threshold, `350 ms` long-press fine-adjust, tap-to-type, `-`/`+` nudges, haptics), **Simple view**, and **Landscape Stage Mode** (larger tiles, WakeLock, long-press lock) (`e2e/phase2-mobile-ui.spec.ts`).
- **Phase 3 (Connection Reliability)**: Added `"reconnecting"` `SyncStatus`, `onStateChange` port hotplug detection, non-blocking connecting strip, exponential-backoff auto-reconnect with full re-read diff (`pendingReconnectDiff`, never auto-writing), `localStorage` draft autosave & app-kill recovery (`ui/store/draftStorage.ts`), `classifyConnectionError`, and mid-operation disconnect abort + one-click rollback (`tests/phase3-connection-reliability.test.ts`).
- **Phase 4 (Native Shell)**: Deferred until physical Android Chrome + NUX Trident OTG testing determines whether Web MIDI is sufficient.
- **Phase 5 (Light Extras, Lazy-Loaded & Switchable)**: Converted non-core panels to `React.lazy(...)` with compile-time tree-shaking; added `LightToneTweakerPanel`, `LightGuitarGateBar` (`data/guitars/lite-guitars.json`), `LightMatchTonePanel` (`public/tonedb-lite.json`, `44.6 KB`), and Android Share Sheet `patchSharing.ts` (`tests/phase5-light-extras.test.ts`, `e2e/phase5-light-extras.spec.ts`).
- **Phase 6 (Performance, Battery, Accessibility & Docs)**: Added screen-off polling/timer pause (`visibilityState === "hidden"`), TalkBack `aria-valuetext` (value + unit), safe-area insets, **Low power mode** toggle, `1,230 ms` cold start (4× CPU throttle), `192.23 kB` gzipped `CORE_ONLY` bundle, 200-switch leak check, and `docs/android.md` (`e2e/phase6-perf-and-acceptance.spec.ts`).
