import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { openStep } from '../lib/onboardingFlow';
import {
  View, Text, StyleSheet, Animated, Pressable, ActivityIndicator, ScrollView, Image,
} from 'react-native';
import { useCoach } from '../context/CoachContext';
import { supabase } from '../lib/supabase';
import { JOBS, DEFAULT_JOB } from '../lib/jobs';
import { deletePlayer, resendWelcomeEmail } from '../lib/invites';
import TypeDeleteModal, { deleteModalStrong } from '../components/TypeDeleteModal';
import { F } from '../constants/fonts';
import { C } from '../constants/colors';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { ShimmerRing, BLUE } from '../components/Shimmer';
import SystemConfirm from '../components/SystemConfirm';
import { ONBOARDING_STEPS, fetchEnvironment, saveEnvironment } from '../lib/playerEnvironment';

// ─── Screen ───────────────────────────────────────────────────────────────────
// Admin-as-coach hub. Reached by tapping a player on the AdminDashboard roster.
// It seeds the shared CoachContext with the tapped player so the existing
// self-coach screens (Manage workouts / daily quests) act on THAT player, and
// routes the level/class/quest screens with an explicit `studentId` param.
//
// NOTE: every write from here requires the admin-override RLS policies in
// `supabase/migrations/20260621_admin_manage_players.sql`. Without them the DB
// rejects an admin editing another player's rows.

// One accent — ice blue — across the whole hub, matching the ADMIN screen's
// title and BACK pill. Every row carries the same accent handle + label, so the
// page reads clean and uniform rather than a patchwork of gold/green/blue.
const ACCENT = C.deepBlue;

