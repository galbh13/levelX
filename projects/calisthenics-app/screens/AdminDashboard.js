import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable,
  ActivityIndicator, Animated, Easing, Modal, TextInput,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../lib/supabase';
import { useCoach } from '../context/CoachContext';
import { useAdminNotify } from '../context/AdminNotifyContext';
import { prestigeStars } from '../lib/prestige';
import {
  invitePlayer, isValidEmail, isValidPhone, isValidBirthday,
} from '../lib/invites';
import { DEFAULT_JOB } from '../lib/jobs';
import { F } from '../constants/fonts';
// NEW SKILL SYSTEM (Gal, 2026-11-30): the roster shows each player's RANK orb
// (E…SS, tier colour, ring = progress to the next rank) instead of the old
// prestige gem with a roman numeral. Points come from skill_draft_progress.
import RankBadge from '../components/RankBadge';
import { computePower } from '../lib/power';
import { pruneDone } from '../lib/skillLibrary';
import ScreenFrame from '../components/ScreenFrame';
import AccountSwitchButton from '../components/AccountSwitchButton';
import BirthdayPicker, { birthdayToISO, isPartialBirthday } from '../components/BirthdayPicker';

// Nothing picked yet — the legal "this coach doesn't know the birthday" answer.
const EMPTY_BDAY = { y: null, m: null, d: null };

const SL = {
  bg:        '#050912',
  panel:     '#070d1a',
  panelAlt:  '#0a1424',
  border:    '#1a3a5c',
  accent:    '#4A9EBF',
  text:      '#E8F4FF',
  muted:     '#4a6a8a',
  gold:      '#FFD700',
  alert:     '#E11D48',   // "you owe someone a reply" red
  jade:      '#1FD79A',   // "unread — just look at it" green
};

// Admin nav bar geometry. The six actions sit in ONE row; each tile's width is
// measured from the bar (see `barW` below), never expressed as a percentage —
// percentage widths do not resolve inside this wrapped/stretched row on Yoga
// (they collapsed the tiles to icon-sized squares on the APK).
const NAV_COLS = 6;
const NAV_GAP = 5;

const STAGGER = 70;   // ms between consecutive row entrances
const MAX_STAGGER_ROWS = 9; // cap cumulative delay so long rosters don't crawl in

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatJoinDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

// Prestige count → roman numeral (counts are small; a lookup covers it).
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const roman = (n) => ROMAN[n] ?? String(n);

// Count-up that animates 0 → target once `run` flips true (used for the roster
// tally pill so the number ticks up as the list materializes).
function useCountUp(target, run, duration = 800) {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!run) { setVal(0); return; }
    const v = new Animated.Value(0);
    const id = v.addListener(({ value }) => setVal(Math.round(value)));
    Animated.timing(v, {
      toValue: target, duration,
      easing: Easing.out(Easing.cubic), useNativeDriver: false,
    }).start();
    return () => v.removeListener(id);
  }, [run, target, duration]);
  return val;
}

// ─── Animated press wrapper ─────────────────────────────────────────────────────
// Subtle scale-down on press (HIG/MD `scale-feedback`) used by every tappable
// surface so the whole dashboard reacts to touch consistently.
function TapScale({ children, onPress, style, down = 0.97, disabled = false }) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue, bounciness) =>
    Animated.spring(scale, { toValue, bounciness, speed: 40, useNativeDriver: true }).start();
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      onPressIn={() => !disabled && to(down, 0)}
      onPressOut={() => !disabled && to(1, 6)}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

// ─── Notification button ───────────────────────────────────────────────────────
// A top-bar pill that carries a pulsing dot + count while its queue is non-empty
// (check-ups awaiting a reply). At zero it reads exactly
// like the plain pills beside it, so the dot is the whole signal.
function NotifyBtn({ label, count, tone = 'alert', onPress, width }) {
  const color = tone === 'jade' ? SL.jade : SL.alert;
  const live = count > 0;

  // Slow breathe on the dot so an unattended queue keeps catching the eye.
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!live) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [live, pulse]);
  const dotScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.35] });

  return (
    <TapScale
      style={[
        styles.topBarBtn,
        width ? { width } : null,
        live && { borderColor: color, shadowColor: color, backgroundColor: 'rgba(255,255,255,0.03)' },
      ]}
      onPress={onPress}
    >
      <Text style={[styles.topBarBtnText, live && { color }]} numberOfLines={2}>{label}</Text>
      {live ? (
        <Animated.View
          style={[
            styles.notifyDot,
            { backgroundColor: color, shadowColor: color, transform: [{ scale: dotScale }] },
          ]}
        >
          <Text style={styles.notifyDotText}>{count > 9 ? '9+' : count}</Text>
        </Animated.View>
      ) : null}
    </TapScale>
  );
}

