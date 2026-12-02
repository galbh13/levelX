import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import {
  NavigationContainer, DefaultTheme, getFocusedRouteNameFromRoute, useNavigationContainerRef,
} from '@react-navigation/native';
import { C } from './constants/colors';
import { NATIVE_SCALE as APP_NATIVE_SCALE, useAppInsets } from './constants/layout';
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  useFonts,
  Exo2_400Regular,
  Exo2_600SemiBold,
  Exo2_700Bold,
} from '@expo-google-fonts/exo-2';
import { Cinzel_700Bold, Cinzel_900Black } from '@expo-google-fonts/cinzel';
import { Rubik_400Regular, Rubik_500Medium, Rubik_700Bold, Rubik_800ExtraBold } from '@expo-google-fonts/rubik';
import * as SplashScreen from 'expo-splash-screen';
import * as Updates from 'expo-updates';
import { F } from './constants/fonts';
import { supabase } from './lib/supabase';
import { rememberSession, clearSlots } from './lib/accountSwitch';
import GuidedTour from './components/GuidedTour';
import TourBoundary from './components/TourBoundary';
import CrashBoundary from './components/CrashBoundary';
import { TourProvider, useTour } from './context/TourContext';
import { markOnboardingSeen } from './lib/onboarding';

import HomeScreen        from './screens/HomeScreen';
import SkillsScreen      from './screens/SkillsScreen';
import WorkoutsScreen    from './screens/WorkoutsScreen';
import CheckupScreen      from './screens/CheckupScreen';
import LoginScreen           from './screens/LoginScreen';
import SetPasswordScreen     from './screens/SetPasswordScreen';
import NotAssignedScreen     from './screens/NotAssignedScreen';
import AdminDashboard        from './screens/AdminDashboard';
import PlayerAdminScreen     from './screens/PlayerAdminScreen';
import AdminCheckupScreen    from './screens/AdminCheckupScreen';
import PlayerEnvironmentScreen from './screens/PlayerEnvironmentScreen';
import AdminCheckupTemplateScreen from './screens/AdminCheckupTemplateScreen';
import WorkoutDetailScreen   from './screens/WorkoutDetailScreen';
import WorkoutModeScreen     from './screens/WorkoutModeScreen';
import WorkoutSummaryScreen  from './screens/WorkoutSummaryScreen';
import ExerciseGalleryScreen    from './screens/ExerciseGalleryScreen';
import ExerciseDetailScreen     from './screens/ExerciseDetailScreen';
import AddExerciseScreen        from './screens/AddExerciseScreen';
import AddExampleWorkoutScreen  from './screens/AddExampleWorkoutScreen';
import WorkoutEditScreen       from './screens/WorkoutEditScreen';
import AllWorkoutsScreen       from './screens/AllWorkoutsScreen';
import EliteWorkoutsScreen     from './screens/EliteWorkoutsScreen';
import DailyQuestScreen        from './screens/CoachDailyQuestScreen';
import QuestTreeScreen         from './screens/QuestTreeScreen';
import PersonalScreen          from './screens/PersonalScreen';
import HunterStatusScreen      from './screens/HunterStatusScreen';
import FourWeekPlanScreen      from './screens/FourWeekPlanScreen';
import NutritionScreen         from './screens/NutritionScreen';
import AdminCheckupInboxScreen from './screens/AdminCheckupInboxScreen';
import AdminBusinessScreen     from './screens/AdminBusinessScreen';
import AdminPlansScreen        from './screens/AdminPlansScreen';
import PlayerBillingScreen     from './screens/PlayerBillingScreen';
import TutorialsScreen         from './screens/TutorialsScreen';
import AdminSystemScreen       from './screens/AdminSystemScreen';
import SkillLibraryScreen      from './screens/SkillLibraryScreen';
import SkillPreviewScreen      from './screens/SkillPreviewScreen';
import SkillQuestScreen        from './screens/SkillQuestScreen';
import SkillOnboardingScreen   from './screens/SkillOnboardingScreen';
import { newSkillsLive }       from './lib/skillSystem';
import LeaderboardScreen       from './screens/LeaderboardScreen';
import WorkoutBuilderScreen    from './screens/WorkoutBuilderScreen';
import TutorialScreen          from './screens/TutorialScreen';
import AdminTutorialsScreen    from './screens/AdminTutorialsScreen';
import AdminTutorialEditScreen from './screens/AdminTutorialEditScreen';
import { CoachProvider, useCoach } from './context/CoachContext';
import { CheckupNotifyProvider, useCheckupNotify } from './context/CheckupNotifyContext';
import { AdminNotifyProvider } from './context/AdminNotifyContext';
import { armHoloEntry, isHoloComing, onHoloStart } from './lib/holoEntry';
import { playSwoosh, primeSfx } from './lib/sfx';
import SystemIntro from './components/SystemIntro';
import IntroBoundary from './components/IntroBoundary';
import ScreenFrame from './components/ScreenFrame';
import { keepPushFresh, listenForTaps } from './lib/push';

// One-line kill switch for the cold-start title sequence.
const INTRO_ENABLED = true;

SplashScreen.preventAutoHideAsync();

// Match the web build exactly: ignore the device's system font-size setting so
// every label renders at its designed size. Without this, Android inflates text
// per the user's Display "font size" setting and tight labels (e.g. the Sun–Sat
// day strip) wrap onto two lines — a native-only difference from web.
Text.defaultProps = Text.defaultProps || {};
Text.defaultProps.allowFontScaling = false;
TextInput.defaultProps = TextInput.defaultProps || {};
TextInput.defaultProps.allowFontScaling = false;

