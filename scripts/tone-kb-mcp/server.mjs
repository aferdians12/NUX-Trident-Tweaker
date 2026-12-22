#!/usr/bin/env node
/**
 * Standalone local MCP server (JSON-RPC 2.0 over stdio) for managing
 * NUX Trident Tweaker's Supabase `public.tone_knowledge_base`.
 *
 * Exposes 3 tools:
 *   - validate_trident_delta
 *   - upsert_tone_kb_entries
 *   - list_kb_entries
 *
 * Keeps SUPABASE_SERVICE_ROLE_KEY strictly local (never exposed in frontend).
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.join(__dirname, ".env");
const FALLBACK_ENV_PATH = path.resolve(__dirname, "../update-tone-kb/.env");
const MODELS_PATH = path.resolve(__dirname, "../../docs/protocol/models.json");
const DEFAULT_KB_PATH = path.resolve(__dirname, "../../src/data/defaultToneKB.json");

const VALID_BLOCKS = ["NG", "BST", "FX", "SR", "AMP", "CAB", "EQ", "MOD", "DLY", "RVB"];
const VALID_BLOCK_SET = new Set(VALID_BLOCKS);
const VALID_CATEGORIES = new Set([
  "base_archetype",
  "modifier",
  "artist_ref",
  "workaround_rule",
  "negation",
  "intensity",
]);

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadDotEnv(ENV_PATH);
loadDotEnv(FALLBACK_ENV_PATH);

const MODEL_IDS_BY_BLOCK = (() => {
  const map = {};
  try {
    const raw = JSON.parse(fs.readFileSync(MODELS_PATH, "utf8"));
    for (const [blk, data] of Object.entries(raw.blocks || {})) {
      map[blk] = new Set((data.models || []).map((m) => m.id));
    }
  } catch {
    // Fallback if models.json missing
  }
  return map;
})();

function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function normalizeKeywords(keywords) {
  if (!Array.isArray(keywords)) return [];
  return [...new Set(keywords.map((k) => String(k).trim().toLowerCase()).filter(Boolean))];
}

const WORKAROUND_CHECKS = [
  {
    ruleId: "wa-dual-drive",
    pattern: /dual\s*drive|two\s*drives?|stack\s*drive|ts\s*\+\s*klon|klon\s*\+\s*ts|tumpuk\s*drive|2\s*drive|dua\s*overdrive/i,
    reason: "NUX Trident has only 1 BST slot; pair natural breakup AMP with 1 BST + EQ.",
  },
  {
    ruleId: "wa-boutique-amp",
    pattern: /\b(dumble|two[\s-]?rock|matchless|trainwreck|fuchs|ceriatone|morgan|bad\s*cat)\b/i,
    reason: "Unlisted boutique amp; map to Match D30 / nearest native amp + EQ (+ Custom IR tip).",
  },
  {
    ruleId: "wa-shimmer-pad",
    pattern: /freeze|granular|bigsky|strymon|cloud\s*reverb|pitch\s*shimmer|octave\s*reverb|ultra\s*ambient/i,
    reason: "No dedicated freeze/granular block; use parallel MOD + Mod DLY + Shimmer RVB.",
  },
  {
    ruleId: "wa-dual-amp-routing",
    pattern: /dual\s*amp|bi[\s-]?amp|wet\s*\/?\s*dry\s*\/?\s*wet|2\s*amp|dua\s*amp/i,
    reason: "NUX Trident supports 1 AMP slot; emulate stereo width via parallel Pan DLY/RVB + EQ.",
  },
];

function validateEntry(entry) {
  const errors = [];
  const warnings = [];
  const suggestedWorkarounds = [];

  if (!entry || typeof entry !== "object") {
    return { valid: false, errors: ["Entry must be an object."], warnings, suggestedWorkarounds };
  }

  const id = String(entry.id || "").trim().toLowerCase();
  if (!id || !/^[a-z0-9][a-z0-9_-]*$/.test(id)) {
    errors.push(`Invalid slug id "${entry.id}". Use lowercase alphanumeric with hyphens/underscores.`);
  }

  if (!VALID_CATEGORIES.has(entry.category)) {
    errors.push(
      `Invalid category "${entry.category}". Must be one of: ${Array.from(VALID_CATEGORIES).join(", ")}.`,
    );
  }

  const keywords = normalizeKeywords(entry.keywords);
  if (keywords.length === 0) {
    errors.push("At least one keyword (EN or ID) is required.");
  }

  const delta = entry.delta || {};
  if (typeof delta !== "object" || Array.isArray(delta)) {
    errors.push("delta must be a JSON object.");
  } else {
    if (delta.dlyRvbRouting && delta.dlyRvbRouting !== "serial" && delta.dlyRvbRouting !== "parallel") {
      errors.push(`Invalid dlyRvbRouting "${delta.dlyRvbRouting}". Use "serial" or "parallel".`);
    }
    if (delta.patchLevel !== undefined && (typeof delta.patchLevel !== "number" || delta.patchLevel < 0 || delta.patchLevel > 100)) {
      errors.push(`patchLevel must be within 0..100 (got ${delta.patchLevel}).`);
    }
    if (Array.isArray(delta.signalOrder)) {
      const seen = new Set();
      if (delta.signalOrder.length !== 10) {
        errors.push(`signalOrder must contain all 10 unique blocks (got ${delta.signalOrder.length}).`);
      }
      for (const blk of delta.signalOrder) {
        if (!VALID_BLOCK_SET.has(blk)) errors.push(`Unknown block "${blk}" in signalOrder.`);
        if (seen.has(blk)) errors.push(`Duplicate block "${blk}" in signalOrder (single-slot limit).`);
        seen.add(blk);
      }
    }
    if (delta.blocks && typeof delta.blocks === "object") {
      for (const [blk, cfg] of Object.entries(delta.blocks)) {
        if (!VALID_BLOCK_SET.has(blk)) {
          errors.push(`Unsupported block "${blk}". Valid blocks: ${VALID_BLOCKS.join(", ")}.`);
          continue;
        }
        if (!cfg || typeof cfg !== "object") continue;
        if (cfg.modelId !== undefined) {
          const validIds = MODEL_IDS_BY_BLOCK[blk];
          const mid = Math.round(Number(cfg.modelId));
          if (!Number.isFinite(mid) || (validIds && !validIds.has(mid))) {
            errors.push(`Invalid modelId ${cfg.modelId} for block ${blk}.`);
          }
        }
        if (cfg.setParams && typeof cfg.setParams === "object") {
          for (const [k, v] of Object.entries(cfg.setParams)) {
            if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100) {
              errors.push(`${blk}.setParams.${k} must be 0..100 (got ${v}).`);
            }
          }
        }
        if (cfg.params && typeof cfg.params === "object") {
          for (const [k, v] of Object.entries(cfg.params)) {
            if (typeof v !== "number" || !Number.isFinite(v) || v < -60 || v > 60) {
              errors.push(`${blk}.params.${k} relative delta must be -60..60 (got ${v}).`);
            }
          }
        }
      }
    }
  }

  // Flag applicable workaround rules from text/keywords
  const textBlob = [
    id,
    ...keywords,
    entry.explanation_en || "",
    entry.explanation_id || "",
  ].join(" ");
  for (const check of WORKAROUND_CHECKS) {
    if (check.pattern.test(textBlob)) {
      suggestedWorkarounds.push({ ruleId: check.ruleId, reason: check.reason });
    }
  }
  if (suggestedWorkarounds.length > 0 && !entry.workaround_note_en) {
    warnings.push(
      `Entry triggers workaround rule(s) (${suggestedWorkarounds.map((w) => w.ruleId).join(", ")}) but workaround_note_en is empty.`,
    );
  }

  return {
    id,
    valid: errors.length === 0,
    errors,
    warnings,
    suggestedWorkarounds,
    normalized: {
      id,
      version: String(entry.version || "1.0"),
      category: entry.category,
      keywords,
      delta,
      workaround_note_en: entry.workaround_note_en || null,
      workaround_note_id: entry.workaround_note_id || null,
      explanation_en: entry.explanation_en || null,
      explanation_id: entry.explanation_id || null,
      updated_at: new Date().toISOString(),
    },
  };
}

const TOOL_DEFINITIONS = [
  {
    name: "validate_trident_delta",
    description:
      "Validate candidate Tone Knowledge Base entries against NUX Trident hardware capabilities (blocks, model IDs, parameter ranges, single-slot limits) and flag any required workaround rules.",
    inputSchema: {
      type: "object",
      properties: {
        entries: {
          type: "array",
          description: "Array of candidate tone_knowledge_base entries to validate.",
          items: { type: "object" },
        },
      },
      required: ["entries"],
    },
  },
  {
    name: "upsert_tone_kb_entries",
    description:
      "Validate, normalize EN/ID keywords & updated_at, and idempotently upsert entries into Supabase public.tone_knowledge_base using local SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    inputSchema: {
      type: "object",
      properties: {
        entries: {
          type: "array",
          description: "Array of candidate tone_knowledge_base entries.",
          items: { type: "object" },
        },
        dry_run: {
          type: "boolean",
          description: "If true, validate & preview without writing to Supabase.",
          default: false,
        },
      },
      required: ["entries"],
    },
  },
  {
    name: "list_kb_entries",
    description:
      "Search existing tone_knowledge_base entries by id, keyword, or category to avoid duplicates or conflicting deltas.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Optional exact or partial entry id." },
        keyword: { type: "string", description: "Optional keyword substring search." },
        category: { type: "string", description: "Optional category filter." },
        limit: { type: "number", description: "Max entries to return (default 25).", default: 25 },
      },
    },
  },
];

async function handleToolCall(name, args = {}) {
  if (name === "validate_trident_delta") {
    const entries = Array.isArray(args.entries) ? args.entries : [];
    const results = entries.map(validateEntry);
    const validCount = results.filter((r) => r.valid).length;
    return {
      summary: { total: results.length, valid: validCount, invalid: results.length - validCount },
      results,
    };
  }

  if (name === "upsert_tone_kb_entries") {
    const entries = Array.isArray(args.entries) ? args.entries : [];
    const dryRun = Boolean(args.dry_run);
    const validated = entries.map(validateEntry);
    const invalid = validated.filter((r) => !r.valid);
    if (invalid.length > 0) {
      return {
        ok: false,
        error: `Validation failed for ${invalid.length} entry/entries. Nothing was written to Supabase.`,
        invalid,
      };
    }

    const rows = validated.map((v) => v.normalized);
    if (dryRun) {
      return {
        ok: true,
        dry_run: true,
        wouldUpsert: rows.length,
        ids: rows.map((r) => r.id),
      };
    }

    const sb = getSupabaseClient();
    if (!sb) {
      return {
        ok: false,
        error:
          "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in scripts/tone-kb-mcp/.env (or process env).",
      };
    }

    const { error } = await sb.from("tone_knowledge_base").upsert(rows, { onConflict: "id" });
    if (error) {
      return { ok: false, error: error.message };
    }
    return {
      ok: true,
      upserted: rows.length,
      ids: rows.map((r) => r.id),
    };
  }

  if (name === "list_kb_entries") {
    const limit = Math.max(1, Math.min(200, Number(args.limit) || 25));
    const idFilter = args.id ? String(args.id).trim().toLowerCase() : "";
    const kwFilter = args.keyword ? String(args.keyword).trim().toLowerCase() : "";
    const catFilter = args.category ? String(args.category).trim().toLowerCase() : "";

    let rows = [];
    let source = "local";
    const sb = getSupabaseClient();
    if (sb) {
      let query = sb
        .from("tone_knowledge_base")
        .select("id,version,category,keywords,delta,workaround_note_en,explanation_en,updated_at")
        .limit(500);
      if (catFilter) query = query.eq("category", catFilter);
      const { data, error } = await query;
      if (!error && Array.isArray(data)) {
        rows = data;
        source = "supabase";
      }
    }
    if (rows.length === 0 && fs.existsSync(DEFAULT_KB_PATH)) {
      const local = JSON.parse(fs.readFileSync(DEFAULT_KB_PATH, "utf8"));
      rows = Array.isArray(local.entries) ? local.entries : [];
      source = "local-default";
    }

    const filtered = rows
      .filter((r) => {
        if (catFilter && String(r.category || "").toLowerCase() !== catFilter) return false;
        if (idFilter && !String(r.id || "").toLowerCase().includes(idFilter)) return false;
        if (kwFilter) {
          const hit = (r.keywords || []).some((k) => String(k).toLowerCase().includes(kwFilter));
          if (!hit && !String(r.explanation_en || "").toLowerCase().includes(kwFilter)) return false;
        }
        return true;
      })
      .slice(0, limit);

    return { source, count: filtered.length, entries: filtered };
  }

  throw new Error(`Unknown tool: ${name}`);
}

function sendResponse(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}

function sendError(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } })}\n`);
}

// Optional self-test mode for CLI dry-run verification
if (process.argv.includes("--self-test")) {
  (async () => {
    const sample = {
      id: "artist-sample-verify",
      category: "artist_ref",
      keywords: ["sample guitarist", "dumble clean"],
      delta: {
        genre: "Blues",
        dlyRvbRouting: "serial",
        blocks: {
          AMP: { enabled: true, modelId: 23, setParams: { knob2: 42, knob3: 56, knob4: 60, knob5: 56 } },
          CAB: { enabled: true, modelId: 20, setParams: { knob1: 2, knob2: 1, knob3: 50, knob4: 20, knob5: 72 } },
        },
      },
      explanation_en: "Sample Dumble-style clean tone mapped to Match D30.",
    };
    const val = await handleToolCall("validate_trident_delta", { entries: [sample] });
    const dry = await handleToolCall("upsert_tone_kb_entries", { entries: [sample], dry_run: true });
    const list = await handleToolCall("list_kb_entries", { keyword: "pink floyd", limit: 3 });
    console.log(JSON.stringify({ validate: val, dryRunUpsert: dry, listCount: list.count, listSource: list.source }, null, 2));
    process.exit(val.summary.invalid === 0 && dry.ok ? 0 : 1);
  })();
} else {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    const { id, method, params } = msg;
    try {
      if (method === "initialize") {
        sendResponse(id, {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "nux-trident-tone-kb-mcp", version: "1.0.0" },
        });
      } else if (method === "notifications/initialized") {
        // No response required for notifications
      } else if (method === "tools/list") {
        sendResponse(id, { tools: TOOL_DEFINITIONS });
      } else if (method === "tools/call") {
        const out = await handleToolCall(params?.name, params?.arguments);
        sendResponse(id, {
          content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
        });
      } else if (id !== undefined) {
        sendError(id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      if (id !== undefined) {
        sendError(id, -32603, err instanceof Error ? err.message : String(err));
      }
    }
  });
}
