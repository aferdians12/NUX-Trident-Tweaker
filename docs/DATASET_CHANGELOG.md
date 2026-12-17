# Dataset Changelog

All releases of the TRIDENT TWEAKER Offline Tone Database (`tonedb-<version>.sqlite`).

## v0.4.0 — Collections, Guitarists, Songs & Phonetic/FTS5 Release

- **Seed file**: `dist/tonedb-0.4.0.sqlite` (`3,260,416` bytes, SHA-256 `f0dce20d569a1c02...`)
- **Schema version**: `4` (Phase 1 `SEED_SCHEMA_MIGRATION_004` + FTS5 `search_index` prefix + `search_index_trigram`)
- **Counts**:
  - `collections`: **4** (`top-rock`, `top-metal`, `top-grunge`, `top-early-2000s-rock`)
  - `bands`: **127** | `guitarists`: **71** | `artists`: **193** | `songs`: **811**
  - `gearLinks` (`artist_gear`): **989** (`CONFIRMED`: **95 / 9.6%**, `INFERRED`: **894 / 90.4%**, `UNVERIFIED`: **0 / 0%**)
  - Aliases by type: `band_seed`: **81**, `band_auto`: **359**, `guitarist_auto`: **145**, `song_auto`: **4,187** (+ `35` curated song aliases), all with Double Metaphone `phonetic_key`
  - `unknown-gear.csv`: **0** unknown gear rows (`data/seed/review/unknown-gear.csv`)
  - `unmappedGear`: **11** (guitars/pickups in `gear_items`, which do not map to amp/cab/pedal `modelId`s; `0` unmapped amps/cabs/pedals)
- **Quality Gates (`npm run db:check`)**:
  - Foreign key orphans: `0` | Unsourced rows: `0` | Duplicate entities: `0` | Bad snippets: `0`
  - Golden Set: core `20/20 (100%)`, tricky queries `10/10 (100%)`

## v0.3.0 — Artists, Bands & Songs Release (150 Artists, 50 Bands, 65 Songs)

- **Seed file**: `dist/tonedb-0.3.0.sqlite` (585,728 bytes)
- **Schema version**: `2` (added `bands`, `band_aliases`, `songs`, `song_aliases`, `songs_fts`)
- **Counts**:
  - `artists`: 150 (international + 10 iconic Indonesian guitarists) | `artist_aliases`: 271
  - `bands`: 50 (including Dewa 19, Sheila on 7, Gigi, Padi, Slank, God Bless, Metallica, Linkin Park, Alter Bridge, Pink Floyd, Guns N' Roses, Nirvana, etc.)
  - `songs`: 65 (with album, release year, tuning, tone character, and aliases — e.g. *Master of Puppets*, *Sweet Child o' Mine*, *Metalingus*, *Blackbird*, *Separuh Nafas*, *Kangen*, *Dan*, *Playing God*)
  - `artist_gear`: 606 (`CONFIRMED`: 58, `INFERRED`: 548; 100% sourced)
  - `sources`: 732 (internal-only, all `evidence_snippet <= 20` words)
  - `review_status`: 77 pending items (`tools/databuilder/review/review_queue.csv`)
- **Quality Gates (`npm run db:check`)**:
  - Foreign key orphans: `0` | Unsourced rows: `0` | Duplicate entities: `0` | Bad snippets: `0`
  - Golden Set: core `20/20 (100%)`, tricky queries `10/10 (100%)`

## v0.2.0 — 100-Artist Scale-Up Release

- **Seed file**: `dist/tonedb-0.2.0.sqlite` (385,024 bytes)
- **Schema version**: `1`
- **Counts**:
  - `artists`: 100 (across Rock, Metal, Blues, Jazz, Funk, Indie, Grunge, Punk, Country, Prog, Modern Virtuoso)
  - `artist_aliases`: 186 (including common misspellings & band references)
  - `gear_items`: 41 | `gear_map`: 30 | `descriptor_rules`: 13 | `nam_catalog`: 3 (metadata-only)
  - `artist_gear`: 489 (`CONFIRMED`: 58, `INFERRED`: 431; 100% sourced)
  - `tone_notes`: 8 | `sources`: 500 (internal-only, all `evidence_snippet <= 20` words)
  - `review_status`: 40 pending items (`tools/databuilder/review/review_queue.csv`)
- **Quality Gates (`npm run db:check`)**:
  - Foreign key orphans: `0` | Unsourced rows: `0` | Duplicate entities: `0`
  - Coverage (100 artists): amps `63%`, guitars `85%`, pedals `50%`
  - Golden Set: core `20/20 (100%)`, tricky queries `10/10 (100%)`
- **Dictionary Refinements**: tightened `Fender Deluxe Reverb`, `Marshall JTM45 / Bluesbreaker`, and expanded `Ibanez JEM / JS / RG` aliases.

## v0.1.0 — Pilot Release (20 Artists)

- **Seed file**: `dist/tonedb-0.1.0.sqlite` (217,088 bytes)
- **Schema version**: `1`
- **Counts**:
  - `artists`: 20 (deduplicated by Wikidata QID & MusicBrainz MBID)
  - `artist_aliases`: 46 (including common misspellings & band references)
  - `gear_items`: 41 (guitars, amps, cabs, pedals with release years)
  - `artist_gear`: 184 (`CONFIRMED`: 60, `INFERRED`: 124; 100% sourced)
  - `tone_notes`: 8 (structured settings hints, 100% sourced)
  - `gear_map`: 30 (mapped to NUX Trident blocks & model IDs)
  - `descriptor_rules`: 13 (English + Indonesian tone descriptors)
  - `nam_catalog`: 3 (metadata-only pointers; zero `.nam` files bundled)
  - `sources`: 195 (internal-only audit table, all `evidence_snippet <= 20` words)
  - `review_status`: 1 pending item (`tools/databuilder/review/review_queue.csv`)
- **Quality Gates (`npm run db:check`)**:
  - Foreign key orphans: `0`
  - Unsourced rows: `0`
  - Duplicate canonical entities: `0`
  - Golden Set core key-gear recall: `20/20 (100%)`
  - Golden Set tricky queries (typos, Indonesian, unknown): `10/10 (100%)`
- **Attribution & Licenses**:
  - Wikidata (CC0 1.0), MusicBrainz Core (CC0 1.0), English Wikipedia (CC BY-SA 4.0), TONE3000 Public Index (per-model CC metadata).
