-- ─────────────────────────────────────────────────────────────────────────────
-- NEW SKILL SYSTEM — let PLAYERS use their own skill rows (Gal, 2026-11-30).
--
-- Until now skill_draft_progress / skill_draft_loadout were admin-only (test
-- tables). The new Skills tab (lib/skillSystem.js) runs on them for real, so a
-- player may read and write ONLY their own rows (player_id = auth.uid()).
-- The admin policies stay as they are. Purely additive — safe to run any time;
-- players only see it once the app's switch is on for them.
-- Paste into the Supabase SQL editor and run.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy if exists "player own skill progress" on public.skill_draft_progress;
create policy "player own skill progress"
  on public.skill_draft_progress for all
  using ( player_id = auth.uid() ) with check ( player_id = auth.uid() );

drop policy if exists "player own skill loadout" on public.skill_draft_loadout;
create policy "player own skill loadout"
  on public.skill_draft_loadout for all
  using ( player_id = auth.uid() ) with check ( player_id = auth.uid() );
