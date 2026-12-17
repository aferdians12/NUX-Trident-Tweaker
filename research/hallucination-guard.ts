import { CitedClaim, CitedClaimSchema, ExtractedRig, ExtractedRigSchema, SourceCitationSchema } from "./types";

export interface RawUntrustedExtraction {
  guitar?: unknown;
  pickups?: unknown;
  amps?: unknown[];
  cabs?: unknown[];
  pedals?: unknown[];
  settingsHints?: unknown[];
  genre?: unknown;
  era?: unknown;
  sources?: unknown[];
}

export interface GuardResult {
  rig: ExtractedRig;
  droppedUnsourcedClaims: number;
}

/**
 * Hallucination Guard:
 * 1. Validates all entries in `sources[]` as well-formed HTTP(S) URLs.
 * 2. Drops ANY claim in amps, cabs, pedals, or settingsHints that lacks a valid
 *    `sourceUrl` OR cites a URL not present in the verified `sources[]` list.
 * 3. Validates the final structure strictly with `ExtractedRigSchema` (Zod).
 */
export function enforceSourceCitations(raw: RawUntrustedExtraction): GuardResult {
  const validSources = (Array.isArray(raw.sources) ? raw.sources : [])
    .map((s) => SourceCitationSchema.safeParse(s))
    .filter((r) => r.success && /^https?:\/\//i.test(r.data.url))
    .map((r) => (r as { success: true; data: (typeof ExtractedRigSchema)["_output"]["sources"][number] }).data);

  const allowedUrls = new Set(validSources.map((s) => s.url));
  let dropped = 0;

  const filterClaims = (items: unknown): CitedClaim[] => {
    if (!Array.isArray(items)) return [];
    const kept: CitedClaim[] = [];
    for (const item of items) {
      const parsed = CitedClaimSchema.safeParse(item);
      if (!parsed.success || !allowedUrls.has(parsed.data.sourceUrl)) {
        dropped++;
        continue;
      }
      kept.push(parsed.data);
    }
    return kept;
  };

  const rig = ExtractedRigSchema.parse({
    guitar: typeof raw.guitar === "string" && raw.guitar.trim() ? raw.guitar.trim() : "Unknown",
    pickups: typeof raw.pickups === "string" && raw.pickups.trim() ? raw.pickups.trim() : "Unknown",
    amps: filterClaims(raw.amps),
    cabs: filterClaims(raw.cabs),
    pedals: filterClaims(raw.pedals),
    settingsHints: filterClaims(raw.settingsHints),
    genre: typeof raw.genre === "string" && raw.genre.trim() ? raw.genre.trim() : "Rock",
    era: typeof raw.era === "string" && raw.era.trim() ? raw.era.trim() : "Modern",
    sources: validSources,
  });

  return { rig, droppedUnsourcedClaims: dropped };
}
