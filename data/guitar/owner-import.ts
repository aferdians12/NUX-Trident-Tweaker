import type { Database } from "sql.js";
import ownerProfile from "../../data/seed/owner-guitars.profile.json";

export interface OwnerGuitarProfileEntry {
  id: string;
  name: string;
  guitar_model_id: string;
  variant_id: string | null;
  custom_config_json: string | null;
  pickups_stock: boolean;
  swapped_pickups_json: string | null;
  default_selector_position: string;
  tuning: string;
  string_gauge: string;
  is_default: boolean;
  active: boolean;
}

export interface OwnerImportResult {
  inserted: number;
  skippedExisting: number;
  totalProfileCount: number;
}

/**
 * One-time, user-confirmed "Import my guitars" action.
 * Writes owner guitars from /data/seed/owner-guitars.profile.json into user.db (`user_guitars`),
 * marking the first as default. Strictly idempotent (`INSERT OR IGNORE`): never overwrites
 * later edits the user makes in the app.
 */
export function importOwnerGuitarsToUserDb(
  db: Database,
  entries: OwnerGuitarProfileEntry[] = ownerProfile.ownerGuitars
): OwnerImportResult {
  let inserted = 0;
  let skippedExisting = 0;
  const now = new Date().toISOString();

  // Check if any default already exists so we don't clobber user's chosen default
  const existingDefaultRes = db.exec(`SELECT COUNT(*) AS c FROM user_guitars WHERE is_default = 1`);
  const hasExistingDefault = Number(existingDefaultRes[0]?.values?.[0]?.[0] ?? 0) > 0;

  for (const entry of entries) {
    const existsRes = db.exec(`SELECT 1 FROM user_guitars WHERE id = ? LIMIT 1`, [entry.id]);
    if (existsRes.length > 0 && existsRes[0].values.length > 0) {
      skippedExisting++;
      continue;
    }

    const isDefaultVal = !hasExistingDefault && entry.is_default ? 1 : 0;
    db.run(
      `INSERT OR IGNORE INTO user_guitars (
        id, name, guitar_model_id, variant_id, custom_config_json,
        pickups_stock, swapped_pickups_json, default_selector_position,
        tuning, string_gauge, is_default, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        entry.id,
        entry.name,
        entry.guitar_model_id,
        entry.variant_id,
        entry.custom_config_json,
        entry.pickups_stock ? 1 : 0,
        entry.swapped_pickups_json,
        entry.default_selector_position,
        entry.tuning,
        entry.string_gauge,
        isDefaultVal,
        entry.active ? 1 : 0,
        now,
      ]
    );
    inserted++;
  }

  return {
    inserted,
    skippedExisting,
    totalProfileCount: entries.length,
  };
}
