import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, TextInput, Animated, Easing, Modal, Platform,
  useWindowDimensions,
} from 'react-native';
import { NATIVE_SCALE } from '../constants/layout';
import { supabase } from '../lib/supabase';
import { materializeDay } from '../lib/schedule';
import { F } from '../constants/fonts';
import {
  sessionKey, loadSession, saveSession, clearSession,
} from '../lib/workoutSession';
import ScreenFrame from '../components/ScreenFrame';
import PillButton from '../components/PillButton';
import PopCheck from '../components/PopCheck';
import CoachText, { parseCoachText } from '../components/CoachText';
import Svg, { Circle, Path } from 'react-native-svg';
import { ShimmerFill, ShimmerFrame, ShimmerText, BLUE, GOLD } from '../components/Shimmer';
import { hapticTap, hapticSuccess } from '../lib/haptics';
import { newSkillsLive } from '../lib/skillSystem';
import { ProgressRing } from '../components/RankBadge';

// GAME LOOK (Gal, 2026-11-30, follows lib/skillSystem.js): a ring HUD in the
// header (big % ring + EXERCISE / SETS pills + the milestone line), round cards,
// round set checks, pill inputs / tags / banners. Old look unchanged when off.
const G = newSkillsLive;

import { buildGalleryIndex, resolveGuide } from '../lib/exerciseGuide';
import {
  categoryLabel, categoryMeta,
  parseSets, accumTarget, accumDone, accumRows, MAX_ACCUM_SETS,
  restLabel,
} from '../lib/workouts';

// A <Modal> renders in its own native window, outside ScaledRoot — so on native
// the confirm card is laid out at canvas size and scaled back as one block, or it
// comes out ~39% bigger than the app behind it. Web is already zoomed: S = 1.
const MODAL_S = Platform.OS === 'web' ? 1 : NATIVE_SCALE;

const SL = {
  bg:     '#050912',
  panel:  '#070d1a',
  border: '#1a3a5c',
  accent: '#4A9EBF',
  text:   '#E8F4FF',
  muted:  '#4a6a8a',
  green:  '#4CAF50',
  gold:   '#FFD700',
};

// The session wears the workout's TYPE color — the same rule the board and the
// quest gate follow, so a HANDSTAND workout is rose from the row you tap all the
// way through the live session. Untyped/legacy workouts → null = the ice theme.
const accentFor = (category) =>
  categoryLabel(category) ? categoryMeta(category).color : null;

// A brighter sibling of a type color — mixed toward white. Same helper (and the
// same job) as HomeScreen's: the progress bar needs a bright half to sweep with.
const lighten = (hex, amt = 0.45) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const mix = (c) => Math.round(c + (255 - c) * amt);
  const r = mix((n >> 16) & 255), g = mix((n >> 8) & 255), b = mix(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
};

// Same color as an `rgba()` string, for the translucent fills the ice theme
// hard-coded (the timer pill's glass, the superset bracket's wash).
const rgba = (hex, a) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

// ─── Helpers ────────────────────────────────────────────────────────────────

// `sets` shapes — fixed ("3"), range ("1-2") and ACCUMULATE ("???") — are parsed
// by the shared `parseSets` in lib/workouts, so the editor, the detail card and
// this screen can never disagree about what the field means.

function setsCountFor(ex) { return parseSets(ex.sets).total; }
function requiredFor(ex)  { return parseSets(ex.sets).required; }

// ── Accumulate ("???") ──────────────────────────────────────────────────────
// No set count: the player owes a TOTAL number of reps and splits it however
// today allows (50 = 20/20/10, or 20/15/15, or ten fives). Rows grow one at a
// time as they're filled, capped at MAX_ACCUM_SETS so the card stays on screen.

// Reps still owed on an accumulate exercise (0 once the target is banked).
function accumLeft(ex, setLog) {
  const target = accumTarget(ex.reps);
  return target ? Math.max(0, target - accumDone(setLog)) : 0;
}

// Fraction of an exercise's work that's banked, 0..1 — drives the progress BAR
// (the "n/m SETS" counter stays whole numbers). An accumulate exercise moves the
// bar by reps, so a long 50-rep grind doesn't leave it frozen.
function exFraction(ex, log) {
  const setLog = log[ex.id] ?? [];
  const { required, accumulate } = parseSets(ex.sets);
  if (accumulate) {
    const target = accumTarget(ex.reps);
    if (!target) return setLog.some(s => s.done) ? 1 : 0;
    return Math.min(1, accumDone(setLog) / target);
  }
  return Math.min(1, (setLog.filter(s => s.done).length) / Math.max(1, required));
}

// An exercise is "complete" once its REQUIRED sets are checked done — optional
// (range) sets are bonus and never block completion. A SKIPPED exercise (player
// bailed on it today) counts as complete too, so the NOW marker / flow move on
// past it without it ever blocking the session.
// An accumulate exercise is complete when the REP TOTAL is banked, however many
// sets that took (no numeric target → one logged set is enough).
function exComplete(ex, log, skipped) {
  if (skipped?.[ex.id]) return true;
  const setLog = log[ex.id] ?? [];
  if (parseSets(ex.sets).accumulate) {
    const target = accumTarget(ex.reps);
    return target ? accumDone(setLog) >= target : setLog.some(s => s.done);
  }
  return setLog.filter(s => s.done).length >= requiredFor(ex);
}

// Build a fresh per-set log, re-using any saved values for the same exercise.
function buildLog(exercises, saved) {
  const log = {};
  for (const ex of exercises) {
    const savedSets = saved?.log?.[ex.id] ?? [];
    // Accumulate rows are grown by the player, not declared by the field — a
    // resumed session comes back with exactly the rows it left behind, plus one.
    const n = parseSets(ex.sets).accumulate ? accumRows(savedSets) : setsCountFor(ex);
    log[ex.id] = Array.from({ length: n }, (_, i) => ({
      done: savedSets[i]?.done ?? false,
      reps: savedSets[i]?.reps ?? '',
    }));
  }
  return log;
}

// ─── The clock ──────────────────────────────────────────────────────────────
// One stopwatch, one rule: it starts with the session and runs until FINISH.
// Exiting the screen doesn't stop it — the workout is still on — and there's no
// pausing, no breaks, and no editing the time after the fact.
function elapsedMs(session, now = Date.now()) {
  const start = new Date(session?.startedAt ?? now).getTime();
  return Math.max(0, now - start);
}

function fmtDur(ms) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

// Index of the exercise the player is currently on = first one whose required
// sets aren't yet done (optional sets don't keep it "current").
function currentIndex(exercises, log, skipped) {
  const idx = exercises.findIndex(ex => !exComplete(ex, log, skipped));
  return idx === -1 ? Math.max(0, exercises.length - 1) : idx;
}

// Group consecutive exercises that share a non-null superset_group into one
// parallel block. Standalone exercises become single-item groups.
function buildGroups(exercises) {
  const groups = [];
  for (const ex of exercises) {
    const last = groups[groups.length - 1];
    if (ex.superset_group != null && last && last.group != null && last.group === ex.superset_group) {
      last.items.push(ex);
    } else {
      groups.push({ group: ex.superset_group ?? null, items: [ex] });
    }
  }
  return groups;
}

// True when every exercise in the group has its REQUIRED sets done (or skipped).
function groupComplete(group, log, skipped) {
  return group.items.every(ex => exComplete(ex, log, skipped));
}

// A set row that flashes a soft wash — in the session's own colour — when its
// `done` flips true: the most-repeated tap in the app gets a moment of feedback.
// The overlay is absolute (doesn't disturb the flex row) and native-driver
// opacity only.
function SetFlashRow({ done, wash, style, children }) {
  const flash = useRef(new Animated.Value(0)).current;
  const prev  = useRef(done);
  useEffect(() => {
    if (done && !prev.current) {
      flash.setValue(1);
      Animated.timing(flash, {
        toValue: 0, duration: 650, easing: Easing.out(Easing.quad), useNativeDriver: true,
      }).start();
    }
    prev.current = done;
  }, [done, flash]);
  return (
    <View style={style}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFillObject,
          styles.setFlash,
          wash && { backgroundColor: wash },
          { opacity: flash },
        ]}
      />
      {children}
    </View>
  );
}