// React Navigation defaults to a WHITE scene background, which flashes white on
// mount/transitions. Force our dark navy everywhere.
const NAV_THEME = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, background: C.bg },
};

// The screens' font sizes are tuned for a phone, so the web build renders huge on
// a desktop monitor. Bake in a zoom-out (what you'd otherwise do by hand in the
// browser) so it opens at a comfortable size. Web only — native devices are
// unaffected. Lower = smaller; tweak to taste.
const WEB_ZOOM = 0.7;

// Native has no document zoom, so the app would render ~40% bigger than the web
// build (which is zoomed to WEB_ZOOM) — users know the smaller web density from
// levelx.expo.app. Mirror it on native: render the whole tree into an OVERSIZED
// canvas (so every screen lays out with more room) then scale it back down to
// fill the device. Layout reflows correctly and touches map through the
// transform. Web keeps its own zoom and is untouched. Tweak to taste.
// Single source of truth lives in constants/layout.js, so screens can size their
// layout off the SAME canvas this scales (see useAppDimensions there).
const NATIVE_SCALE = APP_NATIVE_SCALE;

// The keyboard used to cover whatever you were typing into. With edgeToEdge on
// (app.json), Android no longer shrinks the window when the keyboard opens — it
// just paints over the bottom of the app. So we shrink the canvas ourselves:
// every screen lives inside ScaledRoot, so ending the canvas at the keyboard's
// top edge lifts the card above it on EVERY screen, and the card's ScrollView
// keeps the focused field in view. Android only — the iOS screens already use
// KeyboardAvoidingView behavior="padding" and would be pushed up twice.
// RN reports the keyboard height WITHOUT the nav bar beneath it, but the
// edge-to-edge window extends under that bar, so the bottom inset is added back.
// FIX (2026-11-30): on phones where Android DOES shrink the window for the
// keyboard, subtracting the keyboard again collapsed the canvas — the search box
// and its results vanished behind it (Gal: gallery / workouts search). So the
// overlap is measured, not assumed: keyboard top (screenY) vs the window's
// current bottom. Already-resized window → ~0 → nothing is taken twice.
function useKeyboardOverlap() {
  const [kb, setKb] = useState(null);   // { top, height } while open
  const navBar = useSafeAreaInsets().bottom;
  const { height: winH } = useWindowDimensions();
  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKb({
      top: e?.endCoordinates?.screenY ?? null, height: e?.endCoordinates?.height || 0,
    }));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKb(null));
    return () => { show.remove(); hide.remove(); };
  }, []);
  if (!kb) return 0;
  const measured = kb.top != null ? winH - kb.top : kb.height + navBar;
  // Never more than the keyboard itself plus the nav bar, never negative.
  return Math.max(0, Math.min(measured, kb.height + navBar));
}

function ScaledRoot({ children }) {
  const { width, height } = useWindowDimensions();
  const keyboard = useKeyboardOverlap();
  if (Platform.OS === 'web') return children;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg, overflow: 'hidden' }}>
      <View
        style={{
          width: width / NATIVE_SCALE,
          height: Math.max(0, height - keyboard) / NATIVE_SCALE,
          transform: [{ scale: NATIVE_SCALE }],
          transformOrigin: 'top left',
        }}
      >
        {children}
      </View>
    </View>
  );
}

// The card, with nothing in it. THE FRAME IS THE SAME BOX ON EVERY SCREEN, so
// it must never blink out between two of them: the role lookup after sign-in
// used to render a bare dark View, which dropped the border for a split second
// and made the login → home hand-off read as a reload. This holds the identical
// card on screen for that gap, so the only thing that changes is what's inside
// it — the login card dissolves to empty, this IS empty, and the landing card
// builds up out of it.
// holoEntry={false} matters: the build latch belongs to the real landing card,
// and this shell must not consume it.
function FrameShell() {
  return (
    <ScaledRoot>
      <ScreenFrame fill holoEntry={false}>
        <View style={{ flex: 1 }} />
      </ScreenFrame>
    </ScaledRoot>
  );
}

const Tab           = createMaterialTopTabNavigator();
const RootStack     = createNativeStackNavigator();
const SkillsStack   = createNativeStackNavigator();
const WorkoutsStack = createNativeStackNavigator();
const PersonalStack = createNativeStackNavigator();
const AdminStack    = createNativeStackNavigator();

// Custom bottom nav — one cohesive ice-glow unit, text only (no icons). The
// active tab gets a glowing marker flush with the bar's top edge plus a glowing
// label; inactive tabs read as muted siblings on the same surface.
const INDICATOR_W = 34;

// The label a tab SHOWS, when it differs from its route name. The route name is
// the app's internal address (navigate('Personal'), the guided tour, swipeAtRoot)
// and renaming it would ripple everywhere — so only the reading changes here.
const TAB_LABEL = { Personal: 'PROFILE' };

// How long the bar takes to rise, and the safety net if the build never fires.
const BAR_RISE_MS = 300;
const BAR_RISE_FALLBACK_MS = 6000;

// One page-turn sound per move. A multi-page tab press slides through every page
// in between; every crossing inside this window belongs to that one trip and
// stays silent. Long enough to cover the pager's slide, short enough that a
// second real swipe (finger up, finger down again) still speaks.
const SWOOSH_LOCKOUT_MS = 280;

