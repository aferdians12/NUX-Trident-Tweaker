# NUX Trident Tone KB MCP Server

Standalone local MCP server (JSON-RPC 2.0 over stdio) for researching, validating, and pushing curated guitar tone entries into Supabase `public.tone_knowledge_base` without exposing `SUPABASE_SERVICE_ROLE_KEY` in the frontend.

## Tools
- `validate_trident_delta` — Validates candidate KB entries against NUX Trident blocks, model IDs, `0..100` parameter ranges, and single-slot limits; flags recommended `workaround_rule` entries.
- `upsert_tone_kb_entries` — Validates, normalizes EN/ID keywords & `updated_at`, supports `dry_run: true`, and idempotently upserts into `tone_knowledge_base`.
- `list_kb_entries` — Searches existing entries by `id`, `keyword`, or `category` (Supabase when configured, else local `src/data/defaultToneKB.json`).

## Setup
1. Copy `.env.example` to `.env` inside `scripts/tone-kb-mcp/` (automatically falls back to `scripts/update-tone-kb/.env` if present).
2. Register in your MCP client config (Antigravity / Gemini / Claude):
   ```json
   {
     "mcpServers": {
       "nux-trident-tone-kb": {
         "command": "node",
         "args": ["C:/Users/ahmad/OneDrive/Documents/Jongos AI/NUX Trident/scripts/tone-kb-mcp/server.mjs"]
       }
     }
   }
   ```

## Dry-Run Verification
```powershell
node scripts/tone-kb-mcp/server.mjs --self-test
```