// NOTE — there was a `Breathe` here (a looping 1 → 1.035 scale on the FINISH
// button once every required set was done) and it was REMOVED 2026-09-11.
// A scale transform on a FULL-WIDTH button grows it out of the card: 3.5% of a
// phone's button is ~13px, half of it past each edge, so the one control at the
// bottom of a session sat pulsing over the layout instead of in it. The button
// already changes its label AND its colour when the board is clear (FINISH
// WORKOUT/accent → COMPLETE THE MISSION/gold) — that is the signal, and it costs
// no geometry. Don't put a looping scale back on anything that spans its
// container; if something full-width has to move, move its border or run a light
// over it (ShimmerFrame / DoneAura / ClearSweep), which stay inside the box.
// A card that BLOOMS once when its work lands. Clearing a movement is the
// smallest real achievement in a session, so it gets the same gold "award"
// vocabulary the accumulate tally and the class gates already speak: one wash,
// one spring, then quiet. A card that opens already-cleared (resumed session)
// never replays it.
function ExCardShell({ cleared, style, children }) {
  const pop = useRef(new Animated.Value(0)).current;
  const was = useRef(cleared);
  useEffect(() => {
    if (cleared && !was.current) {
      pop.setValue(0);
      Animated.timing(pop, {
        toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true,
      }).start();
    }
    if (!cleared) pop.setValue(0);
    was.current = cleared;
  }, [cleared, pop]);
  const wash  = pop.interpolate({ inputRange: [0, 0.18, 1], outputRange: [0, 0.5, 0] });
  const scale = pop.interpolate({ inputRange: [0, 0.14, 0.42, 1], outputRange: [1, 1.025, 0.998, 1] });
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, styles.clearWash, { opacity: wash }]}
      />
      {children}
    </Animated.View>
  );
}

// The set count as a row of charge cells instead of a sentence — how much of
// this movement is banked, readable at arm's length without counting rows.
// Accumulate (no declared count) and very long exercises opt out: the tally and
// the rows already say it better than eleven dots would.
function SetPips({ total, done, tint }) {
  if (!total || total > 8) return null;
  return (
    <View style={styles.pipRow}>
      {Array.from({ length: total }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.pip,
            i < done && styles.pipOn,
            i < done && tint && { backgroundColor: tint, borderColor: tint },
          ]}
        />
      ))}
    </View>
  );
}

// The one line the HUD reads back at the player. A pure function of the
// percentage — no state of its own, so it can never disagree with the bar it
// sits under.
const MILESTONES = [
  { at: 75,  text: 'FINAL STRETCH' },
  { at: 50,  text: 'HALFWAY' },
  { at: 25,  text: 'MOMENTUM BUILDING' },
  { at: 1,   text: 'MISSION LIVE' },
  { at: 0,   text: 'AWAITING FIRST SET' },
];
const milestoneFor = (pct) => MILESTONES.find(m => pct >= m.at);

// An arrow buried in the bullseye — the seal on a reached target. Drawn rather
// than set as a glyph so it's the SAME gold as the panel it sits in (an emoji
// 🎯 would drag its own colours in and fight the palette).
function TargetHitIcon({ size = 22, color = SL.gold }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* Rings, outer → bullseye. */}
      <Circle cx="10" cy="14" r="8"   stroke={color} strokeWidth="1.5" fill="none" opacity={0.9} />
      <Circle cx="10" cy="14" r="4.4" stroke={color} strokeWidth="1.3" fill="none" opacity={0.75} />
      <Circle cx="10" cy="14" r="1.5" fill={color} />
      {/* Shaft, struck in from the upper right and stopping dead centre. */}
      <Path d="M22 2 L10.6 13.4" stroke={color} strokeWidth="2" strokeLinecap="round" />
      {/* Two fletches across the tail. */}
      <Path d="M17.6 3.1 L20.9 6.4" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
      <Path d="M19.4 1.3 L22.7 4.6" stroke={color} strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  );
}

