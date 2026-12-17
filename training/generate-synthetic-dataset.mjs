#!/usr/bin/env node
/**
 * Generate synthetic (prompt -> schema-valid function-call JSON) train/val JSONL splits
 * from docs/protocol/parameters.json + descriptor rules for optional 3B-8B LoRA fine-tuning.
 *
 * Usage: node training/generate-synthetic-dataset.mjs
 * Output: data/training/train.jsonl and data/training/val.jsonl
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, "data/training");
fs.mkdirSync(outDir, { recursive: true });

const DESCRIPTOR_TEMPLATES = [
  {
    prompts: ["brighter", "make it brighter", "lebih terang", "brighter a bit", "sedikit lebih terang"],
    blockId: "AMP",
    paramKey: "knob5",
    direction: "up",
    delta: 14,
    reason: "Boost AMP treble for clearer upper-mid bite",
  },
  {
    prompts: ["less fizz", "kurangi fizz sedikit", "tame the harsh top end", "kurangi suara cempreng"],
    blockId: "EQ",
    paramKey: "knob7",
    direction: "down",
    delta: -16,
    reason: "Cut 6.4 kHz band to tame fizzy overtones",
  },
  {
    prompts: ["tighter low end", "tighten the bass", "low lebih ketat", "less mud"],
    blockId: "EQ",
    paramKey: "knob1",
    direction: "down",
    delta: -14,
    reason: "Trim 100 Hz low-end mud for tighter palm mutes",
  },
  {
    prompts: ["more scooped mids", "scoop the mids", "mid di-scoop", "less mids"],
    blockId: "EQ",
    paramKey: "knob4",
    direction: "down",
    delta: -20,
    reason: "Scoop 800 Hz midrange for heavy rhythm contour",
  },
  {
    prompts: ["more gain", "heavier", "tambah gain", "lebih berat"],
    blockId: "AMP",
    paramKey: "knob1",
    direction: "up",
    delta: 18,
    reason: "Increase AMP gain for stronger saturation",
  },
  {
    prompts: ["more 80s chorus", "add lush chorus", "tambah chorus 80an"],
    blockId: "MOD",
    paramKey: "knob2",
    direction: "up",
    delta: 16,
    reason: "Increase chorus modulation depth for 80s shimmer",
  },
  {
    prompts: ["more reverb", "spacious ambient hall", "tambah reverb sedikit"],
    blockId: "RVB",
    paramKey: "knob1",
    direction: "up",
    delta: 16,
    reason: "Raise reverb wet mix for wider ambience",
  },
];

const rows = [];
for (const tmpl of DESCRIPTOR_TEMPLATES) {
  for (const prompt of tmpl.prompts) {
    for (const baseVal of [40, 50, 60]) {
      const targetVal = Math.max(0, Math.min(100, baseVal + tmpl.delta));
      rows.push({
        messages: [
          {
            role: "system",
            content:
              "You are TridentAI. Return strict JSON with toolCalls (setParameter, setModel, toggleBlock) within [0,100].",
          },
          {
            role: "user",
            content: `Current ${tmpl.blockId}.${tmpl.paramKey}=${baseVal}. Request: ${prompt}`,
          },
          {
            role: "assistant",
            content: JSON.stringify({
              summary: tmpl.reason,
              confidence: "HIGH",
              toolCalls: [
                {
                  tool: "setParameter",
                  args: { blockId: tmpl.blockId, paramKey: tmpl.paramKey, value: targetVal },
                  reason: tmpl.reason,
                },
              ],
            }),
          },
        ],
        meta: {
          expectedBlock: tmpl.blockId,
          expectedDirection: tmpl.direction,
          baseVal,
          targetVal,
        },
      });
    }
  }
}

// Deterministic 80/20 train/validation split
const train = [];
const val = [];
rows.forEach((row, idx) => {
  if (idx % 5 === 0) val.push(row);
  else train.push(row);
});

fs.writeFileSync(
  path.join(outDir, "train.jsonl"),
  train.map((r) => JSON.stringify(r)).join("\n") + "\n",
  "utf8"
);
fs.writeFileSync(
  path.join(outDir, "val.jsonl"),
  val.map((r) => JSON.stringify(r)).join("\n") + "\n",
  "utf8"
);

console.log(`Generated ${train.length} train rows and ${val.length} val rows in data/training/`);
