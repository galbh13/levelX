import { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Modal, TextInput } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import SystemConfirm from '../components/SystemConfirm';
import {
  getCourses, fetchCourses, createCourse, deleteCourse, themeFor, COURSE_COLORS,
} from '../lib/systemCourses';

// ─── THE SYSTEM — the coach's door to every course (admin) ──────────────────
// AdminDashboard → THE SYSTEM. The same list the player sees under PROFILE →
// THE SYSTEM, in the same colours, but each row opens that course's AUTHORING
// library (AdminTutorialsScreen with a `section`), where the coach adds, edits,
// orders and publishes its MODULES.
//
// ＋ ADD COURSE writes a new row to `system_courses` (a name and a colour), so a
// new course reaches every player with no app update. ✕ deletes a course, but
// only an empty one (lib/systemCourses deleteCourse).

const PURPLE      = '#A970FF';
const PURPLE_EDGE = '#3d2a66';
const PANEL       = '#070d1a';
const TEXT        = '#E8F4FF';
const MUTED       = '#7f93a8';

export default function AdminSystemScreen({ navigation }) {
  const [courses, setCourses] = useState(getCourses);
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState(COURSE_COLORS[2]);
  const [busy, setBusy] = useState(false);
  const [toDelete, setToDelete] = useState(null);

  useFocusEffect(useCallback(() => { fetchCourses().then(setCourses); }, []));

  const add = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await createCourse(name, color);
      setCourses(getCourses());
      setAddOpen(false);
      setName('');
      setError('');
    } catch (e) {
      setError(e.message ?? 'Could not add the course.');
      setAddOpen(false);
    }
    setBusy(false);
  };

  const remove = async () => {
    const c = toDelete;
    setToDelete(null);
    try {
      await deleteCourse(c.key);
      setCourses(getCourses());
      setError('');
    } catch (e) {
      setError(e.message ?? 'Could not delete the course.');
    }
  };

  return (
    <ScreenFrame fill>
      <View style={styles.card}>
        <ScreenHeader
          title="THE SYSTEM"
          onBack={() => navigation.goBack()}
          titleStyle={styles.headerTitle}
          dividerStyle={styles.headerDivider}
        />

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <Text style={styles.hint}>Pick a course to add, edit or publish its modules.</Text>
          {!!error && <Text style={styles.error}>{error}</Text>}

          {courses.map(c => {
            const t = themeFor(c.color);
            return (
              <View key={c.key} style={[styles.panel, { borderColor: t.edge, shadowColor: t.main }]}>
                <Pressable
                  style={({ pressed }) => [styles.panelMain, pressed && styles.pressed]}
                  onPress={() => navigation.navigate('AdminTutorials', { section: c.key })}
                >
                  <View style={[styles.bar, { backgroundColor: t.main, shadowColor: t.main }]} />
                  <Text style={[styles.label, { color: t.main }]} numberOfLines={1}>{c.title.toUpperCase()}</Text>
                  <Text style={[styles.chev, { color: t.main }]}>›</Text>
                </Pressable>
                <Pressable hitSlop={10} style={styles.del} onPress={() => setToDelete(c)}>
                  <Text style={[styles.delText, { color: t.dim }]}>✕</Text>
                </Pressable>
              </View>
            );
          })}

          <Pressable style={({ pressed }) => [styles.addBtn, pressed && styles.pressed]} onPress={() => setAddOpen(true)}>
            <Text style={styles.addText}>＋ ADD COURSE</Text>
          </Pressable>
        </ScrollView>
      </View>

      {/* ── New course: a name and a colour ── */}
      <Modal visible={addOpen} transparent animationType="fade" onRequestClose={() => setAddOpen(false)}>
        <View style={styles.backdrop}>
          <View style={[styles.modal, { borderColor: themeFor(color).edge, shadowColor: color }]}>
            <Text style={[styles.modalKicker, { color }]}>NEW COURSE</Text>
            <Text style={styles.fieldLabel}>NAME</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="e.g. NUTRITION"
              placeholderTextColor="#3a4a5a"
              autoFocus
              maxLength={40}
              onSubmitEditing={add}
              returnKeyType="done"
            />
            <Text style={styles.fieldLabel}>COLOUR</Text>
            <View style={styles.swatches}>
              {COURSE_COLORS.map(col => (
                <Pressable
                  key={col}
                  onPress={() => setColor(col)}
                  style={[styles.swatch, { backgroundColor: col }, col === color && styles.swatchOn]}
                />
              ))}
            </View>
            {!!name.trim() && (
              <Text style={[styles.previewTitle, { color }]} numberOfLines={1}>{name.trim().toUpperCase()}</Text>
            )}
            <View style={styles.modalRow}>
              <PillButton label="CANCEL" tone="muted" size="sm" onPress={() => setAddOpen(false)} />
              <View style={{ flex: 1 }} />
              <PillButton
                label="CREATE" tone={color} variant="solid" size="sm"
                loading={busy} disabled={!name.trim()} onPress={add}
              />
            </View>
          </View>
        </View>
      </Modal>

      <SystemConfirm
        visible={!!toDelete}
        title="DELETE COURSE"
        message={`“${toDelete?.title ?? ''}” will disappear from every player's THE SYSTEM. Only an empty course can be deleted — remove its modules first.`}
        confirmLabel="DELETE"
        tone="danger"
        onConfirm={remove}
        onCancel={() => setToDelete(null)}
      />
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 34, gap: 14 },

  headerTitle: { color: PURPLE, textShadowColor: 'rgba(169,112,255,0.45)' },
  headerDivider: { backgroundColor: PURPLE_EDGE },

  hint: { fontFamily: F.bodyMed, fontSize: 14, color: MUTED, marginBottom: 4 },
  error: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF5A5A' },

  panel: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: PANEL, borderWidth: 1.5, borderRadius: 14,
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.18, shadowRadius: 14,
  },
  panelMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 16, paddingVertical: 20 },
  pressed: { opacity: 0.72 },
  bar: {
    width: 4, height: 22, borderRadius: 2,
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.8, shadowRadius: 6,
  },
  label: { flex: 1, fontFamily: F.heading, fontSize: 18, letterSpacing: 2 },
  chev: { fontFamily: F.heading, fontSize: 24, marginTop: -2 },
  del: { paddingHorizontal: 16, paddingVertical: 20 },
  delText: { fontFamily: F.heading, fontSize: 14 },

  addBtn: {
    marginTop: 4, paddingVertical: 18, alignItems: 'center',
    borderWidth: 1.2, borderStyle: 'dashed', borderColor: PURPLE_EDGE, borderRadius: 14,
  },
  addText: { fontFamily: F.heading, fontSize: 15, color: PURPLE, letterSpacing: 3 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', padding: 24 },
  modal: {
    alignSelf: 'center', width: '100%', maxWidth: 420,
    backgroundColor: '#0a1322', borderWidth: 1.5, borderRadius: 16, padding: 20, gap: 8,
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.25, shadowRadius: 24,
  },
  modalKicker: { fontFamily: F.heading, fontSize: 14, letterSpacing: 3, marginBottom: 6 },
  fieldLabel: { fontFamily: F.heading, fontSize: 11, color: MUTED, letterSpacing: 2, marginTop: 6 },
  input: {
    fontFamily: F.bodyMed, fontSize: 16, color: TEXT,
    borderWidth: 1, borderColor: '#1a3a5c', borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10, backgroundColor: PANEL,
  },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: TEXT, transform: [{ scale: 1.12 }] },
  previewTitle: { fontFamily: F.heading, fontSize: 18, letterSpacing: 2, marginTop: 10 },
  modalRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
});
