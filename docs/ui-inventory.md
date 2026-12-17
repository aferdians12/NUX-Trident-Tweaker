# Official NUX Trident Editor — UI Inventory

> **Policy**: Every layout entry below is documented strictly from user-provided screenshots of the official NUX Trident Editor. No images, icons, fonts, logos, or assets are extracted or copied from the official application; TridentAI redraws all visuals as original procedural SVG + CSS.

---

## Screen 1: Main Editor — AMP View (`CONFIRMED` from Reference Screenshot #1)

### 1. Window Regions & Proportions
| Region | Position & Width | Description |
|---|---|---|
| **Top Utility Bar** | Full width (`100%`), height `~40–44px` | Single unified dark slate bar with app title/zoom on left, active preset dropdown center-left, and global tempo/level/file/settings/USB controls on right. |
| **Left Preset List** | Left column (`~23%` width, `~240–260px`) | Full-height vertical scrollable list of all 96 slots (`1A`–`32C`), dark charcoal background, vibrant blue full-row highlight on active preset (`4A LM Lead`). |
| **Main Editor Stage** | Right column (`~77%` width) | Split vertically into: (a) Top preset title + 10-block horizontal Signal Chain strip, and (b) Lower interactive hardware faceplate + Power Amp sub-panel + visual studio stage. |

### 2. Controls, Grouping, Labels & States
- **Top Utility Bar**:
  - Left: App name (`Trident`), UI scale readout (`100%`).
  - Center-Left: Preset selector dropdown (`LM Lead ▼`).
  - Right group:
    - `BPM` + numeric readout (`105`) — click/drag to edit tempo.
    - `PL` (Patch Level) + horizontal slider with glowing cyan fill track.
    - Icon buttons (left to right): **Export**, **Import**, **Save**, **Settings (gear)**, **USB Connection status** (plug icon with green checkmark badge).
- **Left Preset List**:
  - Dense single-line rows: `<Bank><Slot>` (`1A`, `1B`, `1C`, `2A`, ...) + `<Preset Name>`.
  - States: Default (light text on `#13161B`), Selected (solid blue `#2B72C6` row with crisp white text), Hover (subtle brighten).
  - Interactions: Single-click selects preset; double-click renames (to be verified on rename dialog screenshot).
- **Signal Chain Strip (Upper Main Stage)**:
  - Top-left corner: Compact 2-state toggle pill (`User / Home`).
  - Top-center: Active slot & preset name in warm amber (`4A LM Lead`).
  - Horizontal glowing cyan signal cable running behind **10 modular block icons** with short uppercase labels underneath:
    `NR` · `FX` · `BST` · `AMP` · `CAB` · `EQ` · `S/R` · `RVB` · `MOD` · `DLY`
  - States:
    - **Active (Enabled)**: Full brightness hardware silhouette (`NR`, `BST`, `AMP`, `CAB`, `MOD`, `DLY`).
    - **Bypassed (Disabled)**: Dimmed/translucent silhouette (`FX`, `EQ`, `S/R`, `RVB`).
    - **Selected**: Highlighted focus (`AMP`) — drives the lower editor stage.
  - Interactions: Click selects block for editing; bypass toggle (click power / double-click / `B` key); drag-and-drop reorders blocks along the signal line (evident from `RVB → MOD → DLY` order in screenshot).
- **Main AMP Control Stage (Lower Main Stage)**:
  - **Primary Amp Faceplate** (top, wide horizontal): `ON/STANDBY` toggle switch, red power indicator, horizontal row of rotary knobs with `0..10` dial markings (`PRESENCE`, `BASS`, `MIDDLE`, `TREBLE`, `BRIGHT`, `NORMAL`), and `INPUTS` (`1`/`2`) jacks on the right.
  - **POWER AMP Sub-Panel** (mid-left): Compact dark chassis box labeled `POWER AMP` with `BIAS` and `LEVEL` knobs (and glowing tube illustration above).
  - **Visual Rig Preview** (lower-right): Amp head + speaker cabinet + studio mic on stand over a dark wood studio floor.

---

## Screen 2: Settings Dialog (`CONFIRMED` from Reference Screenshot #2)

### 1. Window Structure
- Centered modal dialog over dimmed main editor backdrop (`~560–620px` wide, rounded corners).
- Header title: `Settings`.

### 2. Controls & Grouping
- **USB Settings**:
  - `Recording Level` horizontal slider + numeric readout (`0.0dB`).
  - `Playback Level` horizontal slider + numeric readout (`0.0dB`).
- **Routing Mode** (3 mutually exclusive radio/checkbox rows, each paired with a schematic routing diagram showing `Guitar → Effect Chain → Output` and `USB` tap points):
  - `Normal`
  - `Reamp`
  - `Dry Out`
- **Knob Control**:
  - `Straight` (vertical drag) vs `Round` (circular drag) selector.
- **Footer Utility Row**:
  - Left column: `MIDI List` button, `Settings Reset to Default` button, `Version` & `Firmware` readouts.
  - Right column: `Language` dropdown (`English`), and `CANCEL` / `OK` action buttons.

---

## Remaining Official Screens (Awaiting Reference Screenshots — NOT Guessed)
Please provide screenshots of the following screens/states so we can complete this inventory before implementing them:

1. **Block Panels**: `BST` (Drive), `FX` (Comp/Wah/Pitch), `CAB / IR` screen (cabinet list, mic selector, mic position, user IR loader), `EQ` (7-Band & Para EQ), `MOD`, `DLY`, `RVB`, `NR` (Noise Gate), `S/R` (Send/Return).
2. **Model Picker**: How models are chosen inside a block (dropdown vs grid/popup).
3. **Preset Actions / Dialogs**: Rename preset, Save/Overwrite confirmation, Import/Export dialog, or right-click menu on preset list.
4. **Global Settings / Preferences**: Audio/USB routing, Global EQ, MIDI CC mapping, expression pedal, firmware info.
5. **Tuner & Connect / Disconnected States**: Built-in tuner overlay (if present) and "No device connected" screen.
