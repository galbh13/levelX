-- ─────────────────────────────────────────────────────────────────────────────
-- HSPU merge (Gal, 2026-12-01) — FREESTANDING HSPU is now a track of the HSPU
-- quest (push). WALL = hspu.1–6 (unchanged); at 5 Wall HSPU it splits into
-- FREESTANDING = hspu.7 Bent Arm Press + hspu.8–15 (the old fs_hspu.1–8).
-- Moves everyone's progress + loadout so nobody loses a step.
-- Paste into the Supabase SQL editor. Safe to run twice.
-- ─────────────────────────────────────────────────────────────────────────────

begin;

-- 1. Steps: fs_hspu.N → hspu.(N+7)
insert into public.skill_draft_progress (player_id, node_id, done_at)
select player_id, 'hspu.' || (split_part(node_id, '.', 2)::int + 7), done_at
from public.skill_draft_progress
where node_id like 'fs_hspu.%'
on conflict (player_id, node_id) do nothing;

-- 2. Anyone with freestanding steps gets the path into them: wall 1–4
--    (the split point) + Bent Arm Press — otherwise the app prunes them.
insert into public.skill_draft_progress (player_id, node_id)
select distinct p.player_id, n.node_id
from public.skill_draft_progress p
cross join (values ('hspu.1'), ('hspu.2'), ('hspu.3'), ('hspu.4'), ('hspu.7')) as n(node_id)
where p.node_id like 'fs_hspu.%'
on conflict (player_id, node_id) do nothing;

delete from public.skill_draft_progress where node_id like 'fs_hspu.%';

-- 3. Loadout: fs_hspu slot → hspu (drop it if they already hold hspu)
delete from public.skill_draft_loadout l
where l.quest_id = 'fs_hspu'
  and exists (select 1 from public.skill_draft_loadout h
              where h.player_id = l.player_id and h.quest_id = 'hspu');
update public.skill_draft_loadout set quest_id = 'hspu' where quest_id = 'fs_hspu';

-- 4. Library tags
update public.exercises_gallery          set skill = 'hspu' where skill = 'fs_hspu';
update public.gallery_example_workouts   set skill = 'hspu' where skill = 'fs_hspu';
update public.gallery_blocks             set skill = 'hspu' where skill = 'fs_hspu';

commit;