// ── Accumulate tally ────────────────────────────────────────────────────────
// The banked/owed readout an accumulate exercise carries INSTEAD of a set count,
// and the flip between its two states is the whole point of the feature.
//
// While reps are owed it's a cool panel in the session's own colour: the number
// leads, the instruction sits behind it. The moment the last rep lands it turns
// GOLD — a live shimmer frame around it, the label sweeping the gold palette, a
// wash blooming once and the panel springing under it. That's the same "award"
// vocabulary the LVL gauge and the class gates already speak, so a cleared quota
// reads as the system marking an achievement rather than as a grey checkbox.
function AccumTally({ done, target, left, tint }) {
  const cleared    = target > 0 && left === 0;
  const pop        = useRef(new Animated.Value(0)).current;
  const wasCleared = useRef(cleared);

  useEffect(() => {
    // One pass, on the FLIP only — a session resumed already-cleared opens calm
    // (the frame still shimmers, but nothing bursts at a player who just walked
    // back in). Same reason the celebration never replays on re-render.
    if (cleared && !wasCleared.current) {
      hapticSuccess();
      pop.setValue(0);
      Animated.timing(pop, {
        toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true,
      }).start();
    }
    if (!cleared) pop.setValue(0);
    wasCleared.current = cleared;
  }, [cleared, pop]);

  const wash  = pop.interpolate({ inputRange: [0, 0.22, 1], outputRange: [0, 0.55, 0] });
  const scale = pop.interpolate({ inputRange: [0, 0.16, 0.42, 1], outputRange: [1, 1.05, 0.995, 1] });

  return (
    <Animated.View
      style={[
        styles.accumBar,
        !cleared && tint && { borderColor: rgba(tint, 0.45), backgroundColor: rgba(tint, 0.07) },
        cleared && styles.accumBarCleared,
        cleared && { transform: [{ scale }] },
      ]}
    >
      {/* Living gold border — the frame owns the edge once the target is met. */}
      {cleared && (
        <ShimmerFrame style={styles.accumFrame} colors={GOLD} active radius={8} thickness={2} duration={2800} />
      )}
      {/* The one-shot bloom behind the numbers. Absolute so it never nudges the row. */}
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFillObject, styles.accumWash, { opacity: wash }]}
      />

      {cleared ? (
        <>
          <Text style={styles.accumCountCleared}>{done} / {target}</Text>
          <View style={{ flex: 1 }}>
            <ShimmerText
              text="TARGET REACHED"
              style={styles.accumClearedLabel}
              colors={GOLD}
              direction="ltr"
              active
            />
          </View>
          <View style={styles.accumSeal}><TargetHitIcon /></View>
        </>
      ) : (
        /* Banked / owed, and nothing else — the number says it, so no caption
           repeats it. The instruction only ever needed saying once, in the
           editor's hint, not on every card for the whole session. */
        <Text style={[styles.accumCount, tint && { color: tint }]}>
          {done}{target ? ` / ${target}` : ''}
        </Text>
      )}
    </Animated.View>
  );
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export default function WorkoutModeScreen({ route, navigation }) {
  const { workout, gallery = false } = route.params;
  // Gallery example workouts aren't scheduled on a date and store their exercises
  // inline (JSONB) rather than in the `exercises` table. They run as a one-off
  // preview: no completion is written and the session key is dateless.
  const isGallery = gallery === true;
  const dateStr = workout.specific_date ?? null;
  const title   = workout.title ?? '';
  // The workout's own type (MAIN QUEST / SIDE QUEST / …) — worn by an exercise's
  // how-to card as its eyebrow badge when the catalog has no movement type for it.
  const workoutType = categoryLabel(workout.category);
  // The session's own color, and the style patches derived from it. `tc` is null
  // for an untyped workout, in which case every patch below is `null` too and the
  // stylesheet's ice theme stands.
  const tc        = accentFor(workout.category);
  const tcText    = tc && { color: tc };
  const tcBorder  = tc && { borderColor: tc, shadowColor: tc };
  const tcFill    = tc && { backgroundColor: tc };
  // The progress sweep needs a palette, not one hex — dark → bright → dark in
  // the session's own hue, so the bar still moves the way the ice one did.
  const tcRamp    = tc ? [tc, lighten(tc, 0.35), lighten(tc, 0.65), lighten(tc, 0.35)] : BLUE;
  // Checking a set off is the session talking back, so "done" wears the session's
  // colour too — the ✓, its box, the set label, the reps field and the card edge.
  // Untyped workouts keep the old green.
  const doneC     = tc || SL.green;
  const doneText  = tc && { color: tc };
  const doneBox   = tc && { borderColor: tc, backgroundColor: rgba(tc, 0.15) };
  const doneInput = tc && { borderColor: tc, color: tc };
  const doneWash  = rgba(doneC, 0.16);
  const key     = sessionKey(isGallery ? `gallery:${workout.id}` : dateStr, workout.id);

  const [exercises, setExercises] = useState([]);
  const [galleryById,   setGalleryById]   = useState({}); // gallery id → row (how-to card, exact link)
  const [galleryByName, setGalleryByName] = useState({}); // normName → row (fallback for legacy/free-text)
  const [branches,  setBranches]  = useState(null);   // workout fork definitions
  const [session,   setSession]   = useState(null);
  const [loading,   setLoading]   = useState(true);
  const [nowTick,   setNowTick]   = useState(Date.now());
  // Lets the player jump to the fork early (e.g. feeling off) without finishing
  // every trunk set.
  const [forceFork, setForceFork] = useState(false);
  // Workout-level description (workouts.purpose) — the same line the detail screen
  // shows before entering, repeated here so it stays visible during the session.
  const [purpose, setPurpose] = useState(workout.purpose ?? '');
  // FINISH guard — a mistaken tap on FINISH used to end the workout outright,
  // and the only way back was starting over. Now it opens a yes/no.
  const [confirmFinish, setConfirmFinish] = useState(false);
  const { width: winW } = useWindowDimensions();

  const sessionRef  = useRef(null);
  useEffect(() => { sessionRef.current = session; }, [session]);

  // The session used to open with the gate sound. It was fired on mount, so any
  // remount of this screen re-fired it — it kept ringing mid-workout instead of
  // marking the way in. It now fires on Home's ENTER tap (startWorkoutMode) —
  // don't move it back to this screen's mount.

  // Live clock for the running timer.
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Load exercises + resume (or start) the session, then open a work segment.
  useEffect(() => {
    let alive = true;
    (async () => {
      let exs, br;
      if (isGallery) {
        // Inline exercises from the gallery workout JSONB — synthesize the stable
        // id + letter that the table-backed path would have provided.
        exs = (workout.exercises ?? []).map((e, i) => ({
          id:             `g${i}`,
          letter:         String.fromCharCode(65 + i),
          name:           e.name,
          variation:      e.variation ?? null,
          sets:           e.sets,
          reps:           e.reps,
          rest:           e.rest ?? null,
          notes:          e.notes ?? null,
          superset_group: e.superset_group ?? null,
          branch:         e.branch ?? null,
          // Keep the catalog link when the JSONB carries one — the how-to card
          // resolves by exact id before falling back to a name match.
          gallery_id:     e.gallery_id ?? null,
        }));
        br = workout.branches;
      } else {
        const [{ data, error }, { data: wData }] = await Promise.all([
          supabase
            .from('exercises')
            // '*' so a live DB missing a newer column (e.g. `rest`) still loads.
            .select('*')
            .eq('workout_id', workout.id)
            .order('letter', { ascending: true }),
          supabase.from('workouts').select('branches, purpose').eq('id', workout.id).maybeSingle(),
        ]);
        if (error) console.error('[WorkoutMode] exercises:', error);
        exs = data ?? [];
        br  = wData?.branches;
        if (wData?.purpose != null) setPurpose(wData.purpose);
      }

      // The rich "how to perform" card lives in the shared `exercises_gallery`
      // catalog. Exercises picked in the builder carry a `gallery_id` (exact link);
      // legacy/free-text rows fall back to a normalized-name match.
      const { data: galleryRows, error: gErr } = await supabase.from('exercises_gallery').select('*');
      if (gErr) console.error('[WorkoutMode] gallery:', gErr);
      const { byId: gById, byName: gByName } = buildGalleryIndex(galleryRows);

      const saved = await loadSession(key);
      // A resumed session keeps its ORIGINAL startedAt — the clock never stopped
      // while the player was away. (Sessions saved by the old segment model carry
      // no usable start of their own; fall back to their first segment.)
      const resumedStart = saved?.startedAt ?? saved?.segments?.[0]?.start;
      const next = saved
        ? { ...saved, startedAt: resumedStart ?? new Date().toISOString(), segments: undefined, log: buildLog(exs, saved) }
        : { workoutId: workout.id, dateStr, title, startedAt: new Date().toISOString(), log: buildLog(exs, null) };

      if (!alive) return;
      setExercises(exs);
      setGalleryById(gById);
      setGalleryByName(gByName);
      setBranches(Array.isArray(br) && br.length >= 2 ? br : null);
      setSession(next);
      setLoading(false);
      saveSession(key, next);
    })();
    return () => { alive = false; };
  }, [workout.id, key, dateStr, title, isGallery]);

  // ── Set logging ────────────────────────────────────────────────────────────

  // `ex` is passed so an ACCUMULATE exercise can grow itself: the moment the
  // last row carries something, a fresh empty row appears under it, so the
  // player can keep spamming sets until the rep total is banked (max 12 rows).
  const updateSet = useCallback((exId, setIdx, patch, ex) => {
    setSession(prev => {
      if (!prev) return prev;
      let sets = (prev.log[exId] ?? []).map((s, i) => i === setIdx ? { ...s, ...patch } : s);
      if (ex && parseSets(ex.sets).accumulate) {
        // Grow AND retract: the row count follows the last filled row exactly,
        // so clearing sets off the bottom takes their rows with them. Truncation
        // can only ever cut trailing empty rows (that's what accumRows counts),
        // so nothing the player logged is thrown away here.
        const want = accumRows(sets);
        if (sets.length > want) sets = sets.slice(0, want);
        while (sets.length < want) sets = [...sets, { done: false, reps: '' }];
      }
      const next = { ...prev, log: { ...prev.log, [exId]: sets } };
      saveSession(key, next);
      return next;
    });
  }, [key]);

  // Skip (or un-skip) an exercise the player can't / won't do today. A skipped
  // exercise is treated as complete for flow + progress, but its sets are never
  // counted as done. Persisted in the local session so it survives exit/resume.
  const toggleSkip = useCallback((exId) => {
    setSession(prev => {
      if (!prev) return prev;
      const skipped = { ...(prev.skipped ?? {}) };
      if (skipped[exId]) delete skipped[exId]; else skipped[exId] = true;
      const next = { ...prev, skipped };
      saveSession(key, next);
      return next;
    });
  }, [key]);

  // EXIT — leave the live session back to Home (where the RED GATE portal lives).
  // The clock keeps running: leaving the screen isn't leaving the workout, and
  // coming back resumes the same session with the same elapsed time.
  // Portal entry: WorkoutMode is a root screen above the tabs, so goBack() pops it
  // and drops back onto the
  // tabs, which are already on Home; getParent() is undefined there so the extra
  // navigate is a harmless no-op. Gallery entry: WorkoutMode sits in the Workouts/
  // Admin stack, so goBack() pops within that stack and getParent() (the tab
  // navigator) switches to the Home tab — that path is currently unreached anyway.
  const exitToHome = useCallback(() => {
    navigation.goBack();
    navigation.getParent()?.navigate('Home');
  }, [navigation]);

  // Pick (or change) the fork branch for the rest of the session.
  const chooseBranch = useCallback((branchKey) => {
    setSession(prev => {
      if (!prev) return prev;
      const next = { ...prev, chosenBranch: branchKey };
      saveSession(key, next);
      return next;
    });
  }, [key]);

  // ── Finish ───────────────────────────────────────────────────────────────

  async function markWorkoutDone() {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    if (workout.overrideId) {
      await supabase.from('workout_override_workouts')
        .update({ completed: true }).eq('id', workout.overrideId);
      return;
    }
    // Template-derived day: materialize the weekday's skeleton first so siblings
    // are preserved, then complete this workout for the date.
    const { data: existing } = await supabase
      .from('workout_override_workouts')
      .select('id').eq('student_id', user.id).eq('specific_date', dateStr).limit(1);
    let ids;
    if (existing?.length) {
      // The date already carries its own rows (Home materialized it when the
      // session started, or the coach edited the day). Do NOT pour the weekday
      // skeleton back in — that re-adds workouts the day deliberately dropped.
      // Only THIS workout needs a row to write the completion onto.
      ids = [workout.id];
    } else {
      const dow = new Date(dateStr + 'T00:00:00').getDay();
      const { data: tmpl } = await supabase
        .from('weekly_workout_template')
        .select('workout_id, day_of_week').eq('student_id', user.id);
      ids = (tmpl ?? []).filter(t => t.day_of_week === dow).map(t => t.workout_id);
    }
    // Always include the workout being finished: a session can be started from a
    // workout the weekday skeleton doesn't carry, and without a row for it the
    // update below matched nothing and the finish silently didn't stick.
    // materializeDay only inserts what the date is MISSING, so this never doubles.
    await materializeDay({
      studentId: user.id,
      coachId:   user.id,
      dateStr,
      templateWorkoutIds: [...ids, workout.id],
    });
    await supabase.from('workout_override_workouts')
      .update({ completed: true })
      .eq('student_id', user.id).eq('specific_date', dateStr).eq('workout_id', workout.id);
  }

  function buildSummary(closed) {
    const now = Date.now();
    const endISO = new Date(now).toISOString();
    // Recap counts the trunk (pre-fork common), the branch actually taken, and the
    // merge (post-fork common ending done by everyone regardless of path).
    const active = exercises.filter(ex =>
      ex.branch == null || ex.branch === closed.chosenBranch || ex.branch === 'merge');
    const chosenLabel = branches?.find(b => b.key === closed.chosenBranch)?.label ?? null;
    const exSummaries = active.map(ex => {
      const sets = closed.log[ex.id] ?? [];
      const { accumulate } = parseSets(ex.sets);
      const doneCount = sets.filter(s => s.done).length;
      return {
        letter:    ex.letter,
        name:      ex.name,
        target:    ex.reps,
        skipped:   !!(closed.skipped ?? {})[ex.id],
        // An accumulate exercise has no declared set count — the sets it took ARE
        // the sets it had, so trailing empty rows never read as sets missed.
        totalSets: accumulate ? doneCount : sets.length,
        doneCount,
        // Same reason: only the sets actually done are worth listing (a fixed
        // workout still shows "–" for the ones that were left).
        reps:      (accumulate ? sets.filter(s => s.done) : sets)
                     .map(s => (s.done ? (String(s.reps).trim() || '✓') : '–')),
        accum:     accumulate
          ? { done: accumDone(sets), target: accumTarget(ex.reps) }
          : null,
      };
    });
    return {
      title,
      dateStr,
      // Start to finish, one unbroken stretch — that IS the training time now.
      totalActiveMs: elapsedMs(closed, now),
      spanStart:     closed.startedAt,
      spanEnd:       endISO,
      pathLabel:     chosenLabel,
      exercises:     exSummaries,
      totalSetsDone: exSummaries.reduce((a, e) => a + e.doneCount, 0),
      // A skipped exercise only drops out of the set total if NOTHING was done on
      // it. If the player logged a set or two before skipping, it counts for real.
      totalSets:     exSummaries.reduce((a, e) => a + (e.skipped && e.doneCount === 0 ? 0 : e.totalSets), 0),
      totalReps:     active.reduce((a, ex) =>
        a + (closed.log[ex.id] ?? []).reduce((b, s) => b + (s.done ? (parseInt(s.reps, 10) || 0) : 0), 0), 0),
    };
  }

  // The real end of a session: stop the clock, build the summary, clear the
  // local state, mark the workout complete. Only reached via the FINISH prompt.
  async function finalize() {
    const summary = buildSummary(sessionRef.current);
    await clearSession(key);
    // Gallery previews aren't scheduled, so there's nothing to mark complete.
    if (!isGallery) {
      try { await markWorkoutDone(); } catch (e) { console.error('[WorkoutMode] markDone:', e); }
    }
    navigation.replace('WorkoutSummary', { summary });
  }

  // FINISH asks first. A stray tap used to end the session for good — the only
  // way back was starting the whole workout again.
  function handleFinish() {
    hapticTap();
    setConfirmFinish(true);
  }

  function confirmAndFinish() {
    hapticSuccess();
    setConfirmFinish(false);
    finalize();
  }

  // ── Render ───────────────────────────────────────────────────────────────

  if (loading || !session) {
    return (
      <ScreenFrame ready={false}>
        <View style={{ paddingVertical: 120, alignItems: 'center' }}>
          <ActivityIndicator size="large" color={SL.accent} />
        </View>
      </ScreenFrame>
    );
  }

  // Fork: trunk (pre-fork common), the chosen branch, then merge (post-fork common
  // "ending" everyone does once the paths rejoin).
  const hasFork    = (branches?.length ?? 0) >= 2;
  const chosen     = session.chosenBranch ?? null;
  const skipped    = session.skipped ?? {};
  const trunk      = exercises.filter(ex => ex.branch == null);
  const branchExs  = chosen ? exercises.filter(ex => ex.branch === chosen) : [];
  const mergeExs   = exercises.filter(ex => ex.branch === 'merge');
  // Merge only becomes part of the active run once a path is chosen (it follows it).
  const activeList = [...trunk, ...branchExs, ...(chosen ? mergeExs : [])];
  // Empty trunk → the fork is at the very start, so treat it as already "done".
  const trunkDone  = trunk.every(ex => exComplete(ex, session.log, skipped));

  const trunkGroups  = buildGroups(trunk);
  const branchGroups = buildGroups(branchExs);
  const mergeGroups  = buildGroups(mergeExs);
  const trunkCur     = trunkGroups.findIndex(g => !groupComplete(g, session.log, skipped));
  const branchCur    = branchGroups.findIndex(g => !groupComplete(g, session.log, skipped));
  // The merge highlight only activates after the chosen branch is fully done, so the
  // "NOW" marker flows branch → ending rather than highlighting both at once.
  const branchAllDone = branchGroups.every(g => groupComplete(g, session.log, skipped));
  const mergeCur      = branchAllDone ? mergeGroups.findIndex(g => !groupComplete(g, session.log, skipped)) : -1;

  const curIdx        = currentIndex(activeList, session.log, skipped);
  // Progress counts REQUIRED sets only, so 100% is reachable without the optional
  // (range) bonus sets; done is capped at required so extras don't overshoot.
  // Skipped exercises drop out of the denominator entirely — progress is measured
  // against what the player is actually doing today.
  // An ACCUMULATE exercise has no declared set count, so it counts as one unit of
  // work in the whole-number counter and moves the BAR by reps banked (below).
  const allSets       = activeList.reduce((a, ex) => a + (skipped[ex.id] ? 0 : requiredFor(ex)), 0);
  const doneSets      = activeList.reduce((a, ex) => skipped[ex.id] ? a :
    parseSets(ex.sets).accumulate
      ? a + (exComplete(ex, session.log, skipped) ? 1 : 0)
      : a + Math.min(session.log[ex.id]?.filter(s => s.done).length ?? 0, requiredFor(ex)), 0);
  // The bar is the same measure but fractional, so a long accumulate grind keeps
  // it moving instead of freezing until the last rep lands.
  const doneFrac      = activeList.reduce((a, ex) => skipped[ex.id] ? a :
    a + exFraction(ex, session.log) * requiredFor(ex), 0);
  const elapsed       = elapsedMs(session, nowTick);
  const progressPct   = allSets > 0 ? Math.round((doneFrac / allSets) * 100) : 0;
  // Every required set banked — the session is won, everything after is bonus.
  // A description-only workout (no exercises) has no sets to tick — reading it
  // and doing it IS the session, so it's clear from the start.
  const allClear      = exercises.length === 0 || (allSets > 0 && doneSets >= allSets);
  const milestone     = milestoneFor(progressPct);

  // One exercise card. `current` = it belongs to the active group; `showNow`
  // controls the NOW tag (suppressed inside a superset — the block shows it).
  const renderCard = (ex, { current, showNow }) => {
    const sets    = session.log[ex.id] ?? [];
    const { required, total, accumulate } = parseSets(ex.sets);
    const accTarget = accumulate ? accumTarget(ex.reps) : 0;
    const accDone   = accumulate ? accumDone(sets) : 0;
    const accLeft   = accumulate ? accumLeft(ex, sets) : 0;
    const isSkip  = !!skipped[ex.id];
    const exDone  = exComplete(ex, session.log, skipped);
    const realDone = !isSkip && exDone;   // actually finished (not just skipped)
    const hot     = current && !exDone;
    const doneCount = sets.filter(s => s.done).length;
    return (
      <ExCardShell
        key={ex.id}
        cleared={realDone}
        style={[
          styles.exCard,
          hot && styles.exCardCurrent,
          // The card you're ON is the session speaking — so it speaks in the
          // session's own colour. Done/skipped keep green/muted: those are
          // states of the EXERCISE, not of the workout's identity.
          hot && tc && { borderColor: tc, borderLeftColor: tc, shadowColor: tc },
          realDone && styles.exCardDone,
          realDone && tc && { borderLeftColor: tc },
          isSkip && styles.exCardSkipped,
        ]}
      >
        {/* The card you're ON wears a living border in the session's own colour.
            One frame at a time (only the hot card is ever `hot`), so the eye can
            land on "this is the movement" without reading a word. */}
        {hot && (
          <ShimmerFrame
            style={styles.cardFrame}
            colors={tcRamp}
            active
            radius={G ? 24 : 10}
            thickness={2}
            duration={3400}
          />
        )}
        <View style={styles.exHead}>
          <View style={[
            styles.letterBadge,
            hot && styles.letterBadgeCurrent,
            hot && tc && { borderColor: tc, backgroundColor: rgba(tc, 0.12) },
          ]}>
            <Text style={[styles.letterText, tcText]}>{ex.letter}</Text>
          </View>
          <View style={{ flex: 1 }}>
            {/* Forgot how to perform this? Tap the name to open its how-to card
                (video + coaching cues). `resolveGuide` ALWAYS returns something —
                a name-only placeholder when the movement has no catalog entry —
                so no title is ever a dead tap. EDIT is hidden: mid-session you're
                looking the movement up, not authoring the catalog. */}
            <TouchableOpacity
              onPress={() => {
                hapticTap();
                navigation.navigate('ExerciseDetail', {
                  exercise: resolveGuide(ex, galleryById, galleryByName, workoutType),
                  hideEdit: true,
                });
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              activeOpacity={0.7}
            >
              <Text style={[
                styles.exName,
                styles.exNameLink,
                // The live movement is the headline of the screen — it grows.
                hot && styles.exNameHot,
                tc && { color: tc, textShadowColor: rgba(tc, 0.5) },
              ]}>
                {ex.name?.toUpperCase()}
              </Text>
            </TouchableOpacity>
            {/* Accumulate carries no target line at all: the tally below states
                the whole contract and stays LIVE as it's paid down, so a static
                "N REPS TOTAL" up here would only say the same thing twice. */}
            {!accumulate && (
              <Text style={styles.exTarget}>
                {required === total ? `${total} SET${total === 1 ? '' : 'S'}` : `${required}–${total} SETS`}
                {ex.reps ? ` · ${ex.reps} REPS` : ''}
              </Text>
            )}
            <Text style={styles.exTarget}>⏱ {restLabel(ex.rest, workout.category)} REST BETWEEN SETS</Text>
            {/* Charge cells — this movement's own progress, countable at a glance. */}
            {!accumulate && !isSkip && (
              <SetPips total={required} done={Math.min(doneCount, required)} tint={doneC} />
            )}
          </View>
          {showNow && hot && <Text style={[styles.nowTag, tcFill]}>NOW</Text>}
          {isSkip ? <Text style={styles.skipTag}>SKIPPED</Text> : realDone && <Text style={[styles.doneTag, doneText]}>✓</Text>}
        </View>

        {/* The coach's aside for THIS movement — it rides the session's colour
            like the rest of the card. No glyph in front of it: the colour and the
            left indent already say whose voice it is. */}
        {ex.variation ? <CoachText text={ex.variation} style={[styles.exVariation, tcText]} /> : null}
        {ex.notes ? <CoachText text={ex.notes} style={styles.exNotes} /> : null}

        {/* Sets — rows past the required count are OPTIONAL (range upper bound):
            rendered muted so the mandatory sets read as the real target. */}
        {/* Accumulate tally — the only number that matters on this card: how
            many reps are banked and how many are still owed. */}
        {accumulate && (
          <AccumTally done={accDone} target={accTarget} left={accLeft} tint={tc} />
        )}

        {sets.map((set, si) => {
          const optional = !accumulate && si >= required;
          return (
          <SetFlashRow key={si} done={set.done} wash={doneWash} style={[styles.setRow, optional && styles.setRowOptional]}>
            <TouchableOpacity
              style={[
                styles.checkbox,
                optional && styles.checkboxOptional,
                set.done && styles.checkboxDone,
                set.done && doneBox,
              ]}
              onPress={() => { if (!set.done) hapticTap(); updateSet(ex.id, si, { done: !set.done }, ex); }}
              activeOpacity={0.8}
            >
              {set.done && <PopCheck><Text style={[styles.checkboxMark, doneText]}>✓</Text></PopCheck>}
            </TouchableOpacity>
            <Text style={[
              styles.setLabel,
              optional && styles.setLabelOptional,
              set.done && { color: doneC },
            ]}>
              SET {si + 1}{optional ? ' · OPTIONAL' : ''}
            </Text>
            <TextInput
              style={[styles.repsInput, set.done && styles.repsInputDone, set.done && doneInput]}
              value={set.reps}
              onChangeText={(t) => updateSet(ex.id, si, { reps: t.replace(/[^0-9]/g, '') }, ex)}
              keyboardType="numeric"
              // On accumulate the target is the TOTAL, not the per-set number —
              // ghosting "50" in every row would read as 50 reps a set.
              placeholder={!accumulate && ex.reps ? String(ex.reps) : '—'}
              placeholderTextColor={SL.muted}
              selectionColor={doneC}
              maxLength={4}
            />
            <Text style={styles.repsUnit}>REPS</Text>
          </SetFlashRow>
          );
        })}

        {/* The row cap exists so the card can't grow past the screen. Hitting it
            isn't a failure — the remaining reps just ride on the last set. */}
        {accumulate && sets.length >= MAX_ACCUM_SETS && accLeft > 0 && (
          <Text style={styles.accumCap}>
            {MAX_ACCUM_SETS} SETS MAX · ADD THE REST TO THE LAST ONE
          </Text>
        )}

        {/* Skip control — bail on this exercise today (can't do it / failing it).
            Only on the live (current) card, or as an UNDO once skipped. */}
        {hot && (
          <PillButton
            label="⏭ SKIP"
            tone="muted"
            size="sm"
            onPress={() => toggleSkip(ex.id)}
            style={{ alignSelf: 'flex-start', marginTop: 4 }}
          />
        )}
        {isSkip && (
          <PillButton
            label="↺ UNDO SKIP"
            tone="muted"
            size="sm"
            onPress={() => toggleSkip(ex.id)}
            style={{ alignSelf: 'flex-start', marginTop: 4 }}
          />
        )}
      </ExCardShell>
    );
  };

  // One group: a standalone card, or a superset bracket around its members.
  const renderGroup = (g, keyPrefix, gi, current) => {
    if (g.items.length < 2) return renderCard(g.items[0], { current, showNow: current });
    const done = groupComplete(g, session.log, skipped);
    return (
      <View
        key={`${keyPrefix}${gi}`}
        style={[
          styles.groupWrap,
          current && styles.groupWrapCurrent,
          current && !done && tcBorder,
          done && styles.groupWrapDone,
          done && tc && { borderColor: tc },
        ]}
      >
        <View style={styles.groupHeader}>
          <Text style={[styles.groupHeaderText, tcText]}>⇄ SUPERSET · ANY ORDER</Text>
          {current && !done && <Text style={[styles.nowTag, tcFill]}>NOW</Text>}
          {done && <Text style={[styles.doneTag, doneText]}>✓</Text>}
        </View>
        {g.items.map(ex => renderCard(ex, { current, showNow: false }))}
      </View>
    );
  };

  // A purpose carrying "goal - …" / "note - …" renders as call-outs, which
  // already have a coloured left edge of their own.
  const purposeMarked = !!purpose && parseCoachText(purpose).some(pt => pt.label);

  return (
    // `fill` hands the layout to us: the header is PINNED to the top of the card
    // and only the exercise list scrolls under it, so EXIT, the clock, the
    // workout name and the progress bar are on screen for the whole session.
    <ScreenFrame ready={!loading} fill>
      {/* Header — fixed. Nothing that can grow tall belongs in here (the
          workout's purpose scrolls with the list below). */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <PillButton label="← EXIT" size="sm" onPress={exitToHome} />
          <View style={styles.headerRight}>
            <View style={[
              styles.timerPill,
              tc && { borderColor: tc, backgroundColor: rgba(tc, 0.08) },
            ]}>
              <View style={styles.liveDot} />
              <Text style={[styles.timerText, tcText]}>{fmtDur(elapsed)}</Text>
            </View>
          </View>
        </View>
        <Text style={[styles.title, tcText]} numberOfLines={2}>{title?.toUpperCase()}</Text>

        {G ? (
          <View style={styles.gHud}>
            <ProgressRing size={78} width={7} pct={progressPct / 100} color={allClear ? SL.gold : (tc || SL.accent)}>
              <Text style={[styles.gHudPct, allClear && { color: SL.gold }]}>{progressPct}<Text style={styles.gHudUnit}>%</Text></Text>
            </ProgressRing>
            <View style={{ flex: 1, gap: 8 }}>
              <View style={styles.gHudPills}>
                <View style={[styles.gPill, tc && { borderColor: rgba(tc, 0.55) }]}>
                  <Text style={styles.gPillText}>EXERCISE <Text style={[styles.gPillNum, tcText]}>{activeList.length ? curIdx + 1 : 0}/{activeList.length}</Text></Text>
                </View>
                <View style={[styles.gPill, tc && { borderColor: rgba(tc, 0.55) }]}>
                  <Text style={styles.gPillText}>SETS <Text style={[styles.gPillNum, tcText]}>{doneSets}/{allSets}</Text></Text>
                </View>
              </View>
              <Text style={[styles.gHudLine, allClear ? { color: SL.gold } : tcText]} numberOfLines={1}>
                {allClear ? 'ALL CLEAR — FINISH IT' : milestone.text}
              </Text>
            </View>
          </View>
        ) : (<>
        {/* Progress */}
        <View style={styles.progressMetaRow}>
          <Text style={styles.progressMeta}>
            EXERCISE {activeList.length ? curIdx + 1 : 0}/{activeList.length}
          </Text>
          <Text style={styles.progressMeta}>{doneSets}/{allSets} SETS</Text>
        </View>

        {/* The gauge: a fat clean bar with the number spelled out beside it.
            Cleared, the whole readout goes gold — the app's one word for
            "this is won". */}
        <View style={styles.gaugeRow}>
          <View style={[styles.progressTrack, allClear && styles.progressTrackDone]}>
            <ShimmerFill style={[styles.progressFill, tcFill, { width: `${progressPct}%` }]} colors={allClear ? GOLD : tcRamp} active />
          </View>
          <Text style={[styles.gaugePct, tcText, allClear && styles.gaugePctDone]}>{progressPct}%</Text>
        </View>
        {/* The status line is there to tell you how far in you are. At 100% the
            gold bar and the number already say it, so it steps aside rather than
            repeating them. */}
        {!allClear && (
          <View style={styles.milestoneRow}>
            <Text style={[styles.milestoneText, tcText]}>{milestone.text}</Text>
          </View>
        )}
        </>)}
      </View>

      <ScrollView
        style={styles.bodyScroll}
        contentContainerStyle={styles.bodyScrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
      <View style={styles.list}>
        {/* The coach's line on the workout — read once on the way in, so it
            scrolls away with the list instead of eating the pinned header. */}
        {purpose ? (
          <View style={styles.purposeRow}>
            {/* The plain accent bar is dropped when the text carries its own
                GOAL/NOTE call-outs — those bring their own coloured edge. */}
            {purposeMarked ? null : <View style={[styles.purposeAccent, tcFill]} />}
            <CoachText text={purpose} style={styles.purposeText} containerStyle={styles.purposeFlex} />
          </View>
        ) : null}

        {/* Trunk — the common exercises everyone does */}
        {trunkGroups.map((g, gi) => renderGroup(g, 't', gi, gi === trunkCur))}

        {/* Fork prompt — unlocked once the trunk is done, or early via SKIP AHEAD */}
        {hasFork && !chosen && (() => {
          const forkOpen = trunkDone || forceFork;
          return (
          <View style={[styles.forkCard, forkOpen && styles.forkCardActive]}>
            <Text style={styles.forkTitle}>CHOOSE YOUR PATH</Text>
            <Text style={styles.forkSub}>Pick what fits your body today.</Text>
            {branches.map(b => (
              <PillButton
                key={b.key}
                label={(b.label || b.key).toUpperCase()}
                variant="solid"
                size="lg"
                disabled={!forkOpen}
                onPress={() => chooseBranch(b.key)}
                style={{ alignSelf: 'stretch', marginTop: 4 }}
              />
            ))}
            {!forkOpen && (
              <PillButton
                label="⏭ SKIP AHEAD TO PATH"
                tone="muted"
                onPress={() => setForceFork(true)}
                style={{ alignSelf: 'stretch', marginTop: 4 }}
              />
            )}
          </View>
          );
        })()}

        {/* Chosen branch — the rest of the workout */}
        {hasFork && chosen && (
          <>
            <View style={styles.pathBanner}>
              <Text style={styles.pathBannerText}>
                PATH · {(branches.find(b => b.key === chosen)?.label || chosen).toUpperCase()}
              </Text>
              <TouchableOpacity onPress={() => chooseBranch(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.pathChange}>↺ CHANGE</Text>
              </TouchableOpacity>
            </View>
            {branchGroups.length === 0
              ? (mergeGroups.length === 0
                  ? <Text style={styles.branchEmpty}>This path ends the workout — hit FINISH below.</Text>
                  : null)
              : branchGroups.map((g, gi) => renderGroup(g, 'b', gi, gi === branchCur))}

            {/* Merge — the common ending both paths rejoin into */}
            {mergeGroups.length > 0 && (
              <>
                <View style={styles.mergeBanner}>
                  <Text style={styles.mergeBannerText}>⑃ COMMON ENDING</Text>
                </View>
                {mergeGroups.map((g, gi) => renderGroup(g, 'm', gi, gi === mergeCur))}
              </>
            )}
          </>
        )}

        {/* Description-only workouts are legit: the purpose above IS the
            workout, so the "empty" line only shows when there's nothing at all. */}
        {exercises.length === 0 && !purpose && (
          <Text style={styles.emptyText}>NO EXERCISES IN THIS WORKOUT</Text>
        )}

        {/* The button changes its mind about what it is: an escape hatch
            mid-session, the reward for the work once the board is clear. The
            label and the gold carry that on their own — no motion (see the
            removed `Breathe` note above). */}
        <PillButton
          label={allClear ? 'COMPLETE THE MISSION' : 'FINISH WORKOUT'}
          variant="solid"
          tone={allClear ? 'gold' : 'accent'}
          size="md"
          onPress={() => handleFinish()}
          style={{ marginTop: 8 }}
        />

        <View style={{ height: 32 }} />
      </View>
      </ScrollView>

      {/* ── FINISH? — the one guard on the button ───────────────────────────
          A mis-tap on FINISH used to end the session outright, with no way
          back but starting the workout over. Now it asks. */}
      <Modal
        visible={confirmFinish}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmFinish(false)}
      >
        <View style={styles.confirmBackdrop}>
          <View
            style={[
              styles.confirmCard,
              {
                width: Math.min(460, (winW - 32) / MODAL_S),
                transform: [{ scale: MODAL_S }],
              },
            ]}
          >
            <Text style={styles.confirmTitle}>FINISH WORKOUT?</Text>

            {/* Two answers, one weight: same size, same width — only the colour
                says which one ends the session. */}
            <PillButton
              label={allClear ? 'COMPLETE THE MISSION' : 'YES, FINISH'}
              variant="solid"
              tone={allClear ? 'gold' : 'accent'}
              size="lg"
              onPress={confirmAndFinish}
              style={{ alignSelf: 'stretch' }}
            />
            <PillButton
              label="KEEP TRAINING"
              tone="muted"
              size="lg"
              onPress={() => { hapticTap(); setConfirmFinish(false); }}
              style={{ alignSelf: 'stretch' }}
            />
          </View>
        </View>
      </Modal>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  // Header
  header: {
    width: '100%', maxWidth: 1440, alignSelf: 'center',
    // 22 to match ScreenHeader — the frame already clears the status bar
    // (ScreenFrame adds insets.top), so a big paddingTop here just left the
    // EXIT / timer row floating below the card's top edge.
    paddingHorizontal: 24, paddingTop: 22, paddingBottom: 18,
    borderBottomWidth: 1, borderBottomColor: SL.border,
  },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  timerPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 6,
    borderWidth: 1.5, borderColor: SL.accent, borderRadius: G ? 999 : 20,
    backgroundColor: 'rgba(74,158,191,0.08)',
  },

  liveDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: SL.green },
  timerText: { fontFamily: F.heading, fontSize: 20, color: SL.accent, letterSpacing: 1 },
  title: {
    fontFamily: G ? F.roundHeavy : F.heading, fontSize: G ? 30 : 34, color: SL.accent,
    letterSpacing: G ? 1.5 : 3, textTransform: 'uppercase', marginTop: 14,
  },
  purposeRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 10 },
  purposeFlex: { flex: 1 },
  purposeAccent: { width: 3, alignSelf: 'stretch', minHeight: 18, backgroundColor: SL.accent, borderRadius: 2 },
  purposeText: { flex: 1, fontFamily: F.body, fontSize: 18, lineHeight: 25, color: SL.text, opacity: 0.8, letterSpacing: 0.5 },

  gHud: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 14 },
  gHudPct: { fontFamily: F.roundHeavy, fontSize: 22, color: SL.text },
  gHudUnit: { fontFamily: F.roundSemi, fontSize: 12, color: '#7F9AB5' },
  gHudPills: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  gPill: { borderWidth: 1, borderColor: SL.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: '#060B16' },
  gPillText: { fontFamily: F.round, fontSize: 11, letterSpacing: 1.5, color: '#7F9AB5' },
  gPillNum: { fontFamily: F.roundHeavy, fontSize: 13, color: SL.text },
  gHudLine: { fontFamily: F.round, fontSize: 13, letterSpacing: 1.5 },
  progressMetaRow: { flexDirection: 'row', gap: 16, marginTop: 14, flexWrap: 'wrap' },
  progressMeta: { fontFamily: F.body, fontSize: 15, color: SL.muted, letterSpacing: 1.5 },
  // The gauge: bar + spelled-out percentage on one line.
  gaugeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10 },
  progressTrack: {
    flex: 1, height: 12, borderRadius: 6,
    backgroundColor: SL.panel, borderWidth: 1, borderColor: SL.border, overflow: 'hidden',
  },
  progressTrackDone: { borderColor: 'rgba(255,215,0,0.55)' },
  progressFill: { height: '100%', backgroundColor: SL.accent, borderRadius: G ? 6 : 6 },

  gaugePct: {
    fontFamily: F.heading, fontSize: 22, color: SL.accent, letterSpacing: 1,
    minWidth: 62, textAlign: 'right',
  },
  gaugePctDone: {
    color: SL.gold,
    textShadowColor: 'rgba(255,215,0,0.55)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14,
  },
  milestoneRow: { marginTop: 8 },
  milestoneText: { fontFamily: F.heading, fontSize: 15, color: SL.accent, letterSpacing: 3 },


  // List
  // The only thing that moves: the exercise list scrolls under the pinned header.
  bodyScroll: { flex: 1, width: '100%' },
  bodyScrollContent: { flexGrow: 1 },
  list: { paddingHorizontal: 16, paddingTop: 16, gap: 12, width: '100%', maxWidth: 1440, alignSelf: 'center' },

  exCard: {
    backgroundColor: SL.panel, borderWidth: 1.5, borderColor: SL.border,
    borderLeftWidth: G ? 1.5 : 4, borderLeftColor: SL.border, borderRadius: G ? 24 : 10, padding: 16, gap: 10,
  },
  // The living border of the card you're on, and the one-shot gold bloom that
  // marks the moment its work lands.
  cardFrame: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: G ? 24 : 10 },
  clearWash: { backgroundColor: 'rgba(255,215,0,0.30)', borderRadius: G ? 24 : 10 },
  exCardCurrent: {
    borderColor: SL.accent, borderLeftColor: SL.accent,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 14,
  },
  exCardDone: { borderLeftColor: SL.green, opacity: 0.85 },
  exCardSkipped: { borderLeftColor: SL.muted, opacity: 0.6 },

  // Parallel-superset bracket wrapping its member cards.
  groupWrap: {
    borderWidth: 1.5, borderColor: SL.border, borderStyle: 'dashed',
    borderRadius: G ? 26 : 12, padding: 10, gap: 10,
    backgroundColor: 'rgba(74,158,191,0.04)',
  },
  groupWrapCurrent: {
    borderColor: SL.accent,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.3, shadowRadius: 12,
  },
  groupWrapDone: { borderColor: SL.green, opacity: 0.9 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 },
  groupHeaderText: {
    flex: 1, fontFamily: F.heading, fontSize: 14, color: SL.accent,
    letterSpacing: 1.5, textTransform: 'uppercase',
  },

  // ── Fork (branch choice) ──────────────────────────────────────────────────
  forkCard: {
    borderWidth: 1.5, borderColor: SL.border, borderStyle: 'dashed', borderRadius: G ? 26 : 12,
    padding: 18, gap: 10, alignItems: 'center', backgroundColor: SL.panel, opacity: 0.7,
  },
  forkCardActive: {
    opacity: 1, borderStyle: 'solid', borderColor: SL.accent,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 16,
  },
  forkTitle: {
    fontFamily: F.heading, fontSize: 22, color: SL.accent, letterSpacing: 2,
    textTransform: 'uppercase', textAlign: 'center',
  },
  forkSub: {
    fontFamily: F.bodyMed, fontSize: 16, color: SL.muted, letterSpacing: 0.5, textAlign: 'center',
  },
  pathBanner: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderWidth: 1.5, borderColor: SL.accent, borderRadius: G ? 999 : 10, paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: 'rgba(74,158,191,0.08)',
  },
  pathBannerText: {
    flex: 1, fontFamily: F.heading, fontSize: 18, color: SL.accent, letterSpacing: 1.5, textTransform: 'uppercase',
  },
  pathChange: { fontFamily: F.bodyMed, fontSize: 15, color: SL.muted, letterSpacing: 1 },
  mergeBanner: {
    alignItems: 'center', borderWidth: 1.5, borderColor: SL.accent, borderRadius: G ? 999 : 10,
    paddingHorizontal: 16, paddingVertical: 10, backgroundColor: 'rgba(74,158,191,0.08)',
    marginTop: 4,
  },
  mergeBannerText: {
    fontFamily: F.heading, fontSize: 16, color: SL.accent, letterSpacing: 1.5, textTransform: 'uppercase',
  },
  branchEmpty: {
    fontFamily: F.bodyMed, fontSize: 16, color: SL.muted, letterSpacing: 0.5,
    textAlign: 'center', paddingVertical: 20,
  },

  exHead: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  letterBadge: {
    width: 44, height: 44, borderWidth: 1.5, borderColor: SL.border, borderRadius: G ? 22 : 10,
    justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(74,158,191,0.06)',
  },
  letterBadgeCurrent: { borderColor: SL.accent, backgroundColor: 'rgba(74,158,191,0.12)' },
  letterText: { fontFamily: F.heading, fontSize: 22, color: SL.accent },
  exName: { fontFamily: F.heading, fontSize: 23, color: SL.text, letterSpacing: 1.5, textTransform: 'uppercase' },
  // Tappable name → opens the exercise's how-to card. Ice-glow to read as a link.
  exNameLink: {
    color: SL.accent,
    textShadowColor: 'rgba(74,158,191,0.5)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  // The live movement is the headline of the screen while you're doing it.
  exNameHot: { fontSize: 28, letterSpacing: 2 },
  exTarget: { fontFamily: F.bodyMed, fontSize: 16, color: SL.muted, letterSpacing: 1, marginTop: 2 },
  // Charge cells — one per required set, filled as the work is banked.
  pipRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  pip: {
    width: 22, height: 7, borderRadius: 3,
    borderWidth: 1, borderColor: SL.border, backgroundColor: 'rgba(74,158,191,0.06)',
  },
  pipOn: {
    backgroundColor: SL.accent, borderColor: SL.accent,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.6, shadowRadius: 6,
  },
  // Accumulate tally — the banked/owed readout that replaces a fixed set count.
  accumBar: {
    marginTop: 10, paddingVertical: 8, paddingHorizontal: 12,
    borderWidth: 1, borderColor: 'rgba(74,158,191,0.45)', borderRadius: G ? 16 : 8,
    backgroundColor: 'rgba(74,158,191,0.07)',
    flexDirection: 'row', alignItems: 'center', gap: 12,
  },
  accumCount: { fontFamily: F.heading, fontSize: 22, color: SL.accent, letterSpacing: 1 },
  accumCap:   { fontFamily: F.bodyMed, fontSize: 12, color: '#8fb2cf', letterSpacing: 1, marginTop: 4 },
  // Cleared: the panel leaves the session's colour behind and goes gold.
  accumBarCleared: {
    borderColor: 'rgba(255,215,0,0.55)',
    backgroundColor: 'rgba(255,215,0,0.10)',
    shadowColor: SL.gold, shadowOpacity: 0.45, shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 }, elevation: 6,
  },
  accumFrame: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: G ? 16 : 8 },
  accumWash:  { backgroundColor: 'rgba(255,215,0,0.35)', borderRadius: G ? 16 : 8 },
  accumCountCleared: {
    fontFamily: F.heading, fontSize: 24, color: SL.gold, letterSpacing: 1,
    textShadowColor: 'rgba(255,215,0,0.55)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14,
  },
  accumClearedLabel: { fontFamily: F.heading, fontSize: 15, color: SL.gold, letterSpacing: 2.5 },
  accumSeal: {
    shadowColor: SL.gold, shadowOpacity: 0.7, shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  nowTag: {
    fontFamily: F.heading, fontSize: 16, color: SL.bg, letterSpacing: 2,
    backgroundColor: SL.accent, paddingHorizontal: 12, paddingVertical: 5, borderRadius: G ? 999 : 5, overflow: 'hidden',
  },
  doneTag: { fontFamily: F.heading, fontSize: 24, color: SL.green },

  skipTag: {
    fontFamily: F.heading, fontSize: 13, color: SL.muted, letterSpacing: 1.5,
    borderWidth: 1, borderColor: SL.muted, paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: G ? 999 : 4, overflow: 'hidden',
  },
  // The coach's per-exercise description is the point of the card — it says WHY
  // this exercise is here. Sized to stay readable at arm's length mid-set.
  exVariation: { fontFamily: F.bodyMed, fontSize: 18, lineHeight: 25, color: SL.accent, letterSpacing: 0.5, marginTop: 4, marginBottom: 4 },
  exNotes: { fontFamily: F.bodyMed, fontSize: 18, lineHeight: 25, color: SL.text, opacity: 0.75, fontStyle: 'italic', letterSpacing: 0.5, marginBottom: 4 },

  setRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(26,58,92,0.5)',
  },
  // The one-shot green wash SetFlashRow fades out after a set is checked.
  setFlash: { backgroundColor: 'rgba(76,175,80,0.16)', borderRadius: G ? 999 : 8 },
  checkbox: {
    width: 40, height: 40, borderWidth: 2, borderColor: SL.muted, borderRadius: G ? 20 : 9,
    justifyContent: 'center', alignItems: 'center',
  },
  checkboxDone: { borderColor: SL.green, backgroundColor: 'rgba(76,175,80,0.15)' },
  checkboxMark: { fontFamily: F.heading, fontSize: 20, color: SL.green },
  setLabel: { fontFamily: F.body, fontSize: 17, color: SL.text, letterSpacing: 1.5, width: 64 },
  // Optional (range-bonus) sets read muted so the required sets stand out.
  setRowOptional: { opacity: 0.55 },
  checkboxOptional: { borderColor: SL.border, borderStyle: 'dashed' },
  setLabelOptional: { color: SL.muted, fontSize: 13, letterSpacing: 1, width: 'auto' },
  repsInput: {
    width: 120, height: 42, borderWidth: 1.5, borderColor: SL.border, borderRadius: G ? 999 : 8,
    textAlign: 'center', fontFamily: F.heading, fontSize: 20, color: SL.text,
    backgroundColor: SL.bg, marginLeft: 'auto', paddingHorizontal: 8,
    // Rubik sits high in a fixed-height field — centre the number vertically.
    paddingVertical: 0, textAlignVertical: 'center', includeFontPadding: false, lineHeight: G ? 24 : undefined,
    // On web the browser paints its own white focus ring on a focused input,
    // which read as "the field I'm typing in changed colour". The field keeps
    // its own (session-coloured) border instead.
    ...Platform.select({ web: { outlineStyle: 'none', outlineWidth: 0 }, default: null }),
  },
  repsInputDone: { borderColor: SL.green, color: SL.green },
  repsUnit: { fontFamily: F.bodyMed, fontSize: 14, color: SL.muted, letterSpacing: 1.5, width: 42 },

  emptyText: {
    fontFamily: F.heading, fontSize: 20, color: SL.muted, letterSpacing: 2,
    textAlign: 'center', marginVertical: 32,
  },

  // ── Finish confirmation ───────────────────────────────────────────────────
  confirmBackdrop: {
    flex: 1, backgroundColor: 'rgba(2,5,10,0.9)',
    justifyContent: 'center', alignItems: 'center', padding: 16,
  },
  confirmCard: {
    backgroundColor: SL.panel,
    borderWidth: 1.5, borderColor: SL.accent, borderRadius: G ? 30 : 16, padding: 20, gap: 12,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 22,
  },
  confirmTitle: {
    fontFamily: F.heading, fontSize: 26, color: SL.accent, letterSpacing: 2,
    textAlign: 'center', textTransform: 'uppercase', marginBottom: 4,
  },
});
