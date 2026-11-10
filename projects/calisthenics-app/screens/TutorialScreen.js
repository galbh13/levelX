import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { F } from '../constants/fonts';
import { useAppDimensions, CARD_W } from '../constants/layout';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import TutorialVideo from '../components/TutorialVideo';
import { hapticTap } from '../lib/haptics';
import {
  fetchTutorial, fetchMyProgress, setLessonDone, fmtDuration,
} from '../lib/tutorials';
import { themeOf } from './TutorialsScreen';

// ─── ONE TUTORIAL — the course player ───────────────────────────────────────
// The pattern every course app on a phone settles on: the clip on top, what
// it is right under it, then the whole lesson list to jump around in.
//
// THE STAGE TAKES THE CLIP'S SHAPE. Lessons are tagged portrait or landscape
// (lib/tutorials inspectClip, coach-overridable), and the box is built from
// that tag BEFORE the clip loads, so nothing jumps:
//   • PORTRAIT — filmed for a phone held upright. A tall, centred 9:16 stage,
//     capped at ~62% of the screen so the title and the controls stay in view.
//   • LANDSCAPE — filmed wide. Full-width 16:9, and a quiet "turn your phone"
//     hint, because the native fullscreen control rotates it into a proper
//     widescreen view.
// THE TAG IS FINAL — the clip's own metadata is NOT consulted (2026-10-06).
// It used to be: the stage took the ratio the clip reported once it loaded. A
// phone-filmed clip carries a rotation flag, so the same file reports 1920x1080
// one moment and 1080x1920 the next; every flip reshaped the stage, changed the
// player's corner radius, rebuilt the WebView page, reloaded the clip — which
// reported the other ratio again. The stage flickered VERTICAL ↔ WIDE forever.
// Now the coach's VERTICAL / WIDE choice sets the FIRST box (9:16 or 16:9).
// UPDATE 2026-10-16: the player then reports the clip's real shape ONCE
// (TutorialVideo onShape) and the stage + fullscreen follow it — a mis-tagged
// vertical clip was shown shrunk inside a sideways fullscreen. One report per
// clip, and the player is never rebuilt for it, so the flicker can't return.
//
// THE STAGE NEVER WAITS ON onLayout (2026-10-16). It used to render nothing
// until the wrapper reported its width — and on some phone browsers that report
// never came, so the lesson had a title and no video at all. Until a real width
// is measured, the stage sizes itself from the window instead.
//
// Progress is the player's own (`tutorial_progress`). COMPLETE & NEXT marks the
// lesson finished and moves on — the one action a learner actually takes.
//
// ASSIGNMENTS (2026-10-28), two kinds, both hidden when empty, both written on
// EDIT MODULE:
//   • per LESSON (`tutorial_videos.assignment`) — under the controls of the
//     video that's playing.
//   • FINAL (`tutorials.assignment`) — for the whole module, at the very
//     bottom under the lesson list.

const PANEL = '#070d1a';
const TEXT  = '#E8F4FF';
const MUTED = '#7f93a8';
const JADE  = '#1FD79A';
const STAGE_BG = '#02050b';

