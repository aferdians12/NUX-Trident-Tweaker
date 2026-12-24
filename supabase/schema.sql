-- Community Presets Hub schema for Supabase (PostgreSQL + Storage)
-- Run this in the Supabase SQL Editor.

-- 1. Tables
create table if not exists public.presets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users not null,
  author_name text not null,
  author_avatar_url text,
  title text not null,
  description text,
  genre text not null,
  preset_data jsonb not null,
  ir_name text,
  ir_url text,
  ir_hash text,
  ir_size_bytes int,
  created_at timestamptz not null default now()
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  preset_id uuid references public.presets(id) on delete cascade not null,
  parent_id uuid references public.comments(id) on delete cascade,
  user_id uuid references auth.users not null,
  author_name text not null,
  author_avatar_url text,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.reactions (
  id uuid primary key default gen_random_uuid(),
  preset_id uuid references public.presets(id) on delete cascade not null,
  user_id uuid references auth.users not null,
  emoji text not null check (emoji in ('👍', '🔥', '🎸', '❤️')),
  created_at timestamptz not null default now(),
  unique (preset_id, user_id, emoji)
);

create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  preset_id uuid references public.presets(id) on delete cascade not null,
  user_id uuid references auth.users not null,
  score int not null check (score >= 1 and score <= 5),
  created_at timestamptz not null default now(),
  unique (preset_id, user_id)
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  preset_id uuid references public.presets(id) on delete cascade not null,
  reporter_id uuid references auth.users not null,
  reason text not null,
  details text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid references auth.users not null,
  actor_id uuid references auth.users not null,
  actor_name text not null,
  actor_avatar_url text,
  preset_id uuid references public.presets(id) on delete cascade not null,
  preset_title text not null,
  kind text not null check (kind in ('comment', 'reply', 'reaction')),
  preview text,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2. Indexes
create index if not exists idx_presets_ir_hash on public.presets (ir_hash);
create index if not exists idx_presets_genre on public.presets (genre);
create index if not exists idx_presets_created_at_desc on public.presets (created_at desc);
create index if not exists idx_comments_preset_id on public.comments (preset_id);
create index if not exists idx_ratings_preset_id on public.ratings (preset_id);
create index if not exists idx_reactions_preset_id on public.reactions (preset_id);
create index if not exists idx_notifications_recipient_created on public.notifications (recipient_id, created_at desc);

-- 3. Stats View
create or replace view public.presets_with_stats
with (security_invoker = true) as
select
  p.*,
  coalesce(round(avg(r.score)::numeric, 1), 0)::numeric(3, 1) as avg_rating,
  count(distinct r.id)::int as rating_count,
  count(distinct c.id)::int as comment_count
from public.presets p
left join public.ratings r on r.preset_id = p.id
left join public.comments c on c.preset_id = p.id
group by p.id;

-- 4. Row Level Security (RLS)
alter table public.presets enable row level security;
alter table public.comments enable row level security;
alter table public.ratings enable row level security;
alter table public.reactions enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;

-- Presets policies
drop policy if exists "presets_public_select" on public.presets;
create policy "presets_public_select"
  on public.presets for select
  using (true);

drop policy if exists "presets_auth_insert" on public.presets;
create policy "presets_auth_insert"
  on public.presets for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "presets_auth_update" on public.presets;
create policy "presets_auth_update"
  on public.presets for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "presets_auth_delete" on public.presets;
create policy "presets_auth_delete"
  on public.presets for delete
  to authenticated
  using (auth.uid() = user_id);

-- Comments policies
drop policy if exists "comments_public_select" on public.comments;
create policy "comments_public_select"
  on public.comments for select
  using (true);

drop policy if exists "comments_auth_insert" on public.comments;
create policy "comments_auth_insert"
  on public.comments for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "comments_auth_update" on public.comments;
create policy "comments_auth_update"
  on public.comments for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "comments_auth_delete" on public.comments;
create policy "comments_auth_delete"
  on public.comments for delete
  to authenticated
  using (auth.uid() = user_id);

-- Ratings policies
drop policy if exists "ratings_public_select" on public.ratings;
create policy "ratings_public_select"
  on public.ratings for select
  using (true);

drop policy if exists "ratings_auth_insert" on public.ratings;
create policy "ratings_auth_insert"
  on public.ratings for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "ratings_auth_update" on public.ratings;
create policy "ratings_auth_update"
  on public.ratings for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "ratings_auth_delete" on public.ratings;
create policy "ratings_auth_delete"
  on public.ratings for delete
  to authenticated
  using (auth.uid() = user_id);

-- Reactions policies
drop policy if exists "reactions_public_select" on public.reactions;
create policy "reactions_public_select"
  on public.reactions for select
  using (true);

drop policy if exists "reactions_auth_insert" on public.reactions;
create policy "reactions_auth_insert"
  on public.reactions for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "reactions_auth_delete" on public.reactions;
create policy "reactions_auth_delete"
  on public.reactions for delete
  to authenticated
  using (auth.uid() = user_id);

-- Notifications policies
drop policy if exists "notifications_recipient_select" on public.notifications;
create policy "notifications_recipient_select"
  on public.notifications for select
  to authenticated
  using (auth.uid() = recipient_id);

drop policy if exists "notifications_actor_insert" on public.notifications;
create policy "notifications_actor_insert"
  on public.notifications for insert
  to authenticated
  with check (
    auth.uid() = actor_id
    and recipient_id <> auth.uid()
    and exists (select 1 from public.presets p where p.id = preset_id)
  );

drop policy if exists "notifications_recipient_update" on public.notifications;
create policy "notifications_recipient_update"
  on public.notifications for update
  to authenticated
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

drop policy if exists "notifications_recipient_delete" on public.notifications;
create policy "notifications_recipient_delete"
  on public.notifications for delete
  to authenticated
  using (auth.uid() = recipient_id);

-- Reports policies (authenticated INSERT only, no public SELECT)
drop policy if exists "reports_auth_insert" on public.reports;
create policy "reports_auth_insert"
  on public.reports for insert
  to authenticated
  with check (auth.uid() = reporter_id);

-- 5. Supabase Storage: ir-files public bucket (512 KB limit, WAV only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ir-files',
  'ir-files',
  true,
  524288,
  array['audio/wav', 'audio/x-wav', 'audio/wave']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "ir_files_public_select" on storage.objects;
create policy "ir_files_public_select"
  on storage.objects for select
  using (bucket_id = 'ir-files');

drop policy if exists "ir_files_auth_insert" on storage.objects;
create policy "ir_files_auth_insert"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'ir-files');

drop policy if exists "ir_files_owner_delete" on storage.objects;
create policy "ir_files_owner_delete"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'ir-files' and auth.uid() = owner);