function PlayerTabBar({ state, navigation, position }) {
  // Edge-to-edge: the Android nav bar (48dp with three buttons) sits ON the app,
  // so the labels landed on top of it. Pad the bar by the real inset — never
  // less than the original 22 so a gesture-bar phone keeps the same look.
  const insets = useAppInsets();
  const barPad = Math.max(22, insets.bottom + 8);
  const barH = 66 + barPad;

  // ── The bar UNFOLDS, and the card's bottom edge rides on it ───────────────
  // Sliding the bar up on its own was two motions, not one: the card's lower
  // border sat still while the bar travelled past underneath it. What actually
  // has to move is the BOUNDARY they share.
  // So the bar animates its own LAYOUT HEIGHT from 0 to full. The pager above it
  // is flex:1, so as the bar grows, the card's bottom edge is pushed up by the
  // exact same pixels in the exact same frame — one line rising, with the bar
  // unfolding beneath it. That is why this is a height animation and not a
  // transform (a transform moves the bar THROUGH a fixed layout; only a layout
  // change can carry the card's border with it), and why it can't use the native
  // driver. Keep it short; it re-lays out the card on every frame.
  // The bar's contents are pinned to the TOP of the growing box, so the labels
  // rise with the boundary instead of being revealed in place.
  const [hidesForBuild] = useState(() => isHoloComing());
  const unfold = useRef(new Animated.Value(hidesForBuild ? 0 : barH)).current;
  useEffect(() => {
    if (!hidesForBuild) return;
    let done = false;
    const play = () => {
      if (done) return;
      done = true;
      Animated.timing(unfold, {
        toValue: barH, duration: BAR_RISE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }).start();
    };
    const off = onHoloStart(play);
    // A build that never starts (a screen stuck loading) must not leave the bar
    // collapsed — open it regardless.
    const t = setTimeout(play, BAR_RISE_FALLBACK_MS);
    return () => { off(); clearTimeout(t); };
  }, [hidesForBuild, unfold, barH]);
  // Insets can land after the first frame; keep a bar that is already open in
  // step with its own height.
  useEffect(() => { if (!hidesForBuild) unfold.setValue(barH); }, [barH, hidesForBuild, unfold]);
  // Slide the glow marker continuously with the pager: `position` is a float
  // (0…routes-1) that tracks the swipe in real time, so the line moves in the
  // same ratio as the drag instead of jumping at the end.
  const [barWidth, setBarWidth] = useState(0);
  const { state: checkupState, feedbackUnseen } = useCheckupNotify();   // 'none' | 'due' | 'late' (+ unread reply)
  // One dot, three meanings, in order of urgency: LATE (red) → the coach has
  // replied and it hasn't been opened (gold) → this week's check-up is due (ice).
  const checkupDot = checkupState === 'late' ? 'late'
    : feedbackUnseen ? 'feedback'
    : checkupState !== 'none' ? 'due'
    : null;
  const count = state.routes.length;
  const tabWidth = barWidth / count;

  // Which tab reads as ACTIVE (the bold ice-glow label). Driven by the live pager
  // `position` and rounded, so the label flips at the swipe's halfway point —
  // matching the sliding line — instead of waiting for the gesture to fully
  // commit (which reads late via `state.index`).
  const [activeIndex, setActiveIndex] = useState(state.index);
  useEffect(() => {
    const id = position.addListener(({ value }) => {
      const next = Math.max(0, Math.min(count - 1, Math.round(value)));
      setActiveIndex((prev) => (prev === next ? prev : next));
    });
    return () => position.removeListener(id);
  }, [position, count]);
  // Snap to the committed index too (covers tab presses, where position may jump).
  useEffect(() => { setActiveIndex(state.index); }, [state.index]);

  // ── The page turn ─────────────────────────────────────────────────────────
  // A swoosh every time the system moves to another page. It hangs off
  // `activeIndex`, not `state.index`, so it fires at the SAME moment the label
  // and the glow marker commit — the halfway point of a drag — instead of after
  // the pager finishes settling. A tab press runs through the same value, so
  // press and swipe sound identical. Direction tilts the pitch (see playSwoosh),
  // and the ref is seeded with the opening tab, so app start is silent.
  //
  // ONE MOVE = ONE SWOOSH. A tab press that jumps several pages (Skills →
  // Check-up) animates the pager THROUGH every page in between, so `activeIndex`
  // steps 0→1→2→3 and the naive version fired three times — a machine-gun of
  // swooshes for a single tap. So the first crossing sounds and the rest of that
  // same flight is swallowed: any further crossing inside SWOOSH_LOCKOUT_MS is
  // part of the trip that already announced itself. The window is shorter than a
  // finger can lift and swipe again, so two deliberate swipes still get two
  // swooshes — only one continuous transit is collapsed into one.
  const prevTab = useRef(state.index);
  const lastSwoosh = useRef(0);
  useEffect(() => {
    if (prevTab.current === activeIndex) return;
    const dir = activeIndex > prevTab.current ? 1 : -1;
    prevTab.current = activeIndex;
    const now = Date.now();
    if (now - lastSwoosh.current < SWOOSH_LOCKOUT_MS) return;   // same flight — already sounded
    lastSwoosh.current = now;
    playSwoosh(dir);
  }, [activeIndex]);

  const inputRange = state.routes.map((_, i) => i);
  const translateX = position.interpolate({
    inputRange: inputRange.length > 1 ? inputRange : [0, 1],
    outputRange: (inputRange.length > 1 ? inputRange : [0, 1]).map(
      (i) => tabWidth * (i + 0.5) - INDICATOR_W / 2
    ),
  });

  return (
    <Animated.View style={[tabStyles.barBox, { height: unfold }]}>
      <View
        style={[tabStyles.bar, { height: barH, paddingBottom: barPad }]}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
      >
      {barWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[tabStyles.indicatorWrap, { transform: [{ translateX }] }]}
        >
          <View style={tabStyles.indicator} />
        </Animated.View>
      )}

      {state.routes.map((route, index) => {
        // `focused` here is the VISUAL active tab (flips at 50% of a swipe). Nav
        // actions below still use the real committed index via `state.index`.
        const focused = activeIndex === index;
        const onPress = () => {
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (state.index !== index && !event.defaultPrevented) navigation.navigate(route.name);
        };
        return (
          <TouchableOpacity
            key={route.key}
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            onPress={onPress}
            style={tabStyles.tab}
            activeOpacity={0.7}
          >
            <View style={tabStyles.labelWrap}>
              <Text
                numberOfLines={1}
                style={[
                  tabStyles.label,
                  focused ? tabStyles.labelActive : tabStyles.labelMuted,
                ]}
              >
                {(TAB_LABEL[route.name] ?? route.name).toUpperCase()}
              </Text>
              {route.name === 'Checkup' && !!checkupDot && (
                <View style={[
                  tabStyles.dot,
                  checkupDot === 'late' && tabStyles.dotLate,
                  checkupDot === 'feedback' && tabStyles.dotFeedback,
                ]} />
              )}
            </View>
          </TouchableOpacity>
        );
      })}
      </View>
    </Animated.View>
  );
}

