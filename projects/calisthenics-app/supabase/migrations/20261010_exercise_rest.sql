-- REST between sets, per exercise.
-- ─────────────────────────────────────────────────────────────────────────────
-- Free text, same as `sets`/`reps`: "90" (read as seconds), "90s", "2 min",
-- "1-2 min". Null/empty = the app default (60-90s, DEFAULT_REST in lib/workouts.js).
-- Gallery templates carry it inside their `exercises` JSON — no column needed.
-- Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

alter table exercises add column if not exists rest text;

notify pgrst, 'reload schema';
