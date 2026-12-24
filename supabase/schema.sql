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

insert into storage.buckets (id, name, public)
values ('project-images', 'project-images', false)
on conflict (id) do nothing;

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

-- Project JSON/history are gzip-compressed and large inline image assets are
-- stored separately in the bucket, so upserts stay small. Raise the PostgREST
-- role timeout from Supabase's 8 s default to 60 s as an extra safety margin
-- for large projects or slow connections (SQLSTATE 57014).
alter role authenticated set statement_timeout = '60s';
notify pgrst, 'reload config';