const tabStyles = StyleSheet.create({
  // The growing box. Its HEIGHT is what the pager above reads, so animating it
  // moves the card's bottom border; `bar` inside is pinned to its top edge at
  // full size and clipped, so the labels ride up with that edge.
  barBox: { width: '100%', overflow: 'hidden', backgroundColor: C.navBg },
  bar: {
    position: 'absolute',
    top: 0, left: 0, right: 0,
    flexDirection: 'row',
    height: 88,
    paddingBottom: 22,
    backgroundColor: C.navBg,
    borderTopWidth: 1,
    borderTopColor: C.cardBorder,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Glowing marker pinned to the bar's top edge — ties the active tab to the
  // surface above it so the whole bar feels like one piece. Positioned at the
  // bar's left edge and slid horizontally via an animated translateX.
  indicatorWrap: { position: 'absolute', top: 0, left: 0, width: INDICATOR_W, alignItems: 'center' },
  indicator: {
    width: INDICATOR_W,
    height: 3,
    borderRadius: 2,
    backgroundColor: C.iceGlow,
    shadowColor: C.iceGlow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 8,
  },

  // Wraps the label so the notification dot can pin to its top-right corner.
  labelWrap: { position: 'relative' },
  label: { fontFamily: F.heading, fontSize: 13, letterSpacing: 1 },

  // "Check-up owed" marker — a small static ice dot off the label's top-right.
  // No animation; it reads as a system indicator, not an alarm.
  dot: {
    position: 'absolute',
    top: -5,
    right: -12,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.iceGlow,
    shadowColor: C.iceGlow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 6,
  },
  // Late — the grace day and still nothing sent.
  dotLate: { backgroundColor: '#E11D48', shadowColor: '#E11D48' },
  // New feedback from the coach, not opened yet — gold, the app's "there is
  // something FOR you here" colour, so it never reads as another thing owed.
  dotFeedback: { backgroundColor: '#E8B23A', shadowColor: '#E8B23A' },

  labelActive: {
    color: C.iceGlow,
    textShadowColor: 'rgba(74,158,191,0.6)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 12,
  },
  labelMuted: { color: C.textMuted },
});

function SkillsNavigator() {
  return (
    <SkillsStack.Navigator screenOptions={{ headerShown: false }}>
      {/* NEW SKILL SYSTEM (lib/skillSystem.js): the player's own SkillPreview +
          SkillQuest pages replace the old class page + quest tree. */}
      <SkillsStack.Screen name="SkillsList" component={newSkillsLive ? SkillPreviewScreen : SkillsScreen} />
      <SkillsStack.Screen name="QuestTree"  component={QuestTreeScreen} />
      <SkillsStack.Screen name="SkillQuest" component={SkillQuestScreen} />
    </SkillsStack.Navigator>
  );
}

// Workouts stack carries the self-coaching authoring flow: the player schedules
// and edits their own workouts and manages their own daily quests. (The Manage
// hub / StudentDetailScreen that used to sit here was deleted 2026-09-04 — it had
// been orphaned since the Training Forge was retired.)
function WorkoutsNavigator() {
  return (
    <WorkoutsStack.Navigator screenOptions={{ headerShown: false }}>
      <WorkoutsStack.Screen name="WorkoutsList"    component={WorkoutsScreen} />
      <WorkoutsStack.Screen name="WorkoutDetail"   component={WorkoutDetailScreen} />
      <WorkoutsStack.Screen name="WorkoutMode"     component={WorkoutModeScreen} />
      <WorkoutsStack.Screen name="WorkoutSummary"  component={WorkoutSummaryScreen} />
      <WorkoutsStack.Screen name="WorkoutEdit"     component={WorkoutEditScreen} />
      <WorkoutsStack.Screen name="ExerciseGallery" component={ExerciseGalleryScreen} />
      <WorkoutsStack.Screen name="ExerciseDetail"  component={ExerciseDetailScreen} />
      <WorkoutsStack.Screen name="AddExercise"     component={AddExerciseScreen} />
      <WorkoutsStack.Screen name="AllWorkouts"     component={AllWorkoutsScreen} />
      <WorkoutsStack.Screen
        name="DailyQuest"
        component={DailyQuestScreen}
        options={{ presentation: 'transparentModal', animation: 'fade' }}
      />
    </WorkoutsStack.Navigator>
  );
}

// The Profile stack (route name `Personal`, label PROFILE): the player's own page
// — portrait, the PLAYER & GOALS node they write themselves, the PLAYER CARD node
// (their status card + signature move) and the locked THE SYSTEM node.
//
// HunterStatus lives HERE now (2026-09-04). It used to be registered in the admin
// stack alone, reachable only from the community group roster — so when that layer
// was deleted the Player Card would have been left with no way in at all. The
// PROFILE tab is its natural home: it is the player's own identity page.
function PersonalNavigator() {
  return (
    <PersonalStack.Navigator screenOptions={{ headerShown: false }}>
      <PersonalStack.Screen name="PersonalList" component={PersonalScreen} />
      <PersonalStack.Screen name="HunterStatus" component={HunterStatusScreen} />
      <PersonalStack.Screen name="Leaderboard"  component={LeaderboardScreen} />
      {/* The coach's 4-week runway, read-only here. The SAME screen is registered
          on the admin stack below, where it becomes the editor. */}
      <PersonalStack.Screen name="FourWeekPlan" component={FourWeekPlanScreen} />
      <PersonalStack.Screen name="Nutrition"    component={NutritionScreen} />
      {/* THE SYSTEM → TUTORIAL: the coach's video courses (lib/tutorials.js). */}
      <PersonalStack.Screen name="Tutorials"    component={TutorialsScreen} />
      <PersonalStack.Screen name="Tutorial"     component={TutorialScreen} />
    </PersonalStack.Navigator>
  );
}

function AdminNavigator() {
  return (
    <CoachProvider isAdmin>
      <AdminNotifyProvider>
      <AdminStack.Navigator screenOptions={{ headerShown: false }}>
        <AdminStack.Screen name="AdminDashboard"    component={AdminDashboard} />
        <AdminStack.Screen name="ExerciseGallery"   component={ExerciseGalleryScreen} />
        <AdminStack.Screen name="ExerciseDetail"    component={ExerciseDetailScreen} />
        <AdminStack.Screen name="AddExercise"       component={AddExerciseScreen} />
        <AdminStack.Screen name="AddExampleWorkout" component={AddExampleWorkoutScreen} />
        <AdminStack.Screen name="WorkoutBuilder"    component={WorkoutBuilderScreen} />
        <AdminStack.Screen name="WorkoutMode"       component={WorkoutModeScreen} />
        <AdminStack.Screen name="WorkoutSummary"    component={WorkoutSummaryScreen} />
        <AdminStack.Screen name="PlayerAdmin"       component={PlayerAdminScreen} />
        {/* The player's own PROFILE page, opened read/write from MANAGE PLAYER with a
            `studentId` param (PersonalScreen resolves the signed-in user when it gets
            none). HunterStatus rides along because the PLAYER CARD panel on that page
            pushes it — without it the panel would dead-end inside the admin stack. */}
        <AdminStack.Screen name="PlayerProfile"     component={PersonalScreen} />
        <AdminStack.Screen name="HunterStatus"      component={HunterStatusScreen} />
        {/* Same screen as the player's, but entered with a studentId — which is
            what turns the four week cards into the coach's editor. */}
        <AdminStack.Screen name="FourWeekPlan"      component={FourWeekPlanScreen} />
        <AdminStack.Screen name="Nutrition"         component={NutritionScreen} />
        <AdminStack.Screen name="PlayerCheckup"     component={AdminCheckupScreen} />
        <AdminStack.Screen name="PlayerEnvironment" component={PlayerEnvironmentScreen} />
        <AdminStack.Screen name="CheckupTemplates"  component={AdminCheckupTemplateScreen} />
        <AdminStack.Screen name="WorkoutsList"      component={WorkoutsScreen} />
        <AdminStack.Screen name="SkillsList"        component={SkillsScreen} />
        <AdminStack.Screen name="QuestTree"         component={QuestTreeScreen} />
        <AdminStack.Screen name="DailyQuest" component={DailyQuestScreen} options={{ presentation: 'transparentModal', animation: 'fade' }} />
        <AdminStack.Screen name="AllWorkouts"       component={AllWorkoutsScreen} />
        <AdminStack.Screen name="EliteWorkouts"     component={EliteWorkoutsScreen} />
        <AdminStack.Screen name="WorkoutEdit"       component={WorkoutEditScreen} />
        <AdminStack.Screen name="WorkoutDetail"     component={WorkoutDetailScreen} />
        <AdminStack.Screen name="CheckupInbox"      component={AdminCheckupInboxScreen} />
        {/* Business layer — admin-only money surfaces (migration 20260825_business_billing). */}
        <AdminStack.Screen name="Business"          component={AdminBusinessScreen} />
        <AdminStack.Screen name="BillingPlans"      component={AdminPlansScreen} />
        <AdminStack.Screen name="PlayerBilling"     component={PlayerBillingScreen} />
        {/* Tutorials — the coach authors the courses here; Tutorials/Tutorial are
            the player's own screens, registered so the admin can preview them. */}
        <AdminStack.Screen name="AdminTutorials"    component={AdminTutorialsScreen} />
        <AdminStack.Screen name="AdminTutorialEdit" component={AdminTutorialEditScreen} />
        <AdminStack.Screen name="Tutorials"         component={TutorialsScreen} />
        <AdminStack.Screen name="Tutorial"          component={TutorialScreen} />
        <AdminStack.Screen name="AdminSystem"       component={AdminSystemScreen} />
        <AdminStack.Screen name="SkillLibrary"      component={SkillLibraryScreen} />
        <AdminStack.Screen name="SkillPreview"      component={SkillPreviewScreen} />
        <AdminStack.Screen name="SkillQuest"        component={SkillQuestScreen} />
        <AdminStack.Screen name="SkillOnboarding"   component={SkillOnboardingScreen} />
      </AdminStack.Navigator>
      </AdminNotifyProvider>
    </CoachProvider>
  );
}

// Seeds the shared "selected student" context with the logged-in player's own
// profile. Self-coaching screens (WorkoutsScreen, DailyQuest) were originally
// written for a coach acting on a student; pointing that subject
// at the player themselves makes the player their own coach with zero rewrites.
function SelfStudentSync() {
  const { setSelectedStudent } = useCoach();
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name')
        .eq('id', user.id)
        .single();
      if (data) setSelectedStudent(data);
    })();
  }, [setSelectedStudent]);
  return null;
}

