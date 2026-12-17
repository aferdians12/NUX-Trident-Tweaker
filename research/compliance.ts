/**
 * Compliance primitives for the /research pipeline:
 *  - robots.txt Disallow rule parser & checker
 *  - Per-host rate limiter
 *  - TTL response cache
 *  - Public text-only MIME guard (blocks audio/video/binary downloads)
 */

export class TtlCache<V> {
  private store = new Map<string, { value: V; expiresAt: number }>();

  constructor(private defaultTtlMs = 15 * 60 * 1000) {}

  get(key: string): V | undefined {
    const item = this.store.get(key);
    if (!item) return undefined;
    if (Date.now() > item.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return item.value;
  }

  set(key: string, value: V, ttlMs = this.defaultTtlMs): void {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  clear(): void {
    this.store.clear();
  }
}

export class HostRateLimiter {
  private lastRequestByHost = new Map<string, number>();

  constructor(private minIntervalMs = 1000) {}

  async waitForHost(url: string): Promise<void> {
    const host = new URL(url).host;
    const prev = this.lastRequestByHost.get(host) ?? 0;
    const wait = prev + this.minIntervalMs - Date.now();
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    this.lastRequestByHost.set(host, Date.now());
  }
}

/**
 * Checks whether a path is permitted by a robots.txt text body for User-agent: * (or TridentAI).
 */
export function isAllowedByRobotsTxt(robotsTxt: string, path: string): boolean {
  const lines = robotsTxt.split(/\r?\n/);
  let inApplicableBlock = false;
  const disallows: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const [keyRaw, ...rest] = line.split(":");
    const key = keyRaw.trim().toLowerCase();
    const val = rest.join(":").trim();

    if (key === "user-agent") {
      const ua = val.toLowerCase();
      inApplicableBlock = ua === "*" || ua.includes("tridentai");
    } else if (inApplicableBlock && key === "disallow" && val) {
      disallows.push(val);
    }
  }

  return !disallows.some((rule) => path.startsWith(rule));
}

const ALLOWED_TEXT_MIMES = [
  "text/html",
  "text/plain",
  "application/xhtml+xml",
  "application/json",
];

/**
 * Ensures we ONLY fetch public text documents — never copyrighted audio, video, or binary files.
 */
export function isAllowedPublicTextContentType(contentType: string | null | undefined): boolean {
  if (!contentType) return false;
  const base = contentType.split(";")[0].trim().toLowerCase();
  if (base.startsWith("audio/") || base.startsWith("video/")) return false;
  return ALLOWED_TEXT_MIMES.includes(base);
}
