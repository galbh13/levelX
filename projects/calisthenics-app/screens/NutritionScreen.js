import { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, ActivityIndicator, Image,
  Platform, Pressable, Share, KeyboardAvoidingView, Linking,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { F } from '../constants/fonts';
import { supabase } from '../lib/supabase';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import { fetchPlayerStats, savePlayerStats } from '../lib/profile';
import {
  MACROS, fetchTargets, saveTargets, hasTargets, buildPrompt,
  fetchCheckins, addCheckin, checkinDueIn,
  ACTIVITY, PROTEIN_PER_KG, FAT_PER_KG, maintenanceCalories, splitMacros, ageFrom,
} from '../lib/nutrition';

// ─── NUTRITION (Gal, 2026-12-03) ─────────────────────────────────────────────
// Profile tab → NUTRITION. Same two-jobs split as the GAME PLAN screen: no
// param = the player's own page; a `studentId` = the coach, who sets the
// daily targets here. The player copies the prompt into their AI and logs a
// weekly check-in (weight + photo). Data: lib/nutrition.js.

const JADE = '#3BE8A0';
const JADE_EDGE = '#1d5a44';
const P = { panel: '#070D1A', deep: '#060B16', border: '#1A3A5C', text: '#E8F4FF', soft: '#7F9AB5', muted: '#4A6A8A' };

// Clipboard: expo-clipboard ships in the NEXT store build. Older binaries don't
// have it, so it's loaded guarded and the share sheet (which has "Copy" and
// every AI app) stands in.
let Clipboard = null;
try {
  // eslint-disable-next-line global-require
  const { requireOptionalNativeModule } = require('expo-modules-core');
  if (Platform.OS === 'web' || requireOptionalNativeModule('ExpoClipboard')) {
    Clipboard = require('expo-clipboard');
  }
} catch { Clipboard = null; }

const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase();

export default function NutritionScreen({ navigation, route }) {
  const viewedId = route?.params?.studentId ?? null;
  const adminView = !!viewedId;

  const [playerId, setPlayerId] = useState(viewedId);
  const [playerName, setPlayerName] = useState(null);
  const [loading, setLoading] = useState(true);
  const [targets, setTargets] = useState(null);
  const [draft, setDraft] = useState({});
  const [savingTargets, setSavingTargets] = useState(false);
  const [stats, setStats] = useState({ heightCm: '', weightKg: '' });
  const [checkins, setCheckins] = useState([]);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');

  // coach calculator
  const [calc, setCalc] = useState({ sex: 'm', age: '', heightCm: '', weightKg: '', activity: 1.55, pk: null, fk: null });
  const setC = (patch) => setCalc(c => ({ ...c, ...patch }));
  const maintenance = maintenanceCalories(calc);
  // ONE set of targets: calories / protein / fat are the coach's (typed, or
  // filled from a g/kg chip); CARBS is always what the calories leave over.
  const carbsLeft = (() => {
    const c = Number(draft.calories), p = Number(draft.protein || 0), f = Number(draft.fat || 0);
    if (!draft.calories || !Number.isFinite(c)) return null;
    return Math.max(0, Math.round((c - p * 4 - f * 9) / 4));
  })();
  const setD = (patch) => setDraft(d => ({ ...d, ...patch }));
  const perKg = (k) => { const w = Number(String(calc.weightKg).replace(',', '.')); return w > 0 ? String(Math.round(w * k)) : ''; };

  // check-in form
  const [formOpen, setFormOpen] = useState(false);
  const [weight, setWeight] = useState('');
  const [photo, setPhoto] = useState(null);
  const [savingCheckin, setSavingCheckin] = useState(false);

  const load = useCallback(async () => {
    let id = viewedId;
    if (!id) {
      const { data: { user } } = await supabase.auth.getUser();
      id = user?.id ?? null;
    }
    setPlayerId(id);
    if (!id) return;
    let birthday = null;
    if (adminView) {
      const { data: p } = await supabase.from('profiles').select('full_name').eq('id', id).maybeSingle();
      setPlayerName(p?.full_name ?? null);
      // separate query: a drifted column must not take the name down with it
      const { data: b } = await supabase.from('profiles').select('birthday').eq('id', id).maybeSingle();
      birthday = b?.birthday ?? null;
    }
    const [t, s, c] = await Promise.all([fetchTargets(id), fetchPlayerStats(id), fetchCheckins(id)]);
    // Calculator starts from what we already know about the player.
    setCalc(prev => ({
      ...prev,
      age: prev.age || ageFrom(birthday),
      heightCm: prev.heightCm || s.heightCm,
      weightKg: prev.weightKg || s.weightKg,
    }));
    setTargets(t);
    setDraft(Object.fromEntries(MACROS.map(m => [m.key, t?.[m.key] != null ? String(t[m.key]) : ''])));
    setStats(s);
    setCheckins(c);
  }, [viewedId, adminView]);

  useEffect(() => { load().finally(() => setLoading(false)); }, [load]);

  // A picked g/kg chip follows the weight if the coach edits it afterwards.
  useEffect(() => {
    if (calc.pk) setD({ protein: perKg(calc.pk) });
    if (calc.fk) setD({ fat: perKg(calc.fk) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calc.weightKg]);

  async function onSaveTargets(values = { ...draft, carbs: carbsLeft == null ? '' : String(carbsLeft) }) {
    setSavingTargets(true); setMsg('');
    try {
      const saved = await saveTargets(playerId, values);
      // Height / weight typed in the calculator become the player's stats too
      // (one place for the numbers — the Player Card shows the same ones).
      if (adminView && (calc.heightCm !== stats.heightCm || calc.weightKg !== stats.weightKg)) {
        try { setStats(await savePlayerStats(playerId, { heightCm: calc.heightCm, weightKg: calc.weightKg })); }
        catch (e) { console.warn('[Nutrition] stats:', e.message); }
      }
      setTargets(saved);
      setDraft(Object.fromEntries(MACROS.map(m => [m.key, saved[m.key] != null ? String(saved[m.key]) : ''])));
      setMsg('Saved.');
    } catch (e) { setMsg(e.message); }
    setSavingTargets(false);
  }

  async function onCopy() {
    const text = buildPrompt(targets);
    try {
      if (Clipboard) {
        await Clipboard.setStringAsync(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else {
        await Share.share({ message: text });
      }
    } catch (e) { setMsg('Could not copy — long-press the text to copy it.'); }
  }

  async function pick(camera) {
    try {
      const perm = camera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') { setMsg('Allow access to add a photo.'); return; }
      const opts = { mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.7 };
      const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (!res.canceled && res.assets?.[0]) setPhoto(res.assets[0]);
    } catch (e) { setMsg(e.message ?? 'Could not open the camera.'); }
  }

  async function onSaveCheckin() {
    setSavingCheckin(true); setMsg('');
    try {
      await addCheckin(playerId, { weightKg: weight.trim(), asset: photo });
      setFormOpen(false); setWeight(''); setPhoto(null);
      await load();
    } catch (e) { setMsg(e.message); }
    setSavingCheckin(false);
  }

  const dueIn = checkinDueIn(checkins);
  const ready = hasTargets(targets);

  return (
    <ScreenFrame fill ready={!loading}>
      <View style={styles.card}>
        <ScreenHeader
          title="NUTRITION"
          subtitle={adminView ? (playerName || undefined) : undefined}
          onBack={() => navigation.goBack()}
          titleStyle={{ color: JADE }}
          backTone={JADE}
        />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={JADE} /></View>
          ) : (
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

              {/* ── CALCULATOR (coach only) ── */}
              {adminView && (
                <>
                  <Text style={styles.tag}>CALCULATOR</Text>
                  <View style={styles.calc}>
                    <View style={styles.row}>
                      {[['m', 'MALE'], ['f', 'FEMALE']].map(([k, l]) => (
                        <Chip key={k} label={l} on={calc.sex === k} onPress={() => setC({ sex: k })} />
                      ))}
                    </View>
                    <View style={styles.row}>
                      <Field label="AGE" value={calc.age} onChange={v => setC({ age: v })} />
                      <Field label="HEIGHT CM" value={calc.heightCm} onChange={v => setC({ heightCm: v })} />
                      <Field label="WEIGHT KG" value={calc.weightKg} onChange={v => setC({ weightKg: v })} decimal />
                    </View>
                    <View style={styles.row}>
                      {ACTIVITY.map(a => (
                        <Chip key={a.k} label={a.l} on={calc.activity === a.k} onPress={() => setC({ activity: a.k })} />
                      ))}
                    </View>
                    <Pressable
                      style={styles.maint}
                      disabled={!maintenance}
                      onPress={() => setD({ calories: String(maintenance) })}
                    >
                      <Text style={styles.macroLabel}>MAINTENANCE</Text>
                      <Text style={styles.maintValue}>{maintenance ? `${maintenance} kcal` : '—'}</Text>
                      {!!maintenance && <Text style={styles.maintHint}>tap to use</Text>}
                    </Pressable>

                    {/* THE TARGETS — calories / protein / fat are yours (type them,
                        or tap a g/kg chip); carbs fill in from what's left. */}
                    <View style={styles.macroRow}>
                      {[['calories', 'CALORIES', 'kcal'], ['protein', 'PROTEIN', 'g']].map(([k, l, u]) => (
                        <View key={k} style={styles.macro}>
                          <Text style={styles.macroLabel}>{l}</Text>
                          <TextInput
                            value={draft[k] ?? ''}
                            onChangeText={v => { setD({ [k]: v.replace(/[^0-9]/g, '') }); if (k === 'protein') setC({ pk: null }); }}
                            keyboardType="number-pad" placeholder="—" placeholderTextColor={P.muted}
                            style={styles.macroInput}
                          />
                          <Text style={styles.macroUnit}>{u}</Text>
                        </View>
                      ))}
                    </View>
                    <View style={styles.row}>
                      {PROTEIN_PER_KG.map(v => (
                        <Chip key={v} label={`${v} g/kg`} on={calc.pk === v}
                          onPress={() => { setC({ pk: v }); setD({ protein: perKg(v) }); }} />
                      ))}
                    </View>
                    <View style={styles.macroRow}>
                      <View style={styles.macro}>
                        <Text style={styles.macroLabel}>FAT</Text>
                        <TextInput
                          value={draft.fat ?? ''}
                          onChangeText={v => { setD({ fat: v.replace(/[^0-9]/g, '') }); setC({ fk: null }); }}
                          keyboardType="number-pad" placeholder="—" placeholderTextColor={P.muted}
                          style={styles.macroInput}
                        />
                        <Text style={styles.macroUnit}>g</Text>
                      </View>
                      <View style={[styles.macro, styles.macroAuto]}>
                        <Text style={styles.macroLabel}>CARBS</Text>
                        <Text style={[styles.macroValue, { color: JADE }]}>{carbsLeft ?? '—'}</Text>
                        <Text style={styles.macroUnit}>g</Text>
                      </View>
                    </View>
                    <View style={styles.row}>
                      {FAT_PER_KG.map(v => (
                        <Chip key={v} label={`${v} g/kg`} on={calc.fk === v}
                          onPress={() => { setC({ fk: v }); setD({ fat: perKg(v) }); }} />
                      ))}
                    </View>
                    <PillButton
                      label="SAVE TARGETS" variant="solid" tone={JADE} size="md"
                      disabled={!draft.calories} loading={savingTargets}
                      onPress={() => onSaveTargets()}
                      style={styles.block}
                    />
                  </View>
                </>
              )}

              {/* ── DAILY TARGETS (player) ── */}
              {!adminView && (
                <>
                  <Text style={styles.tag}>DAILY TARGETS</Text>
                  <View style={styles.macroRow}>
                    {MACROS.map(m => (
                      <View key={m.key} style={styles.macro}>
                        <Text style={styles.macroLabel}>{m.label}</Text>
                        <Text style={styles.macroValue}>{targets?.[m.key] ?? '—'}</Text>
                        <Text style={styles.macroUnit}>{m.unit}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}

              {/* ── THE PROMPT ── */}
              {ready ? (
                <>
                  <Text style={styles.tag}>YOUR AI PROMPT</Text>
                  <View style={styles.promptBox}>
                    <Text selectable style={styles.promptText}>{buildPrompt(targets)}</Text>
                  </View>
                  <PillButton
                    label={copied ? '✓ COPIED' : 'COPY PROMPT'}
                    variant="solid" tone={JADE} size="md"
                    onPress={onCopy} style={styles.block}
                  />
                </>
              ) : !adminView && (
                <Text style={styles.empty}>Your coach will set your targets soon.</Text>
              )}

              {/* ── BODY (player — the coach has height/weight in the calculator) ── */}
              {!adminView && <Text style={styles.tag}>BODY</Text>}
              {!adminView && <View style={styles.macroRow}>
                <View style={styles.macro}>
                  <Text style={styles.macroLabel}>HEIGHT</Text>
                  <Text style={styles.macroValue}>{stats.heightCm || '—'}</Text>
                  <Text style={styles.macroUnit}>cm</Text>
                </View>
                <View style={styles.macro}>
                  <Text style={styles.macroLabel}>WEIGHT</Text>
                  <Text style={styles.macroValue}>{stats.weightKg || '—'}</Text>
                  <Text style={styles.macroUnit}>kg</Text>
                </View>
              </View>}

              {!adminView && !formOpen && (
                <PillButton
                  label={dueIn <= 0 ? '＋ WEEKLY CHECK-IN' : `NEXT CHECK-IN IN ${dueIn} DAY${dueIn === 1 ? '' : 'S'}`}
                  variant={dueIn <= 0 ? 'solid' : 'outline'} tone={JADE} size="md"
                  onPress={() => { setFormOpen(true); setMsg(''); }}
                  style={styles.block}
                />
              )}

              {formOpen && (
                <View style={styles.form}>
                  <Text style={styles.macroLabel}>WEIGHT (KG)</Text>
                  <TextInput
                    value={weight}
                    onChangeText={v => setWeight(v.replace(/[^0-9.,]/g, ''))}
                    keyboardType="decimal-pad"
                    placeholder={stats.weightKg || '70.5'}
                    placeholderTextColor={P.muted}
                    style={styles.input}
                  />
                  {photo ? (
                    <Pressable onPress={() => setPhoto(null)}>
                      <Image source={{ uri: photo.uri }} style={styles.preview} resizeMode="cover" />
                    </Pressable>
                  ) : (
                    <View style={styles.row}>
                      {Platform.OS !== 'web' && (
                        <PillButton label="CAMERA" tone={JADE} size="sm" onPress={() => pick(true)} style={styles.flex1} />
                      )}
                      <PillButton label="GALLERY" tone={JADE} size="sm" onPress={() => pick(false)} style={styles.flex1} />
                    </View>
                  )}
                  <View style={styles.row}>
                    <PillButton label="CANCEL" tone="muted" size="sm" onPress={() => { setFormOpen(false); setPhoto(null); }} style={styles.flex1} />
                    <PillButton label="SAVE" variant="solid" tone={JADE} size="sm"
                      onPress={onSaveCheckin} loading={savingCheckin} disabled={!weight.trim() && !photo} style={styles.flex1} />
                  </View>
                </View>
              )}

              {!!msg && <Text style={styles.msg}>{msg}</Text>}

              {/* ── PAST CHECK-INS ── */}
              {checkins.length > 0 && (
                <View style={styles.history}>
                  {checkins.map(c => (
                    <Pressable key={c.id} style={styles.entry} onPress={() => c.photoUrl && Linking.openURL(c.photoUrl)}>
                      {c.photoUrl
                        ? <Image source={{ uri: c.photoUrl }} style={styles.thumb} resizeMode="cover" />
                        : <View style={[styles.thumb, styles.thumbEmpty]} />}
                      <Text style={styles.entryDate}>{fmtDate(c.created_at)}</Text>
                      {c.weight_kg != null && <Text style={styles.entryWeight}>{Number(c.weight_kg)} kg</Text>}
                    </Pressable>
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </View>
    </ScreenFrame>
  );
}

function Chip({ label, on, onPress }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

function Field({ label, value, onChange, decimal }) {
  return (
    <View style={styles.field}>
      <Text style={styles.macroLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={v => onChange(v.replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, ''))}
        keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
        placeholder="—"
        placeholderTextColor={P.muted}
        style={styles.fieldInput}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  calc: { gap: 12, backgroundColor: P.panel, borderWidth: 1, borderColor: JADE_EDGE, borderRadius: 26, padding: 16 },
  calcLabel: { fontFamily: F.round, fontSize: 10, letterSpacing: 1.2, color: P.soft, textAlign: 'center', marginBottom: -4 },
  chip: {
    flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 10, borderRadius: 999,
    borderWidth: 1.5, borderColor: P.border, backgroundColor: P.deep,
  },
  chipOn: { borderColor: JADE, backgroundColor: 'rgba(59,232,160,0.14)' },
  chipText: { fontFamily: F.round, fontSize: 12, letterSpacing: 1, color: P.soft },
  chipTextOn: { color: JADE },
  field: { flex: 1, minWidth: 0, alignItems: 'center', gap: 4 },
  fieldInput: {
    alignSelf: 'stretch', textAlign: 'center', fontFamily: F.roundHeavy, fontSize: 20, color: P.text,
    borderWidth: 1.5, borderColor: P.border, borderRadius: 999, paddingVertical: 8, backgroundColor: P.deep,
  },
  macroAuto: { borderStyle: 'dashed', borderColor: JADE },
  maint: { alignItems: 'center', paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: JADE_EDGE, backgroundColor: P.deep },
  maintValue: { fontFamily: F.roundHeavy, fontSize: 26, color: JADE },
  maintHint: { fontFamily: F.round, fontSize: 11, color: P.muted },

  card: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { paddingHorizontal: 20, paddingBottom: 60, gap: 14 },
  block: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', gap: 10 },
  flex1: { flex: 1 },

  tag: {
    alignSelf: 'center', fontFamily: F.round, fontSize: 12, letterSpacing: 2.5, color: JADE,
    borderWidth: 1, borderColor: JADE + '77', backgroundColor: 'rgba(59,232,160,0.08)',
    borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, overflow: 'hidden', marginTop: 8,
  },

  macroRow: { flexDirection: 'row', gap: 8 },
  macro: {
    flex: 1, minWidth: 0, alignItems: 'center', paddingVertical: 14, gap: 2,
    backgroundColor: P.panel, borderWidth: 1, borderColor: JADE_EDGE, borderRadius: 22,
  },
  macroLabel: { fontFamily: F.round, fontSize: 10, letterSpacing: 1.2, color: P.soft },
  macroValue: { fontFamily: F.roundHeavy, fontSize: 24, color: P.text },
  macroInput: {
    alignSelf: 'stretch', marginHorizontal: 6, textAlign: 'center', fontFamily: F.roundHeavy, fontSize: 22,
    color: JADE, borderBottomWidth: 1, borderBottomColor: JADE_EDGE, paddingVertical: 4,
  },
  macroUnit: { fontFamily: F.round, fontSize: 11, color: P.muted },

  promptBox: { backgroundColor: P.deep, borderWidth: 1, borderColor: JADE_EDGE, borderRadius: 22, padding: 18 },
  promptText: { fontFamily: F.round, fontSize: 14, lineHeight: 21, color: P.text },

  empty: { fontFamily: F.roundSemi, fontSize: 14, color: P.soft, textAlign: 'center', marginTop: 6 },
  msg: { fontFamily: F.roundSemi, fontSize: 13, color: JADE, textAlign: 'center' },

  form: { gap: 12, backgroundColor: P.panel, borderWidth: 1, borderColor: JADE_EDGE, borderRadius: 26, padding: 16 },
  input: {
    fontFamily: F.roundHeavy, fontSize: 20, color: P.text, textAlign: 'center',
    borderWidth: 1.5, borderColor: P.border, borderRadius: 999, paddingVertical: 10, backgroundColor: P.deep,
  },
  preview: { width: '100%', height: 260, borderRadius: 20 },

  history: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  entry: { width: '31%', alignItems: 'center', gap: 4 },
  thumb: { width: '100%', aspectRatio: 3 / 4, borderRadius: 16, backgroundColor: P.deep },
  thumbEmpty: { borderWidth: 1, borderColor: P.border },
  entryDate: { fontFamily: F.round, fontSize: 11, letterSpacing: 1, color: P.soft },
  entryWeight: { fontFamily: F.roundHeavy, fontSize: 14, color: P.text },
});
