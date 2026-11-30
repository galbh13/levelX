import { Platform } from 'react-native';

// ─── NEW SKILL SYSTEM — the cut-over switch (Gal, 2026-11-30) ────────────────
// The player's Skills tab, Home rank card and guided-tour SKILLS steps follow this:
//   'off'    → the old class / quest-tree system everywhere
//   'native' → TEST: the APK (iOS/Android) gets the new system; the WEB app
//              (levelx.expo.app — auto-deployed every turn) stays on the old one.
//              Publish OTA to the `preview` branch ONLY while testing.
//   'on'     → everyone (web + APK + Play). Run the reset SQL first
//              (supabase/migrations/20261130_skill_cutover_reset.sql).
export const NEW_SKILLS = 'on';   // LIVE for everyone since 2026-11-30 (Gal: go)

export const newSkillsLive =
  NEW_SKILLS === 'on' || (NEW_SKILLS === 'native' && Platform.OS !== 'web');
