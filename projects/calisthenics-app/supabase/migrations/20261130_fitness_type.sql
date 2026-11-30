-- ─────────────────────────────────────────────────────────────────────────────
-- FITNESS type (Gal, 2026-11-30) — ready-made programs that mix branches
-- (push-ups + pull-ups + legs…) for people who want to get fit. Sorted by GOAL
-- (beginner / get_fit / endurance / strength_base, stored in `skill`).
-- Run AFTER 20261130_types_skills_blocks.sql. Paste into the Supabase SQL editor.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.gallery_example_workouts drop constraint if exists gallery_example_workouts_category_check;
alter table public.gallery_example_workouts add constraint gallery_example_workouts_category_check
  check (category in ('main','side','handstand','accessory','legs','imaginary','dynamic',
                      'pull','push','balance','function','fitness'));

alter table public.workouts drop constraint if exists workouts_category_check;
alter table public.workouts add constraint workouts_category_check
  check (category is null or category in ('main','side','handstand','accessory','legs','imaginary','dynamic',
                                          'pull','push','balance','function','fitness'));
