-- The player's body stats on the Player Card — height + weight (2026-09-20)
--
-- The Player Card's identity page grew two nodes: ACHIEVEMENTS (class + LVL,
-- derived, read-only) and STATS. STATS is the only player-written one, and it
-- writes these two columns.
--
-- `height_cm` — centimetres.
-- `weight_kg` — kilograms (one decimal is enough; numeric keeps it honest).
--
-- Player-written and player-owned. The existing owner-update policy on
-- `profiles` (`auth.uid() = id`, plus the admin override from
-- 20260621_admin_manage_players.sql) already covers them — same path the
-- PLAYER & GOALS node writes through — so no new policy is needed.
--
-- Idempotent — safe to re-run. (This project's live schema has drifted from
-- migrations before, so run it in Supabase → SQL Editor and don't assume.)

alter table public.profiles
  add column if not exists height_cm numeric(5,1);

alter table public.profiles
  add column if not exists weight_kg numeric(5,1);
