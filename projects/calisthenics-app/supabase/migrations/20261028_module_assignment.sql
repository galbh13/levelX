-- MODULE ASSIGNMENT — the coach's free text under a module's videos (2026-10-28)
-- ─────────────────────────────────────────────────────────────────────────────
-- Each MODULE (a row of `tutorials`) gets one long free-text field the coach
-- writes anything into: homework, questions to answer, an assignment to do
-- after watching. The player reads it at the BOTTOM of the module screen
-- (TutorialScreen), under the lesson list; the coach writes it on EDIT MODULE
-- (AdminTutorialEditScreen → ASSIGNMENT).
--
-- No new policy: "admin all tutorials" already lets only the admin write the
-- row, and "read published tutorials" lets players read it. Run on the live
-- Supabase.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.tutorials
  add column if not exists assignment text;
