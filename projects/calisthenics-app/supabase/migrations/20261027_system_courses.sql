-- THE SYSTEM courses — added from the admin app, no app update (2026-10-27)
-- ─────────────────────────────────────────────────────────────────────────────
-- PROFILE → THE SYSTEM lists COURSES (TUTORIAL, ATHLETE = LAMBORGHINI, …). Each
-- course holds MODULES (rows of `tutorials`, joined by tutorials.section =
-- system_courses.key), and each module holds its videos (tutorial_videos).
--
-- The coach adds a course from AdminDashboard → THE SYSTEM → ＋ ADD COURSE:
-- a name and a colour. The player's list reads this table, so a new course
-- appears for everyone without shipping the app. Code: lib/systemCourses.js.
--
-- Supersedes 20261027_tutorial_sections.sql (its `section` check only allowed
-- two fixed keys). Safe to run whether or not that one ran. Run on the live
-- Supabase.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.system_courses (
  key         text primary key,
  title       text not null,
  color       text not null default '#FFD166',
  order_index int  not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.system_courses enable row level security;

drop policy if exists "read system courses" on public.system_courses;
create policy "read system courses"
  on public.system_courses for select to authenticated
  using ( true );

drop policy if exists "admin all system courses" on public.system_courses;
create policy "admin all system courses"
  on public.system_courses for all to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );

insert into public.system_courses (key, title, color, order_index) values
  ('tutorial',    'TUTORIAL',              '#FFD166', 0),
  ('lamborghini', 'ATHLETE = LAMBORGHINI', '#FF3B4E', 1)
on conflict (key) do nothing;

-- Which course a module belongs to. Any course key, so no fixed check.
alter table public.tutorials
  add column if not exists section text not null default 'tutorial';
alter table public.tutorials
  drop constraint if exists tutorials_section_check;
