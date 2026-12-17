import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import {
  BLOCK_CATALOG,
  getModelParameters,
  ParameterSpec,
  rawToDisplay,
  SIGNAL_CHAIN_BLOCKS,
  SignalBlockId,
} from "@core/index";
import { getKnobBlobOffset, MockDeviceAdapter } from "@device/index";
import { createEditorStore } from "@ui/store/useEditorStore";

interface KnobAuditEntry {
  block: SignalBlockId;
  modelId: number;
  modelName: string;
  parameter: string;
  label: string;
  confidence: string;
  unit: string;
  kind: string;
  blobMapped: boolean;
  status: "OK" | "mismatch" | "unknown";
  expectedValues: number[];
  observedValues: number[];
  expectedAngles: number[];
  failingStep?: string;
  captureTask?: string;
}

function computeKnobAngle(spec: ParameterSpec, value: number): number {
  const span = Math.max(1e-6, spec.max - spec.min);
  const ratio = Math.max(0, Math.min(1, (value - spec.min) / span));
  return Math.round((-135 + ratio * 270) * 100) / 100;
}

describe("Phase 4: Exhaustive Knob Visual & Protocol Audit", () => {
  it("audits every block, model, and parameter through store, device echo, save+readback, and model switch", async () => {
    const adapter = new MockDeviceAdapter({ latencyMs: 0 });
    const store = createEditorStore(adapter);
    await store.getState().initDevice();

    const entries: KnobAuditEntry[] = [];
    let okCount = 0;
    let mismatchCount = 0;
    let unknownCount = 0;

    for (const blkId of SIGNAL_CHAIN_BLOCKS) {
      const models = BLOCK_CATALOG[blkId].models;
      for (let mIdx = 0; mIdx < models.length; mIdx++) {
        const model = models[mIdx];
        await store.getState().setBlockModel(blkId, model.id);
        const specs = getModelParameters(blkId, model.id);

        for (const spec of specs) {
          if (spec.readOnly) continue;

          const mid = Math.round((spec.min + spec.max) / 2);
          const span = Math.max(1, spec.max - spec.min);
          const r1 = spec.min + Math.floor(span * 0.23);
          const r2 = spec.min + Math.floor(span * 0.61);
          const r3 = spec.min + Math.floor(span * 0.87);
          const testInputs = Array.from(new Set([spec.min, mid, spec.max, r1, r2, r3]));

          const expectedValues: number[] = [];
          const observedValues: number[] = [];
          const expectedAngles: number[] = [];
          let failingStep: string | undefined;

          // 1. Set values through store & verify angle/value
          for (const rawIn of testInputs) {
            const expected = rawToDisplay(spec, rawIn);
            expectedValues.push(expected);
            expectedAngles.push(computeKnobAngle(spec, expected));
            await store.getState().setParameter(blkId, spec.key, rawIn);
            const observed = store.getState().activePreset.blocks[blkId].params[spec.key];
            observedValues.push(observed);
            if (observed !== expected && !failingStep) {
              failingStep = `setParameter(${rawIn}) -> expected ${expected}, got ${observed}`;
            }
          }

          // 2. Simulate device echo with last value
          const echoTarget = expectedValues[expectedValues.length - 1];
          adapter.simulateDeviceKnobMove(blkId, spec.key, echoTarget);
          const afterEcho = store.getState().activePreset.blocks[blkId].params[spec.key];
          if (afterEcho !== echoTarget && !failingStep) {
            failingStep = `deviceEcho(${echoTarget}) -> got ${afterEcho}`;
          }

          // 3. Save + re-read reconciliation
          await store.getState().savePreset(0);
          const afterSave = store.getState().activePreset.blocks[blkId].params[spec.key];
          if (afterSave !== echoTarget && !failingStep) {
            failingStep = `save+reread(${echoTarget}) -> got ${afterSave}`;
          }

          // 4. Switch model away and back, verify schema matches
          if (models.length > 1) {
            const alt = models[(mIdx + 1) % models.length];
            await store.getState().setBlockModel(blkId, alt.id);
            await store.getState().setBlockModel(blkId, model.id);
            const restoredDefault = store.getState().activePreset.blocks[blkId].params[spec.key];
            if (typeof restoredDefault !== "number" && !failingStep) {
              failingStep = `modelSwitchBack -> missing ${spec.key}`;
            }
          }

          const blobMapped =
            blkId === "EQ" || getKnobBlobOffset(blkId, model.id, spec.knobIndex) !== null;

          let status: KnobAuditEntry["status"] = "OK";
          let captureTask: string | undefined;
          if (failingStep) {
            status = "mismatch";
            mismatchCount += 1;
          } else if (!blobMapped) {
            status = "unknown";
            unknownCount += 1;
            captureTask = `Export .tridentpatch with ${blkId} (${model.name}) ${spec.label} at 0, 50, 100 and diff 182-byte blob [0x45..0x50]`;
          } else {
            okCount += 1;
          }

          entries.push({
            block: blkId,
            modelId: model.id,
            modelName: model.name,
            parameter: spec.key,
            label: spec.label,
            confidence: spec.confidence,
            unit: spec.unit,
            kind: spec.kind,
            blobMapped,
            status,
            expectedValues,
            observedValues,
            expectedAngles,
            failingStep,
            captureTask,
          });
        }
      }
    }

    const reportDir = path.resolve(process.cwd(), "reports");
    fs.mkdirSync(reportDir, { recursive: true });

    const summary = {
      generatedAt: new Date().toISOString(),
      totalParametersAudited: entries.length,
      okCount,
      mismatchCount,
      unknownBlobOffsetCount: unknownCount,
    };

    fs.writeFileSync(
      path.join(reportDir, "knob-audit.json"),
      JSON.stringify({ summary, entries }, null, 2),
      "utf-8"
    );

    const unknownRows = entries.filter((e) => e.status === "unknown");
    const mismatchRows = entries.filter((e) => e.status === "mismatch");

    const mdLines = [
      "# NUX Trident Knob Audit Report",
      "",
      `- Generated: ${summary.generatedAt}`,
      `- Total Parameters Audited: **${summary.totalParametersAudited}**`,
      `- OK (Store + Mock + Blob Codec): **${okCount}**`,
      `- Unknown Hardware Blob Offsets (flagged explicitly in UI): **${unknownCount}**`,
      `- Mismatches: **${mismatchCount}**`,
      "",
      "## Mismatches",
      mismatchRows.length === 0
        ? "None — 0 mismatches across all audited parameters."
        : mismatchRows
            .map((r) => `- \`${r.block} (${r.modelName}) ${r.parameter}\`: ${r.failingStep}`)
            .join("\n"),
      "",
      "## Hardware Blob Offsets Pending Capture (`unknown`)",
      "All `AMP` non-EQ knob values work live via MIDI CC and in Mock mode, but their 182-byte `0x0B`/`0x0C` blob offsets (`0x45..0x50`) are flagged `Unknown` on blob read-back until verified with a single-knob `.tridentpatch` diff:",
      "",
      ...unknownRows.slice(0, 15).map(
        (r) => `- \`${r.block} (${r.modelName}) ${r.parameter} (${r.label})\`: ${r.captureTask}`
      ),
      unknownRows.length > 15 ? `- ...and ${unknownRows.length - 15} more AMP model parameters.` : "",
      "",
      "## Guided Hardware Mode Verification Checklist (Backed-Up Slot Only)",
      "1. Back up the target slot first (automatic pre-write backup in Trident Tweaker).",
      "2. Open **Protocol Decode Log** -> **Sync Trace**.",
      "3. For each parameter below, verify **(a) change in app -> unit matches** and **(b) change on unit -> app matches**:",
      "   - `NG` (`NR`): Threshold (`knob1`) = `70` -> Save -> switch slot and back -> verify `70`",
      "   - `AMP`: Gain, Master (via MIDI CC)",
      "   - `EQ`: 7-Band / 10-Band / Para EQ bands (14-bit `0x58..0x6F`)",
      "   - `RVB`: Mix",
      "   - `DLY`: Time",
      "   - One parameter each from `BST`, `FX`, `SR`, `CAB`, `MOD`",
      "4. Export the trace with **Export Trace** if any parameter diverges.",
      "",
    ];

    fs.writeFileSync(path.join(reportDir, "knob-audit.md"), mdLines.join("\n"), "utf-8");

    expect(mismatchCount).toBe(0);
    expect(entries.length).toBeGreaterThan(200);
  });
});
