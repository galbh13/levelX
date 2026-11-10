-- IDENTITY on the Player Card's PLAYER & GOALS node (2026-10-02)
--
-- A third player-written line beside `bio` (player description) and
-- `end_goal`: who the player IS — the identity they're training into. Same
-- rules as its two neighbours (free text, client-capped at 600 chars, written
-- by the player on their own card). Kept as its own column because other
-- features are going to read it.
--
-- The existing owner-update policy on `profiles` (plus the admin override from
-- 20260621_admin_manage_players.sql) already covers it — no new policy.
--
-- Idempotent — safe to re-run.

alter table public.profiles
  add column if not exists identity text;
