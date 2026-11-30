-- ─────────────────────────────────────────────────────────────────────────────
-- NEW SKILL SYSTEM — CUT-OVER RESET (Gal, 2026-11-30, option A).
-- Run ONLY on launch day, together with NEW_SKILLS = 'on' (lib/skillSystem.js).
--
-- WIPES every player's OLD-system progress:
--   • student_quest_completions  — every ticked node of the old quest trees
--   • student_quest_upgrades     — every taken quest upgrade
--   • profiles.prestige_count / current_lvl → 0
-- KEEPS:
--   • skill_draft_progress / skill_draft_loadout — the NEW system, incl. every
--     ONBOARDING placement (players keep the rank the coach gave them)
--   • the old catalog tables (classes, class_quests) and profiles.class_id —
--     checkups / workouts / admin screens still reference them; drop later.
--
-- Safety net: copies of the wiped rows go into backup_* tables first, so the
-- wipe can be undone. Drop the backups once the launch is settled.
-- Paste into the Supabase SQL editor and run as ONE script.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

create table if not exists public.backup_20261130_student_quest_completions as
  table public.student_quest_completions;
create table if not exists public.backup_20261130_student_quest_upgrades as
  table public.student_quest_upgrades;
create table if not exists public.backup_20261130_profiles_progress as
  select id, prestige_count, current_lvl from public.profiles;
-- RLS on with no policies = invisible to the app's API keys (backups are private).
alter table public.backup_20261130_student_quest_completions enable row level security;
alter table public.backup_20261130_student_quest_upgrades    enable row level security;
alter table public.backup_20261130_profiles_progress         enable row level security;

delete from public.student_quest_completions;
delete from public.student_quest_upgrades;
update public.profiles set prestige_count = 0, current_lvl = 0
  where prestige_count is distinct from 0 or current_lvl is distinct from 0;

commit;

-- UNDO (only if needed):
--   insert into public.student_quest_completions select * from public.backup_20261130_student_quest_completions;
--   insert into public.student_quest_upgrades    select * from public.backup_20261130_student_quest_upgrades;
--   update public.profiles p set prestige_count = b.prestige_count, current_lvl = b.current_lvl
--     from public.backup_20261130_profiles_progress b where b.id = p.id;
