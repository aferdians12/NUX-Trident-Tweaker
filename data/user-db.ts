import type { Database, SqlJsStatic } from "sql.js";
import { migrateUp, migrateDown, getCurrentMigrationVersion } from "./migrations";

export interface UserArtistOverride {
  artistId: string;
  canonicalName: string;
  guitar: string;
  pickups: string;
  amps: string[];
  cabs: string[];
  pedals: string[];
  settingsHints?: Record<string, unknown>;
  updatedAt: string;
}

export interface PendingTopUp {
  id: string;
  artistName: string;
  payload: Record<string, unknown>;
  status: "pending_review" | "approved" | "rejected";
  createdAt: string;
}

export interface SavedAiToneRecord {
  id: string;
  prompt: string;
  title: string;
  intent: string;
  provider: string;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  summary: string;
  presetSnapshot: Record<string, unknown>;
  toolCalls: Array<Record<string, unknown>>;
  status: "pending_review" | "approved" | "rejected";
  createdAt: string;
}

/**
 * Separate User Database (`user.db`).
 * Survives seed updates and rollbacks; merge rule: user rows always win over seed rows.
 */
export class UserDatabase {
  private db: Database;

  constructor(SQL: SqlJsStatic, existingBytes?: Uint8Array) {
    this.db = existingBytes ? new SQL.Database(existingBytes) : new SQL.Database();
    migrateUp(this.db);
  }

  getSchemaVersion(): number {
    return getCurrentMigrationVersion(this.db);
  }

  migrateTo(version: number): number {
    const current = this.getSchemaVersion();
    if (version > current) return migrateUp(this.db, undefined, version);
    if (version < current) return migrateDown(this.db, undefined, version);
    return current;
  }

