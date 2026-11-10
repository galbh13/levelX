import { useCallback, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import VideoPlayer from '../components/VideoPlayer';
import SystemConfirm from '../components/SystemConfirm';
import {
  fetchTutorial, updateTutorial, deleteTutorial, addLesson, updateLesson,
  deleteLesson, saveOrder, inspectClip, titleFromFile, fmtDuration,
} from '../lib/tutorials';
import { themeOf, OrientationGlyph } from './TutorialsScreen';
import { makeAdminStyles } from './AdminTutorialsScreen';

// ─── EDIT ONE TUTORIAL (admin) ──────────────────────────────────────────────
// Everything about one course on one screen, top to bottom:
//   1. DETAILS  — title + short description (SAVE appears once edited).
//   2. STATUS   — DRAFT ↔ LIVE. Drafts are invisible to players (RLS).
//   3. VIDEOS   — the lessons, in order. ＋ ADD VIDEOS takes SEVERAL clips at
//                 once and uploads them one after another, each becoming a
//                 lesson titled from its file name. Per lesson: rename, notes,
//                 its own ASSIGNMENT (tutorial_videos.assignment), VERTICAL /
//                 WIDE, reorder, preview, delete.
//   4. ASSIGNMENT — free text (homework, questions, a task) the player reads at
//                 the bottom of the module. Own SAVE. Column `tutorials.assignment`
//                 (20261028_module_assignment.sql).
//   5. DELETE MODULE — behind a confirm.
//
// VERTICAL / WIDE is read off each clip as it uploads (inspectClip) and the
// coach can flip it — it decides how the player's screen frames the lesson
// (tall phone stage vs. widescreen; see TutorialScreen).

const PANEL = '#070d1a';
const TEXT  = '#E8F4FF';
const MUTED = '#7f93a8';
const JADE  = '#1FD79A';
const RED   = '#FF5A5A';

export default function AdminTutorialEditScreen({ navigation, route }) {
  const tutorialId = route?.params?.tutorialId;

  const [tutorial, setTutorial] = useState(null);
  // Painted in its shelf's colour (lib/systemCourses themeFor): the opener passes
  // the section; a deep link falls back to the course's own once loaded.
  const section = route?.params?.section ?? tutorial?.section;
  const C = themeOf(section);
  const styles = useMemo(() => makeStyles(C), [C]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Details draft
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [savingDetails, setSavingDetails] = useState(false);

  // Assignment draft — its own SAVE, so a half-written one doesn't hold up DETAILS.
  const [assignment, setAssignment] = useState('');
  const [savingAssignment, setSavingAssignment] = useState(false);

  // Upload queue: { total, index, pct, name }
  const [upload, setUpload] = useState(null);

  const [openId, setOpenId] = useState(null);          // expanded lesson
  const [confirm, setConfirm] = useState(null);        // { kind:'lesson'|'tutorial', lesson? }

  const load = useCallback(async () => {
    try {
      const t = await fetchTutorial(tutorialId);
      setTutorial(t);
      if (t) { setTitle(t.title); setDesc(t.description ?? ''); setAssignment(t.assignment ?? ''); }
      setError('');
    } catch (e) {
      setError(e.message ?? 'Could not load the tutorial.');
    }
    setLoading(false);
  }, [tutorialId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const lessons = tutorial?.videos ?? [];
  const setLessons = (videos) => setTutorial(t => ({ ...t, videos }));
  const dirty = tutorial && (title.trim() !== tutorial.title || (desc.trim() || '') !== (tutorial.description ?? ''));

  // ── Details ──
  const saveDetails = async () => {
    if (!title.trim()) { setError('The tutorial needs a title.'); return; }
    setSavingDetails(true);
    try {
      const patch = { title: title.trim(), description: desc.trim() || null };
      await updateTutorial(tutorial.id, patch);
      setTutorial(t => ({ ...t, ...patch }));
      setError('');
    } catch (e) { setError(e.message); }
    setSavingDetails(false);
  };

  const assignmentDirty = tutorial && assignment.trim() !== (tutorial.assignment ?? '');
  const saveAssignment = async () => {
    setSavingAssignment(true);
    try {
      const patch = { assignment: assignment.trim() || null };
      await updateTutorial(tutorial.id, patch);
      setTutorial(t => ({ ...t, ...patch }));
      setError('');
    } catch (e) { setError(e.message); }
    setSavingAssignment(false);
  };

  const togglePublished = async () => {
    const published = !tutorial.published;
    setTutorial(t => ({ ...t, published }));
    try { await updateTutorial(tutorial.id, { published }); }
    catch (e) { setTutorial(t => ({ ...t, published: !published })); setError(e.message); }
  };

  // ── Videos ──
  const addVideos = async () => {
    setError('');
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') { setError('Media library permission is required to add videos.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      allowsMultipleSelection: true,
      quality: 1,
    });
    if (result.canceled || !result.assets?.length) return;

    const assets = result.assets;
    let list = [...lessons];
    for (let i = 0; i < assets.length; i++) {
      const asset = assets[i];
      setUpload({ total: assets.length, index: i, pct: 0, name: asset.fileName ?? `Video ${i + 1}` });
      try {
        const { orientation, durationSec } = await inspectClip(asset);
        const row = await addLesson(tutorial.id, asset, {
          title: titleFromFile(asset) || `Lesson ${list.length + 1}`,
          orientation,
          durationSec,
          orderIndex: list.length,
          onProgress: f => setUpload(u => u && { ...u, pct: Math.round(f * 100) }),
        });
        list = [...list, row];
        setLessons(list);
      } catch (e) {
        setError(`${asset.fileName ?? `Video ${i + 1}`}: ${e.message ?? 'upload failed.'}`);
        break;
      }
    }
    setUpload(null);
  };

  const patchLesson = async (id, patch) => {
    setLessons(lessons.map(v => (v.id === id ? { ...v, ...patch } : v)));
    try { await updateLesson(id, patch); } catch (e) { setError(e.message); }
  };

  const moveLesson = async (i, dir) => {
    const j = i + dir;
    if (j < 0 || j >= lessons.length) return;
    const next = [...lessons];
    [next[i], next[j]] = [next[j], next[i]];
    setLessons(next);
    try { await saveOrder('tutorial_videos', next); } catch (e) { setError(e.message); }
  };

  const runConfirm = async () => {
    const c = confirm;
    setConfirm(null);
    try {
      if (c.kind === 'lesson') {
        await deleteLesson(c.lesson);
        const next = lessons.filter(v => v.id !== c.lesson.id);
        setLessons(next);
        await saveOrder('tutorial_videos', next);
      } else {
        await deleteTutorial(tutorial);
        navigation.goBack();
      }
    } catch (e) { setError(e.message); }
  };

  const live = tutorial?.published && lessons.length > 0;

  return (
    <ScreenFrame fill colors={C.shimmer}>
      <View style={styles.card}>
        <ScreenHeader
          title="EDIT MODULE"
          onBack={() => navigation.goBack()}
          backTone={C.tone}
          right={lessons.length > 0
            ? <PillButton label="▶ VIEW" size="sm" tone={C.tone} onPress={() => navigation.navigate('Tutorial', { tutorialId, section })} />
            : null}
          titleStyle={styles.headerTitle}
          dividerStyle={styles.headerDivider}
        />

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={C.main} /></View>
          ) : !tutorial ? (
            <Text style={styles.error}>{error || 'Tutorial not found.'}</Text>
          ) : (
            <>
              {!!error && <Text style={styles.error}>{error}</Text>}

              {/* ── 1. DETAILS ── */}
              <View style={styles.panel}>
                <SectionHead styles={styles} label="DETAILS" />
                <Text style={styles.label}>TITLE</Text>
                <TextInput
                  style={styles.input}
                  value={title}
                  onChangeText={setTitle}
                  placeholder="Tutorial title"
                  placeholderTextColor="#3a4a5a"
                  maxLength={80}
                />
                <Text style={styles.label}>SHORT DESCRIPTION</Text>
                <TextInput
                  style={[styles.input, styles.inputMulti]}
                  value={desc}
                  onChangeText={setDesc}
                  placeholder="What the player will get out of it"
                  placeholderTextColor="#3a4a5a"
                  multiline
                  maxLength={240}
                />
                {dirty && (
                  <View style={styles.saveRow}>
                    <PillButton label="SAVE" tone={C.tone} variant="solid" size="sm" loading={savingDetails} onPress={saveDetails} />
                  </View>
                )}
              </View>

              {/* ── 2. STATUS ── */}
              <Pressable
                style={({ pressed }) => [styles.panel, styles.status, live && styles.statusLive, pressed && styles.pressed]}
                onPress={togglePublished}
              >
                <View style={[styles.dot, live ? styles.dotLive : styles.dotDraft]} />
                <View style={styles.flex}>
                  <Text style={[styles.statusTitle, live && styles.statusTitleLive]}>
                    {live ? 'LIVE' : tutorial.published ? 'PUBLISHED — NO VIDEOS YET' : 'DRAFT'}
                  </Text>
                  <Text style={styles.statusText}>
                    {live
                      ? 'Every player sees this tutorial.'
                      : tutorial.published
                        ? 'Players will see it as soon as it has a video.'
                        : 'Only you can see it. Publish when it’s ready.'}
                  </Text>
                </View>
                <Text style={[styles.statusAction, tutorial.published && styles.statusActionOff]}>
                  {tutorial.published ? 'UNPUBLISH' : 'PUBLISH'}
                </Text>
              </Pressable>

              {/* ── 3. VIDEOS ── */}
              <View style={styles.panel}>
                <SectionHead styles={styles} label="VIDEOS" right={`${lessons.length}`} />

                {lessons.length === 0 && !upload && (
                  <Text style={styles.hint}>
                    Add the videos in the order you want them watched — you can pick several at once.
                    Each clip is tagged VERTICAL or WIDE automatically; tap the tag to change it.
                  </Text>
                )}

                {lessons.map((v, i) => {
                  const open = openId === v.id;
                  return (
                    <View key={v.id} style={[styles.lesson, open && styles.lessonOpen]}>
                      <View style={styles.lessonRow}>
                        <View style={styles.order}>
                          <Pressable hitSlop={6} disabled={i === 0} onPress={() => moveLesson(i, -1)}>
                            <Text style={[styles.arrow, i === 0 && styles.off]}>▲</Text>
                          </Pressable>
                          <Text style={styles.orderNum}>{i + 1}</Text>
                          <Pressable hitSlop={6} disabled={i === lessons.length - 1} onPress={() => moveLesson(i, 1)}>
                            <Text style={[styles.arrow, i === lessons.length - 1 && styles.off]}>▼</Text>
                          </Pressable>
                        </View>

                        <View style={styles.flex}>
                          <LessonTitle styles={styles} value={v.title} onSave={t => patchLesson(v.id, { title: t })} />
                          <View style={styles.lessonMeta}>
                            {/* VERTICAL / WIDE — the tag decides how players see it */}
                            <View style={styles.seg}>
                              {['portrait', 'landscape'].map(o => {
                                const on = v.orientation === o;
                                return (
                                  <Pressable
                                    key={o}
                                    style={[styles.segBtn, on && styles.segBtnOn]}
                                    onPress={() => !on && patchLesson(v.id, { orientation: o })}
                                  >
                                    <OrientationGlyph orientation={o} size={12} color={on ? C.ink : C.dim} />
                                    <Text style={[styles.segText, on && styles.segTextOn]}>
                                      {o === 'portrait' ? 'VERTICAL' : 'WIDE'}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                            {!!fmtDuration(v.duration_sec) && (
                              <Text style={styles.dur}>{fmtDuration(v.duration_sec)}</Text>
                            )}
                          </View>
                        </View>

                        <Pressable hitSlop={8} onPress={() => setOpenId(open ? null : v.id)} style={styles.expand}>
                          <Text style={styles.expandText}>{open ? '▴' : '▾'}</Text>
                        </Pressable>
                      </View>

                      {open && (
                        <View style={styles.lessonBody}>
                          <PreviewPlayer styles={styles} lesson={v} />
                          <Text style={styles.label}>NOTES FOR THE PLAYER  <Text style={styles.optional}>(optional)</Text></Text>
                          <LessonNotes styles={styles} value={v.description ?? ''} onSave={d => patchLesson(v.id, { description: d || null })} />
                          <Text style={styles.label}>ASSIGNMENT FOR THIS VIDEO  <Text style={styles.optional}>(optional)</Text></Text>
                          <LessonNotes
                            styles={styles}
                            value={v.assignment ?? ''}
                            onSave={a => patchLesson(v.id, { assignment: a || null })}
                            placeholder="Homework, a question, a task — shown under this video"
                            maxLength={2000}
                          />
                          <Pressable onPress={() => setConfirm({ kind: 'lesson', lesson: v })} style={styles.deleteLesson}>
                            <Text style={styles.deleteText}>DELETE THIS VIDEO</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  );
                })}

                {upload && (
                  <View style={styles.uploading}>
                    <View style={styles.uploadHead}>
                      <ActivityIndicator size="small" color={C.main} />
                      <Text style={styles.uploadText} numberOfLines={1}>
                        UPLOADING {upload.index + 1} OF {upload.total}{upload.pct > 0 ? `  ·  ${upload.pct}%` : '…'}
                      </Text>
                    </View>
                    <Text style={styles.uploadName} numberOfLines={1}>{upload.name}</Text>
                    {/* Native reports progress; the web upload doesn't, so no bar there. */}
                    {upload.pct > 0 && (
                      <View style={styles.uploadBar}>
                        <View style={[styles.uploadFill, { width: `${upload.pct}%` }]} />
                      </View>
                    )}
                    <Text style={styles.uploadNote}>Keep the app open until it finishes.</Text>
                  </View>
                )}

                <View style={styles.addRow}>
                  <PillButton
                    label={lessons.length ? '＋ ADD MORE VIDEOS' : '＋ ADD VIDEOS'}
                    tone={C.tone}
                    variant={lessons.length ? 'outline' : 'solid'}
                    disabled={!!upload}
                    onPress={addVideos}
                  />
                </View>
              </View>

              {/* ── 4. ASSIGNMENT ── */}
              <View style={styles.panel}>
                <SectionHead styles={styles} label="FINAL ASSIGNMENT" />
                <Text style={styles.hint}>
                  For the whole module — shown at the end, under all the videos. For an assignment
                  on one video, open that video’s ▾ above.
                </Text>
                <TextInput
                  style={[styles.input, styles.inputMulti, styles.inputLong]}
                  value={assignment}
                  onChangeText={setAssignment}
                  placeholder={'e.g.\nHOMEWORK: 3 × 20s hollow hold every day this week.\nQUESTION: Where did you feel it most?'}
                  placeholderTextColor="#3a4a5a"
                  multiline
                  textAlignVertical="top"
                  maxLength={4000}
                />
                {assignmentDirty && (
                  <View style={styles.saveRow}>
                    <PillButton label="SAVE" tone={C.tone} variant="solid" size="sm" loading={savingAssignment} onPress={saveAssignment} />
                  </View>
                )}
              </View>

              {/* ── 5. DELETE ── */}
              <Pressable onPress={() => setConfirm({ kind: 'tutorial' })} style={styles.deleteTutorial}>
                <Text style={styles.deleteText}>DELETE MODULE</Text>
              </Pressable>
            </>
          )}
        </ScrollView>
      </View>

      <SystemConfirm
        visible={!!confirm}
        title={confirm?.kind === 'tutorial' ? 'DELETE MODULE' : 'DELETE VIDEO'}
        message={confirm?.kind === 'tutorial'
          ? `“${tutorial?.title}” and all ${lessons.length} of its videos will be deleted for every player. This can’t be undone.`
          : `“${confirm?.lesson?.title}” will be removed from this module. This can’t be undone.`}
        confirmLabel="DELETE"
        tone="danger"
        onConfirm={runConfirm}
        onCancel={() => setConfirm(null)}
      />
    </ScreenFrame>
  );
}

function SectionHead({ styles, label, right }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionBar} />
      <Text style={styles.sectionTitle}>{label}</Text>
      {right != null && <Text style={styles.sectionRight}>{right}</Text>}
    </View>
  );
}

// Inline-editable title: saves on blur / submit, only when it changed.
function LessonTitle({ styles, value, onSave }) {
  const [v, setV] = useState(value);
  const commit = () => {
    const t = v.trim();
    if (!t) { setV(value); return; }
    if (t !== value) onSave(t);
  };
  return (
    <TextInput
      style={styles.lessonTitle}
      value={v}
      onChangeText={setV}
      onBlur={commit}
      onSubmitEditing={commit}
      returnKeyType="done"
      placeholder="Lesson title"
      placeholderTextColor="#3a4a5a"
      maxLength={100}
    />
  );
}

// Saves on blur, only when it changed. Used for a lesson's notes and its assignment.
function LessonNotes({ styles, value, onSave, placeholder = 'Shown under the video — cues, what to focus on', maxLength = 600 }) {
  const [v, setV] = useState(value);
  return (
    <TextInput
      style={[styles.input, styles.inputMulti]}
      value={v}
      onChangeText={setV}
      onBlur={() => v.trim() !== value && onSave(v.trim())}
      placeholder={placeholder}
      placeholderTextColor="#3a4a5a"
      multiline
      maxLength={maxLength}
    />
  );
}

// The clip, framed the way the player will get it.
function PreviewPlayer({ styles, lesson }) {
  const [w, setW] = useState(0);
  const portrait = lesson.orientation === 'portrait';
  const pw = portrait ? Math.min(w, 260) : w;
  const ph = portrait ? pw * 16 / 9 : pw * 9 / 16;
  return (
    <View style={styles.preview} onLayout={e => setW(e.nativeEvent.layout.width)}>
      {w > 0 && <VideoPlayer url={lesson.video_url} width={pw} height={ph} />}
    </View>
  );
}

const makeStyles = (C) => StyleSheet.create({
  ...makeAdminStyles(C),
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 6, paddingBottom: 40, gap: 14 },
  center: { paddingVertical: 60, alignItems: 'center' },
  pressed: { opacity: 0.75 },
  off: { opacity: 0.2 },
  flex: { flex: 1 },

  // Smaller than the house 28/5 so BACK and VIEW both fit beside it on a phone.
  headerTitle: { fontSize: 20, letterSpacing: 2, color: C.main, textShadowColor: C.rgba(0.45) },
  headerDivider: { backgroundColor: C.edge },

  panel: {
    backgroundColor: PANEL, borderWidth: 1.5, borderColor: C.edge, borderRadius: 14,
    padding: 16, gap: 6,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  sectionBar: {
    width: 4, height: 20, borderRadius: 2, backgroundColor: C.main,
    shadowColor: C.main, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  sectionTitle: { fontFamily: F.heading, fontSize: 17, color: C.main, letterSpacing: 2 },
  sectionRight: { marginLeft: 'auto', fontFamily: F.heading, fontSize: 14, color: C.dim },
  saveRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 },
  hint: { fontFamily: F.bodyMed, fontSize: 14, color: MUTED, lineHeight: 20, marginBottom: 6 },
  inputLong: { minHeight: 160 },

  // Status
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, borderColor: '#2a3646' },
  statusLive: { borderColor: '#1d4a3d' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  dotLive: { backgroundColor: JADE, shadowColor: JADE, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6 },
  dotDraft: { backgroundColor: '#3d4a5c' },
  statusTitle: { fontFamily: F.heading, fontSize: 15, color: MUTED, letterSpacing: 2 },
  statusTitleLive: { color: JADE },
  statusText: { fontFamily: F.bodyMed, fontSize: 13, color: MUTED, marginTop: 2 },
  statusAction: { fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 1.5 },
  statusActionOff: { color: MUTED },

  // Lessons
  lesson: {
    borderWidth: 1, borderColor: '#1f2a38', borderRadius: 12, backgroundColor: '#050a14',
    paddingVertical: 10, paddingLeft: 8, paddingRight: 10, marginTop: 6,
  },
  lessonOpen: { borderColor: C.edge },
  lessonRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  order: { alignItems: 'center', gap: 1, width: 24 },
  arrow: { fontSize: 12, color: C.main, paddingVertical: 2 },
  orderNum: { fontFamily: F.heading, fontSize: 13, color: C.dim },
  lessonTitle: {
    fontFamily: F.body, fontSize: 15, color: TEXT,
    paddingVertical: 4, paddingHorizontal: 0,
    borderBottomWidth: 1, borderBottomColor: '#1f2a38',
  },
  lessonMeta: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: C.edge, borderRadius: 8, overflow: 'hidden' },
  segBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 4 },
  segBtnOn: { backgroundColor: C.main },
  segText: { fontFamily: F.heading, fontSize: 10, color: C.dim, letterSpacing: 1 },
  segTextOn: { color: C.ink },
  dur: { fontFamily: F.heading, fontSize: 11, color: C.dim, letterSpacing: 1 },
  expand: { paddingHorizontal: 6, paddingVertical: 4 },
  expandText: { fontSize: 18, color: C.main },
  lessonBody: { marginTop: 12, gap: 6, paddingLeft: 4 },
  preview: { alignSelf: 'stretch', alignItems: 'center', marginBottom: 6 },
  deleteLesson: { alignSelf: 'flex-start', marginTop: 8, paddingVertical: 4 },
  deleteText: { fontFamily: F.heading, fontSize: 11, color: RED, letterSpacing: 2 },

  uploading: {
    marginTop: 10, padding: 12, borderRadius: 12,
    borderWidth: 1, borderColor: C.edge, backgroundColor: C.rgba(0.05), gap: 6,
  },
  uploadHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadText: { fontFamily: F.heading, fontSize: 12, color: C.main, letterSpacing: 1.5, flexShrink: 1 },
  uploadName: { fontFamily: F.bodyMed, fontSize: 13, color: MUTED },
  uploadBar: { height: 4, borderRadius: 2, backgroundColor: '#1a1a24', overflow: 'hidden' },
  uploadFill: { height: 4, backgroundColor: C.main },
  uploadNote: { fontFamily: F.bodyMed, fontSize: 11.5, color: '#4a5a6a' },

  addRow: { alignItems: 'center', marginTop: 12 },
  deleteTutorial: {
    alignSelf: 'center', marginTop: 10, paddingVertical: 10, paddingHorizontal: 20,
    borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,90,90,0.4)',
  },
  error: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', textAlign: 'center', lineHeight: 20 },
});
