-- ─────────────────────────────────────────────────────────────────────────────
-- TYPE + SKILL instead of CLASS, and BLOCKS (Gal, 2026-11-30).
--
-- • TYPE  = one of the 4 branches: pull / push / balance / function
--           (+ imaginary / dynamic for workouts — coach-only for now).
-- • SKILL = a quest id from the app catalog (lib/skillLibrary.js), e.g.
--           'pull_up', 'handstand', 'planche'. Optional.
-- Classes are no longer used to sort the library.
--
-- 1. exercises_gallery  → new columns type_key + skill, auto-filled from the old
--    movement_type (Pull/Push/Balance as-is; Legs, Core, Mobility, Flexibility,
--    Isolated → function).
-- 2. gallery_example_workouts → category now also accepts pull/push/balance/
--    function; library workouts are AUTO-SORTED by their old category + title
--    words; anything unclear stays as it was and shows as UNSORTED for you to fix.
--    New column skill (a few auto-guessed from the title).
-- 3. workouts (players') → category also accepts the 4 types.
-- 4. gallery_blocks → the new reusable blocks (admin writes, everyone reads).
-- Paste into the Supabase SQL editor and run as ONE script. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

-- 1 ── exercises ────────────────────────────────────────────────────────────
alter table public.exercises_gallery add column if not exists type_key text;
alter table public.exercises_gallery add column if not exists skill text;
update public.exercises_gallery set type_key = case lower(coalesce(movement_type, ''))
    when 'pull' then 'pull' when 'push' then 'push' when 'balance' then 'balance'
    else 'function' end
  where type_key is null;

-- 2 ── library workouts ─────────────────────────────────────────────────────
alter table public.gallery_example_workouts add column if not exists skill text;
alter table public.gallery_example_workouts drop constraint if exists gallery_example_workouts_category_check;
alter table public.gallery_example_workouts add constraint gallery_example_workouts_category_check
  check (category in ('main','side','handstand','accessory','legs','imaginary','dynamic',
                      'pull','push','balance','function'));

update public.gallery_example_workouts set category = case
    when category in ('imaginary','dynamic','pull','push','balance','function') then category
    when category in ('legs','accessory') then 'function'
    when category = 'handstand' then 'balance'
    when title ilike any (array['%pull%','%oapu%','%muscle%','%lever%','%chin%','%row%','%archer pull%']) then 'pull'
    when title ilike any (array['%push%','%dip%','%planche%','%hspu%','%pike%']) then 'push'
    when title ilike any (array['%handstand%','%oahs%','%crow%','%press%','%balance%']) then 'balance'
    when title ilike any (array['%leg%','%core%','%mobility%','%flex%','%squat%','%pistol%','%bridge%']) then 'function'
    else category end;

update public.gallery_example_workouts set skill = case
    when title ilike any (array['%oapu%','%one arm pull%','%one-arm pull%']) then 'oap'
    when title ilike '%front lever%' then 'front_lever'
    when title ilike '%muscle%' then 'muscle_up'
    when title ilike '%planche%' then 'planche'
    when title ilike '%hspu%' then 'hspu'
    when title ilike any (array['%oahs%','%one arm hand%','%one-arm hand%']) then 'oahs'
    when title ilike '%handstand%' then 'handstand'
    when title ilike '%pull-up%' or title ilike '%pull up%' then 'pull_up'
    else skill end
  where skill is null;

-- 3 ── players' workouts ────────────────────────────────────────────────────
alter table public.workouts drop constraint if exists workouts_category_check;
alter table public.workouts add constraint workouts_category_check
  check (category is null or category in ('main','side','handstand','accessory','legs','imaginary','dynamic',
                                          'pull','push','balance','function'));

-- 4 ── blocks ───────────────────────────────────────────────────────────────
create table if not exists public.gallery_blocks (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  type_key   text,
  skill      text,
  exercises  jsonb not null default '[]'::jsonb,   -- same shape as gallery_example_workouts.exercises
  created_at timestamptz not null default now()
);
alter table public.gallery_blocks enable row level security;

drop policy if exists "read blocks" on public.gallery_blocks;
create policy "read blocks" on public.gallery_blocks for select to authenticated using ( true );
drop policy if exists "admin write blocks" on public.gallery_blocks;
create policy "admin write blocks" on public.gallery_blocks for all
  using ( public.is_admin() ) with check ( public.is_admin() );

commit;