  upsertOverride(override: Omit<UserArtistOverride, "updatedAt">): void {
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO user_artist_overrides
        (artist_id, canonical_name, guitar, pickups, amps_json, cabs_json, pedals_json, settings_hints_json, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(artist_id) DO UPDATE SET
        canonical_name = excluded.canonical_name,
        guitar = excluded.guitar,
        pickups = excluded.pickups,
        amps_json = excluded.amps_json,
        cabs_json = excluded.cabs_json,
        pedals_json = excluded.pedals_json,
        settings_hints_json = excluded.settings_hints_json,
        updated_at = excluded.updated_at`,
      [
        override.artistId,
        override.canonicalName,
        override.guitar,
        override.pickups,
        JSON.stringify(override.amps),
        JSON.stringify(override.cabs),
        JSON.stringify(override.pedals),
        override.settingsHints ? JSON.stringify(override.settingsHints) : null,
        now,
      ]
    );
  }

  getOverride(artistId: string): UserArtistOverride | null {
    const stmt = this.db.prepare(`SELECT * FROM user_artist_overrides WHERE artist_id = ?`);
    stmt.bind([artistId]);
    if (!stmt.step()) {
      stmt.free();
      return null;
    }
    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();
    return {
      artistId: String(row.artist_id),
      canonicalName: String(row.canonical_name),
      guitar: String(row.guitar ?? ""),
      pickups: String(row.pickups ?? ""),
      amps: JSON.parse(String(row.amps_json ?? "[]")),
      cabs: JSON.parse(String(row.cabs_json ?? "[]")),
      pedals: JSON.parse(String(row.pedals_json ?? "[]")),
      settingsHints: row.settings_hints_json
        ? JSON.parse(String(row.settings_hints_json))
        : undefined,
      updatedAt: String(row.updated_at),
    };
  }

  setFavorite(artistId: string, favorite: boolean): void {
    if (favorite) {
      this.db.run(
        `INSERT OR IGNORE INTO user_favorites (artist_id, created_at) VALUES (?, ?)`,
        [artistId, new Date().toISOString()]
      );
    } else {
      this.db.run(`DELETE FROM user_favorites WHERE artist_id = ?`, [artistId]);
    }
  }

  listFavorites(): string[] {
    const res = this.db.exec(`SELECT artist_id FROM user_favorites ORDER BY created_at DESC`);
    if (res.length === 0) return [];
    return res[0].values.map((r) => String(r[0]));
  }

  setNote(artistId: string, note: string, tags: string[] = []): void {
    this.db.run(
      `INSERT INTO user_notes (artist_id, note, tags_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(artist_id) DO UPDATE SET
        note = excluded.note,
        tags_json = excluded.tags_json,
        updated_at = excluded.updated_at`,
      [artistId, note, JSON.stringify(tags), new Date().toISOString()]
    );
  }

  getNote(artistId: string): { note: string; tags: string[] } | null {
    const stmt = this.db.prepare(`SELECT note, tags_json FROM user_notes WHERE artist_id = ?`);
    stmt.bind([artistId]);
    if (!stmt.step()) {
      stmt.free();
      return null;
    }
    const row = stmt.getAsObject() as Record<string, unknown>;
    stmt.free();
    return {
      note: String(row.note ?? ""),
      tags: JSON.parse(String(row.tags_json ?? "[]")),
    };
  }

  /**
   * Stores an online research top-up as `pending_review`. Never auto-trusted.
   */
  addPendingTopUp(id: string, artistName: string, payload: Record<string, unknown>): PendingTopUp {
    const createdAt = new Date().toISOString();
    this.db.run(
      `INSERT OR REPLACE INTO user_pending_topups (id, artist_name, payload_json, status, created_at)
       VALUES (?, ?, ?, 'pending_review', ?)`,
      [id, artistName, JSON.stringify(payload), createdAt]
    );
    return { id, artistName, payload, status: "pending_review", createdAt };
  }

  listPendingTopUps(): PendingTopUp[] {
    const res = this.db.exec(
      `SELECT id, artist_name, payload_json, status, created_at FROM user_pending_topups ORDER BY created_at DESC`
    );
    if (res.length === 0) return [];
    return res[0].values.map((r) => ({
      id: String(r[0]),
      artistName: String(r[1]),
      payload: JSON.parse(String(r[2])),
      status: String(r[3]) as PendingTopUp["status"],
      createdAt: String(r[4]),
    }));
  }

  /**
   * Saves an AI-generated tone result into `user.db` (`user_ai_tones`) so it is
   * preserved across seed updates and recallable offline without network access.
   */
  saveAiToneResult(
    input: Omit<SavedAiToneRecord, "id" | "status" | "createdAt"> & {
      id?: string;
      status?: SavedAiToneRecord["status"];
    }
  ): SavedAiToneRecord {
    const normalizedKey = input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const id = input.id ?? `ai-tone-${normalizedKey || Date.now().toString(36)}`;
    const status: SavedAiToneRecord["status"] = input.status ?? "pending_review";
    const createdAt = new Date().toISOString();

    this.db.run(
      `INSERT OR REPLACE INTO user_ai_tones
        (id, prompt, title, intent, provider, confidence, summary, preset_snapshot_json, tool_calls_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.prompt,
        input.title,
        input.intent,
        input.provider,
        input.confidence,
        input.summary,
        JSON.stringify(input.presetSnapshot),
        JSON.stringify(input.toolCalls),
        status,
        createdAt,
      ]
    );

    return {
      id,
      prompt: input.prompt,
      title: input.title,
      intent: input.intent,
      provider: input.provider,
      confidence: input.confidence,
      summary: input.summary,
      presetSnapshot: input.presetSnapshot,
      toolCalls: input.toolCalls,
      status,
      createdAt,
    };
  }

  listAiToneResults(): SavedAiToneRecord[] {
    const res = this.db.exec(
      `SELECT id, prompt, title, intent, provider, confidence, summary, preset_snapshot_json, tool_calls_json, status, created_at
       FROM user_ai_tones
       WHERE status != 'rejected'
       ORDER BY created_at DESC`
    );
    if (res.length === 0) return [];
    return res[0].values.map((r) => ({
      id: String(r[0]),
      prompt: String(r[1]),
      title: String(r[2]),
      intent: String(r[3]),
      provider: String(r[4]),
      confidence: String(r[5]) as SavedAiToneRecord["confidence"],
      summary: String(r[6]),
      presetSnapshot: JSON.parse(String(r[7] ?? "{}")),
      toolCalls: JSON.parse(String(r[8] ?? "[]")),
      status: String(r[9]) as SavedAiToneRecord["status"],
      createdAt: String(r[10]),
    }));
  }

  searchAiToneResults(query: string, topK = 3): Array<{ record: SavedAiToneRecord; score: number }> {
    const qLower = query.toLowerCase().trim();
    const qTokens = qLower
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    if (qTokens.length === 0) return [];

    const all = this.listAiToneResults();
    const hits: Array<{ record: SavedAiToneRecord; score: number }> = [];
    for (const rec of all) {
      const hay = `${rec.title} ${rec.prompt} ${rec.summary}`.toLowerCase();
      let score = 0;
      if (rec.title.toLowerCase().length >= 3 && qLower.includes(rec.title.toLowerCase())) {
        score += 110;
      }
      if (rec.prompt.toLowerCase() === qLower) {
        score += 130;
      }
      let matched = 0;
      for (const qt of qTokens) {
        if (hay.includes(qt)) {
          matched++;
          score += 25;
        }
      }
      if (score >= 45 && matched >= Math.min(2, qTokens.length)) {
        hits.push({ record: rec, score });
      }
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  exportBytes(): Uint8Array {
    return this.db.export();
  }

  close(): void {
    this.db.close();
  }
}
