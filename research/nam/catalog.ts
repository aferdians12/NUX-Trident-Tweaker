import { z } from "zod";
import { wrapFetch } from "@matching/safe-fetch";
import { HostRateLimiter, TtlCache } from "../compliance";

export const NamLicenseStatusSchema = z.enum(["permissive", "restrictive", "missing"]);
export type NamLicenseStatus = z.infer<typeof NamLicenseStatusSchema>;

export const NamGearTypeSchema = z.enum([
  "full-rig",
  "amp",
  "pedal",
  "preamp",
  "unknown",
]);
export type NamGearType = z.infer<typeof NamGearTypeSchema>;

export const NamCatalogModelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  author: z.string().min(1),
  sourceProvider: z.enum(["manual-import", "tone3000-api", "tone3000-mock"]),
  sourceUrl: z.string().url().optional(),
  license: z.string(),
  licenseStatus: NamLicenseStatusSchema,
  licenseWarning: z.string().optional(),
  gearType: NamGearTypeSchema,
  ampName: z.string().optional(),
  cabName: z.string().optional(),
  genre: z.string().optional(),
  tags: z.array(z.string()),
  architecture: z.string(),
  modelSize: z.string().optional(),
  sampleRate: z.number().int().positive(),
  fileHash: z.string().min(1),
  /** Raw .nam JSON text is ONLY present for user-imported local files; never bundled for online entries. */
  localNamJson: z.string().optional(),
});

export type NamCatalogModel = z.infer<typeof NamCatalogModelSchema>;

export interface NamCatalogFilter {
  query?: string;
  gearType?: NamGearType | "all";
  genre?: string;
  tag?: string;
}

export interface NamCatalogProvider {
  readonly id: string;
  readonly displayName: string;
  readonly requiresNetwork: boolean;
  search(filter?: NamCatalogFilter): Promise<NamCatalogModel[]>;
}

/**
 * Classify a NAM model's license string into permissive, restrictive, or missing,
 * and generate an explicit user-facing warning when missing or restrictive.
 */
export function evaluateNamLicense(rawLicense?: string | null): {
  license: string;
  licenseStatus: NamLicenseStatus;
  licenseWarning?: string;
} {
  const trimmed = (rawLicense ?? "").trim();
  if (!trimmed || /^(unknown|unspecified|none|n\/a)$/i.test(trimmed)) {
    return {
      license: trimmed || "Missing / Unspecified",
      licenseStatus: "missing",
      licenseWarning:
        "No license specified by creator. Verify permission before commercial or public use.",
    };
  }

  // Restrictive licenses (Non-Commercial, No-Derivatives, Proprietary, All Rights Reserved)
  if (/(nc|nd|non-?commercial|no-?deriv|all rights reserved|proprietary|restricted)/i.test(trimmed)) {
    return {
      license: trimmed,
      licenseStatus: "restrictive",
      licenseWarning: `Restrictive license (${trimmed}). Respect creator terms; do not redistribute.`,
    };
  }

  // Known permissive licenses
  if (/(cc0|cc-by(?!-nc|-nd)|mit|apache|bsd|public domain|unlicense)/i.test(trimmed)) {
    return {
      license: trimmed,
      licenseStatus: "permissive",
    };
  }

  return {
    license: trimmed,
    licenseStatus: "restrictive",
    licenseWarning: `Custom/unrecognized license ("${trimmed}"). Review creator terms on the source page.`,
  };
}

/**
 * Always-available local provider for user-imported .nam files (zero network, no re-hosting).
 */
export class ManualNamImportProvider implements NamCatalogProvider {
  readonly id = "manual-import";
  readonly displayName = "Local Imported .nam Files";
  readonly requiresNetwork = false;
  private models: NamCatalogModel[] = [];

  addModel(model: NamCatalogModel): NamCatalogModel {
    const validated = NamCatalogModelSchema.parse(model);
    const idx = this.models.findIndex((m) => m.fileHash === validated.fileHash);
    if (idx >= 0) {
      this.models[idx] = validated;
    } else {
      this.models = [validated, ...this.models];
    }
    return validated;
  }

