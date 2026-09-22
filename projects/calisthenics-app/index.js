import { I18nManager, Platform } from 'react-native';
import { registerRootComponent } from 'expo';
import * as Updates from 'expo-updates';

import App from './App';

// ─── THE APP IS LTR, ALWAYS ──────────────────────────────────────────────────
// Every string in this app is English and every layout is hand-placed for
// left-to-right. On a phone whose SYSTEM language is RTL (Hebrew, Arabic — and
// this app's players are Israeli, so that is not an edge case) React Native
// mirrors the whole tree: rows reverse (the tab bar comes out CHECKUP-first)
// and, worse, ScaledRoot's oversized canvas in App.js anchors to the right
// while its `transformOrigin: 'top left'` mirrors with it — the card ends up
// hanging off the left edge of the screen, half visible. Found 2026-09-22 on a
// tester's Hebrew phone; the same build was fine on an English one.
//
// The native flag is read at startup BEFORE this JS runs, so setting it here
// only takes effect on the NEXT launch — hence the one-time reload, which makes
// a fresh install correct itself on first open instead of showing the broken
// layout until the user happens to restart the app.
if (Platform.OS !== 'web' && I18nManager.isRTL) {
  I18nManager.allowRTL(false);
  I18nManager.forceRTL(false);
  Updates.reloadAsync().catch(() => {
    // Reload is a convenience, not the fix — the flag above is already
    // persisted, so the next manual launch comes up LTR regardless.
  });
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
