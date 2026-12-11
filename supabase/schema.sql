-- ============================================================================
-- IronLog Cloud Sync Schema for Supabase
-- Run this entire script ONCE in your Supabase Dashboard -> SQL Editor.
-- Safe to re-run (idempotent).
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

-- Monotonic server cursor trigger (immune to device clock skew)
create or replace function public.set_ironlog_server_updated_at()
returns trigger
language plpgsql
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

-- 3. Row Level Security (strict per-user isolation)
alter table public.ironlog_profiles enable row level security;
alter table public.ironlog_entities enable row level security;

drop policy if exists "ironlog_profiles_owner_all" on public.ironlog_profiles;
create policy "ironlog_profiles_owner_all"
  on public.ironlog_profiles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "ironlog_entities_owner_all" on public.ironlog_entities;
create policy "ironlog_entities_owner_all"
  on public.ironlog_entities
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Private Storage Bucket for Progress Photos
insert into storage.buckets (id, name, public)
values ('ironlog-photos', 'ironlog-photos', false)
on conflict (id) do nothing;

drop policy if exists "ironlog_photos_select_own" on storage.objects;
create policy "ironlog_photos_select_own"
  on storage.objects
  for select
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "ironlog_photos_insert_own" on storage.objects;
create policy "ironlog_photos_insert_own"
  on storage.objects
  for insert
  with check (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "ironlog_photos_update_own" on storage.objects;
create policy "ironlog_photos_update_own"
  on storage.objects
  for update
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "ironlog_photos_delete_own" on storage.objects;
create policy "ironlog_photos_delete_own"
  on storage.objects
  for delete
  using (
    bucket_id = 'ironlog-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