export default function PlayerAdminScreen({ navigation, route }) {
  const player = route.params?.player ?? null;
  const { setSelectedStudent } = useCoach();

  // The player's JOB (which class ladder they progress through). Seeded from the
  // roster row and switched here by the admin.
  const [job, setJob] = useState(player?.job ?? DEFAULT_JOB);
  const [switching, setSwitching] = useState(false);
  const [jobError, setJobError] = useState(null);

  // The player's portrait — the SAME avatar_url shown on their Player Card. The
  // roster row that seeds `player` doesn't carry it, so fetch it here.
  const [avatarUrl, setAvatarUrl] = useState(player?.avatar_url ?? null);

  // Their email = their username. Shown under the name so this hub answers
  // "who IS this account" without a trip to the Supabase dashboard.
  const [email, setEmail] = useState(player?.email ?? null);

  const [deleteOpen, setDeleteOpen] = useState(false);

  // ONBOARDING checklist ticks — stored on player_environment.onboarding.
  const [steps, setSteps] = useState({});
  useEffect(() => {
    if (!player?.id) return;
    let alive = true;
    fetchEnvironment(player.id)
      .then(row => { if (alive) setSteps(row?.onboarding ?? {}); })
      .catch(e => console.error('[PlayerAdminScreen] onboarding:', e));
    return () => { alive = false; };
  }, [player?.id]);

  async function toggleStep(key) {
    if (!player?.id) return;
    const prev = steps;
    const next = { ...steps, [key]: !steps[key] };
    setSteps(next);                       // optimistic
    try { await saveEnvironment(player.id, { onboarding: next }); }
    catch (e) { console.error('[PlayerAdminScreen] toggleStep:', e); setSteps(prev); }
  }

  // Where each onboarding step is done — opened as a FLOW (lib/onboardingFlow):
  // each step screen gets a "DONE · NEXT" button that walks on to the next one.
  const stepGo = Object.fromEntries(
    ONBOARDING_STEPS.map(s => [s.key, () => openStep(navigation, s.key, player)])
  );

  // Coming back from the flow: re-read the ticks it made.
  useFocusEffect(useCallback(() => {
    if (!player?.id) return;
    fetchEnvironment(player.id).then(row => setSteps(row?.onboarding ?? {})).catch(() => {});
  }, [player?.id]));

  // RESEND WELCOME EMAIL — 'idle' | 'sending' | 'sent' | error message.
  const [resend, setResend] = useState('idle');
  // Mails a real client — never on a single tap. The button only opens this.
  const [resendConfirm, setResendConfirm] = useState(false);

  async function resendWelcome() {
    setResendConfirm(false);
    if (!player?.id || resend === 'sending') return;
    setResend('sending');
    try {
      await resendWelcomeEmail({ userId: player.id });
      setResend('sent');
    } catch (e) {
      console.error('[PlayerAdminScreen] resendWelcomeEmail:', e);
      setResend(e?.message || 'Could not send the email. Try again.');
    }
  }

  // Point the self-coach screens at this player (idempotent — AdminDashboard also
  // sets it before navigating, this guards a direct/remounted entry).
  useEffect(() => {
    if (player) setSelectedStudent(player);
  }, [player, setSelectedStudent]);

  useEffect(() => {
    if (!player?.id) return;
    let alive = true;
    supabase
      .from('profiles')
      .select('avatar_url, email')
      .eq('id', player.id)
      .single()
      .then(({ data }) => {
        if (!alive || !data) return;
        setAvatarUrl(data.avatar_url ?? null);
        setEmail(data.email ?? null);
      });
    return () => { alive = false; };
  }, [player?.id]);

  // Switch the player's job. A job is a self-contained class ladder, so we also
  // re-point their class_id at the target job's FIRST class (their old class
  // belongs to the other job's ladder). Quest completions are keyed per quest, so
  // switching back later restores the player's progress in that job untouched.
  async function switchJob(target) {
    if (!player?.id || target === job || switching) return;
    const prev = job;
    setJobError(null);
    setJob(target);          // optimistic — the thumb moves immediately
    setSwitching(true);
    try {
      const { data: firstClass, error: classErr } = await supabase
        .from('classes')
        .select('id')
        .eq('job', target)
        .order('order_index', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (classErr) throw classErr;
      const { error } = await supabase
        .from('profiles')
        .update({ job: target, class_id: firstClass?.id ?? null })
        .eq('id', player.id);
      if (error) throw error;
      // Keep the in-memory player + shared CoachContext in sync so re-entering
      // the hub (or the self-coach screens) reflects the new job.
      if (player) { player.job = target; player.class_id = firstClass?.id ?? null; }
    } catch (e) {
      console.error('[PlayerAdminScreen] switchJob:', e);
      setJob(prev);          // revert the thumb — the write did NOT stick
      setJobError(e?.message || 'Could not change job. Try again.');
    }
    setSwitching(false);
  }

  const actions = [
    {
      key: 'profile',
      label: 'PROFILE',
      // The player's own PROFILE page (portrait · PLAYER & GOALS · PLAYER CARD) —
      // the same screen they see on their PROFILE tab, pointed at THIS player.
      onPress: () => navigation.navigate('PlayerProfile', { studentId: player?.id }),
    },
    {
      key: 'environment',
      label: 'ENVIRONMENT',
      // The coach's private onboarding notes — equipment, schedule, injuries…
      onPress: () => navigation.navigate('PlayerEnvironment', { player }),
    },
    {
      key: 'checkup',
      label: 'CHECK-UP',
      onPress: () => navigation.navigate('PlayerCheckup', { player }),
    },
    {
      key: 'week',
      label: 'WORKOUTS MANAGEMENT',
      onPress: () => navigation.navigate('WorkoutsList', { studentId: player?.id }),
    },
    {
      key: 'skills',
      label: 'SKILLS · CLASS · LEVEL',
      onPress: () => navigation.navigate('SkillsList', { studentId: player?.id }),
    },
    // MONEY & MEMBERSHIP is intentionally omitted here — billing is reached by
    // tapping the customer row on the BUSINESS screen.
    // WORKOUTS · SCHEDULE and DAILY QUESTS are intentionally omitted here — both
    // are reachable from WORKOUTS MANAGEMENT (WorkoutsScreen → Training Forge / daily
    // quests), so separate hub tiles were redundant.
  ];

  return (
    <ScreenFrame fill>
      <View style={styles.card}>
        <ScreenHeader title="MANAGE PLAYER" onBack={() => navigation.goBack()} />

        <ScrollView
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator={false}
        >
          <PlayerHero name={player?.full_name || '(no name)'} email={email} avatarUrl={avatarUrl} />

          {/* JOB switch removed (Gal, 2026-12-01): the new skill system replaced
              jobs/class ladders, so there is nothing to switch. JobSwitch +
              switchJob are left dormant below. */}

          <OnboardingChecklist steps={steps} onToggle={toggleStep} onGo={k => stepGo[k]?.()} />

          <View style={styles.actions}>
            {actions.map((a, i) => (
              <ActionTile key={a.key} index={i} {...a} />
            ))}
          </View>

          {/* RESEND WELCOME EMAIL — the same mail the invite sent, again. A
              copy also lands in the business inbox (BCC). */}
          <View style={styles.resendBlock}>
            <Pressable
              style={[styles.resendBtn, resend === 'sending' && styles.resendBtnBusy]}
              onPress={() => setResendConfirm(true)}
              disabled={resend === 'sending'}
            >
              {resend === 'sending'
                ? <ActivityIndicator size="small" color={ACCENT} />
                : <Text style={styles.resendBtnText}>
                    {resend === 'sent' ? 'EMAIL SENT ✓' : 'RESEND WELCOME EMAIL'}
                  </Text>}
            </Pressable>
            {resend !== 'idle' && resend !== 'sending' && resend !== 'sent' && (
              <Text style={styles.jobError}>{resend}</Text>
            )}
          </View>

          {/* DANGER ZONE — the only destructive action in the app. Deliberately
              last, in red, behind a typed confirmation. See TypeDeleteModal. */}
          <View style={styles.dangerZone}>
            <Pressable style={styles.dangerBtn} onPress={() => setDeleteOpen(true)}>
              <Text style={styles.dangerBtnText}>DELETE PLAYER</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>

      <SystemConfirm
        visible={resendConfirm}
        title="RESEND WELCOME EMAIL"
        message={`This emails ${player?.full_name || 'this player'}${email ? ` (${email})` : ''} their welcome email again. Send it?`}
        confirmLabel="SEND EMAIL"
        onConfirm={resendWelcome}
        onCancel={() => setResendConfirm(false)}
      />

      <TypeDeleteModal
        visible={deleteOpen}
        title="DELETE PLAYER"
        body={<>
          <Text style={deleteModalStrong}>{player?.full_name || '(no name)'}</Text>
          {email ? ` (${email})` : ''} and everything attached to them will be
          gone for good. There is no undo.
        </>}
        onClose={() => setDeleteOpen(false)}
        onConfirm={async () => {
          await deletePlayer({ userId: player.id });
          setDeleteOpen(false);
          // The roster refetches on focus, so going back is enough to drop them.
          setSelectedStudent(null);
          navigation.navigate('AdminDashboard');
        }}
      />
    </ScreenFrame>
  );
}

// ─── Player hero ────────────────────────────────────────────────────────────
// The "amazing top": a HUD identity block. A ringed avatar (rotating gradient
// ShimmerRing + breathing halo) and the player's name.
const PlayerHero = ({ name, email, avatarUrl }) => {
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  const enter = useRef(new Animated.Value(0)).current;
  const halo = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(enter, { toValue: 1, useNativeDriver: true, friction: 7, tension: 55 }).start();

    const haloLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(halo, { toValue: 1, duration: 1700, useNativeDriver: true }),
        Animated.timing(halo, { toValue: 0, duration: 1700, useNativeDriver: true }),
      ])
    );
    haloLoop.start();
    return () => { haloLoop.stop(); };
  }, [enter, halo]);

  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] });
  const haloScale = halo.interpolate({ inputRange: [0, 1], outputRange: [1, 1.18] });
  const haloOp = halo.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0.12] });

  return (
    <Animated.View style={[styles.hero, { opacity: enter, transform: [{ translateY }] }]}>
      <View style={styles.avatarWrap}>
        {/* Breathing halo behind the avatar. */}
        <Animated.View style={[styles.halo, { opacity: haloOp, transform: [{ scale: haloScale }] }]} />
        <View style={styles.avatar}>
          {avatarUrl
            ? <Image source={{ uri: avatarUrl }} style={styles.avatarImg} resizeMode="cover" />
            : <Text style={styles.avatarInitial}>{initial}</Text>}
        </View>
        {/* Rotating gradient ring sitting on the avatar edge. */}
        <ShimmerRing size={AVATAR} thickness={3} colors={BLUE} active duration={3200} />
      </View>

      <View style={styles.nameRow}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {email ? <Text style={styles.heroEmail} numberOfLines={1}>{email}</Text> : null}
      </View>
    </Animated.View>
  );
};

