export { ToneDatabase, sha256Hex } from "./tone-db";
export type {
  SeedProgress,
  ToneDbGearEntry,
  ToneDbArtistProfile,
  ToneDbSearchHit,
  ToneDbBandHit,
  ToneDbSongHit,
  DescriptorRuleRow,
  NamCatalogRow,
} from "./tone-db";
export { UserDatabase } from "./user-db";
export type { UserArtistOverride, PendingTopUp, SavedAiToneRecord } from "./user-db";
export {
  USER_DB_MIGRATIONS,
  migrateUp,
  migrateDown,
  getCurrentMigrationVersion,
} from "./migrations";
export type { Migration } from "./migrations";

import { ToneDatabase } from "./tone-db";
import type { SavedAiToneRecord } from "./user-db";

const USER_DB_STORAGE_KEY = "trident_tweaker.user_db.v1";

let activeToneDb: ToneDatabase | null = null;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function loadStoredUserDbBytes(): Uint8Array | undefined {
  if (typeof window === "undefined" || !window.localStorage) return undefined;
  try {
    const raw = window.localStorage.getItem(USER_DB_STORAGE_KEY);
    if (!raw) return undefined;
    return base64ToBytes(raw);
  } catch {
    return undefined;
  }
}

/**
 * Persists `user.db` bytes to browser localStorage (offline) and best-effort
 * mirrors them to the local proxy (`data/user.db` on disk) if running.
 */
export function persistActiveUserDb(proxyBaseUrl = "http://127.0.0.1:8787"): boolean {
  if (!activeToneDb?.isReady() || !activeToneDb.userDb) return false;
  try {
    const bytes = activeToneDb.userDb.exportBytes();
    const b64 = bytesToBase64(bytes);
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(USER_DB_STORAGE_KEY, b64);
    }
    if (typeof fetch === "function" && typeof window !== "undefined") {
      fetch(`${proxyBaseUrl.replace(/\/+$/, "")}/api/userdb`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sqliteBase64: b64 }),
      }).catch(() => {
        // Local proxy optional — localStorage already persisted offline
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Saves an AI prompt tone result into the local offline `user.db` and persists it.
 */
export function savePromptResultToOfflineDb(
  input: Omit<SavedAiToneRecord, "id" | "status" | "createdAt"> & {
    id?: string;
    status?: SavedAiToneRecord["status"];
  },
  proxyBaseUrl?: string
): SavedAiToneRecord | null {
  if (!activeToneDb?.isReady() || !activeToneDb.userDb) return null;
  const saved = activeToneDb.userDb.saveAiToneResult(input);
  persistActiveUserDb(proxyBaseUrl);
  return saved;
}

/**
 * Registers or retrieves the active app-wide ToneDatabase instance.
 * Used by Tone Tweaker CREATE_TONE and Artist Search to query local SQLite first.
 */
export function setActiveToneDatabase(db: ToneDatabase | null): void {
  activeToneDb = db;
}

export function getActiveToneDatabase(): ToneDatabase | null {
  return activeToneDb;
}

/**
 * Non-blocking browser helper to seed the local SQLite DB from `/tonedb-0.3.0.sqlite`,
 * restore any persisted `user.db` bytes, and register it as the active offline ToneDatabase.
 */
export async function bootstrapOfflineToneDb(
  seedUrl = "/tonedb-0.4.0.sqlite",
  manifestUrl = "/tonedb-0.4.0.manifest.json",
  onProgress?: (p: import("./tone-db").SeedProgress) => void
): Promise<ToneDatabase> {
  if (activeToneDb?.isReady()) return activeToneDb;

  let expectedSha256: string | undefined;
  try {
    const mRes = await fetch(manifestUrl);
    if (mRes.ok) {
      const m = (await mRes.json()) as { sha256?: string };
      expectedSha256 = m.sha256;
    }
  } catch {
    // Manifest optional if loading directly
  }

  const res = await fetch(seedUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch offline tone seed (${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const existingUserDbBytes = loadStoredUserDbBytes();
  const db = new ToneDatabase();
  await db.initFromSeed(bytes, { expectedSha256, existingUserDbBytes, onProgress });
  setActiveToneDatabase(db);
  return db;
}
