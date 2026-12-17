#!/usr/bin/env node
/**
 * Server-side Research Proxy for TridentAI (Milestone 4).
 *
 * Security & Compliance:
 *  - API keys (GEMINI_API_KEY / OPENAI_API_KEY) live ONLY in server-side env vars.
 *  - Checks robots.txt before fetching any external page.
 *  - Enforces per-host rate limiting (1 req / 1.5s) and 15-minute TTL cache.
 *  - Strictly allows public text/html or text/plain only — blocks audio/video/binary.
 *
 * Run: node server/research-proxy.mjs
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "../data");
const SECRETS_FILE = path.join(DATA_DIR, "secrets.enc.json");
const KEY_FILE = path.join(DATA_DIR, ".localkey");
const TRAINING_LOG_FILE = path.join(DATA_DIR, "training-optin.jsonl");

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function getEncryptionKey() {
  ensureDataDir();
  if (fs.existsSync(KEY_FILE)) {
    return Buffer.from(fs.readFileSync(KEY_FILE, "utf8").trim(), "hex");
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, key.toString("hex"), { mode: 0o600 });
  return key;
}

function loadEncryptedSecrets() {
  try {
    if (!fs.existsSync(SECRETS_FILE)) return {};
    const payload = JSON.parse(fs.readFileSync(SECRETS_FILE, "utf8"));
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(payload.iv, "hex")
    );
    decipher.setAuthTag(Buffer.from(payload.tag, "hex"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(payload.data, "hex")),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch {
    return {};
  }
}

function saveEncryptedSecret(vendor, apiKey) {
  ensureDataDir();
  const current = loadEncryptedSecrets();
  if (apiKey) current[vendor] = apiKey;
  else delete current[vendor];
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(current), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  fs.writeFileSync(
    SECRETS_FILE,
    JSON.stringify({ iv: iv.toString("hex"), tag: tag.toString("hex"), data: encrypted.toString("hex") }),
    { mode: 0o600 }
  );
}

function maskApiKey(key) {
  const s = String(key || "").trim();
  if (!s) return "(empty)";
  if (s.length <= 4) return "****";
  return `****${s.slice(-4)}`;
}

function redactSecrets(text, knownSecrets = []) {
  let out = String(text ?? "");
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 6) {
      out = out.split(secret).join(maskApiKey(secret));
    }
  }
  out = out.replace(/([?&]key=)([^&\s"']+)/gi, (_m, p, v) => `${p}${maskApiKey(v)}`);
  out = out.replace(/\bAIza[0-9A-Za-z_-]{10,}\b/g, (m) => maskApiKey(m));
  out = out.replace(/\bsk-(?:ant-|proj-)?[0-9A-Za-z_-]{10,}\b/g, (m) => maskApiKey(m));
  return out;
}

function classifyUpstreamError(vendor, status, rawErrText, apiKey) {
  const clean = redactSecrets(rawErrText, [apiKey]).slice(0, 200);
  if (status === 429) {
    return {
      status: 429,
      code: "rate_limit",
      error: `${vendor.toUpperCase()} rate limit exceeded (HTTP 429)`,
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    /api[_ ]?key[_ ]?invalid|invalid api key|permission_denied|unauthorized|authentication_error/i.test(clean)
  ) {
    return {
      status: status === 403 ? 403 : 401,
      code: "invalid_api_key",
      error: `Invalid ${vendor.toUpperCase()} API key (${maskApiKey(apiKey)})`,
    };
  }
  return {
    status: status || 502,
    code: "network_cors",
    error: `${vendor.toUpperCase()} upstream error (HTTP ${status}): ${clean}`,
  };
}

function getApiKeyForVendor(vendor) {
  const envMap = {
    gemini: process.env.GEMINI_API_KEY,
    openai: process.env.OPENAI_API_KEY,
    claude: process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY,
  };
  if (envMap[vendor]) return envMap[vendor];
  const stored = loadEncryptedSecrets();
  return stored[vendor] || null;
}

const PORT = Number(process.env.RESEARCH_PROXY_PORT || 8787);
const TTL_MS = 15 * 60 * 1000;
const RATE_LIMIT_MS = 1500;

const cache = new Map();
const robotsCache = new Map();
const lastHitByHost = new Map();

function isAllowedByRobots(robotsTxt, path) {
  const lines = robotsTxt.split(/\r?\n/);
  let applicable = false;
  const disallows = [];
  for (const raw of lines) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    if (key === "user-agent") {
      applicable = val === "*" || val.toLowerCase().includes("tridentai");
    } else if (applicable && key === "disallow" && val) {
      disallows.push(val);
    }
  }
  return !disallows.some((rule) => path.startsWith(rule));
}

async function checkRobots(targetUrl) {
  const u = new URL(targetUrl);
  const key = u.origin;
  let txt = robotsCache.get(key);
  if (txt === undefined) {
    try {
      const res = await fetch(`${u.origin}/robots.txt`, {
        headers: { "User-Agent": "TridentAI-ResearchBot/1.0 (interoperability)" },
      });
      txt = res.ok ? await res.text() : "";
    } catch {
      txt = "";
    }
    robotsCache.set(key, txt);
  }
  return isAllowedByRobots(txt, u.pathname);
}

async function rateLimitHost(targetUrl) {
  const host = new URL(targetUrl).host;
  const prev = lastHitByHost.get(host) || 0;
  const wait = prev + RATE_LIMIT_MS - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastHitByHost.set(host, Date.now());
}

function stripHtmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12000);
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "http://localhost:5173");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === "/api/research/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        llmConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY),
      })
    );
    return;
  }

  if (req.method === "GET" && req.url === "/health") {
    const configuredVendors = ["gemini", "openai", "claude"].filter((v) =>
      Boolean(getApiKeyForVendor(v))
    );
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        configuredVendors,
        hasLlmKey: configuredVendors.length > 0,
      })
    );
    return;
  }

  if (req.method === "POST" && req.url === "/api/secrets") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const { vendor, apiKey } = JSON.parse(body);
      if (!["gemini", "openai", "claude"].includes(vendor)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unsupported vendor" }));
        return;
      }
      saveEncryptedSecret(vendor, typeof apiKey === "string" ? apiKey.trim() : "");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, vendor, saved: Boolean(apiKey) }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/training/log") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      ensureDataDir();
      const record = JSON.parse(body);
      fs.appendFileSync(TRAINING_LOG_FILE, JSON.stringify(record) + "\n", "utf8");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/userdb") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      ensureDataDir();
      const { sqliteBase64 } = JSON.parse(body);
      if (typeof sqliteBase64 !== "string" || sqliteBase64.length < 16) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid sqliteBase64 payload" }));
        return;
      }
      const userDbPath = path.join(DATA_DIR, "user.db");
      fs.writeFileSync(userDbPath, Buffer.from(sqliteBase64, "base64"));
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, path: "data/user.db" }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/llm") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const { vendor = "gemini", model, systemPrompt, userPrompt } = JSON.parse(body);
      const apiKey = getApiKeyForVendor(vendor);
      if (!apiKey) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            code: "no_api_key",
            error: `No API key configured for ${vendor}`,
          })
        );
        return;
      }

      let content = "";
      if (vendor === "gemini") {
        const m = !model || model === "gemini-2.5-flash" ? "gemini-3.5-flash-lite" : model;
        const upstream = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents: [{ role: "user", parts: [{ text: userPrompt }] }],
              generationConfig: { responseMimeType: "application/json", temperature: 0.15 },
            }),
          }
        );
        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => "");
          const classified = classifyUpstreamError(vendor, upstream.status, errText, apiKey);
          res.writeHead(classified.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: classified.code, error: classified.error }));
          return;
        }
        const json = await upstream.json();
        content = json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
      } else if (vendor === "openai") {
        const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: model || "gpt-4o-mini",
            response_format: { type: "json_object" },
            temperature: 0.15,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
        });
        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => "");
          const classified = classifyUpstreamError(vendor, upstream.status, errText, apiKey);
          res.writeHead(classified.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: classified.code, error: classified.error }));
          return;
        }
        const json = await upstream.json();
        content = json?.choices?.[0]?.message?.content || "";
      } else if (vendor === "claude") {
        const upstream = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: model || "claude-3-5-haiku-latest",
            max_tokens: 1024,
            system: systemPrompt,
            messages: [{ role: "user", content: userPrompt }],
          }),
        });
        if (!upstream.ok) {
          const errText = await upstream.text().catch(() => "");
          const classified = classifyUpstreamError(vendor, upstream.status, errText, apiKey);
          res.writeHead(classified.status, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ code: classified.code, error: classified.error }));
          return;
        }
        const json = await upstream.json();
        content = json?.content?.[0]?.text || "";
      }

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ content }));
    } catch (err) {
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ code: "network_cors", error: redactSecrets(String(err)) }));
    }
    return;
  }

  if (req.method === "POST" && req.url === "/api/research/fetch") {
    let body = "";
    for await (const chunk of req) body += chunk;
    try {
      const { url } = JSON.parse(body);
      if (!url || !/^https?:\/\//i.test(url)) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Invalid HTTP(S) URL" }));
        return;
      }

      const cached = cache.get(url);
      if (cached && cached.expiresAt > Date.now()) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ...cached.data, cached: true }));
        return;
      }

      const allowed = await checkRobots(url);
      if (!allowed) {
        res.writeHead(403, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Blocked by target site robots.txt" }));
        return;
      }

      await rateLimitHost(url);
      const upstream = await fetch(url, {
        headers: { "User-Agent": "TridentAI-ResearchBot/1.0 (public text only)" },
      });
      const ct = (upstream.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!["text/html", "text/plain", "application/xhtml+xml"].includes(ct)) {
        res.writeHead(415, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: `Refused non-text content-type: ${ct}` }));
        return;
      }

      const raw = await upstream.text();
      const data = { url, contentType: ct, text: stripHtmlToText(raw) };
      cache.set(url, { data, expiresAt: Date.now() + TTL_MS });

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ...data, cached: false }));
    } catch (err) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String(err) }));
    }
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`TridentAI research proxy listening on http://127.0.0.1:${PORT}`);
});