// Swipe between the 4 tabs is disabled while a nested stack is on a sub-screen
// (e.g. QuestTree, WorkoutMode) so a horizontal drag there doesn't yank you to
// the neighbouring tab — swipe only switches tabs from each stack's root.
const swipeAtRoot = (rootRoute) => ({ route }) => ({
  swipeEnabled: (getFocusedRouteNameFromRoute(route) ?? rootRoute) === rootRoute,
});

function PlayerTabs() {
  return (
    <Tab.Navigator
      initialRouteName="Home"
      tabBarPosition="bottom"
      tabBar={(props) => <PlayerTabBar {...props} />}
      // Mount all four tabs at app start so a swipe lands on an already-built,
      // already-fetched screen instead of a cold mount mid-gesture.
      screenOptions={{ swipeEnabled: true, lazy: false }}
      sceneContainerStyle={{ backgroundColor: C.bg }}
    >
      <Tab.Screen name="Skills"   component={SkillsNavigator}   options={swipeAtRoot('SkillsList')} />
      <Tab.Screen name="Workouts" component={WorkoutsNavigator} options={swipeAtRoot('WorkoutsList')} />
      <Tab.Screen name="Home"     component={HomeScreen} />
      <Tab.Screen name="Personal" component={PersonalNavigator} options={swipeAtRoot('PersonalList')} />
      <Tab.Screen name="Checkup"  component={CheckupScreen} />
    </Tab.Navigator>
  );
}

