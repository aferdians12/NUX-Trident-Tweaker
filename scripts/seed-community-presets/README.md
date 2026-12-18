# Community Presets Bot Seeder

Standalone script to create 5 starter guitarist bot accounts in Supabase Auth and seed 15 realistic presets into the `presets` table (idempotent, safe to re-run).

## Setup & Run

1. **Create `.env`** in this folder (`scripts/seed-community-presets/.env`) from `.env.example` and paste your `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` (found in Supabase Dashboard → Project Settings → API).
   *(Optional: drop free `.wav` IR files into `./input/irs/` and reference them with `"irFile": "name.wav"` in `presets-data.json`.)*
2. **Preview with `--dry-run`**:
   ```bash
   node scripts/seed-community-presets/seed-bots.mjs --dry-run
   ```
3. **Run the real seed**:
   ```bash
   node scripts/seed-community-presets/seed-bots.mjs
   ```
