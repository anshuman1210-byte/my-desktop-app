-- ============================================================================
-- IronLog Cloud Sync Schema for Supabase
-- Safe to re-run (idempotent). Hardened with explicit TO authenticated RLS,
-- (select auth.uid()) initPlan caching, immutable search_path trigger, and
-- private per-user Storage bucket policies.
-- ============================================================================

-- 1. Profile Metadata & Synced Settings
create table if not exists public.ironlog_profiles (
  user_id                uuid        not null references auth.users(id) on delete cascade,
  profile_id             text        not null,
  name                   text        not null,
  avatar_color           text        not null default '#2563EB',
  bio                    text        not null default '',
  training_goal          text        not null default 'hypertrophy',
  experience_level       text        not null default 'intermediate',
  weekly_target_workouts integer     not null default 4,
  settings               jsonb       not null default '{}'::jsonb,
  updated_at             timestamptz not null default now(),
  server_updated_at      timestamptz not null default now(),
  primary key (user_id, profile_id)
);

-- 2. Atomic Sync Entities (workouts, routines, folders, custom exercises,
--    exercise overrides, measurements, custom metrics, progress photo metadata,
--    plus soft-delete tombstones via deleted_at)
create table if not exists public.ironlog_entities (
  user_id           uuid        not null references auth.users(id) on delete cascade,
  profile_id        text        not null,
  entity_type       text        not null check (
    entity_type in (
      'exercise',
      'exercise_override',
      'routine_folder',
      'routine',
      'workout',
      'measurement_metric',
      'measurement',
      'photo'
    )
  ),
  entity_id         text        not null,
  payload           jsonb       not null default '{}'::jsonb,
  updated_at        timestamptz not null,
  deleted_at        timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (user_id, profile_id, entity_type, entity_id)
);

create index if not exists idx_ironlog_entities_cursor
  on public.ironlog_entities (user_id, profile_id, server_updated_at asc);

-- Monotonic server cursor trigger (immune to device clock skew & fixed search_path)
create or replace function public.set_ironlog_server_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_ironlog_profiles_server_ts on public.ironlog_profiles;
create trigger trg_ironlog_profiles_server_ts
before insert or update on public.ironlog_profiles
for each row execute function public.set_ironlog_server_updated_at();

drop trigger if exists trg_ironlog_entities_server_ts on public.ironlog_entities;
create trigger trg_ironlog_entities_server_ts
before insert or update on public.ironlog_entities
for each row execute function public.set_ironlog_server_updated_at();

-- 3. Explicit Data API Privileges & Row Level Security
revoke all on public.ironlog_profiles from anon;
revoke all on public.ironlog_entities from anon;
grant select, insert, update, delete on public.ironlog_profiles to authenticated;
grant select, insert, update, delete on public.ironlog_entities to authenticated;

alter table public.ironlog_profiles enable row level security;
alter table public.ironlog_entities enable row level security;

drop policy if exists "ironlog_profiles_owner_all" on public.ironlog_profiles;
drop policy if exists "ironlog_profiles_select_own" on public.ironlog_profiles;
drop policy if exists "ironlog_profiles_insert_own" on public.ironlog_profiles;
drop policy if exists "ironlog_profiles_update_own" on public.ironlog_profiles;
drop policy if exists "ironlog_profiles_delete_own" on public.ironlog_profiles;

create policy "ironlog_profiles_select_own"
  on public.ironlog_profiles for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "ironlog_profiles_insert_own"
  on public.ironlog_profiles for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "ironlog_profiles_update_own"
  on public.ironlog_profiles for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "ironlog_profiles_delete_own"
  on public.ironlog_profiles for delete
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "ironlog_entities_owner_all" on public.ironlog_entities;
drop policy if exists "ironlog_entities_select_own" on public.ironlog_entities;
drop policy if exists "ironlog_entities_insert_own" on public.ironlog_entities;
drop policy if exists "ironlog_entities_update_own" on public.ironlog_entities;
drop policy if exists "ironlog_entities_delete_own" on public.ironlog_entities;

create policy "ironlog_entities_select_own"
  on public.ironlog_entities for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "ironlog_entities_insert_own"
  on public.ironlog_entities for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "ironlog_entities_update_own"
  on public.ironlog_entities for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "ironlog_entities_delete_own"
  on public.ironlog_entities for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- 4. Private Storage Bucket for Progress Photos (SELECT + INSERT + UPDATE + DELETE for upsert support)
insert into storage.buckets (id, name, public)
values ('ironlog-photos', 'ironlog-photos', false)
on conflict (id) do nothing;

drop policy if exists "ironlog_photos_select_own" on storage.objects;
create policy "ironlog_photos_select_own"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "ironlog_photos_insert_own" on storage.objects;
create policy "ironlog_photos_insert_own"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "ironlog_photos_update_own" on storage.objects;
create policy "ironlog_photos_update_own"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "ironlog_photos_delete_own" on storage.objects;
create policy "ironlog_photos_delete_own"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- 5. Per-Profile Webhook Tokens for Apple Watch / iPhone Shortcuts Cardio Sync
create table if not exists public.ironlog_webhook_tokens (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null references auth.users(id) on delete cascade,
  profile_id   text        not null default 'default',
  token_hash   text        not null unique,
  label        text        not null default 'Apple Watch Shortcut',
  last_used_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (user_id, profile_id)
);

revoke all on public.ironlog_webhook_tokens from anon;
grant select, insert, update, delete on public.ironlog_webhook_tokens to authenticated;

alter table public.ironlog_webhook_tokens enable row level security;

drop policy if exists "ironlog_webhook_tokens_select_own" on public.ironlog_webhook_tokens;
drop policy if exists "ironlog_webhook_tokens_insert_own" on public.ironlog_webhook_tokens;
drop policy if exists "ironlog_webhook_tokens_update_own" on public.ironlog_webhook_tokens;
drop policy if exists "ironlog_webhook_tokens_delete_own" on public.ironlog_webhook_tokens;

create policy "ironlog_webhook_tokens_select_own"
  on public.ironlog_webhook_tokens for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "ironlog_webhook_tokens_insert_own"
  on public.ironlog_webhook_tokens for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "ironlog_webhook_tokens_update_own"
  on public.ironlog_webhook_tokens for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "ironlog_webhook_tokens_delete_own"
  on public.ironlog_webhook_tokens for delete
  to authenticated
  using ((select auth.uid()) = user_id);
