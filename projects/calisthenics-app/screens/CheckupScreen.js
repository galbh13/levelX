import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  ScrollView, ActivityIndicator, Linking, AppState,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { F, rr } from '../constants/fonts';
import { C } from '../constants/colors';
import { supabase } from '../lib/supabase';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { useTourTarget, useTourScroller } from '../lib/tourTargets';
import { useTour } from '../context/TourContext';
import PillButton from '../components/PillButton';
import SystemConfirm from '../components/SystemConfirm';
import VideoPlayer from '../components/VideoPlayer';
import {
  MAX_VIDEO_BYTES, purgeExpiredCheckups,
  purgePreviousCheckups, deleteCheckupVideo,
  checkupSchedule, checkupCycleStart, milestoneProgress, resolvePlayerTemplate, splitTemplateParts,
  discardDraftCheckup, bindVideosToExercises, repairVideoLinks, normalizePrompt,
  EXERCISE_NOTE_BASE, splitCheckupAnswers, buildExerciseCards, fetchLatestFeedback,
} from '../lib/checkups';
import {
  fetchActiveGoals, fetchGoalsForCheckup, setGoalDone, closeActiveGoals,
  goalProgress,
} from '../lib/checkupGoals';
import GoalsCard from '../components/GoalsCard';
import { useCheckupNotify } from '../context/CheckupNotifyContext';
import { loadCheckupDraft, saveCheckupDraft, clearCheckupDraft, remapDraftKeys } from '../lib/checkupDraft';
import { markFeedbackSeen } from '../lib/checkupSeen';
import { uploadVideoToCloudinary, playableVideoUrl } from '../lib/cloudinaryVideo';

const NOTE_MAX = 600;

function formatTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function formatDayStamp(d) {
  if (!d) return '';
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
// The opening end of a date RANGE — no year, since the closing end carries it
// and both dates are days apart. "13/9 → 19/9/2026".
function formatShortDay(d) {
  if (!d) return '';
  return `${d.getDate()}/${d.getMonth() + 1}`;
}
// Status-row accent: red = late (the grace day, nothing sent).
const LATE_RED   = '#E11D48';
// The one-day EXTENSION accent — a sibling of the system blue, not an alarm.
// A day's slip on either side (the coach replies late, the player sends late) is
// a normal week, so it must not wear the same red as a missed one.
const EXTEND_BLUE = '#AEB4FF';

// ─── Player's weekly check-up ───────────────────────────────────────────────────
// The check-up is now an ADMIN-AUTHORED template the player FILLS IN, not a
// free-form submission. Part 1 = text questions (diet/sleep). Part 2 = exercises
// the coach picked (reference video + description) that the player performs and
// uploads their own clip + a note for. The template is resolved per player
// (their overrides if any, else their class standard — see lib/checkups). After
// submit it's read-only, and the coach replies with a feedback video. No history:
// a check-up is purged 14 days after creation.
export default function CheckupScreen() {
  // Elements the guided tour measures + points its arrow at.
  const tourStatusRef   = useTourTarget('checkup.status');
  const tourFormRef     = useTourTarget('checkup.form');
  // The two the tour has to SCROLL to — SUBMIT sits under the whole form, and the
  // coach's feedback card only exists once they've replied.
  const tourSubmitRef   = useTourTarget('checkup.submit');
  // The read-only (already submitted) view has no form and no SUBMIT button, so the
  // tour points at the submitted answers instead — see targetNames in GuidedTour.
  const tourAnswersRef  = useTourTarget('checkup.answers');
  const tourFeedbackRef = useTourTarget('checkup.feedback');
  // Part 2 gets its own tour step — the filming is the half people skip.
  const tourVideosRef    = useTourTarget('checkup.videos');
  const tourExercisesRef = useTourTarget('checkup.exercises');
  // The milestones card — the face of the screen, and the tour's first stop here.
  const tourGoalsRef     = useTourTarget('checkup.goals');
  // This screen is a long form, so the tour drives its scroll (see useTourScroller):
  // it brings a step's element into view before highlighting it instead of pointing
  // an arrow at something below the fold.
  const tourScrollRef = useRef(null);
  const tourBoxRef    = useRef(null);
  const tourViewport  = useRef({ scrollY: 0, viewportH: 0 });
  const tourScroller = useMemo(() => ({
    box: tourBoxRef,
    scrollTo: (y, animated = true) => tourScrollRef.current?.scrollTo({ y, animated }),
    getOffset: () => tourViewport.current.scrollY,
    getViewportH: () => tourViewport.current.viewportH,
  }), []);
  useTourScroller('checkup', tourScroller);
  // Clears/re-arms the CHECKUP tab dot as soon as this screen changes the state.
  const { refresh: refreshCheckupDot } = useCheckupNotify();
  const [loading,   setLoading]   = useState(true);
  const [checkup,   setCheckup]   = useState(null);
  const [composing, setComposing] = useState(true);
  const [checkupDay,setCheckupDay]= useState(null);
  // The coach's most recent reply, whichever check-up it was written on. Held
  // separately from `checkup` so it stays on screen while a NEWLY sent check-up
  // is still awaiting feedback — the player must never be left with a blank
  // screen where their coach's last note and video used to be.
  const [lastFeedback, setLastFeedback] = useState(null);

  // THIS WEEK'S MILESTONES — the goals the coach set when they last replied. They sit
  // at the top of the screen all week and the player ticks them off as they land;
  // submitting the check-up closes them (see closeActiveGoals) and files them under
  // the submission for the coach to read.
  const [goals, setGoals] = useState([]);
  // The set the CURRENT submitted check-up closed. Once a check-up is sent there
  // are no open goals until the coach replies, so this is what keeps the face of
  // the screen from going blank in the wait: the week just finished, as sent.
  const [closedGoals, setClosedGoals] = useState([]);

  // Resolved template (while composing)
  const [templateSource, setTemplateSource] = useState('none'); // 'player' | 'class' | 'none'
  const [questions, setQuestions] = useState([]);
  const [exercises, setExercises] = useState([]);

  // Player input (composing)
  const [answers, setAnswers]   = useState({});  // questionItemId → text
  const [exVideos, setExVideos] = useState({});  // exerciseItemId → checkup_videos row[] (many clips per exercise)
  const [exNotes, setExNotes]   = useState({});  // exerciseItemId → text
  // Clips that no longer belong to ANY exercise on the current template (the coach
  // rewrote Part 2 after they were filmed). Shown, not hidden — a clip the player
  // cannot see is a clip they re-upload, which is how duplicates were born.
  const [orphanVideos, setOrphanVideos] = useState([]);

  // Submitted (read-only)
  const [subAnswers, setSubAnswers] = useState([]);
  const [subVideos,  setSubVideos]  = useState([]);
  const [subNotes,   setSubNotes]   = useState([]);   // Part-2 notes (clip or no clip)
  // Is the read-only record of what was sent unfolded? Collapsed on arrival: it's
  // reference, and open by default it buried the feedback and the actions under a
  // page of scroll. Reset whenever a different check-up loads, so the panel never
  // opens onto the wrong submission.
  const [showSubmission, setShowSubmission] = useState(false);

  // WHICH HALF OF THE SCREEN IS SHOWING. The check-up is two jobs — read the
  // week's milestones, and fill the thing in — and on a phone they do not both fit
  // without one of them being scrolled past. So they are two panes behind a bar
  // at the top, and GOALS is the one the player lands on: the milestones are what
  // this screen is FOR, the form is what they do once a week.
  const [pane, setPane] = useState('goals');   // 'goals' | 'form'

  // The submitted check-up a player left behind by tapping START NEW CHECK-UP.
  // Kept in memory (the row itself is untouched in the DB) so the new form always
  // has a way BACK — starting a new check-up by accident used to be a one-way door.
  const [prevSubmission, setPrevSubmission] = useState(null);
  // The NEW check-up a player put aside by tapping BACK TO MY CHECK-UP. Going back
  // to the sent one is a look, not a decision: everything typed, filmed and saved
  // is held here (nothing deleted, on the device or in the DB) so RESUME puts the
  // form back exactly as it was. Throwing it away is its own, separate tap.
  const [parkedNew, setParkedNew] = useState(null);
  // Pending in-app confirmation: { title, message, confirmLabel, onConfirm }.
  // Nothing on this screen is confirmed by an OS dialog — see SystemConfirm.
  const [confirm, setConfirm] = useState(null);

  const [savedAt,   setSavedAt]   = useState(null);   // when the draft text last hit the device
  const [saveState, setSaveState] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'empty' (button feedback)

  const [uploadingId, setUploadingId] = useState(null);
  const [uploadPct, setUploadPct] = useState(0);
  const [submitting,  setSubmitting]  = useState(false);
  const [errorMsg,    setErrorMsg]    = useState('');

  const loadedRef = useRef(false);
  // Local (device) autosave of the typed text — see lib/checkupDraft. Clips reach
  // Supabase the moment they're picked, but the text only lands on SUBMIT, so
  // without this it died with the app.
  const userIdRef    = useRef(null);
  const draftRef     = useRef({ answers: {}, notes: {} });  // newest text, for the flush
  const hydratedRef  = useRef(false);                       // don't save before the load fills state
  const saveTimerRef = useRef(null);
  const savedFlashRef = useRef(null);   // reverts the SAVE button out of its ✓ state
  // True between START NEW CHECK-UP and either submitting the new one or backing
  // out of it. Tells the (re)load NOT to drop the player back into the submitted
  // view just because their last row is still the submitted one.
  const newSessionRef = useRef(false);
  // Mirrors parkedNew for the loader: while a new check-up is parked, a re-focus
  // must not re-derive the screen and wipe what is being held for it.
  const parkedRef = useRef(null);

  const fetchCheckup = useCallback(async () => {
    if (!loadedRef.current) setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      userIdRef.current = user.id;
      const savedDraft = await loadCheckupDraft(user.id);
      setSavedAt(savedDraft?.updatedAt ?? null);

      const { data: prof } = await supabase
        .from('profiles')
        .select('checkup_day, class_id')
        .eq('id', user.id)
        .maybeSingle();
      setCheckupDay(prof?.checkup_day ?? null);

      // Resolve the admin-authored template for this player.
      const tpl = await resolvePlayerTemplate(user.id, prof?.class_id ?? null);
      const { questions: qs, exercises: exs } = splitTemplateParts(tpl.items);
      // The coach may have re-authored (or personalised) the template since the
      // player last typed — carry their unsent text onto the new item ids.
      const localDraft = remapDraftKeys(savedDraft, tpl.items);
      setTemplateSource(tpl.source);
      setQuestions(qs);
      setExercises(exs);

      await purgeExpiredCheckups(user.id);
      setLastFeedback(await fetchLatestFeedback(user.id));
      // The milestones is loaded on EVERY path through this function (parked check-up
      // included) — it belongs to the player and the week, not to whichever
      // check-up row happens to be on screen.
      const openGoals = await fetchActiveGoals(user.id);
      setGoals(openGoals);

      // A new check-up is parked: the player is LOOKING at the sent one while the
      // unsent one waits. Re-deriving the screen from the DB here would either
      // yank them into the parked form or blank it — so refresh the template and
      // the feedback (done above) and leave every compose map exactly as it is.
      if (parkedRef.current) {
        const held = parkedRef.current;
        setClosedGoals(openGoals.length ? [] : await fetchGoalsForCheckup(held.prev.checkup?.id));
        setCheckup(held.prev.checkup);
        setSubAnswers(held.prev.subAnswers);
        setSubVideos(held.prev.subVideos);
        setSubNotes(held.prev.subNotes ?? []);
        setComposing(false);
        loadedRef.current = true;
        hydratedRef.current = true;
        setLoading(false);
        return;
      }

      const { data: latest } = await supabase
        .from('checkups')
        .select('*')
        .eq('student_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      // With nothing open, the milestones the last submission CLOSED is what stays on
      // screen while the coach writes the next one.
      setClosedGoals(openGoals.length || !latest?.submitted_at
        ? []
        : await fetchGoalsForCheckup(latest.id));

      if (latest) {
        const { data: vids } = await supabase
          .from('checkup_videos')
          .select('*')
          .eq('checkup_id', latest.id)
          .order('order_index', { ascending: true });
        setCheckup(latest);

        if (latest.submitted_at) {
          const { data: ans } = await supabase
            .from('checkup_answers')
            .select('*')
            .eq('checkup_id', latest.id)
            .order('order_index', { ascending: true });
          const split = splitCheckupAnswers(ans ?? []);
          setSubAnswers(split.questionRows);
          setSubNotes(split.exerciseNotes);
          setSubVideos(vids ?? []);
          // A freshly loaded submission arrives folded, whatever the last one was.
          setShowSubmission(false);
          if (newSessionRef.current) {
            // They chose to start a NEW check-up: their latest row is still the old
            // submitted one, so keep them in the empty form and hold that submission
            // behind the BACK button instead of yanking them into the read-only view.
            setPrevSubmission({
              checkup: latest, subAnswers: split.questionRows,
              subNotes: split.exerciseNotes, subVideos: vids ?? [],
            });
            setCheckup(null);          // → SUBMIT creates a fresh row, not an edit
            setExVideos({});
            setAnswers(localDraft?.answers ?? {});
            setExNotes(localDraft?.notes ?? {});
            setComposing(true);
          } else {
            setComposing(false);
          }
        } else {
          // Restore a draft's uploaded clips + notes into the compose maps, binding
          // each clip to the exercise it answers (by id, else by its prompt — see
          // bindVideosToExercises).
          const bound = bindVideosToExercises(vids ?? [], exs);
          const vmap = bound.byItem, nmap = bound.notes;
          setExVideos(vmap);
          setOrphanVideos(bound.orphans);
          repairVideoLinks(bound.repairs);
          // Locally-saved text wins over anything mirrored onto the clips — it is
          // the newest thing the player typed.
          setExNotes({ ...nmap, ...(localDraft?.notes ?? {}) });
          setAnswers(localDraft?.answers ?? {});
          setComposing(true);
        }
      } else {
        setCheckup(null);
        setAnswers(localDraft?.answers ?? {});
        setExNotes(localDraft?.notes ?? {});
        setExVideos({});
        setOrphanVideos([]);
        setComposing(true);
      }
    } catch (e) {
      console.error('[CheckupScreen] fetchCheckup:', e);
    }
    loadedRef.current = true;
    hydratedRef.current = true;
    setLoading(false);
  }, []);

  useEffect(() => { fetchCheckup(); }, [fetchCheckup]);

  // Opening this screen IS reading the feedback — the card is on it, at the top,
  // in every state. Stamp it read and drop the gold dot from the CHECKUP tab.
  const seenStampRef = useRef(null);
  useEffect(() => {
    const at = lastFeedback?.feedback_at;
    if (loading || !at || !userIdRef.current) return;
    if (!lastFeedback.feedback_note && !lastFeedback.feedback_url) return;
    if (seenStampRef.current === at) return;      // already stamped this reply
    seenStampRef.current = at;
    markFeedbackSeen(userIdRef.current, at).then(refreshCheckupDot);
  }, [lastFeedback, loading, refreshCheckupDot]);

  // Has the player actually typed anything? Drives whether SAVE has work to do.
  const hasDraftText = useMemo(
    () => [...Object.values(answers), ...Object.values(exNotes)]
      .some(t => t && String(t).trim()),
    [answers, exNotes],
  );

  // ── Draft text autosave ──────────────────────────────────────────────────────
  // Every keystroke lands on the device within a beat, so leaving the screen,
  // backgrounding the app or killing it entirely resumes exactly where it left.
  const persistDraft = useCallback(async () => {
    if (!hydratedRef.current || !userIdRef.current) return;
    await saveCheckupDraft(userIdRef.current, draftRef.current);
    setSavedAt(new Date().toISOString());
  }, []);

  const flushDraft = useCallback(async () => {
    if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
    await persistDraft();
  }, [persistDraft]);

  // The explicit SAVE — same write as the autosave, but it says so out loud, so
  // the player can put the phone down knowing the words are kept.
  async function handleSaveDraft() {
    setErrorMsg('');
    if (savedFlashRef.current) clearTimeout(savedFlashRef.current);
    if (!hasDraftText) {
      // Nothing typed anywhere — say so instead of flashing SAVED over a no-op.
      setSaveState('empty');
      savedFlashRef.current = setTimeout(() => setSaveState('idle'), 2200);
      return;
    }
    setSaveState('saving');
    await flushDraft();
    setSaveState('saved');
    savedFlashRef.current = setTimeout(() => setSaveState('idle'), 2200);
  }

  useEffect(() => () => { if (savedFlashRef.current) clearTimeout(savedFlashRef.current); }, []);

  useEffect(() => {
    // The prompt of every live item rides along with the text, so the draft can be
    // re-keyed if the coach changes the template underneath it (remapDraftKeys).
    const prompts = {};
    [...questions, ...exercises].forEach(i => { prompts[i.id] = i.prompt; });
    draftRef.current = { answers, notes: exNotes, prompts };
    if (!hydratedRef.current || !userIdRef.current) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      saveTimerRef.current = null;
      persistDraft();
    }, 400);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [answers, exNotes, questions, exercises, persistDraft]);

  // The app going to the background is the exact moment the text would have been
  // lost before — write it out there too, not just on the debounce.
  useEffect(() => {
    const sub = AppState.addEventListener('change', st => {
      if (st !== 'active') flushDraft();
    });
    return () => sub?.remove?.();
  }, [flushDraft]);

  // On focus: write out anything still pending, then re-read. On blur (the
  // cleanup): flush, so tab-switching mid-sentence keeps the sentence.
  useFocusEffect(useCallback(() => {
    if (loadedRef.current) flushDraft().then(fetchCheckup);
    return () => { flushDraft(); };
  }, [fetchCheckup, flushDraft]));

  // Lazily create the draft check-up row (born on first clip-add / submit).
  async function ensureDraft() {
    if (checkup) return checkup;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('Not signed in.');
    const { data, error } = await supabase
      .from('checkups')
      .insert({ student_id: user.id })
      .select()
      .single();
    if (error) throw error;
    setCheckup(data);
    return data;
  }

  async function handleAddVideo(item) {
    setErrorMsg('');
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setErrorMsg('Media library permission is required to add a video.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      quality: 0.7,
    });
    if (result.canceled) return;
    const asset = result.assets[0];

    setUploadingId(item.id);
    setUploadPct(0);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not signed in.');

      const draft = await ensureDraft();

      // Straight to Cloudinary, which transcodes to H.264. A phone films HEVC,
      // which the player's own phone plays fine but a desktop browser paints
      // BLACK (audio and scrubber work, picture doesn't) — so the coach could
      // hear the clip and not see it. See lib/cloudinaryVideo.js. The clip is
      // streamed off the device, never read into JS memory.
      const { url: publicUrl, publicId } = await uploadVideoToCloudinary(asset, {
        maxBytes: MAX_VIDEO_BYTES, sizeLabel: 'clip',
        onProgress: f => setUploadPct(Math.round(f * 100)),
      });

      // Many clips per exercise — APPEND this one (don't replace prior clips).
      const { data: row, error: insErr } = await supabase
        .from('checkup_videos')
        .insert({
          checkup_id: draft.id, student_id: user.id, item_id: item.id,
          prompt: item.prompt, storage_path: publicId, video_url: publicUrl,
          order_index: item.order_index ?? 0,
        })
        .select()
        .single();
      if (insErr) throw insErr;

      setExVideos(m => ({ ...m, [item.id]: [ ...(m[item.id] ?? []), row ] }));
    } catch (e) {
      setErrorMsg(e.message ?? 'Video upload failed.');
    }
    setUploadingId(null);
    setUploadPct(0);
  }

  async function handleRemoveVideo(item, video) {
    if (!video) return;
    setExVideos(m => ({ ...m, [item.id]: (m[item.id] ?? []).filter(x => x.id !== video.id) }));
    await deleteCheckupVideo(video);
  }

  // Tick / untick one of the week's goals. Optimistic: the box flips under the
  // finger and the write follows. A failed write is logged, not shouted about —
  // the next load re-reads the truth, and nothing here is worth an error banner
  // over the player's own progress.
  async function handleToggleGoal(goal) {
    if (!goal?.id) return;
    const next = !goal.done;
    setGoals(gs => gs.map(g => (g.id === goal.id
      ? { ...g, done: next, done_at: next ? new Date().toISOString() : null }
      : g)));
    await setGoalDone(goal.id, next);
  }

  async function handleSubmit() {
    setErrorMsg('');
    const anyAnswer = Object.values(answers).some(t => t && t.trim());
    const anyNote  = Object.values(exNotes).some(t => t && t.trim());
    const anyVideo = Object.values(exVideos).some(arr => arr && arr.length > 0);
    if (!anyAnswer && !anyNote && !anyVideo) {
      setErrorMsg('Answer at least one question, write a note or add an exercise video before submitting.');
      return;
    }
    setSubmitting(true);
    // Is this a re-save of a check-up that already went out (the EDIT path), or a
    // genuine send? Only a send ends the week — see closeActiveGoals below. Read
    // before anything is written, while `checkup` still describes what was there.
    const wasSubmitted = !!checkup?.submitted_at;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not signed in.');
      const draft = await ensureDraft();

      // Part 1 — write a snapshot answer row per question (fresh each submit).
      await supabase.from('checkup_answers').delete().eq('checkup_id', draft.id);
      const answerRows = questions.map((q, i) => ({
        checkup_id: draft.id, student_id: user.id, item_id: q.id,
        prompt: q.prompt, answer_text: (answers[q.id] ?? '').trim() || null, order_index: i,
      }));
      // Part 2 — the per-exercise note gets a row of its OWN (order_index above
      // EXERCISE_NOTE_BASE marks it as a Part-2 note). Without this, "no clip, but
      // here's what happened" vanished at submit because notes only lived on clips.
      exercises.forEach((ex, i) => {
        const note = (exNotes[ex.id] ?? '').trim();
        if (!note) return;
        answerRows.push({
          checkup_id: draft.id, student_id: user.id, item_id: ex.id,
          prompt: ex.prompt, answer_text: note, order_index: EXERCISE_NOTE_BASE + i,
        });
      });
      if (answerRows.length) {
        const { error: ansErr } = await supabase.from('checkup_answers').insert(answerRows);
        if (ansErr) throw ansErr;
      }

      // Part 2 — attach the player's per-exercise note to every clip of that
      // exercise (mirrored so it survives if any single clip is later removed).
      // The clip's item_id/prompt/order are re-stamped from the exercise it is
      // shown under, so a check-up submitted after a template change is stored the
      // way it was filled in — not the way it was first uploaded.
      await Promise.all(
        Object.entries(exVideos).flatMap(([itemId, arr]) => {
          const ex = exercises.find(e => e.id === itemId);
          return (arr ?? []).map(v =>
            supabase.from('checkup_videos')
              .update({
                answer_text: (exNotes[itemId] ?? '').trim() || null,
                item_id: itemId,
                prompt: ex?.prompt ?? v.prompt ?? null,
                order_index: ex?.order_index ?? v.order_index ?? 0,
              })
              .eq('id', v.id));
        })
      );

      const { error } = await supabase
        .from('checkups')
        .update({ submitted_at: new Date().toISOString() })
        .eq('id', draft.id)
        .select()
        .single();
      if (error) throw error;

      // THE SPACE POLICY — this check-up is now the only one. Every earlier one
      // (clips, notes, answers, old feedback) is wiped right here, so a player
      // never holds more than one check-up's worth of storage. Re-submitting an
      // edited check-up reuses the same row, so this is a no-op in that case.
      await purgePreviousCheckups(user.id, draft.id);

      // The week is over: file this week's goals under the submission that ended
      // it. They stop being "this week's" and become the score the coach opens
      // their review on. Ordered AFTER the purge — the goals point at this row,
      // and the purge is what makes it the surviving one.
      //
      // Only on a REAL send. Re-saving an already-submitted check-up (the EDIT
      // path reuses the same row) closes nothing: that week was filed when it was
      // first sent, and anything open now is the NEXT set the coach has since
      // written. closeActiveGoals guards the same case from the other side.
      if (!wasSubmitted) await closeActiveGoals(user.id, draft.id);

      // Sent — the local draft has served its purpose.
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
      await clearCheckupDraft(user.id);
      setSavedAt(null);

      draftRef.current = { answers: {}, notes: {}, prompts: {} };   // nothing left to autosave

      // The check-up just sent IS the player's check-up now — every trace of the
      // compose session goes BEFORE the reload. Clearing these after it was the
      // bug: fetchCheckup still saw newSessionRef and re-opened a blank form over
      // the submitted row, which is the EDIT state, with nothing in it.
      newSessionRef.current = false;
      parkedRef.current = null;
      setParkedNew(null);
      setPrevSubmission(null);
      setAnswers({});
      setExNotes({});
      setExVideos({});
      setOrphanVideos([]);
      setComposing(false);

      // Reload the submitted view from what we just wrote.
      await fetchCheckup();
      refreshCheckupDot();   // this week's check-up is in → drop the tab dot
    } catch (e) {
      setErrorMsg(e.message ?? 'Could not submit. Please try again.');
    }
    setSubmitting(false);
  }

  // Open a blank check-up over the submitted one. The submitted row is NOT touched
  // (it is replaced only when the new one is actually sent) — we simply stash it so
  // BACK TO MY CHECK-UP can restore it. Confirmed first while it is still awaiting
  // feedback, because that is the tap people regret.
  function startNew() {
      const stash = checkup?.submitted_at
      ? { checkup, subAnswers, subVideos, subNotes }
      : null;
    const go = async () => {
      setErrorMsg('');
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
      setCheckup(null);
      setAnswers({});
      setExNotes({});
      setExVideos({});
      setOrphanVideos([]);
      setSubAnswers([]);
      setSubVideos([]);
      setSubNotes([]);
      newSessionRef.current = !!stash;
      setPrevSubmission(stash);
      setComposing(true);
      // Words the player saved on this device are the whole point of SAVE
      // PROGRESS — the new check-up opens ON them, it does not wipe them.
      const held = await loadCheckupDraft(userIdRef.current);
      const draft = remapDraftKeys(held, [...questions, ...exercises]);
      setAnswers(draft?.answers ?? {});
      setExNotes(draft?.notes ?? {});
      setSavedAt(held?.updatedAt ?? null);
    };
    if (stash && !checkup.feedback_at) {
      setConfirm({
        title: 'START NEW CHECK-UP',
        message: 'The one you already sent stays saved — you can go back to it any time until you send the new one.',
        confirmLabel: '＋  START NEW',
        onConfirm: go,
      });
    } else {
      go();
    }
  }

  // The way BACK to the sent check-up — a look, not a decision. The new one is
  // PARKED, not thrown away: the text is written out to the device first, the
  // clips (and the draft row they created) are left alone, and everything on
  // screen is held in parkedNew so RESUME restores it untouched.
  async function backToSubmitted() {
    const prev = prevSubmission;
    if (!prev) return;
    setErrorMsg('');
    await flushDraft();
    const held = {
      prev,
      checkup,
      answers, exVideos, exNotes, orphanVideos,
    };
    parkedRef.current = held;
    setParkedNew(held);
    newSessionRef.current = false;
    setPrevSubmission(null);
    setCheckup(prev.checkup);
    setSubAnswers(prev.subAnswers);
    setSubVideos(prev.subVideos);
    setSubNotes(prev.subNotes ?? []);
    setComposing(false);
  }

  // Pick the parked check-up back up, exactly as it was left.
  function resumeNew() {
    const held = parkedRef.current ?? parkedNew;
    if (!held) return;
    setErrorMsg('');
    parkedRef.current = null;
    setParkedNew(null);
    newSessionRef.current = true;
    setPrevSubmission(held.prev);
    setCheckup(held.checkup);
    setAnswers(held.answers);
    setExVideos(held.exVideos);
    setExNotes(held.exNotes);
    setOrphanVideos(held.orphanVideos ?? []);
    setSubAnswers([]);
    setSubVideos([]);
    setSubNotes([]);
    setComposing(true);
  }

  // Throw the new check-up away for good — the only destructive path, and it says
  // so. Works both from inside the form and from the sent view while it is parked.
  function discardNew() {
    const held = parkedRef.current ?? parkedNew;
    const prev = held?.prev ?? prevSubmission;
    if (!prev) return;
    const draftRow = held ? held.checkup : checkup;
    const go = async () => {
      setErrorMsg('');
      if (saveTimerRef.current) { clearTimeout(saveTimerRef.current); saveTimerRef.current = null; }
      // A clip added to the new check-up already created its row — drop it, or it
      // would stay the player's latest check-up and hide the submitted one.
      if (draftRow?.id && !draftRow.submitted_at && draftRow.id !== prev.checkup.id) {
        await discardDraftCheckup(draftRow.id);
      }
      await clearCheckupDraft(userIdRef.current);
      draftRef.current = { answers: {}, notes: {}, prompts: {} };
      setSavedAt(null);
      setAnswers({});
      setExVideos({});
      setExNotes({});
      setOrphanVideos([]);
      newSessionRef.current = false;
      parkedRef.current = null;
      setParkedNew(null);
      setPrevSubmission(null);
      setCheckup(prev.checkup);
      setSubAnswers(prev.subAnswers);
      setSubVideos(prev.subVideos);
      setSubNotes(prev.subNotes ?? []);
      setComposing(false);
    };
    setConfirm({
      title: 'DISCARD NEW CHECK-UP',
      message: 'Delete everything in the new check-up — answers, notes and clips? Your sent check-up is not affected.',
      confirmLabel: '✕  DISCARD IT',
      tone: 'danger',
      onConfirm: go,
    });
  }

  // Re-open the SUBMITTED check-up for editing (same row): pour its saved answers,
  // clips and notes back into the compose maps, then flip to compose mode. SUBMIT
  // re-writes the same checkup (ensureDraft returns the existing row). Allowed only
  // while awaiting feedback — once the coach has replied, editing is closed.
  function editSubmission() {
    setErrorMsg('');
    // Part 1 — answers bind by item_id, else by the prompt snapshot, for the same
    // reason the clips do: the coach may have re-authored the template since.
    const amap = {};
    const qByName = new Map();
    questions.forEach(q => {
      const k = normalizePrompt(q.prompt);
      if (k && !qByName.has(k)) qByName.set(k, q);
    });
    const qIds = new Set(questions.map(q => q.id));
    subAnswers.forEach(a => {
      const target = (a.item_id && qIds.has(a.item_id))
        ? a.item_id
        : qByName.get(normalizePrompt(a.prompt))?.id;
      if (target) amap[target] = a.answer_text ?? '';
    });

    // Part 2 — the clips the player already sent must come BACK into the form.
    const bound = bindVideosToExercises(subVideos, exercises);
    // Notes stored as their own rows win over the copy mirrored onto the clips —
    // and they are the ONLY home a note has when the exercise was never filmed.
    const nmap = { ...bound.notes };
    const exByName = new Map();
    exercises.forEach(e => {
      const k = normalizePrompt(e.prompt);
      if (k && !exByName.has(k)) exByName.set(k, e);
    });
    const exIds = new Set(exercises.map(e => e.id));
    subNotes.forEach(n => {
      const target = (n.item_id && exIds.has(n.item_id))
        ? n.item_id
        : exByName.get(normalizePrompt(n.prompt))?.id;
      if (target && n.answer_text) nmap[target] = n.answer_text;
    });
    setAnswers(amap);
    setExVideos(bound.byItem);
    setExNotes(nmap);
    setOrphanVideos(bound.orphans);
    repairVideoLinks(bound.repairs);
    setComposing(true);
  }

  // Drop a clip that has no exercise left to belong to.
  async function handleRemoveOrphan(video) {
    setOrphanVideos(list => list.filter(x => x.id !== video.id));
    await deleteCheckupVideo(video);
  }

  // The submitted Part 2: one card per exercise — the clips grouped by exercise,
  // plus any exercise the player only wrote a note for (nothing filmed).
  const subCards = useMemo(() => buildExerciseCards(subVideos, subNotes), [subVideos, subNotes]);

  const reviewed = !composing && !!checkup?.feedback_at;
  // TUTORIAL-ONLY preview of the coach's reply. On the tour's GET FEEDBACK step a
  // player who hasn't been answered yet has nothing on screen to point at, so the
  // step used to describe an invisible card. Instead we render an EXAMPLE of it —
  // same card, same WATCH FEEDBACK VIDEO button — tagged as the real one so the
  // highlight lands on it. It exists only while that step is showing (the tour
  // publishes its id) and only when there is no real feedback to show instead.
  const { stepId, tourOpen } = useTour();
  // The coach's last reply, shown as a standing card whenever the CURRENT
  // check-up isn't the one carrying it (composing, or sent and still waiting).
  const standingFeedback = !reviewed && lastFeedback && (lastFeedback.feedback_note || lastFeedback.feedback_url)
    ? lastFeedback
    : null;
  const showFeedbackDemo = stepId === 'checkup.feedback' && !reviewed && !standingFeedback;
  const editing  = composing && !!checkup?.submitted_at;   // re-opening a submitted check-up
  const hasTemplate = templateSource !== 'none' && (questions.length + exercises.length) > 0;
  // Has a submission landed inside the CURRENT weekly cycle? (Same rule as the
  // tab dot — see checkupDueState in lib/checkups.)
  const cycleStart = checkupCycleStart(checkupDay);
  const sentThisCycle = !!checkup?.submitted_at && !!cycleStart
    && new Date(checkup.submitted_at) >= cycleStart;
  // The check-up day has arrived (or passed) and nothing has been sent for THIS
  // cycle — so the banner about the previous submission has to be followed by
  // what the player still owes. Same schedule the ScheduleBar chip reads.
  const schedStatus = checkupSchedule(checkupDay)?.status ?? null;
  const thisCycleDue = !sentThisCycle && (schedStatus === 'today' || schedStatus === 'grace');

  // The submitted check-up is collapsed by default — see the disclosure button.
  // The guided tour aims two of its steps at the YOUR ANSWERS and YOUR EXERCISES
  // headings, which don't exist while it's folded, so the tour forces it open for
  // as long as it runs. `tourOpen` rather than a step id: those two steps carry no
  // `id` of their own, and an open panel is harmless on the other steps.
  const hasSubmission = subAnswers.length > 0 || subCards.length > 0;
  const subOpen = showSubmission || tourOpen;

  // The two panes. The guided tour walks elements from BOTH halves (the milestones,
  // the form, SUBMIT), and a step cannot point an arrow at something that isn't
  // mounted — so while the tour is running the screen falls back to the single
  // scroll it used to be and shows everything.
  const showGoals = tourOpen || pane === 'goals';
  const showForm  = tourOpen || pane === 'form';
  // The goals pane standing ALONE (i.e. not the tour's everything-at-once view) —
  // the case where the milestones gets the full height of the screen.
  const goalsOnly = showGoals && !showForm;

  // The coach's word belongs with the milestones, on the face of the screen —
  // whether it was written on the check-up currently showing (`reviewed`) or is
  // the standing one carried over from the last reply.
  const faceFeedback = reviewed ? checkup : standingFeedback;
  const goalScore = goalProgress(goals.length ? goals : closedGoals);

  return (
    <ScreenFrame fill ready={!loading}>
      <View style={styles.card}>
        <ScreenHeader title="WEEKLY CHECK-UP" />

        {/* The switch between the two halves. OUTSIDE the ScrollView on purpose —
            it is how you leave the pane you're in, so it can never be scrolled
            off. Hidden while the tour runs (both panes are showing then) and
            while the screen is still loading. */}
        {!loading && !tourOpen && (
          <PaneTabs
            pane={pane}
            onChange={setPane}
            score={goalScore.total ? `${goalScore.done}/${goalScore.total}` : null}
            complete={goalScore.complete}
            due={thisCycleDue}
          />
        )}

        <View ref={tourBoxRef} collapsable={false} style={styles.scrollBox}>
        <ScrollView
          ref={tourScrollRef}
          style={styles.scroll}
          // On the goals pane the milestones is the ONLY thing here, so it takes the
          // whole canvas rather than sitting as a small card under the status line
          // with a screen of black beneath it. flexGrow lets the content still
          // scroll if a six-milestone list outgrows a short phone.
          contentContainerStyle={[styles.body, goalsOnly && styles.bodyFill]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onScroll={e => { tourViewport.current.scrollY = e.nativeEvent.contentOffset.y; }}
          onLayout={e => { tourViewport.current.viewportH = e.nativeEvent.layout.height; }}
        >
          {!loading && (
            <View ref={tourStatusRef} collapsable={false}>
              <ScheduleBar checkupDay={checkupDay} sent={sentThisCycle} reviewed={reviewed} />
            </View>
          )}

          {/* ── THE FACE OF THE CHECK-UP ──
              The week's milestones, above everything else the screen does. While
              goals are open they are tappable — the player ticks them off as the
              week goes. Once the check-up is sent they close, and the card holds
              the week just finished (read-only) until the coach sets the next
              one, so this spot is never empty mid-cycle. With nothing set at all
              it explains itself rather than disappearing. */}
          {!loading && showGoals && (
            <View ref={tourGoalsRef} collapsable={false} style={goalsOnly && styles.goalsFill}>
              {goals.length > 0 ? (
                <GoalsCard goals={goals} onToggle={handleToggleGoal} fill={goalsOnly} />
              ) : (
                <GoalsCard
                  goals={closedGoals}
                  readOnly
                  fill={goalsOnly}
                  title={closedGoals.length ? 'LAST WEEK’S MILESTONES' : 'THIS WEEK’S MILESTONES'}
                  emptyText="Your coach sets your milestones for the week when they reply to your check-up. They show up right here — tick them off as you reach them."
                />
              )}
            </View>
          )}

          {/* The coach's LATEST feedback, on the CHECK-UP side — the GOALS pane is
              the milestones and nothing else. It survives sending a new check-up (see
              purgePreviousCheckups), so the note and the video link stay readable
              right through the wait for the next reply, whichever check-up row is
              actually carrying them. */}
          {showForm && !!faceFeedback && (
            <View ref={tourFeedbackRef} collapsable={false} style={styles.feedbackCard}>
              <SectionTitle>COACH FEEDBACK</SectionTitle>
              <Text style={styles.feedbackMeta}>
                {(reviewed ? 'ON THIS CHECK-UP  ·  ' : 'LATEST  ·  ') + formatDate(faceFeedback.feedback_at)}
              </Text>
              {!!faceFeedback.feedback_note && (
                <Text style={styles.feedbackNote}>{faceFeedback.feedback_note}</Text>
              )}
              {!!faceFeedback.feedback_url && (
                <PillButton
                  label="▶  WATCH FEEDBACK VIDEO"
                  onPress={() => Linking.openURL(faceFeedback.feedback_url)}
                  variant="solid"
                  tone="accent"
                  style={{ marginTop: 14 }}
                />
              )}
            </View>
          )}

          {/* Tutorial-only: what the coach's reply will look like when it lands.
              Sits at the top so the tour's scroll-to-top puts it in view, and
              carries the REAL feedback tag (the two can never co-exist — this
              only renders when there is no actual feedback). */}
          {showFeedbackDemo && (
            <View
              ref={tourFeedbackRef}
              collapsable={false}
              style={[styles.feedbackCard, styles.feedbackDemo]}
              pointerEvents="none"
            >
              <SectionTitle>COACH FEEDBACK</SectionTitle>
              <Text style={styles.feedbackDemoTag}>EXAMPLE — THIS IS WHAT ARRIVES</Text>
              <Text style={styles.feedbackNote}>
                Solid week. Your handstand line is straighter — keep the ribs closed on
                the entry. Full notes in the video.
              </Text>
              <PillButton
                label="▶  WATCH FEEDBACK VIDEO"
                onPress={() => {}}
                variant="solid"
                tone="accent"
                style={{ marginTop: 14 }}
              />
            </View>
          )}

          {/* NOTHING ELSE GOES ON THE GOALS PANE. No call to action, no crossing
              over — the CHECK-UP tab above is the way across, and everything that
              is about filling the check-up in (SUBMIT included) lives on that
              side. This half of the screen is the week's milestones and only that. */}

          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={C.iceGlow} /></View>
          ) : !showForm ? null : composing && !hasTemplate ? (
            <View ref={tourFormRef} collapsable={false} style={styles.emptyBox}>
              <Text style={styles.emptyIcon}>◇</Text>
              <Text style={styles.emptyTitle}>NO CHECK-UP YET</Text>
              <Text style={styles.emptyText}>
                Your coach hasn't set up your check-up yet. Once they do, your questions and
                exercises will appear here.
              </Text>
            </View>
          ) : composing ? (
            <>
              {/* Only the EDIT state still explains itself — the plain "fill this
                  in" blurb was noise above a form that speaks for itself. */}
              {!!prevSubmission && (
                <View style={styles.backNotice}>
                  <Text style={styles.backNoticeText}>
                    NEW CHECK-UP — going back keeps this one saved
                  </Text>
                  <PillButton
                    label="←  BACK TO MY CHECK-UP"
                    onPress={backToSubmitted}
                    disabled={submitting || !!uploadingId}
                    tone="accent"
                    variant="outline"
                    size="md"
                    style={{ marginTop: 10 }}
                  />
                </View>
              )}

              {editing && (
                <Text style={styles.intro}>
                  Editing your submitted check-up — change any answer, add or remove clips,
                  then re-submit. Your coach sees the updated version.
                </Text>
              )}

              {/* Part 1 — questions */}
              {questions.length > 0 && (
                <>
                  <View ref={tourFormRef} collapsable={false}><PartTitle n={1} label="QUESTIONS" /></View>
                  {questions.map(q => (
                    <View key={q.id} style={styles.qBlock}>
                      <Text style={styles.qPrompt}>{q.prompt}</Text>
                      {/* An empty box stops people who have nothing written to
                          say. A number is always answerable, so the way out is
                          on the question itself. */}
                      <Text style={styles.qHint}>[ you can also grade it 1–10 ]</Text>
                      <TextInput
                        style={styles.answerInput}
                        placeholder="Your answer… or a number 1–10"
                        placeholderTextColor={C.textMuted}
                        value={answers[q.id] ?? ''}
                        onChangeText={t => setAnswers(m => ({ ...m, [q.id]: t }))}
                        multiline
                        textAlignVertical="top"
                      />
                    </View>
                  ))}
                </>
              )}

              {/* Part 2 — exercises */}
              {exercises.length > 0 && (
                <>
                  <View style={{ height: 10 }} />
                  <View ref={tourVideosRef} collapsable={false}>
                    <PartTitle n={2} label="EXERCISES" />
                  </View>
                  {exercises.map((ex, exi) => {
                    const vids = exVideos[ex.id] ?? [];
                    return (
                      <View key={ex.id} style={styles.exCard}>
                        {/* Numbered header + accent rail: with several exercises
                            stacked, the eye needs a hard start for each one. */}
                        <View style={styles.exHead}>
                          <Text style={styles.exIndex}>EXERCISE {exi + 1} / {exercises.length}</Text>
                          {vids.length > 0 && (
                            <Text style={styles.exCount}>
                              {vids.length} {vids.length > 1 ? 'CLIPS' : 'CLIP'}
                            </Text>
                          )}
                        </View>
                        <Text style={styles.exName}>{ex.prompt}</Text>
                        {!!ex.description && <Text style={styles.exDesc}>{ex.description}</Text>}
                        {!!ex.video_url && (
                          <View style={styles.refBlock}>
                            <Text style={styles.refLabel}>COACH'S REFERENCE</Text>
                            <VideoPlayer url={ex.video_url} height={190} />
                          </View>
                        )}

                        <Text style={styles.yourClipLabel}>
                          {vids.length > 1 ? `YOUR VIDEOS · ${vids.length}` : 'YOUR VIDEO'}
                        </Text>
                        {vids.map((v, i) => (
                          <View key={v.id} style={[styles.clipCard, i > 0 && { marginTop: 14 }]}>
                            {vids.length > 1 && (
                              <Text style={styles.clipTag}>CLIP {i + 1} OF {vids.length}</Text>
                            )}
                            <VideoPlayer url={v.video_url} height={190} />
                            <View style={styles.clipActions}>
                              <TouchableOpacity onPress={() => Linking.openURL(playableVideoUrl(v.video_url) ?? v.video_url)}>
                                <Text style={styles.openLink}>⤓  OPEN</Text>
                              </TouchableOpacity>
                              <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemoveVideo(ex, v)}>
                                <Text style={styles.removeBtnText}>✕  REMOVE</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        ))}
                        <PillButton
                          label={uploadingId === ex.id
                            ? (uploadPct > 0 ? `UPLOADING… ${uploadPct}%` : 'UPLOADING…')
                            : vids.length ? '＋  ADD ANOTHER VIDEO' : '＋  ADD YOUR VIDEO'}
                          onPress={() => handleAddVideo(ex)}
                          loading={uploadingId === ex.id}
                          tone="accent"
                          size="sm"
                          style={[styles.addBtn, vids.length > 0 && { marginTop: 12 }]}
                        />

                        <TextInput
                          style={[styles.answerInput, { marginTop: 12 }]}
                          placeholder="A few words about how it felt — or why there's no clip…"
                          placeholderTextColor={C.textMuted}
                          value={exNotes[ex.id] ?? ''}
                          onChangeText={t => setExNotes(m => ({ ...m, [ex.id]: t }))}
                          maxLength={NOTE_MAX}
                          multiline
                          textAlignVertical="top"
                        />
                      </View>
                    );
                  })}
                </>
              )}

              {/* Clips left over from an exercise the coach has since removed or
                  renamed. Visible and removable — never silently carried along. */}
              {orphanVideos.length > 0 && (
                <View style={[styles.exCard, styles.orphanCard]}>
                  <View style={styles.exHead}>
                    <Text style={styles.orphanIndex}>UNLINKED CLIPS</Text>
                    <Text style={styles.exCount}>{orphanVideos.length}</Text>
                  </View>
                  <Text style={styles.orphanNote}>
                    These clips belong to an exercise your coach has changed. They are still
                    attached to this check-up — remove them if they no longer apply.
                  </Text>
                  {orphanVideos.map((v, i) => (
                    <View key={v.id} style={[styles.clipCard, { marginTop: i > 0 ? 14 : 14 }]}>
                      {!!v.prompt && <Text style={styles.clipTag}>{v.prompt}</Text>}
                      <VideoPlayer url={v.video_url} height={190} />
                      <View style={styles.clipActions}>
                        <TouchableOpacity onPress={() => Linking.openURL(playableVideoUrl(v.video_url) ?? v.video_url)}>
                          <Text style={styles.openLink}>⤓  OPEN</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemoveOrphan(v)}>
                          <Text style={styles.removeBtnText}>✕  REMOVE</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ))}
                </View>
              )}

              {!!errorMsg && <ErrorBox msg={errorMsg} />}

              {/* SAVE keeps the check-up open — the words are kept on this device
                  so life can interrupt and the player picks it back up later.
                  SUBMIT is the one that sends it to the coach. */}
              {!editing && (
                <>
                  <PillButton
                    label={
                      saveState === 'saving' ? 'SAVING…'
                      : saveState === 'saved' ? '✓  SAVED'
                      : saveState === 'empty' ? 'NOTHING TO SAVE YET'
                      : 'SAVE PROGRESS'
                    }
                    onPress={handleSaveDraft}
                    loading={saveState === 'saving'}
                    disabled={submitting || !!uploadingId}
                    tone={saveState === 'saved' ? 'jade' : saveState === 'empty' ? 'muted' : 'accent'}
                    variant="outline"
                    size="md"
                    style={styles.saveBtn}
                  />
                  {!!savedAt && hasDraftText && (
                    <Text style={styles.saveHint}>Saved {formatTime(savedAt)}</Text>
                  )}
                </>
              )}

              <View ref={tourSubmitRef} collapsable={false}>
                <PillButton
                  label={submitting ? (editing ? 'SAVING…' : 'SUBMITTING…') : editing ? 'SAVE CHANGES' : 'SUBMIT CHECK-UP'}
                  onPress={handleSubmit}
                  loading={submitting}
                  disabled={!!uploadingId}
                  variant="solid"
                  tone="accent"
                  size="lg"
                  style={styles.submitBtn}
                />
              </View>
              {!!prevSubmission && (
                <>
                  <PillButton
                    label="←  BACK TO MY CHECK-UP"
                    onPress={backToSubmitted}
                    disabled={submitting || !!uploadingId}
                    tone="muted"
                    variant="outline"
                    size="md"
                    style={{ marginTop: 12 }}
                  />
                  <PillButton
                    label="✕  DISCARD THIS NEW CHECK-UP"
                    onPress={discardNew}
                    disabled={submitting || !!uploadingId}
                    tone="danger"
                    variant="outline"
                    size="md"
                    style={{ marginTop: 12 }}
                  />
                </>
              )}
              {editing && (
                <PillButton
                  label="✕  CANCEL EDIT"
                  onPress={() => { setErrorMsg(''); fetchCheckup(); }}
                  disabled={submitting || !!uploadingId}
                  tone="muted"
                  variant="outline"
                  size="md"
                  style={{ marginTop: 12 }}
                />
              )}
            </>
          ) : (
            <>
              {/* Status banner — one line: what happened, then when.
                  It has to name WHICH cycle it is talking about. This banner and
                  the ScheduleBar above it answer two different questions — "what
                  happened to my last submission" and "do I owe one this week" —
                  and when the last submission predates the current cycle both
                  are true at once: the bar reads LATE in red while this said
                  "SENT — AWAITING FEEDBACK". Both correct, and together they
                  looked like a bug. Saying LAST CHECK-UP separates the weeks. */}
              <View style={styles.banner}>
                <Text style={styles.bannerText}>
                  {reviewed ? 'CURRENT FEEDBACK TIME'
                    : sentThisCycle ? 'SENT — AWAITING FEEDBACK'
                    : 'LAST CHECK-UP — AWAITING FEEDBACK'}
                </Text>
                {!!checkup?.submitted_at && (
                  <Text style={styles.bannerSub}>
                    {/* "still editable" only where editing makes sense. Re-opening
                        a previous cycle's check-up doesn't discharge this week's. */}
                    {'·  ' + formatDate(checkup.submitted_at) + (!reviewed && sentThisCycle ? ' · still editable' : '')}
                  </Text>
                )}
                {thisCycleDue && (
                  <Text style={styles.bannerDue}>
                    THIS WEEK'S CHECK-UP IS STILL OPEN — START A NEW ONE BELOW
                  </Text>
                )}
              </View>

              {/* The coach's reply to THIS check-up is not rendered here any more:
                  it moved to the GOALS pane, next to the milestones that came out of
                  it. One card, one place, whichever check-up carries it. */}

              {/* Their submission (read-only), behind one tap.
                  It used to be permanently open, so the screen a player lands on
                  after sending was a wall of their own already-answered questions
                  and clips — the parts that need attention (the coach's feedback,
                  what is still owed this week, the two actions) were pushed below
                  a full page of scroll. It is a RECORD, not a task: kept, but
                  folded away until asked for. */}
              {hasSubmission && (
                <TouchableOpacity
                  style={styles.discloseBtn}
                  onPress={() => setShowSubmission(v => !v)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.discloseText}>
                    {showSubmission ? 'HIDE MY CHECK-UP' : 'MY CHECK-UP'}
                  </Text>
                  <Text style={styles.discloseMeta}>
                    {subAnswers.length > 0 && `${subAnswers.length} ANSWER${subAnswers.length === 1 ? '' : 'S'}`}
                    {subAnswers.length > 0 && subCards.length > 0 && '  ·  '}
                    {subCards.length > 0 && `${subCards.length} EXERCISE${subCards.length === 1 ? '' : 'S'}`}
                  </Text>
                  <Text style={styles.discloseChevron}>{showSubmission ? '▲' : '▼'}</Text>
                </TouchableOpacity>
              )}

              {subOpen && subAnswers.length > 0 && (
                <>
                  <View ref={tourAnswersRef} collapsable={false}><SectionTitle>YOUR ANSWERS</SectionTitle></View>
                  {subAnswers.map(a => (
                    <View key={a.id} style={styles.qBlock}>
                      <Text style={styles.qPrompt}>{a.prompt}</Text>
                      <View style={styles.notePanel}>
                        <Text style={styles.notePanelText}>{a.answer_text || '—'}</Text>
                      </View>
                    </View>
                  ))}
                </>
              )}
              {subOpen && subCards.length > 0 && (
                <>
                  <View ref={tourExercisesRef} collapsable={false}>
                    <SectionTitle>YOUR EXERCISES</SectionTitle>
                  </View>
                  {subCards.map((g, gi, all) => (
                    <View key={g.key} style={styles.exCard}>
                      <View style={styles.exHead}>
                        <Text style={styles.exIndex}>EXERCISE {gi + 1} / {all.length}</Text>
                        {g.videos.length > 1 && (
                          <Text style={styles.exCount}>{g.videos.length} CLIPS</Text>
                        )}
                        {g.videos.length === 0 && (
                          <Text style={styles.exCount}>NOTE ONLY</Text>
                        )}
                      </View>
                      {!!g.prompt && <Text style={styles.exName}>{g.prompt}</Text>}
                      {g.videos.map((v, i) => (
                        <View key={v.id} style={i > 0 ? styles.clipSplit : undefined}>
                          {g.videos.length > 1 && (
                            <Text style={styles.clipTag}>CLIP {i + 1} OF {g.videos.length}</Text>
                          )}
                          <VideoPlayer url={v.video_url} height={190} style={{ marginTop: 10 }} />
                          <TouchableOpacity onPress={() => Linking.openURL(playableVideoUrl(v.video_url) ?? v.video_url)}>
                            <Text style={styles.openLink}>⤓  OPEN</Text>
                          </TouchableOpacity>
                        </View>
                      ))}
                      {!!g.note && (
                        <View style={styles.notePanel}>
                          <Text style={styles.notePanelText}>{g.note}</Text>
                        </View>
                      )}
                    </View>
                  ))}
                </>
              )}

              {/* A new check-up is waiting where it was left — the way back to it
                  is the main action here, and throwing it away is a separate tap. */}
              {parkedNew ? (
                <>
                  <View style={styles.backNotice}>
                    <Text style={styles.backNoticeText}>
                      YOUR NEW CHECK-UP IS SAVED — NOT SENT YET
                    </Text>
                  </View>
                  <PillButton
                    label="→  BACK TO MY NEW CHECK-UP"
                    onPress={resumeNew}
                    variant="solid"
                    tone="accent"
                    size="lg"
                    style={styles.submitBtn}
                  />
                  <PillButton
                    label="✕  DISCARD THE NEW CHECK-UP"
                    onPress={discardNew}
                    tone="danger"
                    variant="outline"
                    size="md"
                    style={{ marginTop: 14 }}
                  />
                </>
              ) : (
                <>
                  {/* Edit is always shown, but locked once the coach has reviewed. */}
                  <PillButton
                    label={reviewed ? 'COACH REVIEWED · EDIT NOT AVAILABLE' : '✎  EDIT MY CHECK-UP'}
                    onPress={editSubmission}
                    disabled={reviewed}
                    variant="solid"
                    tone={reviewed ? 'muted' : 'accent'}
                    size="lg"
                    style={styles.submitBtn}
                  />
                  <PillButton
                    label="＋  START NEW CHECK-UP"
                    onPress={startNew}
                    tone={reviewed ? 'accent' : 'muted'}
                    variant={reviewed ? 'solid' : 'outline'}
                    size="lg"
                    style={{ marginTop: 14 }}
                  />
                </>
              )}
            </>
          )}
        </ScrollView>
        </View>
      </View>

      <SystemConfirm
        visible={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone ?? 'accent'}
        onConfirm={() => { const fn = confirm?.onConfirm; setConfirm(null); fn?.(); }}
        onCancel={() => setConfirm(null)}
      />
    </ScreenFrame>
  );
}

