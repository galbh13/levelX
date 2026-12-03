import { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import PillButton from './PillButton';
import { openStep, nextStep, completeStep } from '../lib/onboardingFlow';

// The "keep going" button of the onboarding session. Renders ONLY when the
// screen was opened from the Manage Player checklist (route.params.onboarding),
// so the same screens opened any other way look exactly as before.
export default function OnboardingNext({ navigation, route }) {
  const ob = route?.params?.onboarding;
  const [busy, setBusy] = useState(false);
  if (!ob?.key) return null;
  const next = nextStep(ob.key);

  async function go() {
    if (busy) return;
    setBusy(true);
    try { await completeStep(ob.player?.id, ob.key); }
    catch (e) { console.warn('[onboarding] tick:', e?.message ?? e); }
    setBusy(false);
    if (next) openStep(navigation, next.key, ob.player, { replace: true });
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
