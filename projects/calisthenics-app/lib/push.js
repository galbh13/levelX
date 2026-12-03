// ─── PUSH NOTIFICATIONS (Gal, 2026-12-01) ────────────────────────────────────
// Native only (web has no push). On every app open AND every return to the
// foreground we (re)save this device's Expo push token + its CURRENT timezone in
// `push_tokens`. The phone switches timezone by itself when the player travels,
// so re-saving it on foreground is what makes "9am" follow them around the world.
// Sending happens server-side: supabase/functions/send-push (coach actions) and
// supabase/functions/checkup-reminders (hourly cron → 9am local check-up day).
import { Platform, AppState } from 'react-native';
import Constants from 'expo-constants';
import { supabase } from './supabase';

// Loaded defensively: binaries built BEFORE push (2026-12-01) don't contain the
// native module, and an OTA that imported it outright would crash them on start.
// Missing module → push is simply off on that install until it's updated from
// the store. Same runtimeVersion, so OTAs keep reaching old AND new binaries.
let Notifications = null;
let Device = null;
try {
  // eslint-disable-next-line global-require
  const { requireOptionalNativeModule } = require('expo-modules-core');
  const hasNative = Platform.OS !== 'web'
    && !!requireOptionalNativeModule('ExpoPushTokenManager')
    && !!requireOptionalNativeModule('ExpoDevice');
  if (hasNative) {
    Notifications = require('expo-notifications');
    Device = require('expo-device');
  }
} catch (e) {
  Notifications = null;
  Device = null;
}

const isNative = !!Notifications && !!Device && (Platform.OS === 'ios' || Platform.OS === 'android');

if (isNative) {
  try {
    // Show the banner even when the app is open.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false,
      }),
    });
  } catch { /* never block startup */ }
}

export function deviceTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}

async function getToken() {
  if (!isNative || !Device.isDevice) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'The System', importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200], lightColor: '#9EE7FF',
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
  if (status !== 'granted') return null;
  const projectId = Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data ?? null;
}

// Save (or refresh) this device's token + timezone for the signed-in user.
// Never throws — push must never break startup.
export async function registerPush(userId) {
  try {
    if (!userId) return;
    const token = await getToken();
    if (!token) return;
    const { error } = await supabase.rpc('register_push_token', {
      p_token: token, p_timezone: deviceTimezone(), p_platform: Platform.OS,
    });
    if (error) console.warn('[push] register:', error.message);
  } catch (e) {
    console.warn('[push] register:', e?.message ?? e);
  }
}

// Register now and again every time the app comes back to the foreground.
// Returns a cleanup function.
export function keepPushFresh(userId) {
  if (!isNative || !userId) return () => {};
  registerPush(userId);
  const sub = AppState.addEventListener('change', (s) => { if (s === 'active') registerPush(userId); });
  return () => sub.remove();
}

// A device that signs in as someone else is re-pointed by the upsert above
// (token is the primary key), so it never keeps notifying the previous player.

// Tap on a notification → open the right screen. `data.screen` is set by the
// server: 'checkup' | 'plan'.
export function routeFromNotification(navRef, data) {
  if (!navRef?.isReady?.() || !data?.screen) return;
  if (data.screen === 'checkup') navRef.navigate('Tabs', { screen: 'Checkup' });
  else if (data.screen === 'home') navRef.navigate('Tabs', { screen: 'Home' });
  else if (data.screen === 'nutrition') navRef.navigate('Tabs', { screen: 'Personal', params: { screen: 'Nutrition' } });
  else if (data.screen === 'plan') navRef.navigate('Tabs', { screen: 'Personal', params: { screen: 'FourWeekPlan' } });
}

export function listenForTaps(navRef) {
  if (!isNative) return () => {};
  try {
    // App opened FROM a notification (cold start).
    Notifications.getLastNotificationResponseAsync()
      .then(r => r && setTimeout(() => routeFromNotification(navRef, r.notification.request.content.data), 800))
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(r =>
      routeFromNotification(navRef, r.notification.request.content.data));
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

// Coach side: ping a player (e.g. their 4-week plan just started).
// `extra` rides along in the body (rank_up passes { rank }).
export async function sendPush(userId, kind, extra = {}) {
  try {
    const { error } = await supabase.functions.invoke('send-push', { body: { ...extra, user_id: userId, kind } });
    if (error) console.warn('[push] send:', error.message);
  } catch (e) {
    console.warn('[push] send:', e?.message ?? e);
  }
}
