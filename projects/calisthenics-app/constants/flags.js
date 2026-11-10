// ── Release flags ────────────────────────────────────────────────────────────
// Small switches that decide whether a finished-enough feature is visible to
// players. They live here (and not next to one screen) because the same switch
// now gates the SAME feature from more than one place.

// The guided walkthrough (components/GuidedTour). It is silenced for the Play
// Store release — the tour itself isn't finished, so nothing should be able to
// start it. Flipping this to `true` brings back HomeScreen's TUTORIAL pill.
// (The PROFILE tab's TUTORIAL node used to be the second entry point; since
// 2026-10-06 it opens the coach's VIDEO tutorials instead and is always live.)
// The tour machinery (GuidedTour, TourContext, the tour targets) is untouched.
export const TUTORIAL_ENABLED = false;