// ── The guided tour, hoisted OUT of the tab pager ────────────────────────────
// It used to be rendered by HomeScreen. On the APK that broke the moment the
// tour navigated to another tab: Home is one page of the pager, React Navigation
// deactivates an inactive scene, and a <Modal> inside a detached native screen is
// torn down with it — the overlay disappeared on the Skills step and the player
// was stranded. Rendered here it is a sibling of the whole navigator, so no tab
// change can touch it. (Web never showed this — there are no native screens to
// detach, which is why it only ever bit the build on the phone.)
// Navigation goes through the container ref for the same reason: this sits
// outside every navigator, so there is no `useNavigation()` to call.
function PlayerTour({ navRef }) {
  const { tourOpen, closeTour, setStepId } = useTour();

  // Three of the tabs are STACKS, and a tab remembers where the player left it.
  // Jumping to the tab alone lands on whatever is on top of that stack — open a
  // quest tree once and the tour's SKILLS steps then play over QuestTreeScreen,
  // where none of the elements they point at exist (the screen underneath is
  // still mounted, so they even measure — as a hidden view, which is how the
  // highlight ended up stranded in the top-left corner). So the tour always asks
  // for the tab's ROOT route, which pops the stack back to it.
  const TAB_ROOT = {
    Skills:   'SkillsList',
    Workouts: 'WorkoutsList',
    Personal: 'PersonalList',
  };

  const go = (target) => {
    const root = TAB_ROOT[target];
    try {
      if (!navRef.isReady()) return;
      navRef.navigate('Tabs', root ? { screen: target, params: { screen: root } } : { screen: target });
    } catch {}
  };

  const handleClose = () => {
    markOnboardingSeen();
    // The tour may have walked the player to another tab. Return to Home FIRST,
    // while the overlay still covers the screen, then lift the overlay a beat
    // later. Dismissing the overlay AND jumping the tab pager on the same frame
    // desyncs react-native-pager-view (screen stuck half-shifted + unresponsive).
    go('Home');
    setTimeout(closeTour, 240);
  };

  // Boundary: the tour renders at the ROOT, so an unhandled throw inside it would
  // unmount the whole tree and drop the player out of the app. Catch it and close
  // the tutorial instead — the TUTORIAL pill on Home restarts it.
  return (
    <TourBoundary onFail={closeTour}>
      <GuidedTour visible={tourOpen} onClose={handleClose} onNavigate={go} onStep={setStepId} />
    </TourBoundary>
  );
}

// The full player experience: their consumption tabs + self-coaching authoring,
// all sharing one CoachProvider seeded with the player's own profile.
function PlayerApp({ navRef }) {
  return (
    <CoachProvider>
      <SelfStudentSync />
      <CheckupNotifyProvider>
      <TourProvider>
        {/* The live Workout Mode session is pushed ABOVE the tab pager (full-screen,
            its own root-stack route) instead of living inside the Workouts stack.
            Inside the pager a horizontal drag mid-set could swipe you off to a
            neighbouring tab, and the bottom bar stayed visible over a screen that
            wants the whole display. Hoisting it also means backing out returns you
            exactly where you were in the tabs rather than unwinding the stack under
            the session (worsened when Home moved to the middle of the bar).
            WorkoutSummary rides along — it's the tail of the same full-screen flow. */}
        <RootStack.Navigator screenOptions={{ headerShown: false }}>
          <RootStack.Screen name="Tabs"           component={PlayerTabs} />
          <RootStack.Screen name="WorkoutMode"    component={WorkoutModeScreen} />
          <RootStack.Screen name="WorkoutSummary" component={WorkoutSummaryScreen} />
          {/* The how-to card rides along at root level too: tapping an exercise
              inside a live session must open it, and that session is a ROOT
              screen (above the tabs), so the Workouts-stack copy is out of
              reach from there. */}
          <RootStack.Screen name="ExerciseDetail" component={ExerciseDetailScreen} />
        </RootStack.Navigator>
        {/* Sibling of the navigator, so no tab change can detach it. */}
        <PlayerTour navRef={navRef} />
      </TourProvider>
      </CheckupNotifyProvider>
    </CoachProvider>
  );
}

