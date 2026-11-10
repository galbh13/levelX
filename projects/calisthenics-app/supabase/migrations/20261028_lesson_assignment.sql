-- LESSON ASSIGNMENT — an assignment for one video, not just the whole set (2026-10-28)
-- ─────────────────────────────────────────────────────────────────────────────
-- 20261028_module_assignment.sql gave each module (`tutorials`) one assignment,
-- read at the very END, under the lesson list. This adds an optional one per
-- LESSON (`tutorial_videos`), read right under that video while it plays. Both
-- are used: the per-lesson ones along the way, the module one at the end.
--
-- The coach writes it on EDIT MODULE → a video's ▾ → ASSIGNMENT FOR THIS VIDEO.
-- No new policy: the existing tutorial_videos RLS already makes it admin-write,
-- player-read. Run on the live Supabase.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.tutorial_videos
  add column if not exists assignment text;