// ─── Onboarding checklist ──────────────────────────────────────────────────
// The onboarding session in order: skills → environment → check-up exercises →
// workout. Tap the circle to tick a step; tap the row to go do it. Collapses
// to a single line once every step is done.
const OnboardingChecklist = ({ steps, onToggle, onGo }) => {
  const doneCount = ONBOARDING_STEPS.filter(s => steps[s.key]).length;
  const allDone = doneCount === ONBOARDING_STEPS.length;
  const [open, setOpen] = useState(false);
  const show = !allDone || open;
  return (
    <View style={[styles.onb, allDone && styles.onbDone]}>
      <Pressable style={styles.onbHead} onPress={() => allDone && setOpen(o => !o)}>
        <Text style={styles.onbTitle}>ONBOARDING</Text>
        <Text style={[styles.onbCount, allDone && styles.onbCountDone]}>
          {allDone ? 'COMPLETE ✓' : `${doneCount} / ${ONBOARDING_STEPS.length}`}
        </Text>
      </Pressable>
      {show && ONBOARDING_STEPS.map((s, i) => {
        const done = !!steps[s.key];
        return (
          <View key={s.key} style={styles.onbRow}>
            <Pressable onPress={() => onToggle(s.key)} hitSlop={10}
              style={[styles.onbCheck, done && styles.onbCheckOn]}>
              {done && <Text style={styles.onbTick}>✓</Text>}
            </Pressable>
            <Pressable style={styles.onbMain} onPress={() => onGo(s.key)}>
              <Text style={[styles.onbLabel, done && styles.onbLabelDone]}>{i + 1}. {s.label}</Text>
              <Text style={styles.onbChevron}>›</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
};

// ─── Job switch ───────────────────────────────────────────────────────────────
// A compact row of one-word pill buttons — the selected job lights up (accent
// border + glow), the rest sit muted. Small and clean; tapping one switches.
// Sized to its content (not full width), so it stays light against the hero.
const JobSwitch = ({ jobs, value, onSelect, disabled }) => (
  <View style={styles.jobSwitch}>
    {jobs.map((j) => {
      const selected = j.key === value;
      return (
        <Pressable
          key={j.key}
          onPress={() => onSelect(j.key)}
          disabled={disabled}
          style={[styles.jobPill, selected && styles.jobPillSelected]}
        >
          <Text style={[styles.jobPillText, selected && styles.jobPillTextSelected]}>
            {j.label}
          </Text>
        </Pressable>
      );
    })}
  </View>
);

// ─── Action tile ────────────────────────────────────────────────────────────
// One tappable destination — a clean menu row: a single accent handle as the
// anchor (identical on every row — no icons, no numbers), then the label and a
// chevron. Single accent, so the rows read as one calm, uniform set. There is
// no description line: the only person who sees this screen is the coach, who
// knows what each destination is. Owns:
//   • entrance  — staggered slide-up + fade-in cascade on mount
//   • press     — a subtle scale-down + chevron nudge (no layout shift)
const ActionTile = ({ index, label, onPress }) => {
  const enter = useRef(new Animated.Value(0)).current;   // 0 → 1 entrance
  const press = useRef(new Animated.Value(0)).current;   // 0 idle → 1 pressed

  useEffect(() => {
    // Staggered entrance — each row resolves a beat after the one above it.
    Animated.sequence([
      Animated.delay(200 + index * 80),
      Animated.spring(enter, { toValue: 1, useNativeDriver: true, friction: 8, tension: 60 }),
    ]).start();
  }, [enter, index]);

  const onIn = () =>
    Animated.spring(press, { toValue: 1, useNativeDriver: true, friction: 6, tension: 220 }).start();
  const onOut = () =>
    Animated.spring(press, { toValue: 0, useNativeDriver: true, friction: 5, tension: 180 }).start();

  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [22, 0] });
  const scale = Animated.multiply(
    enter.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }),
    press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.98] })
  );
  const chevronX = press.interpolate({ inputRange: [0, 1], outputRange: [0, 5] });

  return (
    <Animated.View style={{ opacity: enter, transform: [{ translateY }, { scale }] }}>
      <Pressable onPress={onPress} onPressIn={onIn} onPressOut={onOut}>
        <View style={styles.tile}>
          {/* Uniform accent handle — the same anchor on every row. */}
          <View style={styles.handle} />
          <View style={styles.tileText}>
            <Text style={styles.label} numberOfLines={1}>{label}</Text>
          </View>
          <Animated.Text style={[styles.chevron, { transform: [{ translateX: chevronX }] }]}>
            ›
          </Animated.Text>
        </View>
      </Pressable>
    </Animated.View>
  );
};