// ─── Invite modal ──────────────────────────────────────────────────────────────
// The coach's "new disciple" flow: type an email + full name + phone + birthday,
// and the `invite-player` edge function creates the account and emails them their
// credentials. Everything privileged happens server-side (see lib/invites.js);
// this is purely the form + its three states (form → sending → sent).
//
// Phone and birthday are asked for here because this is the ONE moment the coach
// has them in hand. They land on `profiles` as the player's GLOBAL contact
// details — the same two values the BUSINESS card shows. The success card
// repeats NOTHING back: the welcome email carries the password and the WhatsApp
// invites, so the card is the title and DONE.
function InviteModal({ visible, onClose, onInvited }) {
  const [email,    setEmail]    = useState('');
  const [fullName, setFullName] = useState('');
  const [phone,    setPhone]    = useState('');
  const [bday,     setBday]     = useState(EMPTY_BDAY);
  const [busy,     setBusy]     = useState(false);
  const [error,    setError]    = useState('');
  const [done,     setDone]     = useState(null); // { emailed, warning }

  // Reopening is always a blank slate — a stale success card or error from the
  // last invite must never greet the next one.
  useEffect(() => {
    if (visible) {
      setEmail(''); setFullName(''); setPhone(''); setBday(EMPTY_BDAY);
      setError(''); setDone(null); setBusy(false);
    }
  }, [visible]);

  // Birthday is the one optional field — a coach who doesn't know it yet can
  // fill it in later on the business card. It's PICKED, not typed (day · month ·
  // year columns), so the only invalid state left is a half-picked one.
  const birthday = birthdayToISO(bday);
  const canSubmit =
    isValidEmail(email) && fullName.trim().length > 0 &&
    isValidPhone(phone) && !isPartialBirthday(bday) && isValidBirthday(birthday) && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      const res = await invitePlayer({ email, fullName, phone, birthday });
      setDone({ emailed: res?.emailed !== false, warning: res?.warning });
      onInvited?.();                      // refresh the roster behind the modal
    } catch (e) {
      setError(e?.message || 'Could not create the account.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        {/* The card is capped at the backdrop's height and scrolls inside it —
            the form is taller than a phone once the birthday picker is in it,
            and a card that overflows puts CREATE off the bottom of the screen. */}
        <View style={styles.modalCard}>
        <ScrollView
          contentContainerStyle={styles.modalScroll}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.modalTitle}>{done ? 'PLAYER IS IN' : 'NEW PLAYER'}</Text>
          <View style={styles.modalRule} />

          {/* The success card is a receipt, not a briefing: the account exists,
              the welcome email carries the password and the WhatsApp invites, so
              repeating any of it here was a wall of text between the coach and
              the DONE button. The ONE thing kept is the failure line — an email
              that didn't send is the only outcome the coach must act on. */}
          {done ? (
            <>
              {done.emailed ? null : (
                <Text style={styles.modalNote}>
                  {done.warning || 'The welcome email did not send — pass the details on yourself.'}
                </Text>
              )}

              <TapScale style={[styles.modalBtn, styles.modalBtnPrimary]} onPress={onClose}>
                <Text style={styles.modalBtnPrimaryText}>DONE</Text>
              </TapScale>
            </>
          ) : (
            <>
              <Text style={styles.fieldLabel}>EMAIL</Text>
              <TextInput
                style={styles.input}
                value={email}
                onChangeText={setEmail}
                placeholder="player@email.com"
                placeholderTextColor={SL.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!busy}
              />

              <Text style={styles.fieldLabel}>FULL NAME</Text>
              <TextInput
                style={styles.input}
                value={fullName}
                onChangeText={setFullName}
                placeholder="Their name"
                placeholderTextColor={SL.muted}
                autoCapitalize="words"
                editable={!busy}
              />

              {/* The WhatsApp number. Required — adding them to the community is
                  part of onboarding, and this is the only moment the coach has
                  the number to hand. */}
              <Text style={styles.fieldLabel}>PHONE</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="+972 50 000 0000"
                placeholderTextColor={SL.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="phone-pad"
                editable={!busy}
              />

              {/* Optional — the coach can fill it in later on the business card.
                  PICKED, not typed: it still becomes the same YYYY-MM-DD that
                  card writes, because it's the same value: profiles.birthday. */}
              <Text style={styles.fieldLabel}>BIRTHDAY · OPTIONAL</Text>
              <View style={styles.bdayField}>
                <BirthdayPicker value={bday} onChange={setBday} disabled={busy} />
              </View>

              {error ? <Text style={styles.modalError}>{error}</Text> : null}

              {/* Each button is wrapped in a flexed View: TapScale's own
                  Pressable carries no style, so `flex: 1` on the inner card
                  never reached the row — the buttons sized to their text and
                  CREATE grew past the card's edge. */}
              <View style={styles.modalActions}>
                <View style={styles.modalAction}>
                  <TapScale style={styles.modalBtn} onPress={busy ? undefined : onClose} disabled={busy}>
                    <Text style={styles.modalBtnText} numberOfLines={1}>CANCEL</Text>
                  </TapScale>
                </View>
                <View style={styles.modalAction}>
                  <TapScale
                    style={[styles.modalBtn, styles.modalBtnPrimary, !canSubmit && styles.modalBtnOff]}
                    onPress={submit}
                    disabled={!canSubmit}
                  >
                    {busy
                      ? <ActivityIndicator size="small" color={SL.accent} />
                      : <Text style={styles.modalBtnPrimaryText} numberOfLines={1}>CREATE</Text>}
                  </TapScale>
                </View>
              </View>
            </>
          )}
        </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ─── Roster row ─────────────────────────────────────────────────────────────────
function PlayerRow({ player, index, rankLabel, power, onWorkouts, onManage }) {
  const enter = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const delay = STAGGER * Math.min(index, MAX_STAGGER_ROWS);
    Animated.timing(enter, {
      toValue: 1, duration: 460, delay,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [enter, index]);

  const translateY = enter.interpolate({ inputRange: [0, 1], outputRange: [22, 0] });
  const translateX = enter.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] });

  return (
    <Animated.View style={{ opacity: enter, transform: [{ translateY }, { translateX }] }}>
      {/* Number, name and prestige gem only — the two buttons are the fast
          lanes: WORKOUTS jumps straight to the player's workout management,
          MANAGE opens the full Manage Player hub. */}
      <View style={styles.playerCard}>
        <View style={styles.rankChip}>
          <Text style={styles.rankText}>{rankLabel}</Text>
        </View>

        <View style={styles.cardLeft}>
          <View style={styles.nameRow}>
            {/* Upper-cased here, not via textTransform: Android measures the
                ORIGINAL text, so the wider caps got cut to "GAL BE…". */}
            <View style={styles.nameFlex}>
              <Text style={styles.playerName} numberOfLines={2}>
                {(player.full_name || '(no name)').toUpperCase()}
              </Text>
              {power ? (
                <Text style={styles.playerPts} numberOfLines={1}>
                  {power.total ? `${power.total.toLocaleString('en-US')} pts${power.specialty ? ` · ${power.subtitle}` : ''}` : 'Not onboarded'}
                </Text>
              ) : null}
            </View>
            {power ? (
              <View style={styles.rankOrb}>
                <RankBadge rank={power.rank.key} pct={power.pct} size={38} dim={!power.total} />
              </View>
            ) : null}
          </View>
        </View>

        <TapScale onPress={onWorkouts} style={[styles.rowBtn, styles.rowBtnWorkouts]}>
          <Text style={[styles.rowBtnText, styles.rowBtnWorkoutsText]}>WORKOUTS</Text>
        </TapScale>
        <TapScale onPress={onManage} style={styles.rowBtn}>
          <Text style={styles.rowBtnText}>MANAGE</Text>
        </TapScale>
      </View>
    </Animated.View>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────
//
// Since the self-coach refactor there is no coach role and no player→coach
// assignment to manage. Admin is now a lightweight overview: a read-only roster
// of all players plus access to the shared exercise gallery.

export default function AdminDashboard({ navigation }) {
  const { setSelectedStudent } = useCoach();
  const { checkups, refresh: refreshNotify } = useAdminNotify();
  const [players,    setPlayers]    = useState([]);
  const [classNames, setClassNames] = useState({}); // class_id → name
  const [powers, setPowers] = useState({});         // player id → computePower()
  const [classOrder, setClassOrder] = useState({}); // class_id → order_index
  const [jobCounts,  setJobCounts]  = useState({}); // job → class count
  const [loading,    setLoading]    = useState(true);
  const [inviteOpen, setInviteOpen] = useState(false);

  // Measured width of the nav bar → the exact pixel width of one action tile.
  // Measuring is the only reliable way to fit six tiles across: a percentage
  // `width` (and a percentage `flexBasis` before it) does not resolve for the
  // children of this stretched row on Yoga, which is what collapsed the bar
  // twice already. Tiles stay hidden for the one frame before the measurement
  // lands so they never pop from an auto width to the real one.
  const [barW, setBarW] = useState(0);
  const tileW = barW > 0 ? (barW - NAV_GAP * (NAV_COLS - 1)) / NAV_COLS : 0;
  const onBarLayout = useCallback((e) => setBarW(e.nativeEvent.layout.width), []);

  const count = useCountUp(players.length, !loading);

  // Looping breathe on the tally pill — a quiet HUD "alive" pulse.
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (loading) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [loading, pulse]);
  const pulseScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  // Header entrance — title + actions ease in together, slightly ahead of the rows.
  const head = useRef(new Animated.Value(0)).current;
  // Title underline sweeps open (scaleX) once data has settled.
  const underline = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(head, {
      toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [head]);
  useEffect(() => {
    if (loading) return;
    Animated.timing(underline, {
      toValue: 1, duration: 640, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [loading, underline]);
  const headTranslate = head.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] });

  const fetchData = useCallback(async () => {
    try {
      // Every player's new-system steps (admin RLS reads all) → rank per player.
      supabase.from('skill_draft_progress').select('player_id, node_id').then(({ data }) => {
        const sets = {};
        (data ?? []).forEach(r => { if (!sets[r.player_id]) sets[r.player_id] = new Set(); sets[r.player_id].add(r.node_id); });
        setPowers(Object.fromEntries(Object.entries(sets).map(([id, set]) => [id, computePower(pruneDone(set))])));
      });
      const [playersRes, classesRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, full_name, email, class_id, prestige_count, created_at, job')
          .eq('role', 'player')
          .order('created_at', { ascending: true }),
        supabase
          .from('classes')
          .select('id, name, order_index, job'),
      ]);

      const classes = classesRes.data ?? [];
      setPlayers(playersRes.data ?? []);
      setClassNames(Object.fromEntries(classes.map(c => [c.id, c.name])));
      setClassOrder(Object.fromEntries(classes.map(c => [c.id, c.order_index])));
      // Class count per job — stars are scoped to the player's own job ladder.
      const counts = {};
      classes.forEach(c => { const j = c.job ?? 'static'; counts[j] = (counts[j] ?? 0) + 1; });
      setJobCounts(counts);
    } catch (e) {
      console.error('[AdminDashboard] fetchData exception:', e);
    }
  }, []);

  useEffect(() => {
    fetchData().finally(() => setLoading(false));
  }, [fetchData]);

  // Returning to the dashboard re-checks the queue so a just-answered check-up
  // drops its dot immediately.
  // Returning also re-reads the roster itself — a player deleted from
  // PlayerAdminScreen must not linger on the list behind it.
  useFocusEffect(useCallback(() => { refreshNotify(); fetchData(); }, [refreshNotify, fetchData]));

  return (
    <ScreenFrame fill duration={5200} ready={!loading}>
      <View style={styles.card}>
      {/* Top bar — title on its own row, the six actions in ONE measured row
          below it (see `topBarButtons` for why the sizing is explicit). */}
      <Animated.View style={[styles.topBar, { opacity: head, transform: [{ translateY: headTranslate }] }]}>
        <View style={styles.titleWrap}>
          <Text style={styles.pageTitle}>ADMIN</Text>
          <Animated.View style={[styles.titleUnderline, { transform: [{ scaleX: underline }] }]} />
        </View>

        <View style={[styles.topBarButtons, { opacity: tileW ? 1 : 0 }]} onLayout={onBarLayout}>
          {/* The whole onboarding flow: email + name → account created + welcome
              email sent from the business Gmail. See lib/invites.js. */}
          <TapScale
            style={[styles.topBarBtn, { width: tileW }, styles.inviteBtn]}
            onPress={() => setInviteOpen(true)}
          >
            <Text style={[styles.topBarBtnText, styles.inviteBtnText]} numberOfLines={2}>{'NEW\nPLAYER'}</Text>
          </TapScale>

          <TapScale
            style={[styles.topBarBtn, { width: tileW }]}
            onPress={() => navigation.navigate('ExerciseGallery')}
          >
            <Text style={styles.topBarBtnText} numberOfLines={2}>{'GALLERY'}</Text>
          </TapScale>

          <TapScale
            style={[styles.topBarBtn, { width: tileW }]}
            onPress={() => navigation.navigate('CheckupTemplates')}
          >
            <Text style={styles.topBarBtnText} numberOfLines={2}>{'CHECKUP\nEDITOR'}</Text>
          </TapScale>

          {/* The money view of the same roster — MRR, what came in this month,
              who owes, who's about to quit. Admin-only end to end. */}
          <TapScale
            style={[styles.topBarBtn, { width: tileW }, styles.businessBtn]}
            onPress={() => navigation.navigate('Business')}
          >
            <Text style={[styles.topBarBtnText, styles.businessBtnText]} numberOfLines={2}>{'BUSINESS'}</Text>
          </TapScale>

          {/* The two "someone is waiting on you" buttons. Each wears a dot while
              its queue isn't empty — red for check-ups you owe a reply to. */}
          <NotifyBtn
            label={'CHECK-UP\nINBOX'}
            count={checkups}
            tone="alert"
            width={tileW}
            onPress={() => navigation.navigate('CheckupInbox')}
          />

          <TapScale
            style={[styles.topBarBtn, { width: tileW }, styles.signOutBtn]}
            onPress={() => supabase.auth.signOut()}
          >
            <View style={styles.powerIcon}>
              <View style={styles.powerRing} />
              <View style={styles.powerStem} />
            </View>
            <Text style={styles.topBarBtnText} numberOfLines={1}>{'SIGN OUT'}</Text>
          </TapScale>
        </View>

        {/* THE SYSTEM — the door to every course shelf (AdminSystemScreen:
            TUTORIAL, ATHLETE = LAMBORGHINI, …). Its own full-width bar rather
            than a seventh tile: the six-tile row is already at its measured
            limit on a phone, and this is a destination the coach spends real
            time in, not a quick action. Wrapped in a stretched View because
            TapScale's Pressable carries no style. */}
        <View style={styles.tutorialsRow}>
          <View style={styles.tutorialsWrap}>
            <TapScale style={styles.tutorialsBar} onPress={() => navigation.navigate('AdminSystem')}>
              <View style={styles.tutorialsPlay}><Text style={styles.tutorialsPlayIcon}>▶</Text></View>
              <Text style={styles.tutorialsText}>THE SYSTEM</Text>
              <Text style={styles.tutorialsChev}>›</Text>
            </TapScale>
          </View>
          {/* One tap into the coach's own player account (lib/accountSwitch). */}
          <AccountSwitchButton target="player" style={styles.switchBtn} />
        </View>
        {/* SKILL LIBRARY — DRAFT of the 4-branch character builder
            (lib/skillLibrary.js). Admin-only and code-only until launch. */}
        <View style={styles.tutorialsRow}>
          <View style={styles.tutorialsWrap}>
            <TapScale style={[styles.tutorialsBar, styles.libraryBar]} onPress={() => navigation.navigate('SkillLibrary')}>
              <View style={[styles.tutorialsPlay, styles.libraryIcon]}><Text style={[styles.tutorialsPlayIcon, styles.libraryInk]}>◆</Text></View>
              <Text style={[styles.tutorialsText, styles.libraryInk]}>SKILL LIBRARY</Text>
              <Text style={[styles.tutorialsChev, styles.libraryInk]}>›</Text>
            </TapScale>
          </View>
          {/* ONBOARDING — place players on the new ranking (SkillOnboardingScreen). */}
          <View style={styles.tutorialsWrap}>
            <TapScale style={[styles.tutorialsBar, styles.libraryBar]} onPress={() => navigation.navigate('SkillOnboarding')}>
              <View style={[styles.tutorialsPlay, styles.libraryIcon]}><Text style={[styles.tutorialsPlayIcon, styles.libraryInk]}>✓</Text></View>
              <Text style={[styles.tutorialsText, styles.libraryInk]}>ONBOARDING</Text>
              <Text style={[styles.tutorialsChev, styles.libraryInk]}>›</Text>
            </TapScale>
          </View>
        </View>
      </Animated.View>

      {/* Body is always the same height (section header + fixed-height list area)
          so the card never resizes when the player data loads — the roster just
          scrolls inside its fixed region. */}
      <View style={styles.body}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>PLAYERS</Text>
          <Animated.View style={[styles.sectionPill, { transform: [{ scale: pulseScale }] }]}>
            <Text style={styles.sectionPillText}>{loading ? '—' : count}</Text>
          </Animated.View>
        </View>

        <View style={styles.listArea}>
          {loading ? (
            <View style={styles.listCenter}>
              <ActivityIndicator size="large" color={SL.accent} />
            </View>
          ) : players.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>No players yet.</Text>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {players.map((player, i) => (
                <PlayerRow
                  key={player.id}
                  player={player}
                  index={i}
                  rankLabel={String(i + 1).padStart(2, '0')}
                  power={powers[player.id] ?? computePower(new Set())}
                  onWorkouts={() => {
                    setSelectedStudent(player);
                    navigation.navigate('WorkoutsList', { studentId: player.id });
                  }}
                  onManage={() => {
                    setSelectedStudent(player);
                    navigation.navigate('PlayerAdmin', { player });
                  }}
                />
              ))}
            </ScrollView>
          )}
        </View>
      </View>
      </View>

      <InviteModal
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onInvited={fetchData}
      />
    </ScreenFrame>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  // Top bar — vertical stack: ADMIN title on top, the actions in a row below.
  topBar: {
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: SL.border,
  },
  titleWrap: { alignItems: 'center', gap: 6 },
  pageTitle: {
    fontFamily: F.heading,
    fontSize: 34,
    color: SL.accent,
    letterSpacing: 7,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  // Accent bar under the title that sweeps open on entrance (scaleX 0→1).
  titleUnderline: {
    width: 104,
    height: 2,
    borderRadius: 2,
    backgroundColor: SL.accent,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.8, shadowRadius: 8,
  },
  // Six actions across ONE row.
  //
  // NOTHING here may be sized with a percentage or a flex ratio. Two rounds of
  // this bug: `flexGrow: 1` + `flexBasis: '46%'` in a wrapping row blew every
  // tile up to ~40% of the SCREEN (children stretched to the flex line's cross
  // size), and the follow-up `width: '32%'` collapsed them to icon-sized squares
  // (the percentage resolved against an indefinite width). Both looked correct
  // on web and wrong only in the APK. So: the bar MEASURES itself (`onLayout`)
  // and hands each tile an absolute pixel width, and the tile height is a fixed
  // number. Keep it that way.
  topBarButtons: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topBarBtn: {
    height: 58,
    flexGrow: 0,
    flexShrink: 0,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 4,
    borderWidth: 1.2,
    borderColor: SL.accent,
    borderRadius: 12,
    backgroundColor: 'rgba(74,158,191,0.10)',
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.45, shadowRadius: 10,
  },
  topBarBtnText: {
    fontFamily: F.heading,
    fontSize: 12,
    lineHeight: 15,
    color: SL.accent,
    letterSpacing: 0.2,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  // Count badge pinned to the pill's top-right corner — the "check this out"
  // marker. Sits half-outside the pill so it reads as an alert, not a label.
  notifyDot: {
    position: 'absolute',
    top: -6,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 10,
    elevation: 6,
  },
  notifyDotText: {
    fontFamily: F.heading,
    fontSize: 10,
    color: '#050912',
    letterSpacing: 0.5,
  },

  // NEW PLAYER — the one CREATE action on the bar, so it wears the gold
  // treasure accent to sit apart from the navigation pills beside it.
  inviteBtn: {
    borderColor: SL.gold,
    backgroundColor: 'rgba(255,215,0,0.08)',
    shadowColor: SL.gold,
  },
  inviteBtnText: { color: SL.gold },

  // BUSINESS wears the jade "money" accent so it reads as a different KIND of
  // action from the training buttons beside it.
  businessBtn: {
    borderColor: SL.jade,
    backgroundColor: 'rgba(31,215,154,0.08)',
    shadowColor: SL.jade,
  },
  businessBtnText: { color: SL.jade },

  // ─── THE SYSTEM bar — in THE SYSTEM's purple (PersonalScreen) ──────────────
  tutorialsRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 8 },
  tutorialsWrap: { flex: 1 },
  switchBtn: { height: 46, borderRadius: 12 },
  tutorialsBar: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderWidth: 1.2,
    borderColor: '#5a3f99',
    borderRadius: 12,
    backgroundColor: 'rgba(169,112,255,0.08)',
    shadowColor: '#A970FF',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  tutorialsPlay: {
    width: 24, height: 24, borderRadius: 12, borderWidth: 1.3, borderColor: '#A970FF',
    alignItems: 'center', justifyContent: 'center',
  },
  tutorialsPlayIcon: { color: '#A970FF', fontSize: 10, marginLeft: 2 },
  tutorialsText: { flex: 1, fontFamily: F.heading, fontSize: 15, color: '#A970FF', letterSpacing: 3 },
  tutorialsChev: { fontFamily: F.heading, fontSize: 22, color: '#A970FF', marginTop: -2 },

  libraryBar: { borderColor: '#1f5f7a', backgroundColor: 'rgba(79,184,232,0.08)', shadowColor: '#4FB8E8' },
  libraryIcon: { borderColor: '#4FB8E8' },
  libraryInk: { color: '#4FB8E8', marginLeft: 0 },

  // ─── Invite modal ───────────────────────────────────────────────────────────
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,5,12,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    width: '100%',
    maxWidth: 600,
    maxHeight: '100%',
    backgroundColor: SL.panel,
    borderWidth: 2,
    borderColor: SL.border,
    borderRadius: 18,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 20,
  },
  modalScroll: { padding: 26 },
  modalTitle: {
    fontFamily: F.heading,
    fontSize: 28,
    color: SL.gold,
    letterSpacing: 6,
    textAlign: 'center',
  },
  modalRule: {
    height: 2,
    backgroundColor: SL.border,
    marginTop: 14,
    marginBottom: 20,
  },
  fieldLabel: {
    fontFamily: F.heading,
    fontSize: 13,
    color: SL.accent,
    letterSpacing: 3,
    marginBottom: 8,
  },
  input: {
    backgroundColor: SL.panelAlt,
    borderWidth: 1.5,
    borderColor: SL.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontFamily: F.body,
    fontSize: 17,
    color: SL.text,
    marginBottom: 16,
  },
  bdayField: { marginBottom: 16 },
  modalError: {
    fontFamily: F.body,
    fontSize: 15,
    lineHeight: 22,
    color: SL.alert,
    marginBottom: 18,
  },
  modalActions: { flexDirection: 'row', gap: 12, marginTop: 4 },
  modalAction: { flex: 1 },
  modalBtn: {
    borderWidth: 2,
    borderColor: SL.border,
    borderRadius: 999,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
  },
  modalBtnText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: SL.muted,
    letterSpacing: 2,
  },
  modalBtnPrimary: {
    borderColor: SL.accent,
    backgroundColor: 'rgba(74,158,191,0.12)',
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.4, shadowRadius: 10,
  },
  modalBtnPrimaryText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: SL.accent,
    letterSpacing: 2,
  },
  modalBtnOff: { opacity: 0.4 },

  // The one line the success card can still show: the account exists but the
  // welcome email did not go out, which the coach has to act on.
  modalNote: {
    fontFamily: F.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: SL.alert,
    marginBottom: 22,
  },

  // SIGN OUT pill — same ice-glow pill, but laid out as a row so the power
  // glyph sits before the label.
  signOutBtn: {
    gap: 8,
  },
  // Power symbol drawn from primitives (no icon font): a ring with a vertical
  // stem through its top center — the universal power/exit glyph.
  powerIcon: {
    width: 13,
    height: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  powerRing: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.6,
    borderColor: SL.accent,
  },
  powerStem: {
    position: 'absolute',
    top: -1,
    width: 2,
    height: 6.5,
    borderRadius: 1,
    backgroundColor: SL.accent,
  },

  // Fixed card height so the frame matches the other cards (Gallery/Weekly Plan).
  card: { flex: 1 },
  body: { flex: 1, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16 },

  // Fills the remaining card height → the card is always the same size regardless
  // of how many players load (spinner / empty / roster all occupy this same box;
  // longer rosters scroll inside it).
  listArea: { flex: 1 },
  listCenter: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  // Section headers
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  sectionTitle: {
    fontFamily: F.heading,
    fontSize: 21,
    color: SL.text,
    letterSpacing: 3,
    textTransform: 'uppercase',
  },
  sectionPill: {
    backgroundColor: 'rgba(74,158,191,0.12)',
    borderWidth: 1.5,
    borderColor: SL.accent,
    borderRadius: 8,
    paddingHorizontal: 11,
    paddingVertical: 3,
    minWidth: 38,
    alignItems: 'center',
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.4, shadowRadius: 8,
  },
  sectionPillText: {
    fontFamily: F.heading,
    fontSize: 15,
    color: SL.accent,
    letterSpacing: 1,
  },

  emptyBox: {
    backgroundColor: SL.panel,
    borderWidth: 2,
    borderColor: SL.border,
    borderRadius: 4,
    paddingVertical: 22,
    alignItems: 'center',
  },
  emptyText: {
    fontFamily: F.bodyMed,
    fontSize: 14,
    color: SL.muted,
    letterSpacing: 1.4,
    textAlign: 'center',
  },

  // Player card
  playerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: SL.panel,
    borderWidth: 1.5,
    borderColor: SL.border,
    borderRadius: 26,
    padding: 13,
    paddingLeft: 12,
    marginBottom: 9,
    shadowColor: SL.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.18, shadowRadius: 12,
  },
  // HUD rank index — a glowing ice token at the head of each row.
  rankChip: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: SL.accent,
    backgroundColor: 'rgba(74,158,191,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    flexShrink: 0,
  },
  rankText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: SL.accent,
    letterSpacing: 1,
  },
  cardLeft: { flex: 1, gap: 3, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nameFlex: { flexShrink: 1 },
  playerName: {
    fontFamily: F.heading,
    fontSize: 18,
    color: SL.text,
    letterSpacing: 1.2,
  },
  playerPts: { fontFamily: F.roundSemi, fontSize: 12, color: '#7F9AB5', letterSpacing: 0.5, marginTop: 2 },
  rankOrb: { flexShrink: 0, marginLeft: 4 },
  // Prestige medallion (roster) — a gold gem holding the count as a roman numeral,
  // matching the Player Card's prestige crest. Sized to sit beside the 26px name.
  prestigeMini: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginLeft: 4 },
  prestigeMiniGem: {
    position: 'absolute', width: 24, height: 24, borderRadius: 6,
    borderWidth: 2, borderColor: SL.gold, backgroundColor: 'rgba(255,215,0,0.06)',
    transform: [{ rotate: '45deg' }],
    shadowColor: SL.gold, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.85, shadowRadius: 14, elevation: 5,
  },
  prestigeMiniInner: {
    position: 'absolute', width: 17, height: 17, borderRadius: 4,
    borderWidth: 1.2, borderColor: SL.gold, opacity: 0.4, transform: [{ rotate: '45deg' }],
  },
  prestigeMiniNum: {
    fontFamily: F.displayHeavy, fontSize: 11, color: SL.gold, letterSpacing: 0.5,
    textShadowColor: 'rgba(255,215,0,0.85)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 8,
  },
  playerEmail: {
    fontFamily: F.bodyMed,
    fontSize: 11,
    color: SL.accent,
    letterSpacing: 0.5,
    opacity: 0.85,
  },
  joinDate: {
    fontFamily: F.bodyMed,
    fontSize: 12,
    color: SL.muted,
    letterSpacing: 1,
  },
  classBadge: {
    backgroundColor: 'rgba(255,215,0,0.08)',
    borderWidth: 1.5,
    borderColor: SL.gold,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 4,
    shadowColor: SL.gold, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 8,
  },
  classBadgeText: {
    fontFamily: F.heading,
    fontSize: 12,
    color: SL.gold,
    letterSpacing: 1.2,
  },
  rowBtn: {
    borderWidth: 1.5,
    borderColor: SL.accent,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginLeft: 8,
    minWidth: 100,                // both buttons share one width; narrow enough that the name gets the row
    alignItems: 'center',
    backgroundColor: 'rgba(74,158,191,0.08)',
    flexShrink: 0,
  },
  rowBtnText: {
    fontFamily: F.heading,
    fontSize: 12,
    color: SL.accent,
    letterSpacing: 1.2,
  },
  rowBtnWorkouts: { borderColor: SL.gold, backgroundColor: 'rgba(255,215,0,0.08)' },
  rowBtnWorkoutsText: { color: SL.gold },
});
