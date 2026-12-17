#!/usr/bin/env node
/**
 * Evaluate a JSONL prediction/validation dataset on three metrics:
 *  1. Valid-schema rate (valid JSON + valid tool name + numeric value in [0,100])
 *  2. Correct-block rate (predicted toolCall targets meta.expectedBlock)
 *  3. Parameter direction accuracy (predicted value moves in meta.expectedDirection from baseVal)
 *
 * Usage: node training/evaluate-model.mjs data/training/val.jsonl
 */
import fs from "node:fs";
import path from "node:path";

const inputPath = process.argv[2] || path.resolve("data/training/val.jsonl");
if (!fs.existsSync(inputPath)) {
  console.error(`Dataset not found: ${inputPath}. Run generate-synthetic-dataset.mjs first.`);
  process.exit(1);
}

const lines = fs
  .readFileSync(inputPath, "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter(Boolean);

const VALID_BLOCKS = new Set(["NG", "BST", "FX", "SR", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB"]);
let validSchema = 0;
let correctBlock = 0;
let correctDirection = 0;

for (const line of lines) {
  const row = JSON.parse(line);
  const assistantMsg = row.messages?.find((m) => m.role === "assistant")?.content ?? "";
  let parsed;
  try {
    parsed = JSON.parse(assistantMsg);
  } catch {
    continue;
  }

  const calls = Array.isArray(parsed.toolCalls) ? parsed.toolCalls : [];
  const allValid =
    calls.length > 0 &&
    calls.every(
      (c) =>
        ["setParameter", "setModel", "toggleBlock"].includes(c.tool) &&
        VALID_BLOCKS.has(c.args?.blockId) &&
        (c.tool !== "setParameter" ||
          (typeof c.args?.value === "number" && c.args.value >= 0 && c.args.value <= 100))
    );
  if (!allValid) continue;
  validSchema++;

  const first = calls[0];
  if (first.args.blockId === row.meta?.expectedBlock) correctBlock++;

  if (first.tool === "setParameter" && typeof row.meta?.baseVal === "number") {
    const up = first.args.value > row.meta.baseVal;
    const down = first.args.value < row.meta.baseVal;
    if ((row.meta.expectedDirection === "up" && up) || (row.meta.expectedDirection === "down" && down)) {
      correctDirection++;
    }
  }
}

const total = Math.max(1, lines.length);
console.log(
  JSON.stringify(
    {
      totalEvaluated: lines.length,
      validSchemaRate: Number(((validSchema / total) * 100).toFixed(1)),
      correctBlockRate: Number(((correctBlock / total) * 100).toFixed(1)),
      directionAccuracy: Number(((correctDirection / total) * 100).toFixed(1)),
    },
    null,
    2
  )
);
