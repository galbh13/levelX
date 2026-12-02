import { useCallback, useRef, useState } from 'react';
import {
  View, Text, Image, StyleSheet, ScrollView, Pressable, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';
import { F, rr } from '../constants/fonts';
import { C } from '../constants/colors';
import { supabase } from '../lib/supabase';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { useTourTarget } from '../lib/tourTargets';
import { fetchPlanStart, planProgress } from '../lib/fourWeekPlan';
import { israelToday } from '../lib/israelDate';
import { uploadAvatar } from '../lib/profile';
import { newSkillsLive } from '../lib/skillSystem';
import { getCourses, fetchCourses, themeFor } from '../lib/systemCourses';

// ─── PROFILE (player tab) ───────────────────────────────────────────────────
// The tab was PERSONAL, then THE SYSTEM, and since 2026-09-04 it reads PROFILE.
// The route is still named `Personal` internally (the tab bar, the guided tour
// and every `navigate('Personal')` call key off that name) — only the label the
// player reads changed.
//
// This tab isn't about the training; it's the gaming layer around it. A portrait
// the player uploads, then a list of panels in HomeScreen's panel language — each
// in its own colour so they read as different things, not one repeated box.
//
// TWO LISTS, ONE SCREEN. Since 2026-09-18 the four nodes are split in two, and
// pressing THE SYSTEM swaps the list IN PLACE (the `section` state below) rather
// than pushing a route — the portrait and the name stay put, only the panels
// change, and the header's BACK pill walks back out to the root list:
//
//   ROOT list
//     1. PLAYER CARD (ice) — opens HunterStatusScreen (the card itself: portrait,
//        LVL/class/prestige, PLAYER & GOALS, signature move). That screen used to
//        hang off the deleted community group roster; the PROFILE tab is where it
//        belongs. PLAYER & GOALS (`profiles.bio` / `profiles.end_goal`) used to
//        be its own panel HERE — on 2026-09-06 it moved ONTO the card, above the
//        signature move, where the player's own words belong.
//     2. THE 4-WEEK PLAN (ember) — the SPECIAL node, added 2026-09-18. The four
//        weeks the coach writes to carry a new disciple from their first day to
//        their first check-up cycle; see screens/FourWeekPlanScreen.js and
//        supabase/migrations/20260919_four_week_plan.sql. It is the only node on
//        this tab painted WARM, because it is the only one whose content was
//        written for this player by name — and the coach AUTHORS it from this
//        very screen's admin copy (AdminDashboard → player → PROFILE), so the
//        plan is written inside the page it is read in.
//     3. THE SYSTEM (purple) — no longer a locked node: it is the DOOR to the
//        second list. Everything that isn't ready yet lives behind it, so the root
//        list reads as live nodes instead of one live node with three
//        [coming soon...] boxes stacked under it.
//
//   THE SYSTEM list — what's behind the door
//     1. TUTORIAL (gold) — LIVE since 2026-10-06: the coach's video courses
//        (TutorialsScreen → TutorialScreen; authored from AdminDashboard →
//        TUTORIALS). It no longer replays the guided walkthrough — that stays
//        behind TUTORIAL_ENABLED on HomeScreen's pill only.
//     2. COMMON LANGUAGE (jade) — the app's vocabulary in one place (LVL, class,
//        prestige, quest, combo, the shapes). Last, because it is the thing you go
//        LOOK something up in, not somewhere you start.
//   The coach's online course (nutrition, sleep, recovery) lands in this list too
//   once it's recorded.
//
// None of them carries a blurb: the title says it, and a paragraph under each one
// turned the page into a wall of explanation.
//
// The admin reads the SAME screen for any player — see the adminView note below.
//
// The portrait is the SAME avatar as the Player Card (`profiles.avatar_url`) —
// one picture per player, editable from either place.

// The house panel palette, same values HomeScreen's mission/quest panels use —
// this screen is chrome, not a new theme.
const ACCENT = C.deepBlue;          // house accent — frame, header, panel bars
const PANEL  = '#070d1a';           // panel ground
const BORDER = '#1a3a5c';           // panel edge
// Each node panel carries its OWN colour so the four read as four different
// things at a glance, not one repeated box:
//   • PLAYER CARD → ICE. The same near-white icy blue the Player Card screen
//     itself is painted in (HunterStatusScreen's ACCENT), so the panel and the
//     screen behind it are obviously the same object.
//   • 4-WEEK PLAN → EMBER. The ONE warm colour on a screen of cold ones, because
//     it is the one node addressed to this player personally. The colour alone
//     carries it — an earlier cut added a SPECIAL MISSION tag over the title and
//     it was noise: the row already reads as the odd one out.
//   • THE SYSTEM  → PURPLE. Off the app's whole cold-blue chrome on purpose: it
//     opens a different LAYER of the product, not another screen of this one.
//   • The courses INSIDE THE SYSTEM (TUTORIAL gold, ATHLETE = LAMBORGHINI red,
//     …) wear the colour the coach picked for each (system_courses.color).
const ICE       = '#CDF3FF';        // PLAYER CARD — bar, title, chevron
const ICE_EDGE  = '#3d7f9e';        // its border — the ice one step down, so the box isn't a glare
const PURPLE     = '#A970FF';       // THE SYSTEM — bar + title
const PURPLE_EDGE = '#3d2a66';      // its border
const EMBER        = '#FF8A3D';     // 4-WEEK PLAN — bar, title, chevron
const EMBER_EDGE   = '#5c3312';     // its border — ember dimmed, not a bright rim

// Initials fallback when a player has no portrait — first letter of up to two
// name words (e.g. "Gal Ben Hamo" → "GB"). Same rule as the Player Card.
function initialsOf(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

export default function PersonalScreen({ navigation, route }) {
  // ADMIN VIEW. The same screen doubles as the admin's read of ONE player's
  // profile, reached from MANAGE PLAYER (AdminDashboard → player → PROFILE).
  // The admin stack passes `studentId` (or a whole `player` row); the player's
  // own tab passes nothing, and the screen resolves the signed-in user instead.
  // Every write from the admin copy (portrait, notes) leans on the admin-override
  // RLS policies in 20260621_admin_manage_players.sql.
  const viewedId  = route?.params?.studentId ?? route?.params?.player?.id ?? null;
  const adminView = !!viewedId;

  // Element the guided tour measures + points its arrow at. Only the player's
  // OWN tab registers it — the admin copy must not steal the tour's target.
  const tourSystemRef = useTourTarget('personal.system');

  // Which list the panels show: 'root' (PLAYER CARD · THE SYSTEM) or 'system'
  // (what sits behind THE SYSTEM). A plain state swap, NOT a route — the portrait
  // and the name above the list belong to both lists, and pushing a second screen
  // would rebuild them (and reload the profile) for a list of two panels.
  const [section, setSection] = useState('root');

  const [me, setMe] = useState(null);            // { id, fullName, avatarUrl }
  const [loading, setLoading] = useState(true);
  const [busyAvatar, setBusyAvatar] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');

  // WHETHER THE RUNWAY IS STILL RUNNING. The node used to be lit ember all the
  // time, which made a plan that ended three weeks ago look like a plan the
  // player is on. The clock is the only thing that decides: past day 28 (or
  // before the coach has started it) there IS no active plan, and the node says
  // so and goes cold until the coach starts another one.
  const [planStartedOn, setPlanStartedOn] = useState(null);
  // THE SYSTEM's courses (lib/systemCourses) — cached list first, then fresh.
  const [courses, setCourses] = useState(getCourses);
  const [today] = useState(israelToday);

  const load = useCallback(async () => {
    try {
      let id = viewedId;
      if (!id) {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) { setLoading(false); return; }
        id = user.id;
      }
      const [{ data: p }, planStart, list] = await Promise.all([
        supabase.from('profiles').select('full_name, avatar_url').eq('id', id).maybeSingle(),
        fetchPlanStart(id),
        fetchCourses(),
      ]);
      setCourses(list);
      setMe({ id, fullName: p?.full_name ?? null, avatarUrl: p?.avatar_url ?? null });
      setPlanStartedOn(planStart);
    } catch (e) {
      console.error('[PersonalScreen] load:', e);
    }
    setLoading(false);
  }, [viewedId]);

  // Re-read on every focus (the loader runs on focus), so a coach who starts a
  // new plan while the player is in the app doesn't leave the node stale.
  const plan = planProgress(planStartedOn, today);
  const planLive = plan.state === 'active' || plan.state === 'pending';
  // The node carries NO counter. Which day of the 28 it is belongs on the plan's
  // own screen, where it has a strip to itself — repeated on the profile it just
  // clutters a list whose whole job is to be four clean doors. Lit or cold is
  // the only thing this row needs to say.

  // Coming back to the tab always lands on the ROOT list. Leaving the tab from
  // inside THE SYSTEM and returning to it later would otherwise drop the player
  // straight into the inner list with no memory of how they got there.
  // EXCEPT when the blur is us opening a course: BACK from the course must land
  // on THE SYSTEM again, so the player can pick the next course straight away.
  const openingCourse = useRef(false);
  useFocusEffect(useCallback(() => {
    load();
    return () => {
      if (openingCourse.current) openingCourse.current = false;
      else setSection('root');
    };
  }, [load]));

  async function pickAvatar() {
    if (!me?.id) return;
    setErrorMsg('');
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') { setErrorMsg('Media library permission is required.'); return; }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true, aspect: [1, 1], quality: 0.8,
    });
    if (result.canceled) return;

    setBusyAvatar(true);
    try {
      const url = await uploadAvatar(me.id, result.assets[0]);
      setMe(m => ({ ...m, avatarUrl: url }));
    } catch (e) {
      setErrorMsg(e.message ?? 'Upload failed.');
    }
    setBusyAvatar(false);
  }

  return (
    <ScreenFrame fill>
      <View style={styles.card}>
        {/* Inside THE SYSTEM the header becomes that list's own title and BACK
            walks out to the root list first — only from there does it leave the
            screen at all (the admin's copy). */}
        <ScreenHeader
          title={
            section === 'system' ? 'THE SYSTEM'
              : adminView ? 'PLAYER PROFILE'
                : 'PROFILE'
          }
          onBack={
            section === 'system' ? () => setSection('root')
              : adminView ? () => navigation.goBack()
                : undefined
          }
        />

        <ScrollView
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
      >
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={ACCENT} /></View>
          ) : (
            <>
              {/* ── Portrait — tap to upload / change ── */}
              <Pressable style={styles.portraitWrap} disabled={busyAvatar} onPress={pickAvatar}>
                <View style={styles.portraitRing}>
                  {me?.avatarUrl ? (
                    <Image source={{ uri: me.avatarUrl }} style={styles.portrait} />
                  ) : (
                    <View style={[styles.portrait, styles.portraitEmpty]}>
                      <Text style={styles.portraitInitials}>{initialsOf(me?.fullName)}</Text>
                    </View>
                  )}
                  {busyAvatar && (
                    <View style={styles.portraitBusy}><ActivityIndicator color={ACCENT} /></View>
                  )}
                </View>
                {!busyAvatar && (
                  <Text style={styles.portraitHint}>
                    {me?.avatarUrl ? 'TAP TO CHANGE' : 'TAP TO ADD PHOTO'}
                  </Text>
                )}
              </Pressable>

              <Text style={styles.name} numberOfLines={2}>
                {me?.fullName?.toUpperCase() ?? '—'}
              </Text>

              {/* ── The panels — the app's standard ice-panel language ──
                  Two lists behind one `section` state; see the note up top. ── */}
              <View style={styles.panels}>
                {section === 'root' ? (
                  <>
                    {/* PLAYER CARD (ice) — the status card + signature move */}
                    <Pressable
                      style={({ pressed }) => [styles.panel, styles.panelIce, pressed && styles.panelPressed]}
                      onPress={() => navigation.navigate('HunterStatus', { userId: me?.id })}
                    >
                      <View style={styles.panelHeader}>
                        <View style={[styles.panelHeaderBar, styles.panelHeaderBarIce]} />
                        <Text style={[styles.panelHeaderText, styles.panelHeaderTextIce, styles.panelHeaderFill]} numberOfLines={1}>
                          PLAYER CARD
                        </Text>
                        <Text style={[styles.panelArrow, styles.panelArrowIce]}>›</Text>
                      </View>
                    </Pressable>

                    {/* LEADERBOARD (ice) — every player by new-system points; tap one
                        to see their signature move (new skill system only). */}
                    {newSkillsLive && (
                      <Pressable
                        style={({ pressed }) => [styles.panel, styles.panelArena, pressed && styles.panelPressed]}
                        onPress={() => navigation.navigate('Leaderboard')}
                      >
                        <View style={styles.panelHeader}>
                          <View style={[styles.panelHeaderBar, styles.panelHeaderBarArena]} />
                          <Text style={[styles.panelHeaderText, styles.panelHeaderTextArena, styles.panelHeaderFill]} numberOfLines={1}>
                            LEADERBOARD
                          </Text>
                          <Text style={[styles.panelArrow, { color: '#FF7AD9' }]}>›</Text>
                        </View>
                      </Pressable>
                    )}

                    {/* 4-WEEK PLAN (ember) — the special node. The coach's
                        onboarding runway; the admin copy of this screen is also
                        where the coach WRITES it, which is why the node carries
                        the viewed player's id straight through.

                        LIT ONLY WHILE A PLAN IS RUNNING. On day 29 the runway
                        has been flown: the node loses its ember and goes cold,
                        and it stays that way until the coach decides this
                        player needs another four weeks and starts one.
                        It still OPENS — the four weeks they just finished are
                        worth going back and reading, and a node you can't press
                        would take that away to say something the grey already
                        says. */}
                    <Pressable
                      style={({ pressed }) => [
                        styles.panel,
                        planLive ? styles.panelPlan : styles.panelPlanIdle,
                        pressed && styles.panelPressed,
                      ]}
                      onPress={() => navigation.navigate('FourWeekPlan', adminView ? { studentId: me?.id } : undefined)}
                    >
                      <View style={styles.panelHeader}>
                        <View style={[styles.panelHeaderBar, planLive ? styles.panelHeaderBarPlan : styles.panelHeaderBarIdle]} />
                        <Text
                          style={[styles.panelHeaderText, planLive ? styles.panelHeaderTextPlan : styles.panelHeaderTextIdle, styles.panelHeaderFill]}
                          numberOfLines={1}
                        >
                          GAME PLAN
                        </Text>
                        <Text style={[styles.panelArrow, planLive ? styles.panelArrowPlan : styles.panelArrowIdle]}>›</Text>
                      </View>
                    </Pressable>

                    {/* NUTRITION (jade) — daily targets, the AI prompt to copy,
                        and the weekly weight + photo check-in. The coach sets the
                        targets from this same node (studentId → coach view). */}
                    <Pressable
                      style={({ pressed }) => [styles.panel, styles.panelNutrition, pressed && styles.panelPressed]}
                      onPress={() => navigation.navigate('Nutrition', adminView ? { studentId: me?.id } : undefined)}
                    >
                      <View style={styles.panelHeader}>
                        <View style={[styles.panelHeaderBar, styles.panelHeaderBarNutrition]} />
                        <Text style={[styles.panelHeaderText, styles.panelHeaderTextNutrition, styles.panelHeaderFill]} numberOfLines={1}>
                          NUTRITION
                        </Text>
                        <Text style={[styles.panelArrow, { color: '#3BE8A0' }]}>›</Text>
                      </View>
                    </Pressable>

                    {/* THE SYSTEM (purple) — the door to the second list. It used
                        to be a [coming soon...] node itself; now it OPENS, and the
                        things that aren't ready live inside it. The tour still
                        points its arrow here. */}
                    <Pressable
                      style={({ pressed }) => [styles.panel, styles.panelSystem, pressed && styles.panelPressed]}
                      onPress={() => setSection('system')}
                      ref={adminView ? undefined : tourSystemRef}
                      collapsable={false}
                    >
                      <View style={styles.panelHeader}>
                        <View style={[styles.panelHeaderBar, styles.panelHeaderBarSystem]} />
                        <Text style={[styles.panelHeaderText, styles.panelHeaderTextSystem, styles.panelHeaderFill]} numberOfLines={1}>
                          THE SYSTEM
                        </Text>
                        <Text style={[styles.panelArrow, styles.panelArrowSystem]}>›</Text>
                      </View>
                    </Pressable>
                  </>
                ) : (
                  <>
                    {/* THE COURSES — one panel per row of `system_courses`
                        (lib/systemCourses), in the coach's order and colour:
                        TUTORIAL gold, ATHLETE = LAMBORGHINI red (was COMMON
                        LANGUAGE until 2026-10-27), and whatever the coach adds
                        from AdminDashboard → THE SYSTEM — no app update. Each
                        opens that course's modules; the admin's copy opens the
                        same library so the coach sees what the player sees. */}
                    {courses.map(c => {
                      const t = themeFor(c.color);
                      const long = c.title.length > 14;
                      return (
                        <Pressable
                          key={c.key}
                          style={({ pressed }) => [styles.panel, { borderColor: t.edge, shadowColor: t.main, shadowOpacity: 0.18 }, pressed && styles.panelPressed]}
                          onPress={() => { openingCourse.current = true; navigation.navigate('Tutorials', { section: c.key }); }}
                        >
                          <View style={styles.panelHeader}>
                            <View style={[styles.panelHeaderBar, { backgroundColor: t.main, shadowColor: t.main, shadowOpacity: 0.7 }]} />
                            <Text
                              style={[styles.panelHeaderText, styles.panelHeaderFill, styles.courseTitle,
                                { color: t.main, textShadowColor: t.rgba(0.3) }, long && styles.courseTitleLong]}
                              numberOfLines={1}
                            >
                              {c.title.toUpperCase()}
                            </Text>
                            <Text style={[styles.panelArrow, { color: t.main }]}>›</Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </>
                )}
              </View>

              {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
            </>
          )}
        </ScrollView>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 8, paddingBottom: 34 },
  center: { paddingVertical: 60, alignItems: 'center' },

  // ── Portrait ──
  portraitWrap: { alignItems: 'center', marginTop: 4 },
  portraitRing: {
    width: 128, height: 128, borderRadius: 64,
    borderWidth: 2, borderColor: ACCENT,
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 20,
  },
  portrait: { width: 112, height: 112, borderRadius: 56 },
  portraitEmpty: {
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(74,158,191,0.10)',
  },
  portraitInitials: {
    fontFamily: F.heading, fontSize: 46, color: ACCENT, letterSpacing: 2,
    textShadowColor: 'rgba(74,158,191,0.6)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14,
  },
  portraitBusy: {
    ...StyleSheet.absoluteFillObject, borderRadius: 64,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,9,18,0.55)',
  },
  portraitHint: { fontFamily: F.heading, fontSize: 12, color: '#4a6a8a', letterSpacing: 2, marginTop: 10 },
  name: {
    fontFamily: F.heading, fontSize: 30, color: '#FFFFFF', letterSpacing: 3,
    textAlign: 'center', marginTop: 14,
    textShadowColor: 'rgba(255,255,255,0.5)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 16,
  },

  // ── The panels ──
  // Deliberately the SAME ice-panel language as HomeScreen's TODAY'S MISSIONS /
  // DAILY QUESTS: the dark panel over the app's border blue, a 4px accent bar
  // beside a big glow title, then a hairline divider. An earlier cut hung them
  // off a quest-tree spine with diamond gems — a second visual system for two
  // items, on a screen that isn't a tree.
  panels: { marginTop: 26, gap: 18 },
  panel: {
    backgroundColor: PANEL,
    borderWidth: 1.5, borderColor: BORDER, borderRadius: rr(12),
    paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.18, shadowRadius: 16,
  },
  panelHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  panelHeaderBar: {
    width: 4, height: 24, borderRadius: 2, backgroundColor: ACCENT,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  // Typography ONLY — no flex here. A `flex: 1` base that a variant then tries to
  // undo with flexGrow/flexBasis is a shorthand-vs-longhand fight whose winner
  // depends on the platform's style resolution; on web the shorthand won and the
  // locked title laid out at zero width (THE SYSTEM vanished, leaving a header
  // that read only "[coming soon...]"). Each panel opts INTO the fill instead.
  panelHeaderText: { fontFamily: F.heading, fontSize: 22, color: ACCENT, letterSpacing: 1 },
  panelHeaderFill: { flex: 1 },
  // LEADERBOARD = the ARENA colours (violet → magenta), its own identity.
  panelArena:          { borderColor: 'rgba(180,140,255,0.55)', backgroundColor: 'rgba(120,70,220,0.08)', shadowColor: '#B48CFF', shadowOpacity: 0.3 },
  panelHeaderBarArena: { backgroundColor: '#FF7AD9', shadowColor: '#FF7AD9' },
  panelHeaderTextArena:{ color: '#D9C2FF', textShadowColor: 'rgba(180,140,255,0.7)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 10 },

  // A panel that GOES somewhere — same box, a chevron instead of a chip, and a
  // press state. The Player Card is the one of the four that opens a screen (the
  // Tutorial opens the video courses).
  // It carries no blurb: the title and the chevron already say what it is.
  panelPressed: { opacity: 0.7 },
  panelArrow: { fontFamily: F.heading, fontSize: 26, color: ACCENT, marginTop: -4 },

  // ── PLAYER CARD — the ice panel ──
  panelIce:           { borderColor: ICE_EDGE, shadowColor: ICE, shadowOpacity: 0.22 },
  panelHeaderBarIce:  { backgroundColor: ICE, shadowColor: ICE },
  panelHeaderTextIce: {
    color: ICE,
    textShadowColor: 'rgba(205,243,255,0.35)',
    textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  panelArrowIce:      { color: ICE },

  // ── THE SYSTEM's courses — colour comes from each course's row ──
  // A long title (ATHLETE = LAMBORGHINI) starts a size down and may shrink, or
  // it shoves the chevron off the row on a narrow phone.
  courseTitle: { textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12 },
  courseTitleLong: { fontSize: 19, flexShrink: 1 },

  // ── 4-WEEK PLAN — the ember panel ──
  // The only warm node on the tab. Its glow is the strongest in the root list
  // on purpose: a new player's eye
  // should land here first, because this is the node that tells them what to
  // actually DO next.
  panelPlan: { borderColor: EMBER_EDGE, shadowColor: EMBER, shadowOpacity: 0.26 },
  panelHeaderBarPlan: { backgroundColor: EMBER, shadowColor: EMBER },
  panelHeaderTextPlan: {
    color: EMBER,
    textShadowColor: 'rgba(255,138,61,0.35)',
    textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  panelArrowPlan: { color: EMBER },

  // ── NUTRITION — the jade panel ──
  panelNutrition:           { borderColor: '#1d5a44', shadowColor: '#3BE8A0', shadowOpacity: 0.22 },
  panelHeaderBarNutrition:  { backgroundColor: '#3BE8A0', shadowColor: '#3BE8A0' },
  panelHeaderTextNutrition: {
    color: '#3BE8A0',
    textShadowColor: 'rgba(59,232,160,0.35)',
    textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },

  // ── 4-WEEK PLAN, COLD ──
  // Same box, no fire. A finished (or un-started) plan is a door to an archive,
  // not the thing to do next, so it sits at the weight of a node you'd read
  // rather than one that's calling you.
  panelPlanIdle:          { borderColor: '#25344a', shadowOpacity: 0 },
  panelHeaderBarIdle:     { backgroundColor: '#3d4a5c', shadowOpacity: 0 },
  panelHeaderTextIdle:    { color: '#7f93a8', textShadowColor: 'transparent' },
  panelArrowIdle:         { color: '#4a6a8a' },

  // ── THE SYSTEM — the purple panel ──
  // Purple instead of the house blue: it opens a different layer of the product,
  // not another screen of this one. It was the LOCKED node until 2026-09-18 (soft
  // glow, muted [coming soon...] chip); now it is a live door, so it carries a
  // chevron and the same press state the Player Card does — the glow stays a
  // notch under the ice above it so the two don't compete at the top of the list.
  panelSystem: { borderColor: PURPLE_EDGE, shadowColor: PURPLE, shadowOpacity: 0.20 },
  panelHeaderBarSystem: { backgroundColor: PURPLE, shadowColor: PURPLE, shadowOpacity: 0.7 },
  panelHeaderTextSystem: {
    color: PURPLE,
    textShadowColor: 'rgba(169,112,255,0.30)',
    textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  panelArrowSystem: { color: PURPLE },
  // The [coming soon...] chip. Its base colour is a muted purple left over from
  // when THE SYSTEM wore it; every node that still shows the chip overrides it
  // with its own tone below.
  soon: { fontFamily: F.bodyMed, fontSize: 13, color: '#6b52a3', letterSpacing: 1 },
  soonJade: { color: '#3f7f68' },   // ditto, in the glossary's jade

  error: {
    fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', letterSpacing: 0.4,
    textAlign: 'center', marginTop: 16, lineHeight: 20,
  },
});