export default function TutorialScreen({ navigation, route }) {
  const tutorialId = route?.params?.tutorialId;
  const { width: appW, height: appH } = useAppDimensions();

  const [tutorial, setTutorial] = useState(null);
  // Painted in its shelf's colour (lib/systemCourses themeFor): the opener passes
  // the section; a deep link falls back to the course's own once loaded.
  const section = route?.params?.section ?? tutorial?.section;
  const C = themeOf(section);
  const styles = useMemo(() => makeStyles(C), [C]);
  const [done, setDone] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [idx, setIdx] = useState(route?.params?.startIndex ?? null);
  const [stageW, setStageW] = useState(0);
  const [saving, setSaving] = useState(false);
  // lesson id → the clip's REAL shape, once the player has seen a frame.
  const [realShape, setRealShape] = useState({});

  const load = useCallback(async () => {
    try {
      const [t, progress] = await Promise.all([fetchTutorial(tutorialId), fetchMyProgress()]);
      setTutorial(t);
      setDone(progress);
      // First visit: start at the first lesson not yet finished.
      setIdx(cur => {
        if (cur != null || !t) return cur;
        const firstOpen = t.videos.findIndex(v => !progress.has(v.id));
        return firstOpen === -1 ? 0 : firstOpen;
      });
    } catch (e) {
      console.error('[Tutorial] load:', e);
    }
    setLoading(false);
  }, [tutorialId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const lessons = tutorial?.videos ?? [];
  const lesson = idx != null ? lessons[idx] : null;
  const total = lessons.length;
  const finished = lessons.filter(v => done.has(v.id)).length;

  // Measured width, or a window-based estimate: the card (≤ CARD_W, minus the
  // frame's gutters and borders) less this body's 22px side padding.
  const boxW = stageW > 0 ? stageW : Math.max(200, Math.min(appW - 28, CARD_W) - 48);

  const stage = useMemo(() => {
    if (!lesson) return null;
    const portrait = (realShape[lesson.id] ?? lesson.orientation) === 'portrait';
    const r = portrait ? 9 / 16 : 16 / 9;
    if (r < 1) {
      // Tall clip: height-led, never taller than ~62% of the screen.
      const h = Math.min(boxW / r, (appH || 800) * 0.62);
      return { w: Math.round(h * r), h: Math.round(h), portrait: true };
    }
    // Wide clip: width-led, and on a monitor don't let it eat the whole screen.
    const w = Math.min(boxW, (appH || 800) * 0.6 * r);
    return { w: Math.round(w), h: Math.round(w / r), portrait: false };
  }, [lesson, boxW, appH, realShape]);

  const go = (i) => {
    if (i < 0 || i >= total) return;
    hapticTap();
    setIdx(i);
  };

  // `nowDone` true = finish this lesson (and step to the next one); false = undo.
  const toggleDone = async (nowDone) => {
    if (!lesson || saving) return;
    hapticTap();
    const advance = nowDone;
    const next = new Set(done);
    if (nowDone) next.add(lesson.id); else next.delete(lesson.id);
    setDone(next);
    setSaving(true);
    try { await setLessonDone(lesson.id, nowDone); } catch (e) { console.error('[Tutorial] progress:', e); }
    setSaving(false);
    if (advance && idx < total - 1) setIdx(idx + 1);
  };

  const isDone = lesson ? done.has(lesson.id) : false;
  const isLast = idx === total - 1;

  return (
    <ScreenFrame fill colors={C.shimmer}>
      <View style={styles.card}>
        <ScreenHeader
          title={tutorial?.title?.toUpperCase() ?? 'TUTORIAL'}
          subtitle={total ? `${finished} OF ${total} LESSONS COMPLETE` : undefined}
          onBack={() => navigation.goBack()}
          backTone={C.tone}
          titleStyle={styles.headerTitle}
          subtitleStyle={styles.headerSub}
          dividerStyle={styles.headerDivider}
        />

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {loading && !tutorial ? (
            <View style={styles.center}><ActivityIndicator size="large" color={C.main} /></View>
          ) : !tutorial || total === 0 ? (
            <Text style={styles.empty}>This tutorial has no lessons yet.</Text>
          ) : (
            <>
              {/* ── The stage ── */}
              <View style={styles.stageWrap} onLayout={e => { const w = e.nativeEvent.layout.width; if (w > 0) setStageW(w); }}>
                {stage && lesson && (
                  <View style={[styles.stage, { width: stage.w, height: stage.h }]}>
                    <TutorialVideo
                      key={lesson.id}
                      url={lesson.video_url}
                      width={stage.w}
                      height={stage.h}
                      wide={!stage.portrait}
                      onShape={shape => setRealShape(m => ({ ...m, [lesson.id]: shape }))}
                    />
                  </View>
                )}
              </View>
              {stage && !stage.portrait && (
                <Text style={styles.hint}>⛶  TAP FULLSCREEN — IT OPENS SIDEWAYS FOR THE WIDE VIEW</Text>
              )}

              {/* ── What's playing ── */}
              {lesson && (
                <View style={styles.now}>
                  <View style={styles.kickerRow}>
                    <Text style={styles.kicker}>
                      LESSON {String(idx + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
                    </Text>
                    {!!fmtDuration(lesson.duration_sec) && (
                      <Text style={styles.kickerDim}>·  {fmtDuration(lesson.duration_sec)}</Text>
                    )}
                    {isDone && <Text style={styles.doneTag}>✓ DONE</Text>}
                  </View>
                  <Text style={styles.lessonTitle}>{lesson.title}</Text>
                  {!!lesson.description && <Text style={styles.lessonDesc}>{lesson.description}</Text>}

                  <View style={styles.controls}>
                    <Pressable
                      style={({ pressed }) => [styles.navBtn, idx === 0 && styles.off, pressed && styles.pressed]}
                      disabled={idx === 0}
                      onPress={() => go(idx - 1)}
                    >
                      <Text style={styles.navBtnText}>‹ PREV</Text>
                    </Pressable>

                    {/* Not done → finish it (and move on, unless it's the last).
                        Done → just move on; the last one done is the course done. */}
                    <Pressable
                      style={({ pressed }) => [styles.mainBtn, isDone && styles.mainBtnDone, pressed && styles.pressed]}
                      disabled={isDone && isLast}
                      onPress={() => (isDone ? go(idx + 1) : toggleDone(true))}
                    >
                      <Text style={[styles.mainBtnText, isDone && styles.mainBtnTextDone]}>
                        {isDone
                          ? (isLast ? '✓ LESSON COMPLETE' : 'NEXT LESSON ›')
                          : (isLast ? 'MARK COMPLETE' : 'COMPLETE & NEXT ›')}
                      </Text>
                    </Pressable>

                    <Pressable
                      style={({ pressed }) => [styles.navBtn, isLast && styles.off, pressed && styles.pressed]}
                      disabled={isLast}
                      onPress={() => go(idx + 1)}
                    >
                      <Text style={styles.navBtnText}>NEXT ›</Text>
                    </Pressable>
                  </View>
                  {isDone && (
                    <Pressable onPress={() => toggleDone(false)} hitSlop={8} style={styles.undo}>
                      <Text style={styles.undoText}>MARK AS NOT DONE</Text>
                    </Pressable>
                  )}

                  {/* ── This lesson's own assignment ── */}
                  {!!lesson.assignment?.trim() && (
                    <View style={styles.lessonAssignment}>
                      <Text style={styles.lessonAssignmentKicker}>ASSIGNMENT</Text>
                      <Text style={styles.assignmentText} selectable>{lesson.assignment.trim()}</Text>
                    </View>
                  )}
                </View>
              )}

              {/* ── The lesson list ── */}
              <View style={styles.listHead}>
                <View style={styles.listBar} />
                <Text style={styles.listTitle}>LESSONS</Text>
                <Text style={styles.listCount}>{finished}/{total}</Text>
              </View>
              <View style={styles.progress}>
                <View style={[styles.progressFill, { width: `${Math.round((finished / total) * 100)}%` }]} />
              </View>

              <View style={styles.list}>
                {lessons.map((v, i) => {
                  const active = i === idx;
                  const vDone = done.has(v.id);
                  return (
                    <Pressable
                      key={v.id}
                      style={({ pressed }) => [styles.row, active && styles.rowActive, pressed && styles.pressed]}
                      onPress={() => go(i)}
                    >
                      <View style={[styles.rowNum, vDone && styles.rowNumDone, active && styles.rowNumActive]}>
                        <Text style={[styles.rowNumText, vDone && styles.rowNumTextDone, active && styles.rowNumTextActive]}>
                          {vDone ? '✓' : active ? '▶' : String(i + 1)}
                        </Text>
                      </View>
                      <View style={styles.rowMain}>
                        <Text style={[styles.rowTitle, active && styles.rowTitleActive]} numberOfLines={2}>{v.title}</Text>
                        {fmtDuration(v.duration_sec) ? (
                          <View style={styles.rowMeta}>
                            <Text style={styles.rowMetaText}>{fmtDuration(v.duration_sec)}</Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>

              {/* ── The coach's assignment for the whole module ── */}
              {!!tutorial.assignment?.trim() && (
                <View style={styles.assignment}>
                  <View style={styles.listHead}>
                    <View style={styles.listBar} />
                    <Text style={styles.listTitle}>FINAL ASSIGNMENT</Text>
                  </View>
                  <Text style={styles.assignmentText} selectable>{tutorial.assignment.trim()}</Text>
                </View>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </ScreenFrame>
  );
}

const makeStyles = (C) => StyleSheet.create({
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 4, paddingBottom: 40 },
  center: { paddingVertical: 60, alignItems: 'center' },
  empty: { fontFamily: F.bodyMed, fontSize: 15, color: MUTED, textAlign: 'center', marginTop: 40 },
  pressed: { opacity: 0.72 },
  off: { opacity: 0.3 },

  headerTitle: { color: C.main, textShadowColor: C.rgba(0.45) },
  headerSub: { color: C.dim, letterSpacing: 2 },
  headerDivider: { backgroundColor: C.edge },

  // ── Stage ──
  stageWrap: { alignSelf: 'stretch', alignItems: 'center' },
  stage: {
    borderRadius: 16, overflow: 'hidden', backgroundColor: STAGE_BG,
    borderWidth: 1, borderColor: C.edge,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.22, shadowRadius: 22,
  },
  hint: {
    fontFamily: F.heading, fontSize: 10.5, color: C.dim, letterSpacing: 1.6,
    textAlign: 'center', marginTop: 10,
  },

  // ── Now playing ──
  now: { marginTop: 18, gap: 8 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  kicker: { fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 2.5 },
  kickerDim: { fontFamily: F.heading, fontSize: 12, color: C.dim, letterSpacing: 1.5 },
  doneTag: { marginLeft: 'auto', fontFamily: F.heading, fontSize: 12, color: JADE, letterSpacing: 2 },
  lessonTitle: { fontFamily: F.heading, fontSize: 24, color: TEXT, letterSpacing: 0.8, lineHeight: 30 },
  lessonDesc: { fontFamily: F.bodyMed, fontSize: 15, color: MUTED, lineHeight: 22 },

  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  navBtn: {
    paddingVertical: 12, paddingHorizontal: 12, borderRadius: 22,
    borderWidth: 1.2, borderColor: C.edge, backgroundColor: C.rgba(0.05),
  },
  navBtnText: { fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 1.5 },
  mainBtn: {
    flex: 1, paddingVertical: 13, borderRadius: 24, alignItems: 'center',
    backgroundColor: C.main,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 14,
  },
  mainBtnDone: { backgroundColor: 'rgba(31,215,154,0.10)', borderWidth: 1.2, borderColor: JADE, shadowColor: JADE, shadowOpacity: 0.25 },
  mainBtnText: { fontFamily: F.heading, fontSize: 13, color: C.ink, letterSpacing: 1.8 },
  mainBtnTextDone: { color: JADE },
  undo: { alignSelf: 'center', marginTop: 4 },
  undoText: { fontFamily: F.heading, fontSize: 10.5, color: '#4a5a6a', letterSpacing: 1.5 },

  // ── Lesson list ──
  listHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 28 },
  listBar: {
    width: 4, height: 20, borderRadius: 2, backgroundColor: C.main,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  listTitle: { fontFamily: F.heading, fontSize: 18, color: C.main, letterSpacing: 2 },
  listCount: { marginLeft: 'auto', fontFamily: F.heading, fontSize: 13, color: C.dim, letterSpacing: 1.5 },
  progress: { height: 3, borderRadius: 2, backgroundColor: '#1a1a24', overflow: 'hidden', marginTop: 10 },
  progressFill: { height: 3, backgroundColor: C.main },

  list: { marginTop: 12, gap: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: PANEL, borderWidth: 1, borderColor: '#1a2433', borderRadius: 12,
    paddingVertical: 12, paddingHorizontal: 12,
  },
  rowActive: { borderColor: C.main, backgroundColor: C.rgba(0.06) },
  rowNum: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.2, borderColor: C.edge,
  },
  rowNumActive: { backgroundColor: C.main, borderColor: C.main },
  rowNumDone: { borderColor: JADE, backgroundColor: 'rgba(31,215,154,0.10)' },
  rowNumText: { fontFamily: F.heading, fontSize: 14, color: C.dim },
  rowNumTextActive: { color: C.ink },
  rowNumTextDone: { color: JADE },
  rowMain: { flex: 1, gap: 4 },
  rowTitle: { fontFamily: F.body, fontSize: 15, color: '#c8d6e4' },
  rowTitleActive: { color: TEXT },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowMetaText: { fontFamily: F.heading, fontSize: 10.5, color: C.dim, letterSpacing: 1.4 },

  // ── Assignment ──
  assignment: {
    marginTop: 28, padding: 16, paddingTop: 0, borderRadius: 14,
    backgroundColor: PANEL, borderWidth: 1.2, borderColor: C.edge,
  },
  assignmentText: { fontFamily: F.bodyMed, fontSize: 15, color: '#c8d6e4', lineHeight: 23, marginTop: 12 },
  lessonAssignment: {
    marginTop: 12, padding: 14, borderRadius: 12,
    backgroundColor: C.rgba(0.06), borderWidth: 1, borderColor: C.edge,
    borderLeftWidth: 3, borderLeftColor: C.main,
  },
  lessonAssignmentKicker: { fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 2.5 },
});
