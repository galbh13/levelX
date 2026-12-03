import { ONBOARDING_STEPS, fetchEnvironment, saveEnvironment } from './playerEnvironment';

// ─── ONBOARDING FLOW (Gal, 2026-12-03) ───────────────────────────────────────
// The Manage Player checklist opens each step with `onboarding: { key, player }`
// in the route params. Every step screen then shows <OnboardingNext/>: one
// button that ticks the step and REPLACES the screen with the next step, so the
// coach walks the whole session without bouncing back to the checklist. The
// last step finishes and returns to Manage Player.

const ROUTE = {
  skills:      ['SkillOnboarding',  (p) => ({ playerId: p?.id })],
  environment: ['PlayerEnvironment', (p) => ({ player: p })],
  nutrition:   ['Nutrition',         (p) => ({ studentId: p?.id })],
  checkup:     ['PlayerCheckup',     (p) => ({ player: p })],
  workout:     ['WorkoutsList',      (p) => ({ studentId: p?.id })],
};

export function openStep(navigation, key, player, { replace = false } = {}) {
  const r = ROUTE[key];
  if (!r) return;
  const [name, params] = r;
  const all = { ...params(player), onboarding: { key, player } };
  if (replace && navigation.replace) navigation.replace(name, all);
  else navigation.navigate(name, all);
}

export function nextStep(key) {
  const i = ONBOARDING_STEPS.findIndex(s => s.key === key);
  return i >= 0 ? ONBOARDING_STEPS[i + 1] ?? null : null;
}

// Tick one step, keeping the others as they are.
export async function completeStep(playerId, key) {
  const row = await fetchEnvironment(playerId);
  await saveEnvironment(playerId, { onboarding: { ...(row?.onboarding ?? {}), [key]: true } });
}
