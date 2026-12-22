#!/usr/bin/env node
/**
 * Idempotently pushes scripts/update-tone-kb/output/kb-seed-full.json
 * into Supabase public.tone_knowledge_base using SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ENV_PATH = path.join(__dirname, ".env");
const SEED_PATH = path.join(__dirname, "output", "kb-seed-full.json");
const BATCH_SIZE = 50;

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

async function main() {
  loadDotEnv(ENV_PATH);
  const dryRun = process.argv.includes("--dry-run");

  if (!fs.existsSync(SEED_PATH)) {
    console.error(`Missing ${SEED_PATH}. Run bulk-harvest.mjs first.`);
    process.exit(1);
  }

  const seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf8"));
  const entries = Array.isArray(seed.entries) ? seed.entries : [];
  const counts = {};
  for (const e of entries) counts[e.category] = (counts[e.category] || 0) + 1;

  console.log(`Loaded ${entries.length} KB entries (version ${seed.version || "1.0"}):`, counts);

  if (dryRun) {
    console.log("[DRY RUN] Skipping Supabase upsert.");
    return;
  }

  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let upserted = 0;
  for (let i = 0; i < entries.length; i += BATCH_SIZE) {
    const batch = entries.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from("tone_knowledge_base")
      .upsert(batch, { onConflict: "id" });
    if (error) {
      console.error(`Batch ${i / BATCH_SIZE + 1} failed:`, error.message);
      process.exit(1);
    }
    upserted += batch.length;
    console.log(`Upserted ${upserted}/${entries.length} entries...`);
  }

  console.log(`Done. Upserted ${upserted} entries into tone_knowledge_base.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
