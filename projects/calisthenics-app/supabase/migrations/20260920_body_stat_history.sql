-- Body-stat history — every height/weight the player has ever had (2026-09-20)
-- ─────────────────────────────────────────────────────────────────────────────
-- `profiles.height_cm` / `profiles.weight_kg` hold TODAY's number. That's what
-- the Player Card's STATS node shows — but a weight is only interesting as a
-- line, not a point, so every change is also appended here and never edited
-- again. The HISTORY button under each stat reads this table back: the value and
-- the day it was set, newest first.
--
-- Append-only by design: the player may INSERT and SELECT their own rows, and
-- that is all. Nothing updates or deletes a measurement — a corrected number is
-- just another row with a later `recorded_at`, which is the honest record.
--
-- Idempotent — safe to re-run. (This project's live schema has drifted from
-- migrations before, so run it in Supabase → SQL Editor and don't assume.)

create table if not exists public.profile_body_stat_history (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  -- Matches the profiles column the value mirrors, so one table holds both
  -- tracks and a third stat later costs nothing but a check-constraint edit.
  metric      text not null check (metric in ('height_cm', 'weight_kg')),
  value       numeric(5,1) not null,
  recorded_at timestamptz not null default now()
);

-- The only read there is: one player's one metric, newest first.
create index if not exists profile_body_stat_history_idx
  on public.profile_body_stat_history (user_id, metric, recorded_at desc);

alter table public.profile_body_stat_history enable row level security;

-- The coach sees a player's whole track (same is_admin() helper as everywhere).
drop policy if exists "admin read body stat history" on public.profile_body_stat_history;
create policy "admin read body stat history"
  on public.profile_body_stat_history for select to authenticated
  using ( public.is_admin() );

drop policy if exists "owner read body stat history" on public.profile_body_stat_history;
create policy "owner read body stat history"
  on public.profile_body_stat_history for select to authenticated
  using ( auth.uid() = user_id );

-- Append only. No update policy and no delete policy exist on purpose.
drop policy if exists "owner append body stat history" on public.profile_body_stat_history;
create policy "owner append body stat history"
  on public.profile_body_stat_history for insert to authenticated
  with check ( auth.uid() = user_id );
