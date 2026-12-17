# Offline Tone Database — Data Sources, Licenses & Compliance Policy

> **Rule**: Every fact row in `tonedb-<version>.sqlite` must reference at least one source record (`URL + fetch date + <20-word evidence snippet + extraction method`). Copied article text, lyrics, images, audio, and `.nam` files are **never** stored or redistributed.

| Source | Official API / Dump | License | `robots.txt` / ToS Findings | Decision | Allowed Use in Data Builder |
|---|---|---|---|---|---|
| **Wikidata** (`wikidata.org`) | Official SPARQL Query Service & Wikibase REST API | **CC0** (structured data) | Wikimedia Robot Policy & Terms of Use; requires descriptive `User-Agent` with contact info; polite throttling. | **ALLOW (Primary Seed)** | Seed entity list (guitarists/bands), QIDs, canonical names, aliases, active years, genres, linked instruments. |
| **MusicBrainz Core** (`musicbrainz.org`) | Official REST API v2 (`/ws/2/`) & Core Dumps | **CC0** (core entity tables; note: annotations/tags are CC BY-NC-SA) | Strict rate limit `<= 1 req/sec` per IP/User-Agent (`503` if exceeded); descriptive `User-Agent` required. | **ALLOW (Core Only)** | MBID resolution, alias deduplication, band membership & active years. **Exclude** CC BY-NC-SA annotations/tags. |
| **Wikipedia** (`en.wikipedia.org`) | Official MediaWiki Action & Wikimedia REST API | **CC BY-SA 4.0** | Wikimedia Terms of Use; requires descriptive `User-Agent`; polite throttling & local caching. | **ALLOW (Facts + Attribution)** | Extract factual gear/era mentions (`<20`-word evidence snippet only, never copied prose). Retain attribution in `manifest.json`. |
| **Manufacturer Manuals / Public Specs** (NUX, Fender, Marshall, Mesa, Boss, Ibanez, etc.) | Public PDF/HTML product pages | Proprietary prose; **facts/specs non-copyrightable** | Honor `robots.txt`; rate-limit `1 req / 2s`; cache locally in `/tools/databuilder/cache` (never shipped). | **ALLOW (Facts Only)** | Populate Gear Dictionary (brand, model, type, release year) for sanity validation. |
| **TONE3000** (formerly ToneHunt, `tone3000.com`) | Official REST Developer API | Platform ToS + per-model creator license | ToS **explicitly prohibits scraping, bulk downloading, and mirroring**. | **API ONLY (No Scraping)** | Metadata-only NAM catalog entries via authenticated official API; never bundle or mirror `.nam` files. |
| **Equipboard / Premier Guitar / Guitar World** | No open public bulk API | Proprietary / publisher ToS | Publisher ToS generally restrict automated bulk scraping/harvesting. | **SKIP AUTOMATED BULK SCRAPING** | Do not bulk-scrape. Only process user-supplied or explicitly permitted public URLs with `robots.txt` check (`1 req / 2s`), extracting strictly structured facts + `<20`-word snippet. |

## Caching & Privacy Guarantees
- Raw fetched responses live strictly in `/tools/databuilder/cache/` (git-ignored, never bundled in TridentAI or `tonedb-*.sqlite`).
- Internal `sources` table is shipped inside `tonedb-*.sqlite` for auditability and quality gates, but **never rendered in the TridentAI UI**.
