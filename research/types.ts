import { z } from "zod";

export const ResearchQuerySchema = z.object({
  artist: z.string().min(1, "Artist, band, or guitarist name is required").max(80),
  song: z.string().max(80).optional(),
  album: z.string().max(80).optional(),
  era: z.string().max(40).optional(),
  guitarType: z.string().max(60).optional(),
});
export type ResearchQuery = z.infer<typeof ResearchQuerySchema>;

export const SourceCitationSchema = z.object({
  title: z.string().min(1),
  url: z.string().url(),
  publisher: z.string().optional(),
  snippet: z.string().optional(),
});
export type SourceCitation = z.infer<typeof SourceCitationSchema>;

export const CitedClaimSchema = z.object({
  name: z.string().min(1),
  role: z.string().optional(),
  notes: z.string().optional(),
  sourceUrl: z.string().url("Every gear claim must cite a valid source URL"),
});
export type CitedClaim = z.infer<typeof CitedClaimSchema>;

export const ExtractedRigSchema = z.object({
  guitar: z.string().default("Unknown"),
  pickups: z.string().default("Unknown"),
  amps: z.array(CitedClaimSchema),
  cabs: z.array(CitedClaimSchema),
  pedals: z.array(CitedClaimSchema),
  settingsHints: z.array(CitedClaimSchema),
  genre: z.string().min(1),
  era: z.string().min(1),
  sources: z.array(SourceCitationSchema).min(1, "At least one cited source is required"),
});
export type ExtractedRig = z.infer<typeof ExtractedRigSchema>;

export interface ResearchPipelineResult {
  query: ResearchQuery;
  rig: ExtractedRig;
  droppedUnsourcedClaims: number;
  providerMode: "mock-offline" | "live-proxy";
  warnings: string[];
  elapsedMs: number;
}
