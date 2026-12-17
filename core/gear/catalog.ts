import rawCatalog from "./gearCatalog.json";
import { SignalBlockId } from "../schema";
import {
  BlockModelKey,
  GearCatalogEntry,
  GearCatalogFileSchema,
} from "./schema";

const parsedCatalog = GearCatalogFileSchema.parse(rawCatalog);

export const GEAR_CATALOG_META = parsedCatalog._meta;
export const GEAR_CATALOG_ENTRIES: GearCatalogEntry[] = parsedCatalog.entries;

const ENTRY_MAP = new Map<BlockModelKey, GearCatalogEntry>();
for (const entry of GEAR_CATALOG_ENTRIES) {
  ENTRY_MAP.set(`${entry.blockId}:${entry.modelId}`, entry);
}

export function getGearEntry(
  blockId: SignalBlockId,
  modelId: number
): GearCatalogEntry | undefined {
  return ENTRY_MAP.get(`${blockId}:${modelId}`);
}

export function getGearEntriesForBlock(blockId: SignalBlockId): GearCatalogEntry[] {
  return GEAR_CATALOG_ENTRIES.filter((e) => e.blockId === blockId);
}

/**
 * Resolve a search string (real name, brand, NUX name, genre, or alias) to matching
 * GearCatalogEntry items, ranked by exact alias/name match first.
 */
export function resolveGearSearch(
  query: string,
  blockId?: SignalBlockId
): GearCatalogEntry[] {
  const q = query.trim().toLowerCase();
  const pool = blockId ? getGearEntriesForBlock(blockId) : GEAR_CATALOG_ENTRIES;
  if (!q) return pool;

  const scored: Array<{ entry: GearCatalogEntry; score: number }> = [];
  for (const entry of pool) {
    let score = 0;
    const nuxL = entry.nuxName.toLowerCase();
    const realL = entry.realName.toLowerCase();
    const brandL = entry.brand.toLowerCase();
    const aliasesL = entry.aliases.map((a) => a.toLowerCase());

    if (nuxL === q || realL === q || aliasesL.includes(q)) score += 100;
    else if (realL.includes(q) || nuxL.includes(q)) score += 60;
    else if (aliasesL.some((a) => a.includes(q))) score += 50;
    else if (brandL.includes(q)) score += 40;
    else if (entry.genre.some((g) => g.toLowerCase().includes(q))) score += 20;

    if (score > 0) scored.push({ entry, score });
  }

  return scored
    .sort((a, b) => b.score - a.score || a.entry.modelId - b.entry.modelId)
    .map((s) => s.entry);
}

export interface GearCoverageReport {
  totalModels: number;
  confirmedCount: number;
  inferredCount: number;
  unverifiedCount: number;
  confirmedPct: number;
  inferredPct: number;
  unverifiedPct: number;
  approvedSkinsCount: number;
  approvedSkinsPct: number;
  ampSkinPct: number;
  driveSkinPct: number;
}

export function getGearCoverageReport(): GearCoverageReport {
  const total = GEAR_CATALOG_ENTRIES.length;
  const confirmed = GEAR_CATALOG_ENTRIES.filter((e) => e.basedOnConfidence === "CONFIRMED").length;
  const inferred = GEAR_CATALOG_ENTRIES.filter((e) => e.basedOnConfidence === "INFERRED").length;
  const unverified = GEAR_CATALOG_ENTRIES.filter((e) => e.basedOnConfidence === "UNVERIFIED").length;
  const approvedSkins = GEAR_CATALOG_ENTRIES.filter(
    (e) => e.skinBrief && e.skinBrief.status === "approved"
  ).length;

  const amps = GEAR_CATALOG_ENTRIES.filter((e) => e.blockId === "AMP");
  const ampSkins = amps.filter((e) => e.skinBrief && e.skinBrief.status === "approved").length;
  const drives = GEAR_CATALOG_ENTRIES.filter((e) => e.blockId === "BST");
  const driveSkins = drives.filter((e) => e.skinBrief && e.skinBrief.status === "approved").length;

  const pct = (n: number, d: number) => (d === 0 ? 0 : Math.round((n / d) * 100));

  return {
    totalModels: total,
    confirmedCount: confirmed,
    inferredCount: inferred,
    unverifiedCount: unverified,
    confirmedPct: pct(confirmed, total),
    inferredPct: pct(inferred, total),
    unverifiedPct: pct(unverified, total),
    approvedSkinsCount: approvedSkins,
    approvedSkinsPct: pct(approvedSkins, total),
    ampSkinPct: pct(ampSkins, amps.length),
    driveSkinPct: pct(driveSkins, drives.length),
  };
}
