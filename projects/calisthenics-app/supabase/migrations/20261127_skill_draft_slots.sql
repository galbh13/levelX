-- SKILL LIBRARY draft — quest slots: a player's quest is LIVE ('active') in its
-- slot or set aside ('archived'). Additive; admin-only table from
-- 20261127_skill_draft_loadout.sql. Existing rows become 'active'.
alter table public.skill_draft_loadout
  add column if not exists status text not null default 'active'
  check (status in ('active', 'archived'));
