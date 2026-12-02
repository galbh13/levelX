-- Check-up v2 + player ENVIRONMENT + Monday default (2026-12-02)
-- ─────────────────────────────────────────────────────────────────────────────
-- 1. PART 1 QUESTIONS are GLOBAL: one set (class_id NULL AND player_id NULL)
--    every player gets. A player may also have EXTRA questions of their own.
-- 2. PART 2 EXERCISES are PER PLAYER only (player_id rows). A new player starts
--    with none — the coach writes them in the onboarding session.
--    Existing players keep what they had (their class exercises are copied onto
--    them below), so nobody's check-up changes.
-- 3. New players' check-up day defaults to MONDAY (1).
-- 4. player_environment — the coach's private onboarding notes + checklist.
-- Safe to run twice.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── 1. allow GLOBAL rows (no class, no player) — questions only ─────────────
alter table public.checkup_template_items drop constraint if exists checkup_item_scope;
alter table public.checkup_template_items
  add constraint checkup_item_scope check (not (class_id is not null and player_id is not null));

alter table public.checkup_template_items drop constraint if exists checkup_item_global_question;
alter table public.checkup_template_items
  add constraint checkup_item_global_question
  check (class_id is not null or player_id is not null or part = 'question');

-- Players read global + class rows + their own rows.
drop policy if exists "read checkup template items" on public.checkup_template_items;
create policy "read checkup template items"
  on public.checkup_template_items for select to authenticated
  using ( player_id is null or player_id = auth.uid() );

-- ── Seed the global questions from Handstand I (else the class with most) ───
with src as (
  select i.class_id
  from public.checkup_template_items i
  join public.classes c on c.id = i.class_id
  where i.part = 'question'
  group by i.class_id, c.name
  order by (lower(trim(c.name)) = 'handstand i') desc, count(*) desc
  limit 1
)
insert into public.checkup_template_items (class_id, player_id, part, prompt, order_index)
select null, null, 'question', i.prompt, i.order_index
from public.checkup_template_items i
join src on src.class_id = i.class_id
where i.part = 'question'
  and not exists (
    select 1 from public.checkup_template_items g
    where g.class_id is null and g.player_id is null
  );

-- ── 2. existing players: copy their class exercises onto them ───────────────
-- Only players with NO rows of their own (customized players keep theirs).
insert into public.checkup_template_items (player_id, part, prompt, video_url, description, order_index)
select p.id, 'exercise', i.prompt, i.video_url, i.description, i.order_index
from public.profiles p
join public.checkup_template_items i on i.class_id = p.class_id and i.part = 'exercise'
where p.role = 'player'
  and not exists (select 1 from public.checkup_template_items o where o.player_id = p.id);

-- Personal question rows that are just COPIES of a standard question go —
-- the global set covers them. Anything else stays as that player's extra.
delete from public.checkup_template_items pq
where pq.player_id is not null
  and pq.part = 'question'
  and exists (
    select 1 from public.checkup_template_items s
    where s.player_id is null and s.part = 'question'
      and lower(regexp_replace(trim(s.prompt), '\s+', ' ', 'g'))
        = lower(regexp_replace(trim(pq.prompt), '\s+', ' ', 'g'))
  );

-- ── 3. Monday by default for new players ────────────────────────────────────
alter table public.profiles alter column checkup_day set default 1;

-- ── 4. player_environment — coach-only onboarding notes ─────────────────────
create table if not exists public.player_environment (
  player_id   uuid primary key references public.profiles(id) on delete cascade,
  equipment   text,
  training    text,          -- workout types / goals
  schedule    text,          -- days, times, session length
  injuries    text,          -- injuries / limitations
  notes       text,          -- free onboarding notes
  onboarding  jsonb not null default '{}'::jsonb,   -- checklist ticks {skills,environment,checkup,workout}
  updated_at  timestamptz not null default now()
);

alter table public.player_environment enable row level security;

drop policy if exists "admin all player environment" on public.player_environment;
create policy "admin all player environment"
  on public.player_environment for all to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );
