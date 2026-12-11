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

-- 4. Private Storage Bucket for Progress Photos (10 MB cap, JPEG/PNG/WebP only)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ironlog-photos',
  'ironlog-photos',
  false,
  10485760,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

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
  id                   uuid        primary key default gen_random_uuid(),
  user_id              uuid        not null references auth.users(id) on delete cascade,
  profile_id           text        not null default 'default',
  token_hash           text        not null unique,
  label                text        not null default 'Apple Watch Shortcut',
  last_used_at         timestamptz,
  window_started_at    timestamptz,
  window_request_count integer     not null default 0,
  total_imports        integer     not null default 0,
  created_at           timestamptz not null default now(),
  unique (user_id, profile_id)
);

alter table public.ironlog_webhook_tokens
  add column if not exists window_started_at timestamptz,
  add column if not exists window_request_count integer not null default 0,
  add column if not exists total_imports integer not null default 0;

create or replace function public.consume_ironlog_webhook_quota(
  p_token_id uuid,
  p_max_requests integer default 30,
  p_window_seconds integer default 600
)
returns table (
  allowed boolean,
  remaining integer,
  retry_after_seconds integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_count integer;
  v_now timestamptz := now();
  v_window_end timestamptz;
  v_retry integer;
begin
  select t.window_started_at, t.window_request_count
    into v_window_start, v_count
    from public.ironlog_webhook_tokens as t
   where t.id = p_token_id
     for update;

  if not found then
    return query select false, 0, p_window_seconds;
    return;
  end if;

  if v_window_start is null
     or v_now >= v_window_start + make_interval(secs => p_window_seconds) then
    update public.ironlog_webhook_tokens
       set window_started_at = v_now,
           window_request_count = 1
     where id = p_token_id;
    return query select true, greatest(p_max_requests - 1, 0), 0;
    return;
  end if;

  if v_count >= p_max_requests then
    v_window_end := v_window_start + make_interval(secs => p_window_seconds);
    v_retry := greatest(1, ceil(extract(epoch from (v_window_end - v_now)))::integer);
    return query select false, 0, v_retry;
    return;
  end if;

  update public.ironlog_webhook_tokens
     set window_request_count = v_count + 1
   where id = p_token_id;

  return query select true, greatest(p_max_requests - (v_count + 1), 0), 0;
end;
$$;

revoke all on function public.consume_ironlog_webhook_quota(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_ironlog_webhook_quota(uuid, integer, integer) to service_role;

create or replace function public.record_ironlog_webhook_import(
  p_token_id uuid,
  p_imported_count integer default 1
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ironlog_webhook_tokens
     set last_used_at = now(),
         total_imports = total_imports + greatest(p_imported_count, 0)
   where id = p_token_id;
end;
$$;

revoke all on function public.record_ironlog_webhook_import(uuid, integer) from public, anon, authenticated;
grant execute on function public.record_ironlog_webhook_import(uuid, integer) to service_role;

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

-- 6. Server-Side Payload Size & Field Bounds (Abuse Prevention)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'chk_ironlog_entities_payload_size'
  ) then
    alter table public.ironlog_entities
      add constraint chk_ironlog_entities_payload_size
      check (octet_length(payload::text) <= 262144);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_ironlog_entities_ids_len'
  ) then
    alter table public.ironlog_entities
      add constraint chk_ironlog_entities_ids_len
      check (char_length(profile_id) between 1 and 64 and char_length(entity_id) between 1 and 128);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_ironlog_profiles_settings_size'
  ) then
    alter table public.ironlog_profiles
      add constraint chk_ironlog_profiles_settings_size
      check (octet_length(settings::text) <= 65536);
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_ironlog_profiles_bounds'
  ) then
    alter table public.ironlog_profiles
      add constraint chk_ironlog_profiles_bounds
      check (
        char_length(profile_id) between 1 and 64
        and char_length(name) between 1 and 80
        and char_length(bio) <= 500
        and weekly_target_workouts between 1 and 14
      );
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'chk_ironlog_webhook_tokens_bounds'
  ) then
    alter table public.ironlog_webhook_tokens
      add constraint chk_ironlog_webhook_tokens_bounds
      check (
        char_length(profile_id) between 1 and 64
        and char_length(token_hash) = 64
        and char_length(label) between 1 and 80
      );
  end if;
end
$$;
