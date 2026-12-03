import { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PillButton from './PillButton';
import { supabase } from '../lib/supabase';
import { openStep, nextStep, completeStep } from '../lib/onboardingFlow';

// The "keep going" button of the onboarding session. Renders when the screen
// was opened as part of the flow (route.params.onboarding) — or, for a screen
// that IS the start of onboarding wherever it's opened from (the Skills
// onboarding roster), when the screen passes `step` + `playerId` itself.
export default function OnboardingNext({ navigation, route, step, playerId }) {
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

  return (
    <View style={styles.bar} pointerEvents="box-none">
      <PillButton
        label={next ? `DONE · NEXT: ${next.label} ›` : 'FINISH ONBOARDING ✓'}
        variant="solid" tone="gold" size="md"
        loading={busy} onPress={go}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: 18, paddingTop: 10, paddingBottom: 14,
    borderTopWidth: 1, borderTopColor: '#1A3A5C', backgroundColor: 'rgba(5,9,18,0.96)',
  },
});