export default function App() {
  // Handed to the hoisted guided tour so it can drive the tab pager from outside
  // every navigator (see PlayerTour).
  const navRef = useNavigationContainerRef();
  const [fontsLoaded, fontError] = useFonts({
    Exo2_400Regular,
    Exo2_600SemiBold,
    Exo2_700Bold,
    Cinzel_700Bold,
    Cinzel_900Black,
    Rubik_400Regular,
    Rubik_500Medium,
    Rubik_700Bold,
    Rubik_800ExtraBold,
  });

  // A slow or failed font load must never brick a cold start: proceed once the
  // fonts load, error out, or a short grace period elapses (text falls back).
  // ── Self-refresh (native only) ──
  // Every JS change is published to this build's EAS channel. By default
  // expo-updates downloads a new bundle in the background and only APPLIES it on
  // the NEXT cold start, which reads as 'the fix didn't land' and means opening
  // the app twice. Pull it during the intro instead and reload once, so a launch
  // always runs the newest code without a reinstall. Everything is inside a
  // try/catch and no await gates the UI: an offline or failed check must never
  // hold the splash (see the black-screen post-mortem).
  useEffect(() => {
    if (Platform.OS === 'web' || __DEV__ || !Updates.isEnabled) return;
    let cancelled = false;
    (async () => {
      try {
        const check = await Updates.checkForUpdateAsync();
        if (cancelled || !check.isAvailable) return;
        await Updates.fetchUpdateAsync();
        if (cancelled) return;
        await Updates.reloadAsync();
      } catch {
        // Offline, no channel, or a bad manifest — just run the bundled code.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Decode/allocate the UI sound kit once, up front, so the first page turn
  // already has its swoosh loaded instead of warming on the way past.
  useEffect(() => { primeSfx(); }, []);

  const [fontGrace, setFontGrace] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setFontGrace(true), 4000);
    return () => clearTimeout(t);
  }, []);
  const fontsReady = fontsLoaded || !!fontError || fontGrace;

  const [session, setSession] = useState(undefined); // undefined = loading
  const [role, setRole]       = useState(null);

  // Push notifications (players only): save this device's token + CURRENT
  // timezone now and on every return to the foreground (travel-proof 9am),
  // and route a tapped notification to its screen. See lib/push.js.
  const pushUserId = role === 'player' ? session?.user?.id : null;
  useEffect(() => keepPushFresh(pushUserId), [pushUserId]);
  useEffect(() => (pushUserId ? listenForTaps(navRef) : undefined), [pushUserId]);
  // An invited player still holding the shared starter password — the app is
  // blocked behind SetPasswordScreen until they pick their own.
  const [mustChangePw, setMustChangePw] = useState(false);
  // A player the coach has invited but not yet placed in a class. The tab app
  // has nothing to show them, so they wait on NotAssignedScreen instead.
  const [unassigned, setUnassigned] = useState(false);
  // Whose role/placement the state above describes. The one-tap admin⇄player
  // switch (lib/accountSwitch) swaps users with no SIGNED_OUT in between, so a
  // user change must drop the old role first — otherwise the admin navigator
  // would mount for a moment on top of the player's session.
  const roleUserRef = useRef(null);
  // The THE SYSTEM title sequence — plays once per cold start, over everything.
  const [introDone, setIntroDone] = useState(false);

  // Apply the baked-in zoom-out on web so the app opens at a comfortable size,
  // and paint the document dark so no white page background flashes through when
  // the React tree remounts (e.g. login → app).
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.style.zoom = String(WEB_ZOOM);
      document.documentElement.style.backgroundColor = C.bg;
      document.body.style.backgroundColor = C.bg;
      const root = document.getElementById('root');
      if (root) root.style.backgroundColor = C.bg;
    }
  }, []);

  // Listen to auth state changes
  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data: { session } }) => {
        setSession(session);
        if (session) { armHoloEntry(); fetchRole(session.user.id, session); } // play build on app open
      })
      .catch(() => setSession(null)); // a storage/auth hiccup must not hang the splash forever

    // Hard fallback: if the session check never settles (e.g. native storage
    // stalls), don't sit on a black splash — treat it as logged-out so login shows.
    const sessionFallback = setTimeout(() => {
      setSession((s) => (s === undefined ? null : s));
    }, 6000);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setSession(session);
      if (session) {
        if (event === 'SIGNED_IN') armHoloEntry();   // play build right after login
        if (roleUserRef.current && roleUserRef.current !== session.user.id) {
          setRole(null);
          setMustChangePw(false);
          setUnassigned(false);
        }
        roleUserRef.current = session.user.id;
        fetchRole(session.user.id, session);
      } else {
        roleUserRef.current = null;
        setRole(null);
        setMustChangePw(false);
        // A real sign-out means "leave this device" — forget the switch tokens too.
        if (event === 'SIGNED_OUT') clearSlots();
      }
    });

    return () => { clearTimeout(sessionFallback); subscription.unsubscribe(); };
  }, []);

  async function fetchRole(userId, authSession) {
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('role')
        .eq('id', userId)
        .single();

      // No row at all (PGRST116 = zero rows from `.single()`) means this token
      // outlived its account — the coach deleted the player, but the access
      // token stays valid for the rest of its hour. Defaulting to 'player' there
      // mounts the whole tab app on top of a user that no longer exists, and
      // every screen then reads nothing: the black-home bug. Sign the ghost out
      // so they land on the login card instead.
      if (error?.code === 'PGRST116') {
        await supabase.auth.signOut();
        return;
      }

      setRole(data?.role ?? 'player');
      // Keep the admin / own-player tokens current for the one-tap switch.
      if (authSession) rememberSession(authSession, data?.role ?? 'player');
    } catch {
      setRole('player'); // a failed role lookup defaults to player rather than bricking startup
    }

    // Deliberately a SEPARATE query from the role lookup above. `must_change_password`
    // is a newer column (migrations/20260825_invite_player.sql) and the live DB has
    // drifted from migrations before — folding it into the role select would make a
    // missing column brick routing for everyone, including the admin. On its own, an
    // error here just means "no forced change", which is the safe direction.
    try {
      const { data } = await supabase
        .from('profiles')
        .select('must_change_password')
        .eq('id', userId)
        .single();
      setMustChangePw(!!data?.must_change_password);
    } catch {
      setMustChangePw(false);
    }

    // Placement. A player with no class_id has nothing for the tabs to render —
    // see NotAssignedScreen — so they get the waiting room instead. Its own query
    // for the same reason must_change_password has one: a failure here must not
    // decide routing for everyone. `false` is the safe direction (show the app).
    try {
      const { data } = await supabase
        .from('profiles')
        .select('class_id')
        .eq('id', userId)
        .single();
      setUnassigned(!data?.class_id);
    } catch {
      setUnassigned(false);
    }
  }

  // Hide the native splash as soon as we're ready to render. CRITICAL: do NOT tie
  // this to NavigationContainer's `onReady` — when logged out we render <LoginScreen/>
  // directly inside the container with NO navigator, so on native `onReady` never
  // fires and the splash hangs forever (the black-screen-on-launch bug). Hiding on
  // our own readiness state is navigator-independent, so it always fires.
  useEffect(() => {
    if (fontsReady && session !== undefined) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsReady, session]);

  // With the intro in play, also drop the native splash on mount so the title
  // sequence starts immediately and covers the font/session wait instead of the
  // user watching a static splash first. Both calls are idempotent.
  useEffect(() => { SplashScreen.hideAsync().catch(() => {}); }, []);

  // Hold splash until fonts + session check are done
  function renderContent() {
    if (!fontsReady || session === undefined) {
      return <View style={{ flex: 1, backgroundColor: C.bg }} />;
    }

    // Not logged in
    if (!session) {
      return (
        <ScaledRoot>
          <NavigationContainer theme={NAV_THEME}>
            <LoginScreen />
          </NavigationContainer>
        </ScaledRoot>
      );
    }

    // Logged in — route by role (wait for role to load). Framed, not blank:
    // see FrameShell.
    if (!role) return <FrameShell />;

    // A freshly invited player is still on the shared starter password — nothing
    // else mounts until they replace it. Rendered bare (no navigator) like
    // LoginScreen, because there is nowhere to navigate to.
    if (mustChangePw) {
      return (
        <ScaledRoot>
          <NavigationContainer theme={NAV_THEME}>
            <SetPasswordScreen
              userId={session.user.id}
              onDone={() => setMustChangePw(false)}
            />
          </NavigationContainer>
        </ScaledRoot>
      );
    }

    // Placed after the password gate and before the tabs: an invited player sets
    // their password first, then waits here until the coach gives them a class.
    // Admins are exempt — they have no class of their own and never should.
    if (unassigned && role !== 'admin') {
      return (
        <ScaledRoot>
          <NavigationContainer theme={NAV_THEME}>
            <NotAssignedScreen onRecheck={() => fetchRole(session.user.id)} />
          </NavigationContainer>
        </ScaledRoot>
      );
    }

    // Only two roles remain: admin and player. Everyone else is treated as a player.
    return (
      <ScaledRoot>
        {/* The ref is how the hoisted guided tour drives the tabs — it renders
            outside every navigator, so it has no `useNavigation()` of its own. */}
        <NavigationContainer ref={navRef} theme={NAV_THEME}>
          {role === 'admin' ? <AdminNavigator /> : <PlayerApp navRef={navRef} />}
        </NavigationContainer>
      </ScaledRoot>
    );
  }

  // The intro sits ABOVE the real tree rather than replacing it, so the login
  // card (or the tabs) mounts and lays out behind the clip and is already settled
  // when the fade uncovers it — no pop-in on the hand-off. It also masks the
  // font/session wait, which is why it renders while those are still pending.
  // Kept OUTSIDE ScaledRoot so the clip fills the real screen, not the zoomed canvas.
  return (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
    {/* Outermost guard: anything that throws below this — any screen, any
        navigator — lands on a recoverable error card instead of unmounting the
        whole tree into a black screen. Only SafeAreaProvider stays above it, so
        the fallback can read real insets. See CrashBoundary. */}
    <CrashBoundary>
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {renderContent()}
      {INTRO_ENABLED && !introDone && (
        <IntroBoundary onFail={() => setIntroDone(true)}>
          <SystemIntro onDone={() => setIntroDone(true)} />
        </IntroBoundary>
      )}
    </View>
    </CrashBoundary>
    </SafeAreaProvider>
  );
}
