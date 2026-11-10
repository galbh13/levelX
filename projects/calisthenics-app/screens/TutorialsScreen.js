import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Svg, { Path, Rect } from 'react-native-svg';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { fetchTutorials, fetchMyProgress, totalDuration, sectionOf } from '../lib/tutorials';
import { getCourse, themeFor } from '../lib/systemCourses';

// ─── TUTORIALS — the course library (player) ────────────────────────────────
// PROFILE → THE SYSTEM → TUTORIAL lands here. One card per published course,
// in the coach's order: number, title, the one-line description, how many
// lessons / how long, and how far THIS player has got through it. Tapping a
// card opens TutorialScreen, the course itself.
//
// Painted in the colour of the course that opened it (PersonalScreen) so the
// door and the room behind it are obviously the same thing. Every course screen
// (this, TutorialScreen and the two admin ones) builds its styles from that
// colour's theme (lib/systemCourses themeFor) via makeStyles(C).
export const themeOf = section => themeFor(getCourse(section).color);

const PANEL = '#070d1a';
const TEXT  = '#E8F4FF';
const MUTED = '#7f93a8';
const JADE  = '#1FD79A';

// Tiny phone / screen glyphs — tell the player at a glance whether a course is
// filmed vertical (hold the phone normally) or wide (turn it).
export function OrientationGlyph({ orientation, size = 14, color = '#8a6f3a' }) {
  return orientation === 'portrait' ? (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="7" y="2.5" width="10" height="19" rx="2.2" stroke={color} strokeWidth="1.8" fill="none" />
      <Path d="M10.5 18.5h3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  ) : (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x="2.5" y="6" width="19" height="12" rx="2.2" stroke={color} strokeWidth="1.8" fill="none" />
      <Path d="M18.5 10.5v3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

export default function TutorialsScreen({ navigation, route }) {
  // Which course of THE SYSTEM this is (lib/systemCourses) — TUTORIAL by default.
  const sec = sectionOf(route?.params?.section);
  const C = themeOf(sec.key);
  const styles = useMemo(() => makeStyles(C), [C]);
  const [tutorials, setTutorials] = useState([]);
  const [done, setDone] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [all, progress] = await Promise.all([fetchTutorials(sec.key), fetchMyProgress()]);
      // The admin can see drafts through RLS; the library only lists what's live.
      setTutorials(all.filter(t => t.published && t.videos.length > 0));
      setDone(progress);
      setError('');
    } catch (e) {
      console.error('[Tutorials] load:', e);
      setError('Could not load this page.');
    }
    setLoading(false);
  }, [sec.key]);

  // Re-read on focus so lessons finished inside a course tick the card here.
  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <ScreenFrame fill colors={C.shimmer}>
      <View style={styles.card}>
        <ScreenHeader
          title={sec.title}
          onBack={() => navigation.goBack()}
          backTone={C.tone}
          titleStyle={[styles.headerTitle, sec.title.length > 12 && styles.headerTitleLong]}
          dividerStyle={styles.headerDivider}
        />

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={C.main} /></View>
          ) : error ? (
            <Text style={styles.error}>{error}</Text>
          ) : tutorials.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>NOTHING HERE YET</Text>
              <Text style={styles.emptyText}>Your coach is recording them. They'll appear here.</Text>
            </View>
          ) : (
            tutorials.map((t, i) => {
              const total = t.videos.length;
              const finished = t.videos.filter(v => done.has(v.id)).length;
              const complete = finished === total;
              const mins = totalDuration(t.videos);
              const portrait = t.videos.every(v => v.orientation === 'portrait');
              const wide = t.videos.every(v => v.orientation !== 'portrait');
              return (
                <Pressable
                  key={t.id}
                  style={({ pressed }) => [styles.course, complete && styles.courseDone, pressed && styles.pressed]}
                  onPress={() => navigation.navigate('Tutorial', { tutorialId: t.id, section: sec.key })}
                >
                  <View style={styles.courseTop}>
                    <Text style={[styles.num, complete && styles.numDone]}>{String(i + 1).padStart(2, '0')}</Text>
                    <View style={styles.courseMain}>
                      <Text style={styles.courseTitle} numberOfLines={2}>{t.title.toUpperCase()}</Text>
                      {!!t.description && (
                        <Text style={styles.courseDesc} numberOfLines={2}>{t.description}</Text>
                      )}
                    </View>
                    <Text style={styles.chev}>›</Text>
                  </View>

                  <View style={styles.metaRow}>
                    <Text style={styles.meta}>
                      {total} {total === 1 ? 'LESSON' : 'LESSONS'}{mins ? `  ·  ${mins}` : ''}
                    </Text>
                    {(portrait || wide) && (
                      <View style={styles.metaGlyph}>
                        <OrientationGlyph orientation={portrait ? 'portrait' : 'landscape'} color={C.dim} />
                      </View>
                    )}
                    <Text style={[styles.metaRight, complete && styles.metaDone]}>
                      {complete ? '✓ COMPLETE' : finished > 0 ? `${finished}/${total}` : 'START'}
                    </Text>
                  </View>

                  <View style={styles.bar}>
                    <View style={[
                      styles.barFill,
                      complete && styles.barFillDone,
                      { width: `${Math.round((finished / total) * 100)}%` },
                    ]} />
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>
      </View>
    </ScreenFrame>
  );
}

const makeStyles = (C) => StyleSheet.create({
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 34, gap: 16 },
  center: { paddingVertical: 60, alignItems: 'center' },

  headerTitle: { color: C.main, textShadowColor: C.rgba(0.45) },
  // A long section name (ATHLETE = LAMBORGHINI) at the house 28/5 runs off a phone.
  headerTitleLong: { fontSize: 18, letterSpacing: 2 },
  headerDivider: { backgroundColor: C.edge },

  course: {
    backgroundColor: PANEL,
    borderWidth: 1.5, borderColor: C.edge, borderRadius: 14,
    padding: 16, gap: 12,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.16, shadowRadius: 16,
  },
  courseDone: { borderColor: '#1d4a3d', shadowColor: JADE },
  pressed: { opacity: 0.75 },
  courseTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  num: {
    fontFamily: F.heading, fontSize: 30, color: C.main, lineHeight: 34,
    textShadowColor: C.rgba(0.4), textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  numDone: { color: JADE, textShadowColor: 'rgba(31,215,154,0.4)' },
  courseMain: { flex: 1, gap: 4, paddingTop: 2 },
  courseTitle: { fontFamily: F.heading, fontSize: 19, color: TEXT, letterSpacing: 1 },
  courseDesc: { fontFamily: F.bodyMed, fontSize: 14, color: MUTED, lineHeight: 19 },
  chev: { fontFamily: F.heading, fontSize: 28, color: C.main, marginTop: -2 },

  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { fontFamily: F.heading, fontSize: 12, color: C.dim, letterSpacing: 1.5 },
  metaGlyph: { marginTop: 1 },
  metaRight: { marginLeft: 'auto', fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 1.5 },
  metaDone: { color: JADE },

  bar: { height: 4, borderRadius: 2, backgroundColor: '#1a1a24', overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: C.main },
  barFillDone: { backgroundColor: JADE },

  empty: {
    marginTop: 30, paddingVertical: 34, paddingHorizontal: 20,
    borderWidth: 1, borderStyle: 'dashed', borderColor: C.edge, borderRadius: 14,
    alignItems: 'center', gap: 8,
  },
  emptyTitle: { fontFamily: F.heading, fontSize: 16, color: C.main, letterSpacing: 3 },
  emptyText: { fontFamily: F.bodyMed, fontSize: 14, color: MUTED, textAlign: 'center' },
  error: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', textAlign: 'center', marginTop: 30 },
});
