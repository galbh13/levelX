-- TUTORIALS — the coach's video courses (PROFILE → THE SYSTEM → TUTORIAL)
-- ─────────────────────────────────────────────────────────────────────────────
-- A TUTORIAL is a titled course; it holds an ordered list of LESSONS, each one
-- coach-recorded clip. How many lessons a tutorial has is up to how deep the
-- coach goes on that topic.
--
--   tutorials          — the course: title, short description, order, published
--   tutorial_videos    — its lessons: title, notes, clip, ORIENTATION, order
--   tutorial_progress  — which lessons each player has finished (their own rows)
--
-- ORIENTATION ('portrait' | 'landscape') is stored, not guessed at play time:
-- the player screen lays a portrait clip out as a full-height phone video and a
-- landscape one as a widescreen player, and it needs to know which BEFORE the
-- clip's metadata has loaded, or the box jumps. The admin screen auto-detects it
-- on upload and the coach can flip it.
--
-- The clips themselves sit in the `exercise-videos` bucket under `tutorials/`
-- (the coach's own H.264 clips, same path as exercise demos and quest videos).
--
-- Every signed-in player reads PUBLISHED tutorials; drafts are admin-only. Only
-- the admin writes tutorials and lessons. Run on the live Supabase.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.tutorials (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  description  text,
  order_index  int  not null default 0,
  published    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.tutorial_videos (
  id           uuid primary key default gen_random_uuid(),
  tutorial_id  uuid not null references public.tutorials(id) on delete cascade,
  title        text not null,
  description  text,
  video_url    text not null,
  storage_path text,
  orientation  text not null default 'landscape'
               check (orientation in ('portrait', 'landscape')),
  duration_sec int,
  order_index  int  not null default 0,
  created_at   timestamptz not null default now()
);
create index if not exists tutorial_videos_tutorial_idx
  on public.tutorial_videos (tutorial_id, order_index);

create table if not exists public.tutorial_progress (
  user_id      uuid not null references public.profiles(id) on delete cascade,
  video_id     uuid not null references public.tutorial_videos(id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (user_id, video_id)
);

alter table public.tutorials         enable row level security;
alter table public.tutorial_videos   enable row level security;
alter table public.tutorial_progress enable row level security;

-- ── tutorials ──
drop policy if exists "read published tutorials" on public.tutorials;
create policy "read published tutorials"
  on public.tutorials for select to authenticated
  using ( published or public.is_admin() );

drop policy if exists "admin all tutorials" on public.tutorials;
create policy "admin all tutorials"
  on public.tutorials for all to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );

-- ── tutorial_videos ── (visible when the parent tutorial is)
drop policy if exists "read tutorial videos" on public.tutorial_videos;
create policy "read tutorial videos"
  on public.tutorial_videos for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.tutorials t
      where t.id = tutorial_videos.tutorial_id and t.published
    )
  );

drop policy if exists "admin all tutorial videos" on public.tutorial_videos;
create policy "admin all tutorial videos"
  on public.tutorial_videos for all to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );

-- ── tutorial_progress ── (a player owns their own; the admin can read all)
drop policy if exists "own tutorial progress" on public.tutorial_progress;
create policy "own tutorial progress"
  on public.tutorial_progress for all to authenticated
  using ( user_id = auth.uid() ) with check ( user_id = auth.uid() );

drop policy if exists "admin read tutorial progress" on public.tutorial_progress;
create policy "admin read tutorial progress"
  on public.tutorial_progress for select to authenticated
  using ( public.is_admin() );