const AVATAR = 128;

const styles = StyleSheet.create({
  card: { flex: 1 },
  body: { flex: 1, width: '100%' },
  bodyContent: { paddingHorizontal: 22, paddingTop: 18, paddingBottom: 28 },

  // ── Hero ──
  hero: { alignItems: 'center', marginBottom: 26 },
  avatarWrap: { width: AVATAR, height: AVATAR, alignItems: 'center', justifyContent: 'center' },
  halo: {
    position: 'absolute',
    width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2,
    backgroundColor: C.deepBlue,
  },
  avatar: {
    width: AVATAR - 10, height: AVATAR - 10, borderRadius: (AVATAR - 10) / 2,
    backgroundColor: '#08172a',
    borderWidth: 1, borderColor: 'rgba(74,158,191,0.4)',
    alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: {
    fontFamily: F.heading,
    fontSize: 34,
    color: '#E8F4FF',
    textShadowColor: 'rgba(150,220,255,0.9)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },

  nameRow: { marginTop: 16, alignItems: 'center', justifyContent: 'center' },
  name: {
    fontFamily: F.heading,
    fontSize: 32,
    letterSpacing: 4,
    textTransform: 'uppercase',
    textAlign: 'center',
    color: '#FFFFFF',
    textShadowColor: 'rgba(180,225,255,0.55)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  },

  actions: { gap: 16, marginTop: 4 },

  // ── Onboarding checklist ──
  onb: {
    borderWidth: 1.5, borderColor: ACCENT, borderRadius: 26,
    backgroundColor: 'rgba(74,158,191,0.07)',
    paddingHorizontal: 18, paddingVertical: 14, marginBottom: 22, gap: 4,
  },
  onbDone: { borderColor: C.lockedBorder, backgroundColor: 'transparent' },
  onbHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 4 },
  onbTitle: { fontFamily: F.heading, fontSize: 15, letterSpacing: 3, color: '#FFFFFF' },
  onbCount: { fontFamily: F.heading, fontSize: 13, letterSpacing: 2, color: ACCENT },
  onbCountDone: { color: '#3BE87A' },
  onbRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8 },
  onbCheck: {
    width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  onbCheckOn: { backgroundColor: ACCENT },
  onbTick: { fontFamily: F.heading, fontSize: 15, color: '#04101C' },
  onbMain: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  onbLabel: { fontFamily: F.heading, fontSize: 15, letterSpacing: 1.5, color: C.text },
  onbLabelDone: { color: C.textMuted, textDecorationLine: 'line-through' },
  onbChevron: { fontFamily: F.heading, fontSize: 24, color: ACCENT, paddingLeft: 10 },

  heroEmail: {
    fontFamily: F.bodyMed,
    fontSize: 13,
    letterSpacing: 0.6,
    color: ACCENT,
    marginTop: 8,
    opacity: 0.9,
  },

  // ── Resend welcome email ──
  resendBlock: { marginTop: 26 },
  resendBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: ACCENT,
    backgroundColor: 'rgba(74,158,191,0.08)',
  },
  resendBtnBusy: { opacity: 0.6 },
  resendBtnText: {
    fontFamily: F.heading,
    fontSize: 16,
    color: ACCENT,
    letterSpacing: 2.5,
  },

  // ── Danger zone ──
  // Set apart by a rule and its own red accent so it can never be mistaken for
  // one more navigation tile.
  dangerZone: {
    marginTop: 34,
    paddingTop: 22,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,42,60,0.28)',
  },
  dangerBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: C.alarmRed,
    backgroundColor: 'rgba(255,42,60,0.08)',
  },
  dangerBtnText: {
    fontFamily: F.heading,
    fontSize: 16,
    color: C.alarmRed,
    letterSpacing: 2.5,
  },



  // ── Job switch ──
  jobBlock: { marginBottom: 22 },
  jobLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  jobLabel: {
    fontFamily: F.heading,
    fontSize: 15,
    color: '#4a6a8a',
    letterSpacing: 3,
    textTransform: 'uppercase',
  },
  // Compact one-word pill buttons — hug their content, sit left-aligned.
  jobSwitch: {
    flexDirection: 'row',
    gap: 10,
  },
  jobPill: {
    paddingVertical: 9,
    paddingHorizontal: 18,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(74,158,191,0.28)',
    backgroundColor: C.surface,
  },
  jobPillSelected: {
    borderColor: ACCENT,
    borderWidth: 1.5,
    backgroundColor: 'rgba(74,158,191,0.16)',
    shadowColor: ACCENT,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 10,
  },
  jobPillText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: '#4a6a8a',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  jobPillTextSelected: {
    color: C.text,
    textShadowColor: 'rgba(74,158,191,0.6)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 10,
  },
  jobError: {
    fontFamily: F.body,
    fontSize: 12,
    color: C.alarmRed,
    marginTop: 8,
    letterSpacing: 0.3,
  },

  // ── Tile — a clean menu row, single accent ──
  tile: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(74,158,191,0.30)',
    backgroundColor: C.surface,
    paddingVertical: 20,
    paddingLeft: 22,
    paddingRight: 20,
    gap: 20,
    overflow: 'hidden',
    shadowColor: ACCENT,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
  },
  // Uniform accent handle — a short rounded bar, identical on every row. The
  // single splash of colour that anchors the label (replaces the numeral).
  handle: {
    width: 4,
    // Sized to the single label line it now stands beside — a 34px handle was
    // measured against a label + description.
    height: 22,
    borderRadius: 2,
    backgroundColor: ACCENT,
    shadowColor: ACCENT,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.6,
    shadowRadius: 8,
  },
  tileText: { flex: 1 },
  label: {
    fontFamily: F.heading,
    fontSize: 19,
    color: C.text,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  chevron: {
    fontFamily: F.heading,
    fontSize: 26,
    color: ACCENT,
    marginLeft: 2,
  },
});
