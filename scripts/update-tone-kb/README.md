# NUX Trident Tone KB Pipeline

Standalone pipeline to harvest public guitar tone terminology, merge curated EN/ID guitarist slang + NUX Trident auto-workaround rules, and upsert into Supabase `tone_knowledge_base`.

## Run Locally

1. Copy `.env.example` to `.env` inside this folder and fill in:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
2. Edit `sources.json` if you want to add or remove public URLs, then harvest:
   ```bash
   node scripts/update-tone-kb/bulk-harvest.mjs
   ```
   Review `scripts/update-tone-kb/output/harvest-report.md` and `kb-seed-full.json`.
3. Preview and push to Supabase:
   ```bash
   node scripts/update-tone-kb/push-kb.mjs --dry-run
   node scripts/update-tone-kb/push-kb.mjs
   ```

## Weekly GitHub Actions Setup

Add these two secrets under **GitHub Repository → Settings → Secrets and variables → Actions**:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`

The workflow `.github/workflows/update-tone-kb.yml` runs every Sunday at `02:00 UTC` (`09:00 WIB`) and can also be triggered manually from the **Actions** tab with an optional `dry_run` toggle.
