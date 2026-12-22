-- NUX Trident Tweaker: Smart Tone Knowledge Base Schema
-- Publicly readable with zero login / zero API keys (anon SELECT policy).
-- Populated and updated weekly via scripts/update-tone-kb/ + GitHub Actions.

create table if not exists public.tone_knowledge_base (
  id text primary key,
  version text not null default '1.0',
  category text not null check (
    category in (
      'base_archetype',
      'modifier',
      'artist_ref',
      'workaround_rule',
      'negation',
      'intensity'
    )
  ),
  keywords text[] not null default '{}',
  delta jsonb not null default '{}'::jsonb,
  workaround_note_en text,
  workaround_note_id text,
  explanation_en text,
  explanation_id text,
  updated_at timestamptz not null default now()
);

-- Indexes for fast client fetch & filtering
create index if not exists idx_tone_kb_category
  on public.tone_knowledge_base (category);

create index if not exists idx_tone_kb_keywords
  on public.tone_knowledge_base using gin (keywords);

create index if not exists idx_tone_kb_updated_at
  on public.tone_knowledge_base (updated_at desc);

-- Automatically update updated_at on upsert/update
create or replace function public.set_tone_kb_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_tone_kb_updated_at on public.tone_knowledge_base;
create trigger trg_tone_kb_updated_at
  before update on public.tone_knowledge_base
  for each row execute function public.set_tone_kb_updated_at();

-- Row Level Security: public read (zero login required), writes restricted to service_role
alter table public.tone_knowledge_base enable row level security;

drop policy if exists "Public read tone_knowledge_base" on public.tone_knowledge_base;
create policy "Public read tone_knowledge_base"
  on public.tone_knowledge_base
  for select
  using (true);

-- No public INSERT/UPDATE/DELETE policies: only service_role key (scripts/GitHub Actions) can write.
