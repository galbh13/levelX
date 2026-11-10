import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Modal, TextInput,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import { fetchTutorials, createTutorial, saveOrder, totalDuration, sectionOf } from '../lib/tutorials';
import { themeOf } from './TutorialsScreen';

// ─── TUTORIALS — the coach's authoring library (admin) ──────────────────────
// AdminDashboard → TUTORIALS. Every course, drafts included, in the order the
// players will see them. ＋ NEW names a course and drops straight into its
// editor (AdminTutorialEditScreen) to load the videos; ▲ ▼ reorders the
// library. A course only reaches players once it is PUBLISHED and has at least
// one lesson — see TutorialsScreen.

const PANEL = '#070d1a';
const TEXT  = '#E8F4FF';
const MUTED = '#7f93a8';
const JADE  = '#1FD79A';

export default function AdminTutorialsScreen({ navigation, route }) {
  // Which course of THE SYSTEM is being authored (lib/systemCourses).
  const sec = sectionOf(route?.params?.section);
  const C = themeOf(sec.key);
  const styles = useMemo(() => makeStyles(C), [C]);
  const [tutorials, setTutorials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setTutorials(await fetchTutorials(sec.key));
      setError('');
    } catch (e) {
      console.error('[AdminTutorials] load:', e);
      setError(
        e?.code === '42P01' || /relation .* does not exist/i.test(e?.message ?? '')
          ? 'The tutorials tables are missing — run supabase/migrations/20261006_tutorials.sql in the Supabase SQL editor.'
          : (e?.message ?? 'Could not load tutorials.')
      );
    }
    setLoading(false);
  }, [sec.key]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const move = async (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= tutorials.length) return;
    const next = [...tutorials];
    [next[i], next[j]] = [next[j], next[i]];
    setTutorials(next);
    try { await saveOrder('tutorials', next); } catch (e) { setError(e.message); }
  };

  const create = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const t = await createTutorial(title, desc, sec.key);
      setNewOpen(false);
      setTitle(''); setDesc('');
      navigation.navigate('AdminTutorialEdit', { tutorialId: t.id, section: sec.key });
    } catch (e) {
      setError(e.message ?? 'Could not create the tutorial.');
      setNewOpen(false);
    }
    setBusy(false);
  };

  return (
    <ScreenFrame fill colors={C.shimmer}>
      <View style={styles.card}>
        <ScreenHeader
          title={sec.title}
          onBack={() => navigation.goBack()}
          backTone={C.tone}
          right={<PillButton label="＋ NEW" size="sm" tone={C.tone} variant="solid" onPress={() => setNewOpen(true)} />}
          titleStyle={[styles.headerTitle, sec.title.length > 12 && styles.headerTitleLong]}
          dividerStyle={styles.headerDivider}
        />

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {!!error && <Text style={styles.error}>{error}</Text>}
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={C.main} /></View>
          ) : tutorials.length === 0 && !error ? (
            <Pressable style={styles.empty} onPress={() => setNewOpen(true)}>
              <Text style={styles.emptyTitle}>NOTHING HERE YET</Text>
              <Text style={styles.emptyText}>
                Create one, name it, and load its videos.{'\n'}It goes live to every player when you publish it.
              </Text>
              <Text style={styles.emptyCta}>＋ CREATE THE FIRST {sec.noun}</Text>
            </Pressable>
          ) : (
            tutorials.map((t, i) => {
              const n = t.videos.length;
              const mins = totalDuration(t.videos);
              const live = t.published && n > 0;
              return (
                <View key={t.id} style={styles.row}>
                  <View style={styles.order}>
                    <Pressable hitSlop={6} disabled={i === 0} onPress={() => move(i, -1)}>
                      <Text style={[styles.arrow, i === 0 && styles.off]}>▲</Text>
                    </Pressable>
                    <Text style={styles.orderNum}>{i + 1}</Text>
                    <Pressable hitSlop={6} disabled={i === tutorials.length - 1} onPress={() => move(i, 1)}>
                      <Text style={[styles.arrow, i === tutorials.length - 1 && styles.off]}>▼</Text>
                    </Pressable>
                  </View>

                  <Pressable
                    style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}
                    onPress={() => navigation.navigate('AdminTutorialEdit', { tutorialId: t.id, section: sec.key })}
                  >
                    <View style={styles.rowText}>
                      <Text style={styles.rowTitle} numberOfLines={2}>{t.title.toUpperCase()}</Text>
                      <View style={styles.rowMetaLine}>
                        <View style={[styles.chip, live ? styles.chipLive : styles.chipDraft]}>
                          <Text style={[styles.chipText, live ? styles.chipTextLive : styles.chipTextDraft]}>
                            {live ? 'LIVE' : t.published ? 'NO VIDEOS' : 'DRAFT'}
                          </Text>
                        </View>
                        <Text style={styles.rowMeta}>
                          {n} {n === 1 ? 'VIDEO' : 'VIDEOS'}{mins ? `  ·  ${mins}` : ''}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.chev}>›</Text>
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      </View>

      {/* ── New tutorial ── */}
      <Modal visible={newOpen} transparent animationType="fade" onRequestClose={() => setNewOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalKicker}>NEW {sec.noun}</Text>
            <Text style={styles.label}>TITLE</Text>
            <TextInput
              style={styles.input}
              value={title}
              onChangeText={setTitle}
              placeholder="e.g. Handstand Foundations"
              placeholderTextColor="#3a4a5a"
              autoFocus
              maxLength={80}
            />
            <Text style={styles.label}>SHORT DESCRIPTION  <Text style={styles.optional}>(optional)</Text></Text>
            <TextInput
              style={[styles.input, styles.inputMulti]}
              value={desc}
              onChangeText={setDesc}
              placeholder="What the player will get out of it"
              placeholderTextColor="#3a4a5a"
              multiline
              maxLength={240}
            />
            <View style={styles.modalRow}>
              <PillButton label="CANCEL" tone="muted" size="sm" onPress={() => setNewOpen(false)} />
              <View style={styles.flex}>
                <PillButton
                  label="CREATE & ADD VIDEOS"
                  tone={C.tone}
                  variant="solid"
                  size="sm"
                  loading={busy}
                  disabled={!title.trim()}
                  onPress={create}
                />
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenFrame>
  );
}