// One quiet status LINE for the coach-set weekly check-up day: an accent tick,
// the day, and a state chip on the right. Deliberately not a filled box — it's a
// system readout above the form, not an alert.
//   · no day set → muted
//   · coach has replied → this cycle is CLOSED, so the line looks ahead: the next
//     check-up's date + a countdown chip
//   · sent, still waiting on the coach → ice SENT
//   · check-up day → ice TODAY   · grace day → red LATE
//   · otherwise → muted countdown
function ScheduleBar({ checkupDay, sent, reviewed }) {
  const now = new Date();
  const sched = checkupSchedule(checkupDay, now);
  if (!sched) {
    return (
      <View style={[styles.schedBlock, styles.schedRow]}>
        <View style={[styles.schedTick, { backgroundColor: C.lockedBorder, shadowOpacity: 0 }]} />
        <Text style={[styles.schedLabel, styles.schedLabelMuted]}>NO CHECK-UP DAY SET</Text>
      </View>
    );
  }

  // Days to the NEXT check-up. checkupSchedule only carries this for 'upcoming';
  // on the day itself the next one is a full week out, and on the grace day it's 6.
  const daysToNext = sched.status === 'upcoming' ? sched.daysUntil
    : sched.status === 'today' ? 7 : 6;

  // WHICH occurrence of that weekday the line is about. Once the coach has replied
  // this cycle is done, so it points at the NEXT one; otherwise at the current cycle.
  const stampDate = (reviewed || sched.status === 'upcoming')
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysToNext)
    : checkupCycleStart(checkupDay);

  // Name the day the line is about: a bare weekday reads as trivia, "NEXT
  // CHECK-UP / SATURDAY 26/9/2026" reads as a deadline.
  const caption = (!reviewed && sched.status === 'today') ? 'CHECK-UP TODAY'
    : (!reviewed && sched.status === 'grace') ? 'CHECK-UP DUE'
    : 'NEXT CHECK-UP';

  let tone = C.textMuted, chip = null;
  if (reviewed) {
    // Feedback is in — nothing owed, so count down to the next check-up.
    tone = C.iceGlow;
    chip = `${daysToNext} DAY${daysToNext === 1 ? '' : 'S'} LEFT`;
  } else if (sent) {
    tone = C.iceGlow;
    chip = 'SENT';
  } else if (sched.status === 'today') {
    tone = C.iceGlow;
    chip = 'TODAY';
  } else if (sched.status === 'grace') {
    // The day AFTER, nothing sent: this is the extension, not a failure. The
    // milestones and the deadline are unchanged — there is simply one more day.
    tone = EXTEND_BLUE;
    chip = '+1 DAY';
  } else {
    // Countdown to the next check-up day.
    chip = `${sched.daysUntil} DAY${sched.daysUntil === 1 ? '' : 'S'} LEFT`;
  }

  // THE WEEK the milestones actually run over, and how far into it the player is
  // (see milestoneProgress). Its own block under the day line: a day name, a date
  // range, a countdown chip and a bar is more than one phone row holds.
  //   · the week ends ON the check-up day, which is a training day, so a Saturday
  //     check-up reads Sunday → Saturday
  //   · once the coach has REPLIED the cycle is closed and the milestones they
  //     just set belong to the week starting tomorrow, so the window jumps forward
  //   · a check-up still open on the grace day EXTENDS this week by one day rather
  //     than moving the schedule — same milestones, one more day, DAY 8 / 8
  const prog = milestoneProgress(checkupDay, now, { reviewed });

  return (
    <View style={styles.schedBlock}>
      <View style={styles.schedRow}>
        <View style={[styles.schedTick, { backgroundColor: tone, shadowColor: tone }]} />
        <View style={styles.schedStack}>
          <Text style={styles.schedCaption}>{caption}</Text>
          <Text style={styles.schedLabel}>
            {sched.dayName.toUpperCase()}
            {!!stampDate && <Text style={styles.schedDate}>{`  ${formatDayStamp(stampDate)}`}</Text>}
          </Text>
        </View>
        <Text style={[styles.schedChip, { color: tone, borderColor: tone }]}>{chip}</Text>
      </View>
      {!!prog && (
        <View style={styles.winBlock}>
          <View style={styles.winRow}>
            {/* No label: the dates sit under the day line with the week's bar
                right below them, and nothing else on this block is a date range —
                naming it only cost the row its left edge. */}
            <Text style={styles.winDates}>
              {/* No year here — the day line above carries it, and this row also
                  has to hold the day counter on a 360px screen. */}
              {formatShortDay(prog.start)}
              <Text style={styles.winArrow}>{'  →  '}</Text>
              {formatShortDay(prog.end)}
            </Text>
            <Text numberOfLines={1} style={[styles.winDay, prog.extended && { color: EXTEND_BLUE }]}>
              {prog.pending ? 'STARTS TOMORROW' : `DAY ${prog.dayIndex}/${prog.totalDays}`}
            </Text>
          </View>
          {/* One pip per day of the week, filled up to today. The week is a
              countdown the player can feel — half a bar is Wednesday, a full bar
              is the check-up. The extra pip of an extended week is tinted, so
              "you got a day" is visible without a word of explanation. */}
          <View style={styles.winTrack}>
            {Array.from({ length: prog.totalDays }).map((_, i) => {
              const on  = i < prog.dayIndex;
              const ext = prog.extended && i === prog.totalDays - 1;
              return (
                <View
                  key={i}
                  style={[
                    styles.winPip,
                    on && styles.winPipOn,
                    ext && (on ? styles.winPipExtOn : styles.winPipExt),
                  ]}
                />
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

// ─── The pane switch ────────────────────────────────────────────────────────────
// Two halves of one screen: the week's MILESTONES (where the player lands) and the
// CHECK-UP itself. A phone can't hold both without one being buried under the
// other, and the milestones is the half that's worth opening the app for — so the
// form waits behind its own tab instead of under a page of scroll.
// Each tab carries its own state: the goals tab its score, the check-up tab a dot
// when this week's is still owed.
function PaneTabs({ pane, onChange, score, complete, due }) {
  const TABS = [
    { key: 'goals', label: 'MILESTONES' },
    { key: 'form',  label: 'CHECK-UP' },
  ];
  return (
    <View style={styles.paneRow}>
      {TABS.map(t => {
        const active = pane === t.key;
        const tone = active && t.key === 'goals' && complete ? '#5FD8F5' : C.iceGlow;
        return (
          <TouchableOpacity
            key={t.key}
            onPress={() => onChange(t.key)}
            activeOpacity={0.85}
            style={[styles.paneTab, active && { borderBottomColor: tone }]}
          >
            <Text style={[styles.paneLabel, active && { color: tone }]}>{t.label}</Text>
            {t.key === 'goals' && !!score && (
              <Text style={[styles.paneBadge, active && { color: tone, borderColor: tone }]}>{score}</Text>
            )}
            {t.key === 'form' && due && <View style={styles.paneDot} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function PartTitle({ n, label }) {
  return (
    <View style={styles.partHead}>
      <View style={styles.partChip}><Text style={styles.partChipText}>PART {n}</Text></View>
      <Text style={styles.sectionTitle}>{label}</Text>
    </View>
  );
}

function SectionTitle({ children }) {
  return (
    <View style={styles.sectionHead}>
      <View style={styles.sectionBar} />
      <Text style={styles.sectionTitle}>{children}</Text>
    </View>
  );
}

function ErrorBox({ msg }) {
  return (
    <View style={styles.errorBox}>
      <Text style={styles.errorText}>⚠  {msg}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  scrollBox: { flex: 1 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: 24, paddingTop: 22, paddingBottom: 40 },
  // Goals pane alone: the content fills the viewport so the milestones card can
  // stretch into it instead of leaving the screen half empty.
  bodyFill: { flexGrow: 1, paddingBottom: 24 },
  goalsFill: { flex: 1 },

  // The pane switch — two tabs on a hairline rule, under the header and above
  // everything that scrolls.
  paneRow: {
    flexDirection: 'row', paddingHorizontal: 24,
    borderBottomWidth: 1, borderBottomColor: C.cardBorder,
  },
  paneTab: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 13, borderBottomWidth: 2, borderBottomColor: 'transparent',
  },
  paneLabel: {
    fontFamily: F.heading, fontSize: 16, letterSpacing: 2.4, color: C.textMuted,
  },
  paneBadge: {
    fontFamily: F.heading, fontSize: 12, letterSpacing: 0.8,
    color: C.textMuted, borderColor: C.textMuted, borderWidth: 1,
    borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2,
  },
  // This week's check-up is still owed — the same red the status line uses.
  paneDot: {
    width: 7, height: 7, borderRadius: 4, backgroundColor: LATE_RED,
    shadowColor: LATE_RED, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9, shadowRadius: 5,
  },

  // Status LINE (not a box): tick · day · state chip, over a hairline rule.
  // The whole status block: the day line, then the milestone week under it, with
  // the hairline rule moved to the bottom of the pair.
  schedBlock: {
    paddingBottom: 14, marginBottom: 20,
    borderBottomWidth: 1, borderBottomColor: C.cardBorder,
  },
  schedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // The days the milestones actually run over — quieter than the day line above
  // it, because it is the span, not the deadline.
  winBlock: { marginTop: 10, paddingLeft: 15 },
  winRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  winDates: {
    flex: 1, fontFamily: F.heading, fontSize: 15, color: C.iceGlow,
    opacity: 0.85, letterSpacing: 1.2,
  },
  winArrow: { color: C.textMuted, letterSpacing: 0 },
  winDay: {
    fontFamily: F.heading, fontSize: 13, color: C.iceGlow,
    opacity: 0.9, letterSpacing: 1.6,
  },
  winTrack: { flexDirection: 'row', gap: 4, marginTop: 8 },
  winPip: {
    flex: 1, height: 5, borderRadius: 3,
    backgroundColor: 'rgba(42,74,106,0.55)',
  },
  winPipOn: {
    backgroundColor: C.iceGlow,
    shadowColor: C.iceGlow, shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8, shadowRadius: 5,
  },
  winPipExt:   { backgroundColor: 'rgba(174,180,255,0.28)' },
  winPipExtOn: { backgroundColor: EXTEND_BLUE, shadowColor: EXTEND_BLUE },
  schedTick: {
    width: 3, height: 22, borderRadius: 2,
    shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  schedSpacer: { flex: 1 },
  schedStack: { flex: 1, gap: 3 },
  schedCaption: {
    fontFamily: F.heading, fontSize: 11, color: C.iceGlow,
    opacity: 0.75, letterSpacing: 2.2,
  },
  schedLabel: { fontFamily: F.heading, fontSize: 20, color: C.text, letterSpacing: 3 },
  schedLabelMuted: { color: C.textMuted },
  schedDate: { fontFamily: F.heading, fontSize: 15, color: C.iceGlow, opacity: 0.7, letterSpacing: 1.2 },
  schedChip: {
    // "6 DAYS LEFT" is the longest state this pill ever holds, so it runs a
    // little tighter than the day line beside it — on a 360px screen the two
    // have to share the row.
    fontFamily: F.heading, fontSize: 13, letterSpacing: 1.4,
    borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5,
  },
  center: { paddingVertical: 80, alignItems: 'center', justifyContent: 'center' },

  // Sits above the blank form while a submitted check-up waits behind it.
  backNotice: {
    borderWidth: 1.5, borderRadius: rr(14), paddingVertical: 14, paddingHorizontal: 18,
    borderColor: C.iceGlow, backgroundColor: 'rgba(74,158,191,0.10)',
    marginBottom: 22,
  },
  backNoticeText: {
    fontFamily: F.heading, fontSize: 15, color: C.iceGlow,
    letterSpacing: 1.4, textAlign: 'center',
  },

  intro: {
    fontFamily: F.body, fontSize: 16, color: C.text, opacity: 0.85,
    lineHeight: 24, letterSpacing: 0.3, marginBottom: 26,
  },

  emptyBox: { alignItems: 'center', paddingVertical: 60, gap: 14 },
  emptyIcon: { fontSize: 44, color: C.textMuted },
  emptyTitle: { fontFamily: F.heading, fontSize: 20, color: C.iceGlow, letterSpacing: 3 },
  emptyText: {
    fontFamily: F.bodyMed, fontSize: 15, color: C.textMuted,
    letterSpacing: 0.5, textAlign: 'center', maxWidth: 320, lineHeight: 22,
  },

  // Part header — PART n chip + label
  partHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16, marginTop: 6 },
  partChip: {
    borderWidth: 1.5, borderColor: C.iceGlow, backgroundColor: 'rgba(74,158,191,0.12)',
    borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4,
  },
  partChipText: { fontFamily: F.heading, fontSize: 12, color: C.iceGlow, letterSpacing: 1.5 },

  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14, marginTop: 6 },
  sectionBar: {
    width: 5, height: 22, borderRadius: 2, backgroundColor: C.iceGlow,
    shadowColor: C.iceGlow, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  sectionTitle: { fontFamily: F.heading, fontSize: 19, color: C.iceGlow, letterSpacing: 3 },

  // Question block
  qBlock: { marginBottom: 18 },
  qPrompt: { fontFamily: F.bodyMed, fontSize: 16, color: C.text, lineHeight: 22, letterSpacing: 0.2, marginBottom: 6 },
  qHint: {
    fontFamily: F.body, fontSize: 13, color: C.textMuted,
    letterSpacing: 0.6, marginBottom: 10,
  },
  answerInput: {
    backgroundColor: C.bg, borderWidth: 1.5, borderColor: C.cardBorder, borderRadius: rr(12),
    paddingHorizontal: 16, paddingVertical: 14, minHeight: 80,
    fontFamily: F.body, fontSize: 16, color: C.text, lineHeight: 23,
  },

  // Exercise card
  exCard: {
    backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.lockedBorder, borderRadius: rr(16),
    borderLeftWidth: 5, borderLeftColor: C.iceGlow,
    padding: 16, marginBottom: 28,
  },
  exHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: 1, borderBottomColor: C.lockedBorder,
    paddingBottom: 8, marginBottom: 10,
  },
  exIndex: { fontFamily: F.heading, fontSize: 12, color: C.iceGlow, letterSpacing: 2.5 },
  orphanCard:  { borderLeftColor: '#B4884A' },
  orphanIndex: { fontFamily: F.heading, fontSize: 12, color: '#B4884A', letterSpacing: 2.5 },
  orphanNote:  {
    fontFamily: F.body, fontSize: 14, color: C.textMuted,
    lineHeight: 21, letterSpacing: 0.3, marginTop: 2,
  },
  exCount: { fontFamily: F.heading, fontSize: 12, color: C.textMuted, letterSpacing: 2 },
  exName: { fontFamily: F.heading, fontSize: 22, color: C.iceGlow, letterSpacing: 1.2, lineHeight: 28 },
  // Clip 2+ of the SAME exercise — a quiet rule, deliberately weaker than the
  // gap between two exercise cards.
  clipSplit: {
    marginTop: 18, paddingTop: 14,
    borderTopWidth: 1, borderTopColor: C.cardBorder,
  },
  clipTag: { fontFamily: F.heading, fontSize: 11, color: C.textMuted, letterSpacing: 2 },
  exDesc: { fontFamily: F.body, fontSize: 15, color: C.textMuted, lineHeight: 21, marginTop: 8 },
  refBlock: { marginTop: 14, gap: 8 },
  refLabel: { fontFamily: F.heading, fontSize: 12, color: C.iceGlow, letterSpacing: 2 },
  yourClipLabel: { fontFamily: F.heading, fontSize: 12, color: C.textMuted, letterSpacing: 2, marginTop: 16, marginBottom: 10 },

  clipCard: {
    backgroundColor: C.bg, borderWidth: 1.5, borderColor: C.lockedBorder, borderRadius: rr(14),
    padding: 12, gap: 12,
  },
  clipActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  openLink: { fontFamily: F.heading, fontSize: 13, color: C.iceGlow, letterSpacing: 2, paddingVertical: 6 },
  removeBtn: {
    paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 999, borderWidth: 1.5, borderColor: '#FF4444',
    backgroundColor: 'rgba(255,68,68,0.10)',
  },
  removeBtnText: { fontFamily: F.heading, fontSize: 13, color: '#FF6B6B', letterSpacing: 2 },
  addBtn: { alignSelf: 'flex-start' },

  submitBtn: { marginTop: 14 },
  saveBtn:   { marginTop: 28 },
  saveHint:  {
    fontFamily: F.body, fontSize: 14.5, color: C.textMuted,
    textAlign: 'center', marginTop: 8, letterSpacing: 0.4,
  },

  // Submitted / reviewed view
  banner: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'center',
    columnGap: 10, rowGap: 2,
    borderWidth: 1.5, borderRadius: rr(14), paddingVertical: 14, paddingHorizontal: 20,
    borderColor: C.iceGlow, backgroundColor: 'rgba(74,158,191,0.10)',
    marginBottom: 24,
  },
  bannerText:   { fontFamily: F.heading, fontSize: 18, color: C.iceGlow, letterSpacing: 2 },
  bannerSub:    { fontFamily: F.heading, fontSize: 17, color: C.iceGlow, opacity: 0.75, letterSpacing: 1.5 },
  // The outstanding-work line. Carries the ScheduleBar's LATE red so the two
  // agree at a glance, and sits under the ice-toned banner text rather than
  // competing with it.
  bannerDue:    { fontFamily: F.heading, fontSize: 14, color: LATE_RED, letterSpacing: 1.2, textAlign: 'center', marginTop: 8, lineHeight: 19 },

  // The fold for the sent check-up. A quiet row, not a PillButton: the two real
  // actions on this screen are the pills at the foot, and a third one here would
  // compete with them for the same eye. It reads as a drawer, which is what it is.
  discloseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 22,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: rr(14),
    borderWidth: 1,
    borderColor: C.cardBorder,
    backgroundColor: C.surface,
  },
  discloseText:    { fontFamily: F.heading, fontSize: 15, color: C.iceGlow, letterSpacing: 2 },
  // The count sits between the label and the chevron and takes the slack, so the
  // chevron stays pinned right however long the label runs.
  discloseMeta:    { flex: 1, fontFamily: F.heading, fontSize: 11, color: C.textMuted, letterSpacing: 1.5 },
  discloseChevron: { fontFamily: F.heading, fontSize: 11, color: C.iceGlow },

  feedbackCard: {
    backgroundColor: C.surface,
    borderWidth: 1.5, borderColor: 'rgba(74,158,191,0.35)', borderLeftWidth: 4, borderLeftColor: C.iceGlow,
    borderRadius: rr(14), padding: 18, marginBottom: 26,
  },
  feedbackNote: {
    fontFamily: F.body, fontSize: 16, color: C.text, lineHeight: 24, marginTop: 10, letterSpacing: 0.3,
  },
  // When the feedback was written — and whether it belongs to the check-up on
  // screen or to the last one the coach answered.
  feedbackMeta: {
    fontFamily: F.heading, fontSize: 13, color: C.iceGlow, opacity: 0.8,
    letterSpacing: 1.6, marginTop: 8,
  },
  // The tutorial's example reply. Dashed edge + the EXAMPLE tag so it can never be
  // mistaken for a real message from the coach.
  feedbackDemo: {
    borderStyle: 'dashed',
    opacity: 0.92,
  },
  feedbackDemoTag: {
    fontFamily: F.heading, fontSize: 11, letterSpacing: 2,
    color: C.textMuted, marginTop: 8,
  },

  notePanel: {
    backgroundColor: C.surface, borderWidth: 1.5, borderColor: C.lockedBorder, borderRadius: rr(12),
    padding: 14, marginTop: 8,
  },
  notePanelText: { fontFamily: F.body, fontSize: 15, color: C.text, lineHeight: 22, letterSpacing: 0.3 },

  errorBox: {
    marginTop: 20, backgroundColor: 'rgba(255,60,60,0.12)',
    borderWidth: 1.5, borderColor: '#FF4444', borderRadius: rr(10), padding: 14,
  },
  errorText: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', letterSpacing: 0.4, lineHeight: 20 },
});
