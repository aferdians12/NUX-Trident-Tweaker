import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DRY_RUN = process.argv.includes("--dry-run");
const MAX_IR_BYTES = 512 * 1024;
const MAX_IR_SAMPLES = 4096;
const SILENCE_THRESHOLD = 1e-4;

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

/**
 * Parses PCM / IEEE-float WAV, mixes to mono, trims trailing silence,
 * caps at 4096 samples, re-encodes as 16-bit mono PCM WAV, checks <= 512 KB,
 * and returns { buffer, hash, sizeBytes, originalSizeBytes, sampleRate }.
 */
function processWavForCommunity(filePath) {
  const raw = fs.readFileSync(filePath);
  if (raw.length < 44 || raw.toString("ascii", 0, 4) !== "RIFF" || raw.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error(`Invalid WAV header: ${filePath}`);
  }

  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 48000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  let pos = 12;
  while (pos + 8 <= raw.length) {
    const id = raw.toString("ascii", pos, pos + 4);
    const size = raw.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt " && size >= 16) {
      audioFormat = raw.readUInt16LE(body);
      numChannels = raw.readUInt16LE(body + 2);
      sampleRate = raw.readUInt32LE(body + 4);
      bitsPerSample = raw.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataOffset = body;
      dataSize = Math.min(size, raw.length - body);
      break;
    }
    pos = body + size + (size % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error(`Missing WAV data chunk: ${filePath}`);
  }

  const bytesPerSample = bitsPerSample / 8;
  const frameSize = bytesPerSample * numChannels;
  const totalFrames = Math.floor(dataSize / frameSize);
  const mono = new Float32Array(totalFrames);

  for (let i = 0; i < totalFrames; i += 1) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const off = dataOffset + i * frameSize + ch * bytesPerSample;
      let sample = 0;
      if (audioFormat === 3 && bitsPerSample === 32) {
        sample = raw.readFloatLE(off);
      } else if (bitsPerSample === 16) {
        sample = raw.readInt16LE(off) / 0x8000;
      } else if (bitsPerSample === 24) {
        const b0 = raw[off];
        const b1 = raw[off + 1];
        const b2 = raw[off + 2];
        let val = b0 | (b1 << 8) | (b2 << 16);
        if (val & 0x800000) val |= ~0xffffff;
        sample = val / 0x800000;
      } else if (bitsPerSample === 32) {
        sample = raw.readInt32LE(off) / 0x80000000;
      }
      sum += sample;
    }
    mono[i] = sum / numChannels;
  }

  let endIdx = mono.length;
  while (endIdx > 1 && Math.abs(mono[endIdx - 1]) < SILENCE_THRESHOLD) {
    endIdx -= 1;
  }
  const cappedLen = Math.min(endIdx, MAX_IR_SAMPLES);
  const dataBytes = cappedLen * 2;
  const out = Buffer.alloc(44 + dataBytes);

  out.write("RIFF", 0, "ascii");
  out.writeUInt32LE(36 + dataBytes, 4);
  out.write("WAVE", 8, "ascii");
  out.write("fmt ", 12, "ascii");
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36, "ascii");
  out.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < cappedLen; i += 1) {
    const s = Math.max(-1, Math.min(1, mono[i]));
    out.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), 44 + i * 2);
  }

  if (out.length > MAX_IR_BYTES) {
    throw new Error(`Processed IR exceeds 512 KB (${out.length} bytes): ${filePath}`);
  }

  const hash = crypto.createHash("sha256").update(out).digest("hex");
  return { buffer: out, hash, sizeBytes: out.length, originalSizeBytes: raw.length, sampleRate };
}

