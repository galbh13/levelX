import { supabase } from './supabase';

// ─── Player ENVIRONMENT (2026-12-02) ─────────────────────────────────────────
// The coach's private onboarding notes on a player + the onboarding checklist.
// Table `player_environment` (migration 20261202_checkup_global_and_environment.sql),
// admin-only RLS — players never read it.

export const ENV_FIELDS = [
  { key: 'equipment', label: 'EQUIPMENT',              hint: 'Bar, rings, parallettes, weights, home / gym…' },
  { key: 'training',  label: 'WORKOUT TYPES · GOALS',  hint: 'What they want to train and why.' },
  { key: 'schedule',  label: 'SCHEDULE',               hint: 'Days, times, session length.' },
  { key: 'injuries',  label: 'INJURIES · LIMITATIONS', hint: 'Anything to train around.' },
  { key: 'notes',     label: 'ONBOARDING NOTES',       hint: 'Everything else from the call.' },
];

// The onboarding session, in order. `route` is where each step is done.
export const ONBOARDING_STEPS = [
  { key: 'skills',      label: 'SKILLS ONBOARDING' },
  { key: 'environment', label: 'ENVIRONMENT' },
  { key: 'nutrition',   label: 'NUTRITION' },
  { key: 'checkup',     label: 'CHECK-UP EXERCISES' },
  { key: 'workout',     label: 'WORKOUT' },
];

export async function fetchEnvironment(playerId) {
  if (!playerId) return null;
  const { data, error } = await supabase
    .from('player_environment')
    .select('*')
    .eq('player_id', playerId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export async function saveEnvironment(playerId, patch) {
  const { data, error } = await supabase
    .from('player_environment')
    .upsert({ player_id: playerId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'player_id' })
    .select()
    .single();
  if (error) throw error;
  return data;
}
