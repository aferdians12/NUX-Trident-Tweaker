import { z } from "zod";
import {
  evaluateNamLicense,
  NamCatalogModel,
  NamCatalogModelSchema,
  NamGearType,
} from "@research/nam/catalog";

export const NamArchitectureSchema = z.enum(["WaveNet", "LSTM", "Linear", "ConvNet"]);
export type NamArchitecture = z.infer<typeof NamArchitectureSchema>;

export const NamMetadataSchema = z
  .object({
    name: z.string().optional(),
    modeled_by: z.string().optional(),
    author: z.string().optional(),
    license: z.string().optional(),
    gear_make: z.string().optional(),
    gear_model: z.string().optional(),
    gear_type: z.string().optional(),
    tone_type: z.string().optional(),
    cab: z.string().optional(),
    genre: z.string().optional(),
    tags: z.array(z.string()).optional(),
    loudness: z.number().finite().optional(),
    gain: z.number().finite().optional(),
    input_level_dbu: z.number().finite().optional(),
    output_level_dbu: z.number().finite().optional(),
  })
  .passthrough();

export const NamFileSchema = z.object({
  version: z.string().min(1),
  architecture: NamArchitectureSchema,
  config: z.record(z.unknown()),
  weights: z.array(z.number().finite()).min(1, "NAM file must contain finite weight values"),
  sample_rate: z.number().positive().optional(),
  metadata: NamMetadataSchema.optional(),
});

export type ParsedNamFile = z.infer<typeof NamFileSchema>;

export interface ParsedNamHeader {
  version: string;
  architecture: NamArchitecture;
  modelSizeLabel: string;
  sampleRate: number;
  weightCount: number;
  loudnessDb: number | null;
  gearType: NamGearType;
  metadata: {
    name?: string;
    author?: string;
    license?: string;
    ampName?: string;
    cabName?: string;
    genre?: string;
    tags: string[];
  };
  fileHash: string;
  raw: ParsedNamFile;
}

/**
 * Deterministic 64-bit FNV-1a hex hash (runs synchronously in browser & Node).
 */
export function computeDeterministicHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

/**
 * Deterministic hash of a Float32Array audio buffer (quantized to 1e-5 for cross-engine stability).
 */
export function computeAudioBufferHash(samples: Float32Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < samples.length; i++) {
    const q = Math.round(samples[i] * 100000);
    h1 ^= q & 0xff;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (q >>> 8) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}

function inferModelSizeLabel(arch: NamArchitecture, config: Record<string, unknown>, weightCount: number): string {
  if (arch === "LSTM") {
    const hs = typeof config.hidden_size === "number" ? config.hidden_size : 16;
    const layers = typeof config.num_layers === "number" ? config.num_layers : 1;
    return `Hidden-${hs} (${layers}L)`;
  }
  if (arch === "WaveNet") {
    if (weightCount > 25000) return "Standard";
    if (weightCount > 8000) return "Lite";
    if (weightCount > 2000) return "Feather";
    return "Nano";
  }
  return `${weightCount} params`;
}

function inferGearType(rawGear?: string, cabName?: string): NamGearType {
  const g = (rawGear ?? "").toLowerCase();
  if (g.includes("full") || g.includes("rig") || cabName) return "full-rig";
  if (g.includes("pedal") || g.includes("drive") || g.includes("boost")) return "pedal";
  if (g.includes("preamp")) return "preamp";
  if (g.includes("amp") || g.includes("head")) return "amp";
  // NAM captures without explicit amp-only tag are most commonly full amp+cab rigs
  return "full-rig";
}

/**
 * Strictly parse and validate a .nam JSON file. Throws descriptive errors on corrupt JSON,
 * unsupported architecture, or non-finite/missing weights.
 */
export function parseNamFile(jsonText: string, fileName?: string): ParsedNamHeader {
  let rawObj: unknown;
  try {
    rawObj = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(
      `Corrupt .nam file${fileName ? ` (${fileName})` : ""}: invalid JSON (${
        err instanceof Error ? err.message : String(err)
      })`
    );
  }

  const parsed = NamFileSchema.safeParse(rawObj);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new Error(
      `Invalid .nam schema${fileName ? ` (${fileName})` : ""}: ${firstIssue.path.join(".")} — ${firstIssue.message}`
    );
  }

  const data = parsed.data;
  const meta = data.metadata ?? {};
  const sampleRate = Math.round(data.sample_rate ?? 48000);
  const ampName = [meta.gear_make, meta.gear_model].filter(Boolean).join(" ").trim() || undefined;
  const cabName = meta.cab?.trim() || undefined;
  const gearType = inferGearType(meta.gear_type, cabName);

  const fallbackName = fileName ? fileName.replace(/\.nam$/i, "") : `${data.architecture} Capture`;

  return {
    version: data.version,
    architecture: data.architecture,
    modelSizeLabel: inferModelSizeLabel(data.architecture, data.config, data.weights.length),
    sampleRate,
    weightCount: data.weights.length,
    loudnessDb: typeof meta.loudness === "number" ? meta.loudness : null,
    gearType,
    metadata: {
      name: meta.name?.trim() || fallbackName,
      author: meta.modeled_by?.trim() || meta.author?.trim() || "Local User Import",
      license: meta.license?.trim(),
      ampName,
      cabName,
      genre: meta.genre?.trim() || meta.tone_type?.trim(),
      tags: Array.isArray(meta.tags) ? meta.tags.map((t) => t.trim()).filter(Boolean) : [],
    },
    fileHash: computeDeterministicHash(jsonText),
    raw: data,
  };
}

/**
 * Convert a parsed local .nam file into a NamCatalogModel entry with license evaluation.
 */
export function namHeaderToCatalogModel(
  header: ParsedNamHeader,
  rawJsonText: string
): NamCatalogModel {
  const lic = evaluateNamLicense(header.metadata.license);
  return NamCatalogModelSchema.parse({
    id: `local-${header.fileHash}`,
    name: header.metadata.name || "Imported NAM Model",
    author: header.metadata.author || "Local User Import",
    sourceProvider: "manual-import",
    ...lic,
    gearType: header.gearType,
    ampName: header.metadata.ampName,
    cabName: header.metadata.cabName,
    genre: header.metadata.genre,
    tags: header.metadata.tags.length > 0 ? header.metadata.tags : [header.architecture.toLowerCase()],
    architecture: header.architecture,
    modelSize: header.modelSizeLabel,
    sampleRate: header.sampleRate,
    fileHash: header.fileHash,
    localNamJson: rawJsonText,
  });
}
