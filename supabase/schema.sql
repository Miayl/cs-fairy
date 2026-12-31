-- Supabase schema for cs-fairy cloud sync.
-- Run once in the Supabase SQL editor, then enable Email/Password auth and
-- optionally disable email confirmation for a private single-user project.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id text not null,
  name text not null,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  project_json jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, project_id)
);

-- Undo/redo history stays local-only; drop the legacy synced history column.
alter table public.projects drop column if exists history_json;

create index if not exists projects_user_id_idx on public.projects (user_id);

-- Enforce sane metadata shapes for direct REST writes without breaking legacy
-- rows during schema upgrades (NOT VALID still applies to all new writes).
alter table public.projects
  drop constraint if exists projects_project_id_format_check,
  drop constraint if exists projects_name_length_check,
  drop constraint if exists projects_revision_check,
  drop constraint if exists projects_project_json_size_check;
alter table public.projects
  add constraint projects_project_id_format_check
    check (project_id ~ '^[A-Za-z0-9_-]{1,128}$') not valid,
  add constraint projects_name_length_check
    check (char_length(btrim(name)) between 1 and 120) not valid,
  add constraint projects_revision_check
    check (revision >= 1) not valid,
  add constraint projects_project_json_size_check
    check (octet_length(project_json::text) <= 48 * 1024 * 1024) not valid;

alter table public.projects enable row level security;

drop policy if exists "Users manage own projects" on public.projects;
create policy "Users manage own projects"
  on public.projects
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.project_images (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  project_id text not null,
  image_id text not null,
  mime_type text not null,
  size bigint not null default 0,
  sha256 text,
  storage_path text not null,
  created_at timestamptz not null default now(),
  unique (user_id, image_id)
);

create index if not exists project_images_user_project_idx
  on public.project_images (user_id, project_id);

alter table public.project_images
  drop constraint if exists project_images_project_id_format_check,
  drop constraint if exists project_images_image_id_format_check,
  drop constraint if exists project_images_mime_type_check,
  drop constraint if exists project_images_size_check,
  drop constraint if exists project_images_sha256_check,
  drop constraint if exists project_images_storage_path_check;
alter table public.project_images
  add constraint project_images_project_id_format_check
    check (project_id ~ '^[A-Za-z0-9_-]{1,128}$') not valid,
  add constraint project_images_image_id_format_check
    check (image_id ~ '^[A-Za-z0-9_-]{1,128}$') not valid,
  add constraint project_images_mime_type_check
    check (
      mime_type in (
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/webp',
        'image/gif',
        'image/bmp',
        'image/svg+xml',
        'image/avif',
        'image/heic',
        'image/heif'
      )
    ) not valid,
  add constraint project_images_size_check
    check (size >= 0 and size <= 52428800) not valid,
  add constraint project_images_sha256_check
    check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$') not valid,
  add constraint project_images_storage_path_check
    check (
      char_length(storage_path) between 4 and 512
      and split_part(storage_path, '/', 1) = user_id::text
      and storage_path ~ '^[A-Za-z0-9._/-]+$'
      and storage_path !~ '(^|/)\.\.?(/|$)'
      and storage_path !~ '//'
    ) not valid;

alter table public.project_images enable row level security;

drop policy if exists "Users manage own project images" on public.project_images;
create policy "Users manage own project images"
  on public.project_images
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Explicit Data API grants (Supabase usually sets these by default for new
-- public tables, but keeping them explicit avoids permission surprises).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.project_images to authenticated;

-- Supabase Free allows up to 50 MB per file. Keep the bucket rules in sync
-- with src/lib/sync/cloud-limits.ts; application/gzip is used for extracted
-- inline symbol assets.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-images',
  'project-images',
  false,
  52428800,
  array[
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/webp',
    'image/gif',
    'image/bmp',
    'image/svg+xml',
    'image/avif',
    'image/heic',
    'image/heif',
    'application/gzip'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Users read own project image files" on storage.objects;
create policy "Users read own project image files"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'project-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users upload own project image files" on storage.objects;
create policy "Users upload own project image files"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'project-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users update own project image files" on storage.objects;
create policy "Users update own project image files"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'project-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'project-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users delete own project image files" on storage.objects;
create policy "Users delete own project image files"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'project-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- Realtime change hints for immediate cross-device sync. The client still
-- pulls project data through the normal authenticated queries and RLS.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'projects'
    )
  then
    execute 'alter publication supabase_realtime add table public.projects';
  end if;
end
$$;

