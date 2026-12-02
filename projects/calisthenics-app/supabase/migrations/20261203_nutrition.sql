-- NUTRITION (Gal, 2026-12-03)
-- Profile tab → NUTRITION. The coach sets each player's daily targets; the
-- player gets a ready-made AI prompt with those numbers (one-tap COPY) and logs
-- a weekly check-in: current weight + one body photo.
-- Height / weight themselves stay on profiles (height_cm / weight_kg) with their
-- history in profile_body_stat_history — a check-in writes the weight there too.

-- ── Daily targets, one row per player ────────────────────────────────────────
create table if not exists public.nutrition_targets (
  student_id uuid primary key references public.profiles(id) on delete cascade,
  calories   int,
  protein    int,
  carbs      int,
  fat        int,
  updated_at timestamptz not null default now()
);
alter table public.nutrition_targets enable row level security;
drop policy if exists nutrition_targets_read on public.nutrition_targets;
create policy nutrition_targets_read on public.nutrition_targets
  for select using (auth.uid() = student_id or public.is_admin());
drop policy if exists nutrition_targets_admin on public.nutrition_targets;
create policy nutrition_targets_admin on public.nutrition_targets
  for all using (public.is_admin()) with check (public.is_admin());

-- ── Weekly check-ins: weight + photo ─────────────────────────────────────────
create table if not exists public.body_checkins (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  weight_kg   numeric(5,1),
  photo_path  text            -- object path in the PRIVATE body-photos bucket
);
create index if not exists body_checkins_student_idx on public.body_checkins(student_id, created_at desc);
alter table public.body_checkins enable row level security;
drop policy if exists body_checkins_own on public.body_checkins;
create policy body_checkins_own on public.body_checkins
  for all using (auth.uid() = student_id or public.is_admin())
  with check (auth.uid() = student_id or public.is_admin());

-- ── Private bucket for body photos (never public: signed URLs only) ─────────
insert into storage.buckets (id, name, public, file_size_limit)
values ('body-photos', 'body-photos', false, 15728640)
on conflict (id) do update set public = false;

-- files live under <player id>/... — the player (and the coach) only
drop policy if exists body_photos_rw on storage.objects;
create policy body_photos_rw on storage.objects
  for all using (
    bucket_id = 'body-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  ) with check (
    bucket_id = 'body-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

select 'ok' as nutrition_migration;
