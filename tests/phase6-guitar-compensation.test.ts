import { describe, it, expect } from "vitest";
import { createBlankPreset } from "@core/index";
import { applyGuitarCompensation } from "../matching/guitar/compensate";
import { GUITAR_COMPENSATION_CONFIG } from "../matching/guitar/config";
import { getGuitarCatalog } from "../matching/guitar/catalog";
import { buildGuitarProfileFromResolution } from "../matching/guitar/resolveGuitar";
import { useGuitarStore } from "../ui/state/guitarStore";

describe("Phase 6 — Guitar Compensation Engine & Pre-Selected Owner Store", () => {
  const catalog = getGuitarCatalog();

  it("initializes guitarStore with owner's PRS SE Mark Tremonti pre-selected and switches to PRS SE NF3", () => {
    const state = useGuitarStore.getState();
    expect(state.activeGuitar.isOwnerGuitar).toBe(true);
    expect(state.activeGuitar.profile.label).toContain("PRS SE Mark Tremonti");
    expect(state.activeGuitar.profile.selectedPosition).toBe("bridge");

    state.selectOwnerGuitarById("owner-prs-se-nf3");
    const nextState = useGuitarStore.getState();
    expect(nextState.activeGuitar.profile.label).toContain("PRS SE NF3");
    expect(nextState.activeGuitar.profile.selectedPosition).toBe("neck+bridge");

    // Restore default
    state.selectOwnerGuitarById("owner-prs-se-mark-tremonti");
  });

  it("applies capped heuristic compensation for single-coil Strat targeting neutral humbucker baseline", () => {
    const preset = createBlankPreset(0, "Test Rock");
    preset.blocks.AMP.enabled = true;
    preset.blocks.CAB.enabled = true;
    preset.blocks.NG.enabled = true;

    const strat = catalog.find((g) => g.id === "fender-player-stratocaster")!;
    const { profile } = buildGuitarProfileFromResolution(strat, { selectedPosition: "neck" });

    const { preset: compensated, compensation } = applyGuitarCompensation(preset, profile);

    expect(compensation.applied).toBe(true);
    expect(compensation.baselineUsed).toContain("Generic humbucker electric");
    expect(compensation.disclaimer.toLowerCase()).toContain("heuristic");
    expect(compensation.adjustments.length).toBeGreaterThan(0);

    for (const adj of compensation.adjustments) {
      expect(Math.abs(adj.delta)).toBeLessThanOrEqual(GUITAR_COMPENSATION_CONFIG.maxDeltaPerRule);
      expect(adj.newVal).toBeGreaterThanOrEqual(0);
      expect(adj.newVal).toBeLessThanOrEqual(100);
      expect(adj.reason).toContain("[Heuristic]");
    }
    expect(compensated).not.toBe(preset);
  });

  it("applies capped gain reduction & low-cut tighten for active EMG guitar targeting passive rig", () => {
    const preset = createBlankPreset(0, "Test Metal");
    preset.blocks.AMP.enabled = true;
    preset.blocks.CAB.enabled = true;

    const ironCross = catalog.find((g) => g.id === "esp-ltd-iron-cross")!;
    const { profile } = buildGuitarProfileFromResolution(ironCross, { selectedPosition: "bridge" });

    const { compensation } = applyGuitarCompensation(preset, profile);
    expect(compensation.applied).toBe(true);
    expect(compensation.adjustments.some((a) => a.delta < 0)).toBe(true);
  });
});
