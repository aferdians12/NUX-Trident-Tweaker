import { HostRateLimiter, TtlCache } from "./compliance";
import { enforceSourceCitations } from "./hallucination-guard";
import {
  FetchedPage,
  MockPageFetcher,
  MockSearchProvider,
  PageFetcher,
  RigExtractor,
  RuleBasedRigExtractor,
  SearchProvider,
} from "./providers";
import { ResearchPipelineResult, ResearchQuery, ResearchQuerySchema } from "./types";

export interface ResearchPipelineOptions {
  searchProvider?: SearchProvider;
  pageFetcher?: PageFetcher;
  extractor?: RigExtractor;
  cache?: TtlCache<FetchedPage | null>;
  rateLimiter?: HostRateLimiter;
}

const sharedCache = new TtlCache<FetchedPage | null>(15 * 60 * 1000);
const sharedLimiter = new HostRateLimiter(250);

/**
 * End-to-end Artist / Band / Guitarist tone research pipeline:
 *   validate query -> search -> rate-limited & cached public-text fetch ->
 *   LLM/rule extraction -> hallucination guard (drop unsourced claims) -> Zod validate.
 */
export async function runArtistResearch(
  rawQuery: ResearchQuery,
  options: ResearchPipelineOptions = {}
): Promise<ResearchPipelineResult> {
  const t0 = performance.now();
  const query = ResearchQuerySchema.parse(rawQuery);

  const searchProvider = options.searchProvider ?? new MockSearchProvider();
  const pageFetcher = options.pageFetcher ?? new MockPageFetcher();
  const extractor = options.extractor ?? new RuleBasedRigExtractor();
  const cache = options.cache ?? sharedCache;
  const rateLimiter = options.rateLimiter ?? sharedLimiter;

  const hits = await searchProvider.search(query);
  const pages: FetchedPage[] = [];

  for (const hit of hits) {
    let page = cache.get(hit.url);
    if (page === undefined) {
      await rateLimiter.waitForHost(hit.url);
      page = await pageFetcher.fetchPublicText(hit);
      cache.set(hit.url, page);
    }
    if (page) pages.push(page);
  }

  if (pages.length === 0) {
    throw new Error(`No public text pages could be fetched for "${query.artist}".`);
  }

  const rawExtraction = await extractor.extract(query, pages);
  const { rig, droppedUnsourcedClaims } = enforceSourceCitations(rawExtraction);

  const warnings: string[] = [];
  if (searchProvider.mode === "mock-offline") {
    warnings.push(
      "Offline Mock Search active — using curated rig-rundown fixtures. Configure the server-side proxy (server/research-proxy.mjs) for live web search & LLM extraction."
    );
  }
  if (rig.sources.length < 2) {
    warnings.push(`Only ${rig.sources.length} cited source available; verify gear notes manually.`);
  }
  if (droppedUnsourcedClaims > 0) {
    warnings.push(
      `Hallucination guard rejected ${droppedUnsourcedClaims} unsourced claim(s) that lacked a valid source URL.`
    );
  }

  return {
    query,
    rig,
    droppedUnsourcedClaims,
    providerMode: searchProvider.mode,
    warnings,
    elapsedMs: Math.round(performance.now() - t0),
  };
}
