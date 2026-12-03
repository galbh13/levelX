import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, Platform } from 'react-native';
import { F } from '../constants/fonts';
import { C } from '../constants/colors';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import OnboardingNext from '../components/OnboardingNext';
import { ENV_FIELDS, fetchEnvironment, saveEnvironment } from '../lib/playerEnvironment';

// ─── ENVIRONMENT — the coach's private notes on a player (2026-12-02) ─────────
// Filled in the onboarding call (equipment, what they train, schedule, injuries,
// free notes) and kept up to date after. Admin only — the player never sees it.
// Reached from Manage Player (ENVIRONMENT tile + the onboarding checklist).
export default function PlayerEnvironmentScreen({ navigation, route }) {
  const player = route.params?.player ?? null;
  const [draft, setDraft] = useState({});
  const [saved, setSaved] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [focus, setFocus] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const row = await fetchEnvironment(player?.id);
        const vals = Object.fromEntries(ENV_FIELDS.map(f => [f.key, row?.[f.key] ?? '']));
        setDraft(vals); setSaved(vals);
      } catch (e) {
        console.error('[PlayerEnvironmentScreen] load:', e);
        setMsg('Could not load — has the 2026-12-02 migration been run?');
      }
      setLoading(false);
    })();
  }, [player?.id]);

  const dirty = ENV_FIELDS.some(f => (draft[f.key] ?? '') !== (saved[f.key] ?? ''));

  async function save() {
    if (!dirty || saving) return;
    setSaving(true); setMsg('');
    try {
      const patch = Object.fromEntries(ENV_FIELDS.map(f => [f.key, (draft[f.key] ?? '').trim() || null]));
      await saveEnvironment(player.id, patch);
      setSaved(draft);
      setMsg('Saved ✓');
    } catch (e) {
      console.error('[PlayerEnvironmentScreen] save:', e);
      setMsg(e?.message || 'Could not save — try again.');
    }
    setSaving(false);
  }

  return (
    <ScreenFrame fill ready={!loading}>
      <View style={styles.card}>
        <ScreenHeader
          title="ENVIRONMENT"
          onBack={() => navigation.goBack()}
          right={<OnboardingNext navigation={navigation} route={route} />}
        />
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.who}>{(player?.full_name || 'PLAYER').toUpperCase()} · ONLY YOU SEE THIS</Text>

          {ENV_FIELDS.map(f => (
            <View key={f.key} style={styles.field}>
              <Text style={styles.label}>{f.label}</Text>
              <TextInput
                value={draft[f.key] ?? ''}
                onChangeText={t => { setDraft(d => ({ ...d, [f.key]: t })); setMsg(''); }}
                placeholder={f.hint}
                placeholderTextColor={C.textMuted}
                multiline
                editable={!loading}
                onFocus={() => setFocus(f.key)}
                onBlur={() => setFocus(null)}
                style={[styles.input, f.key === 'notes' && styles.inputTall, focus === f.key && styles.inputFocus]}
              />
            </View>
          ))}

          <PillButton
            label={saving ? 'SAVING…' : dirty ? 'SAVE' : 'SAVED'}
            onPress={save}
            loading={saving}
            disabled={!dirty}
            variant="solid"
            tone="green"
            size="md"
            style={{ marginTop: 8 }}
          />
          {!!msg && <Text style={styles.msg}>{msg}</Text>}
        </ScrollView>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 48 },
  who: { fontFamily: F.heading, fontSize: 13, color: C.iceGlow, letterSpacing: 2, marginBottom: 20 },
  field: { marginBottom: 18 },
  label: { fontFamily: F.heading, fontSize: 13, color: C.text, letterSpacing: 2, marginBottom: 8 },
  input: {
    fontFamily: F.body, fontSize: 15, color: C.text, lineHeight: 21,
    backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.lockedBorder,
    borderRadius: 22, paddingHorizontal: 16, paddingVertical: 12,
    minHeight: 64, textAlignVertical: 'top',
    ...(Platform.OS === 'web' ? { outlineStyle: 'none' } : null),
  },
  inputTall: { minHeight: 140 },
  inputFocus: { borderColor: C.iceGlow },
  msg: { fontFamily: F.bodyMed, fontSize: 13, color: C.textMuted, letterSpacing: 0.5, marginTop: 12 },
});
