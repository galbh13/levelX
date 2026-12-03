import { useState } from 'react';
import PillButton from './PillButton';
import { supabase } from '../lib/supabase';
import { openStep, nextStep, completeStep } from '../lib/onboardingFlow';

// The "keep going" button of the onboarding session. Renders when the screen
// was opened as part of the flow (route.params.onboarding) — or, for a screen
// that IS the start of onboarding wherever it's opened from (the Skills
// onboarding roster), when the screen passes `step` + `playerId` itself.
export default function OnboardingNext({ navigation, route, step, playerId, style }) {
  const ob = route?.params?.onboarding ?? (step && playerId ? { key: step, player: { id: playerId } } : null);
  const [busy, setBusy] = useState(false);
  if (!ob?.key || !ob.player?.id) return null;
  const next = nextStep(ob.key);

  async function go() {
    if (busy) return;
    setBusy(true);
    try { await completeStep(ob.player.id, ob.key); }
    catch (e) { console.warn('[onboarding] tick:', e?.message ?? e); }
    // Screens down the line want the whole profile row (name, class…).
    let player = ob.player;
    if (!player.full_name) {
      const { data } = await supabase.from('profiles').select('*').eq('id', player.id).maybeSingle();
      if (data) player = data;
    }
    setBusy(false);
    if (next) openStep(navigation, next.key, player, { replace: true });
    else navigation.goBack();
  }

  // The mirror of the header's ← BACK pill: same size, same look, top right.
  return (
    <PillButton
      label={next ? 'NEXT →' : 'FINISH ✓'}
      size="sm" tone={next ? 'accent' : 'gold'}
      loading={busy} onPress={go}
      style={style}
    />
  );
}