async function main() {
  loadDotEnv(path.join(__dirname, ".env"));
  const dataPath = path.join(__dirname, "presets-data.json");
  const { bots, presets } = JSON.parse(fs.readFileSync(dataPath, "utf8"));
  const irDir = path.join(__dirname, "input", "irs");

  console.log(`Loaded ${bots.length} bot personas and ${presets.length} presets.`);

  if (DRY_RUN) {
    console.log("\n[DRY RUN] No changes will be written to Supabase.\n");
    for (const bot of bots) {
      const botPresets = presets.filter((p) => p.botKey === bot.key);
      console.log(`Bot: ${bot.displayName} <${bot.email}> (${botPresets.length} presets)`);
      for (const p of botPresets) {
        const irPath = p.irFile ? path.join(irDir, p.irFile) : null;
        const irNote = irPath && fs.existsSync(irPath) ? ` + IR(${p.irFile})` : "";
        console.log(`  - [${p.genre}] ${p.title}${irNote}`);
      }
    }
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in scripts/seed-community-presets/.env");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. Ensure 5 bot users exist (idempotent)
  const { data: listed, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) throw listErr;
  const existingUsers = new Map(
    (listed?.users ?? []).map((u) => [String(u.email || "").toLowerCase(), u]),
  );

  const botIds = new Map();
  for (const bot of bots) {
    const emailLower = bot.email.toLowerCase();
    let user = existingUsers.get(emailLower);
    if (!user) {
      const randomPassword = crypto.randomBytes(24).toString("hex");
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: bot.email,
        password: randomPassword,
        email_confirm: true,
        user_metadata: { full_name: bot.displayName },
      });
      if (createErr) throw createErr;
      user = created.user;
      console.log(`Created bot user: ${bot.displayName} (${user.id})`);
    } else {
      console.log(`Found existing bot user: ${bot.displayName} (${user.id})`);
    }
    botIds.set(bot.key, user.id);
  }

  // 2. Seed presets (idempotent by title + author_name)
  const { data: existingPresets, error: fetchErr } = await supabase
    .from("presets")
    .select("title, author_name, ir_hash, ir_url");
  if (fetchErr) throw fetchErr;

  const existingKeys = new Set(
    (existingPresets ?? []).map((r) => `${r.author_name}::${r.title}`.toLowerCase()),
  );
  const knownIrHashes = new Map();
  for (const row of existingPresets ?? []) {
    if (row.ir_hash && row.ir_url) knownIrHashes.set(row.ir_hash, row.ir_url);
  }

  let inserted = 0;
  let skipped = 0;
  for (const item of presets) {
    const bot = bots.find((b) => b.key === item.botKey);
    const userId = botIds.get(item.botKey);
    if (!bot || !userId) continue;

    const dedupKey = `${bot.displayName}::${item.title}`.toLowerCase();
    if (existingKeys.has(dedupKey)) {
      console.log(`Skipped duplicate: ${item.title} (${bot.displayName})`);
      skipped += 1;
      continue;
    }

    let irName = null;
    let irUrl = null;
    let irHash = null;
    let irSizeBytes = null;

    if (item.irFile) {
      const irPath = path.join(irDir, item.irFile);
      if (fs.existsSync(irPath)) {
        const processed = processWavForCommunity(irPath);
        irName = item.irFile;
        irHash = processed.hash;
        irSizeBytes = processed.sizeBytes;
        irUrl = knownIrHashes.get(irHash) ?? null;
        if (!irUrl) {
          const storagePath = `${irHash}.wav`;
          const { error: upErr } = await supabase.storage
            .from("ir-files")
            .upload(storagePath, processed.buffer, { contentType: "audio/wav", upsert: false });
          if (upErr && !String(upErr.message).toLowerCase().includes("already exists")) {
            throw upErr;
          }
          irUrl = supabase.storage.from("ir-files").getPublicUrl(storagePath).data.publicUrl;
          knownIrHashes.set(irHash, irUrl);
        }
      }
    }

    const { error: insErr } = await supabase.from("presets").insert({
      user_id: userId,
      author_name: bot.displayName,
      title: item.title,
      description: item.description,
      genre: item.genre,
      preset_data: item.preset_data,
      ir_name: irName,
      ir_url: irUrl,
      ir_hash: irHash,
      ir_size_bytes: irSizeBytes,
    });
    if (insErr) throw insErr;

    console.log(`Inserted: [${item.genre}] ${item.title} by ${bot.displayName}`);
    inserted += 1;
  }

  console.log(`\nDone. Inserted ${inserted} presets, skipped ${skipped} existing.`);
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
