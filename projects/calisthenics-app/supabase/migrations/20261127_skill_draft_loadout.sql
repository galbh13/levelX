-- SKILL LIBRARY draft — which library quests the coach gave a test player.
-- Additive, admin-only like the other skill_draft_* tables (20261127_skill_draft.sql).
create table if not exists public.skill_draft_loadout (
  player_id uuid not null references public.profiles(id) on delete cascade,
  quest_id  text not null,
  set_at    timestamptz not null default now(),
  primary key (player_id, quest_id)
);

alter table public.skill_draft_loadout enable row level security;

drop policy if exists "admin all skill draft loadout" on public.skill_draft_loadout;
create policy "admin all skill draft loadout"
  on public.skill_draft_loadout for all
  using ( public.is_admin() ) with check ( public.is_admin() );