  removeModel(id: string): void {
    this.models = this.models.filter((m) => m.id !== id);
  }

  async search(filter?: NamCatalogFilter): Promise<NamCatalogModel[]> {
    return filterCatalogModels(this.models, filter);
  }
}

export function filterCatalogModels(
  models: NamCatalogModel[],
  filter?: NamCatalogFilter
): NamCatalogModel[] {
  const q = filter?.query?.trim().toLowerCase() ?? "";
  const genre = filter?.genre?.trim().toLowerCase() ?? "";
  const tag = filter?.tag?.trim().toLowerCase() ?? "";
  const gearType = filter?.gearType && filter.gearType !== "all" ? filter.gearType : null;

  return models.filter((m) => {
    if (gearType && m.gearType !== gearType) return false;
    if (genre && (m.genre ?? "").toLowerCase() !== genre) return false;
    if (tag && !m.tags.some((t) => t.toLowerCase() === tag)) return false;
    if (q) {
      const hay = `${m.name} ${m.author} ${m.ampName ?? ""} ${m.cabName ?? ""} ${m.genre ?? ""} ${m.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Metadata-only sample entries representing TONE3000 catalog schema for offline UI/test use.
 * Contains ZERO .nam weights or redistributed files.
 */
const MOCK_TONE3000_METADATA: NamCatalogModel[] = [
  {
    id: "t3k-jcm800-fullrig",
    name: "1983 Brit 800 2203 Full Rig (V30 4x12)",
    author: "StudioCapturesDemo",
    sourceProvider: "tone3000-mock",
    sourceUrl: "https://www.tone3000.com/tones/brit-800-demo",
    ...evaluateNamLicense("CC-BY-4.0"),
    gearType: "full-rig",
    ampName: "Marshall JCM800 2203",
    cabName: "Marshall 1960A 4x12 V30",
    genre: "Hard Rock",
    tags: ["marshall", "crunch", "80s", "full-rig"],
    architecture: "WaveNet",
    modelSize: "Standard",
    sampleRate: 48000,
    fileHash: "meta-only-t3k-jcm800",
  },
  {
    id: "t3k-twin-clean",
    name: "65 Blackface Twin Clean (2x12 Jensen)",
    author: "CleanToneLab",
    sourceProvider: "tone3000-mock",
    sourceUrl: "https://www.tone3000.com/tones/twin-clean-demo",
    ...evaluateNamLicense("CC0-1.0"),
    gearType: "full-rig",
    ampName: "Fender Twin Reverb",
    cabName: "2x12 Jensen C12N",
    genre: "Blues",
    tags: ["fender", "clean", "edge", "full-rig"],
    architecture: "WaveNet",
    modelSize: "Feather",
    sampleRate: 48000,
    fileHash: "meta-only-t3k-twin",
  },
  {
    id: "t3k-recto-nc",
    name: "Dual Rectifier Red Modern (Amp Only)",
    author: "HighGainVault",
    sourceProvider: "tone3000-mock",
    sourceUrl: "https://www.tone3000.com/tones/recto-modern-demo",
    ...evaluateNamLicense("CC-BY-NC-4.0"),
    gearType: "amp",
    ampName: "Mesa Dual Rectifier",
    genre: "Metal",
    tags: ["mesa", "high-gain", "metal", "amp-only"],
    architecture: "LSTM",
    modelSize: "Hidden-20",
    sampleRate: 48000,
    fileHash: "meta-only-t3k-recto",
  },
  {
    id: "t3k-ac30-unlicensed",
    name: "Top Boost AC30 Chime (No License Tag)",
    author: "VintageRoom",
    sourceProvider: "tone3000-mock",
    sourceUrl: "https://www.tone3000.com/tones/ac30-chime-demo",
    ...evaluateNamLicense(""),
    gearType: "full-rig",
    ampName: "Vox AC30 Top Boost",
    cabName: "2x12 Alnico Blue",
    genre: "Indie Rock",
    tags: ["vox", "chime", "brit", "full-rig"],
    architecture: "WaveNet",
    modelSize: "Nano",
    sampleRate: 48000,
    fileHash: "meta-only-t3k-ac30",
  },
];

export interface Tone3000ProviderOptions {
  /** Optional official API endpoint (via server-side proxy). Never scrapes HTML. */
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  minIntervalMs?: number;
  cacheTtlMs?: number;
}

/**
 * Official-API-only TONE3000 (formerly ToneHunt) catalog provider.
 * Strictly obeys TONE3000 ToS: NO HTML scraping, NO bulk downloads, preserves creator/license
 * metadata, rate-limits requests, and falls back to metadata-only mock entries offline.
 */
export class Tone3000CatalogProvider implements NamCatalogProvider {
  readonly id = "tone3000";
  readonly displayName = "TONE3000 Official Catalog";
  readonly requiresNetwork: boolean;
  private apiBaseUrl?: string;
  private fetchImpl?: typeof fetch;
  private rateLimiter: HostRateLimiter;
  private cache: TtlCache<NamCatalogModel[]>;

  constructor(options?: Tone3000ProviderOptions) {
    this.apiBaseUrl = options?.apiBaseUrl;
    this.fetchImpl = options?.fetchImpl;
    this.requiresNetwork = Boolean(options?.apiBaseUrl);
    this.rateLimiter = new HostRateLimiter(options?.minIntervalMs ?? 700);
    this.cache = new TtlCache<NamCatalogModel[]>(options?.cacheTtlMs ?? 60_000);
  }

  async search(filter?: NamCatalogFilter): Promise<NamCatalogModel[]> {
    // Offline / unconfigured mode: return metadata-only sample catalog (zero .nam files)
    if (!this.apiBaseUrl) {
      return filterCatalogModels(MOCK_TONE3000_METADATA, filter);
    }

    const cacheKey = JSON.stringify(filter ?? {});
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const fetcher = wrapFetch(this.fetchImpl);
    const url = new URL("/api/v1/tones", this.apiBaseUrl);
    if (filter?.query) url.searchParams.set("q", filter.query);
    if (filter?.gearType && filter.gearType !== "all") {
      url.searchParams.set("gear", filter.gearType);
    }

    await this.rateLimiter.waitForHost(url.toString());
    const res = await fetcher(url.toString(), {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      throw new Error(`TONE3000 API returned HTTP ${res.status}`);
    }

    const json = (await res.json()) as {
      tones?: Array<{
        id: string;
        title?: string;
        name?: string;
        author?: string;
        creator?: string;
        url?: string;
        license?: string;
        gearType?: string;
        amp?: string;
        cab?: string;
        genre?: string;
        tags?: string[];
        architecture?: string;
        modelSize?: string;
        sampleRate?: number;
      }>;
    };

    const mapped: NamCatalogModel[] = (json.tones ?? []).map((item) => {
      const lic = evaluateNamLicense(item.license);
      const gearRaw = (item.gearType ?? "full-rig").toLowerCase();
      const gearType: NamGearType =
        gearRaw === "amp" || gearRaw === "pedal" || gearRaw === "preamp" || gearRaw === "full-rig"
          ? gearRaw
          : "unknown";

      return NamCatalogModelSchema.parse({
        id: String(item.id),
        name: item.title || item.name || `TONE3000 #${item.id}`,
        author: item.author || item.creator || "Unknown Creator",
        sourceProvider: "tone3000-api",
        sourceUrl: item.url || `https://www.tone3000.com/tones/${item.id}`,
        ...lic,
        gearType,
        ampName: item.amp,
        cabName: item.cab,
        genre: item.genre,
        tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
        architecture: item.architecture || "WaveNet",
        modelSize: item.modelSize,
        sampleRate: item.sampleRate || 48000,
        fileHash: `t3k-api-${item.id}`,
      });
    });

    const filtered = filterCatalogModels(mapped, filter);
    this.cache.set(cacheKey, filtered);
    return filtered;
  }
}