export const makeAdminStyles = (C) => StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(2,5,12,0.88)',
    alignItems: 'center', justifyContent: 'center', padding: 24,
  },
  modal: {
    width: '100%', maxWidth: 560, backgroundColor: PANEL,
    borderWidth: 1.5, borderColor: C.edge, borderRadius: 16, padding: 20, gap: 8,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.25, shadowRadius: 24,
  },
  modalKicker: { fontFamily: F.heading, fontSize: 14, color: C.main, letterSpacing: 3, marginBottom: 6 },
  label: { fontFamily: F.heading, fontSize: 11, color: C.dim, letterSpacing: 2, marginTop: 6 },
  optional: { fontFamily: F.bodyMed, fontSize: 11, color: '#4a5a6a', letterSpacing: 0.5 },
  input: {
    fontFamily: F.body, fontSize: 16, color: TEXT,
    borderWidth: 1, borderColor: '#2a3646', borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#050a14',
  },
  inputMulti: { minHeight: 74, textAlignVertical: 'top' },
  modalRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  flex: { flex: 1 },
});

const makeStyles = (C) => StyleSheet.create({
  ...makeAdminStyles(C),
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 34, gap: 12 },
  center: { paddingVertical: 60, alignItems: 'center' },
  pressed: { opacity: 0.72 },
  off: { opacity: 0.2 },

  headerTitle: { color: C.main, textShadowColor: C.rgba(0.45) },
  headerTitleLong: { fontSize: 18, letterSpacing: 2 },
  headerDivider: { backgroundColor: C.edge },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: PANEL, borderWidth: 1.5, borderColor: C.edge, borderRadius: 14,
    paddingVertical: 12, paddingLeft: 10, paddingRight: 14,
  },
  order: { alignItems: 'center', gap: 2, width: 26 },
  arrow: { fontSize: 13, color: C.main, paddingVertical: 2 },
  orderNum: { fontFamily: F.heading, fontSize: 13, color: C.dim },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowText: { flex: 1, gap: 6 },
  rowTitle: { fontFamily: F.heading, fontSize: 17, color: TEXT, letterSpacing: 1 },
  rowMetaLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowMeta: { fontFamily: F.heading, fontSize: 11, color: C.dim, letterSpacing: 1.5 },
  chev: { fontFamily: F.heading, fontSize: 26, color: C.main },

  chip: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  chipLive: { borderColor: JADE, backgroundColor: 'rgba(31,215,154,0.10)' },
  chipDraft: { borderColor: '#3d4a5c', backgroundColor: 'rgba(61,74,92,0.15)' },
  chipText: { fontFamily: F.heading, fontSize: 10, letterSpacing: 1.5 },
  chipTextLive: { color: JADE },
  chipTextDraft: { color: MUTED },

  empty: {
    marginTop: 30, paddingVertical: 34, paddingHorizontal: 20,
    borderWidth: 1, borderStyle: 'dashed', borderColor: C.edge, borderRadius: 14,
    alignItems: 'center', gap: 10,
  },
  emptyTitle: { fontFamily: F.heading, fontSize: 16, color: C.main, letterSpacing: 3 },
  emptyText: { fontFamily: F.bodyMed, fontSize: 14, color: MUTED, textAlign: 'center', lineHeight: 20 },
  emptyCta: { fontFamily: F.heading, fontSize: 13, color: C.main, letterSpacing: 2, marginTop: 6 },
  error: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', textAlign: 'center', lineHeight: 20 },
});