-- Storage cleanup queue for tombstones older than 30 days and deleted
-- accounts. Only service_role and the cleanup Edge Function can access it;
-- no client RLS policies are defined.
create table if not exists public.storage_cleanup_queue (
  id bigint generated by default as identity primary key,
  user_id uuid not null,
  path text not null unique,
  kind text not null check (kind in ('object', 'prefix')),
  reason text not null check (reason in ('expired-project', 'deleted-account')),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now()
);

alter table public.storage_cleanup_queue
  drop constraint if exists storage_cleanup_queue_attempts_check,
  drop constraint if exists storage_cleanup_queue_path_check,
  drop constraint if exists storage_cleanup_queue_last_error_check;
alter table public.storage_cleanup_queue
  add constraint storage_cleanup_queue_attempts_check
    check (attempts between 0 and 100) not valid,
  add constraint storage_cleanup_queue_path_check
    check (
      char_length(path) between 2 and 512
      and path !~ '(^|/)\.\.?(/|$)'
      and path ~ '^[A-Za-z0-9._/-]+$'
      and path !~ '//'
    ) not valid,
  add constraint storage_cleanup_queue_last_error_check
    check (last_error is null or char_length(last_error) <= 500) not valid;

alter table public.storage_cleanup_queue enable row level security;
revoke all on table public.storage_cleanup_queue from public, anon, authenticated;
grant select, update, delete on table public.storage_cleanup_queue to service_role;
grant usage, select on sequence public.storage_cleanup_queue_id_seq to service_role;

-- Atomically claim expired project tombstones, enqueue their Storage objects
-- (images and the project-assets folder) and delete their database rows. The
-- cleanup Edge Function then removes the queued Storage objects.
create or replace function public.claim_expired_projects(
  p_limit integer default 50,
  p_retention_days integer default 30
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  claimed integer := 0;
  expired record;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'p_limit must be between 1 and 1000';
  end if;
  if p_retention_days is null or p_retention_days < 1 or p_retention_days > 3650 then
    raise exception 'p_retention_days must be between 1 and 3650';
  end if;

  for expired in
    select p.id, p.user_id, p.project_id
    from public.projects p
    where p.deleted_at is not null
      and p.deleted_at <= now() - make_interval(days => p_retention_days)
    order by p.deleted_at asc, p.id asc
    limit p_limit
    for update skip locked
  loop
    insert into public.storage_cleanup_queue (user_id, path, kind, reason)
    select expired.user_id, pi.storage_path, 'object', 'expired-project'
    from public.project_images pi
    where pi.user_id = expired.user_id
      and pi.project_id = expired.project_id
      and char_length(pi.storage_path) between 4 and 512
      and split_part(pi.storage_path, '/', 1) = expired.user_id::text
      and pi.storage_path !~ '(^|/)\.\.?(/|$)'
      and pi.storage_path !~ '//'
    on conflict (path) do nothing;

    insert into public.storage_cleanup_queue (user_id, path, kind, reason)
    values (
      expired.user_id,
      (expired.user_id)::text || '/project-assets/' || expired.project_id || '/',
      'prefix',
      'expired-project'
    )
    on conflict (path) do nothing;

    delete from public.project_images pi
    where pi.user_id = expired.user_id
      and pi.project_id = expired.project_id;

    delete from public.projects p
    where p.id = expired.id;

    claimed := claimed + 1;
  end loop;

  return claimed;
end;
$$;

revoke all on function public.claim_expired_projects(integer, integer)
  from public, anon, authenticated;
grant execute on function public.claim_expired_projects(integer, integer) to service_role;

-- Deleting an auth user cascades database rows but not Storage objects.
-- Enqueue the user's whole storage folder for the cleanup function first.
create or replace function public.enqueue_deleted_user_storage_cleanup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.storage_cleanup_queue (user_id, path, kind, reason)
  values (old.id, (old.id)::text || '/', 'prefix', 'deleted-account')
  on conflict (path) do nothing;
  return old;
end;
$$;

revoke all on function public.enqueue_deleted_user_storage_cleanup()
  from public, anon, authenticated;

drop trigger if exists cs_fairy_enqueue_deleted_user_storage_cleanup on auth.users;
create trigger cs_fairy_enqueue_deleted_user_storage_cleanup
  after delete on auth.users
  for each row
  execute function public.enqueue_deleted_user_storage_cleanup();

-- Project JSON/history are gzip-compressed and large inline image assets are
-- stored separately in the bucket, so upserts stay small. Raise the PostgREST
-- role timeout from Supabase's 8 s default to 60 s as an extra safety margin
-- for large projects or slow connections (SQLSTATE 57014).
alter role authenticated set statement_timeout = '60s';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
