# NAM Catalog Sources, Terms of Service & Licensing Policy

This document records the compliance review for every Neural Amp Modeler (`.nam`) source supported or evaluated by **TridentAI**.

## Core Principles
1. **No bundled `.nam` files**: TridentAI never bundles, mirrors, re-hosts, or uploads third-party `.nam` capture files.
2. **User-initiated local storage only**: Models imported or downloaded by the user stay strictly local on the user's machine.
3. **License visibility & flagging**: Every model displays its license in the UI. Models with missing, unknown, or restrictive licenses (`CC-BY-NC`, `CC-BY-ND`, `All Rights Reserved`, etc.) are explicitly flagged with a warning badge.
4. **NAM is the audio target only**: TridentAI renders `.nam` models offline to reference audio and approximates that tone using the NUX Trident's own blocks/parameters; it never converts or exports NAM neural weights into proprietary formats.

---

## Evaluated Online Sources

### 1. ToneHunt / TONE3000 (`https://www.tone3000.com`)
- **Status**: ToneHunt officially merged and rebranded into **TONE3000**.
- **API availability**: TONE3000 offers an official REST Developer API for authenticated third-party integrations (default rate limit ~100 req/min).
- **Terms of Service & `robots.txt` findings**:
  - TONE3000 Terms of Service **explicitly prohibit web scraping, bulk downloading, mirroring, or long-term catalog caching**.
  - Models must only be downloaded dynamically on explicit end-user action.
  - Integrations must preserve creator attribution, model metadata, and license information without alteration.
- **Architectural decision**:
  - **HTML scraping is DISABLED and prohibited** in TridentAI.
  - TridentAI implements `Tone3000CatalogProvider` strictly as an **official REST API client** (requiring a user/server-configured API endpoint/token via `server/research-proxy.mjs`, with strict per-host rate limiting, zero bulk downloads, and direct links to the creator's official TONE3000 page).
  - When no live API key is configured (or in Mock/offline mode), `Tone3000CatalogProvider` serves clearly labeled **metadata-only sample catalog entries** (zero `.nam` weights bundled) so search, filtering, and license-flagging UX can be tested safely offline.

### 2. Local Manual Import (`ManualNamImportProvider`)
- **Status**: Always enabled, 100% offline, zero network requests.
- **Behavior**: Users drag & drop their own `.nam` files directly into TridentAI. The file is parsed locally in memory, hashed for deduplication, and never uploaded anywhere.

---

## Runtime Attribution
- **Neural Amp Modeler / `NeuralAmpModelerCore`**: Created by Steven Atkinson (`sdatkinson`), licensed under the **MIT License**. Full copyright and permission attribution is included in `README.md`.
