-- ─────────────────────────────────────────────────────────────────────────────
-- SKILL LIBRARY — throw-away TEST tables for the 4-branch character builder.
--
-- Purely ADDITIVE: two new tables, nothing existing is touched, and RLS lets
-- ONLY the admin read or write them — players (store builds) never see a row.
-- The catalog itself stays in code (lib/skillLibrary.js); these tables only hold
-- which steps a test player has done and which quests they have their eye on.
--
-- node_id  = '<quest id>.<step n>'  e.g. 'push_up.3'
-- quest_id = '<quest id>'           e.g. 'dips'
--
-- At the real cut-over these get replaced by the final schema; to remove the
-- draft entirely:  drop table public.skill_draft_eye, public.skill_draft_progress;
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.skill_draft_progress (
  player_id uuid not null references public.profiles(id) on delete cascade,
  node_id   text not null,
  done_at   timestamptz not null default now(),
  primary key (player_id, node_id)
);

create table if not exists public.skill_draft_eye (
  player_id uuid not null references public.profiles(id) on delete cascade,
  quest_id  text not null,
  set_at    timestamptz not null default now(),
  primary key (player_id, quest_id)
);

alter table public.skill_draft_progress enable row level security;
alter table public.skill_draft_eye      enable row level security;

drop policy if exists "admin all skill draft progress" on public.skill_draft_progress;
create policy "admin all skill draft progress"
  on public.skill_draft_progress for all
  using ( public.is_admin() ) with check ( public.is_admin() );

drop policy if exists "admin all skill draft eye" on public.skill_draft_eye;
create policy "admin all skill draft eye"
  on public.skill_draft_eye for all
  using ( public.is_admin() ) with check ( public.is_admin() );
