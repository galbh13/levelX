// One-tap account switch between the coach's two logins on the same device:
// the admin account and his own player account (PLAYER_EMAIL).
//
// Each time one of those two accounts is the live session, its tokens are copied
// into a local "slot" (admin | player). Switching = put the other slot's tokens
// back into supabase-auth with setSession — no password, no logout.
//
// Why the switch never calls signOut: signOut revokes the session server-side,
// which would kill the slot we want to come back to. setSession just replaces
// the local session, leaving the other one valid.
//
// Why the target's token is refreshed by a raw fetch first: if a slot's token is
// dead (signed out elsewhere, expired), setSession's own refresh path calls
// _removeSession on failure — that would sign the CURRENT account out too. The
// raw call fails harmlessly; the caller then asks for the password once.
//
// A real SIGNED_OUT clears both slots (App.js): "sign out" means leave the device.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';

export const PLAYER_EMAIL = 'gal@1.com';
const KEY = 'levelx.accountSwitch.v1';

export function slotFor(session, role) {
  if (!session?.user) return null;
  if (role === 'admin') return 'admin';
  if ((session.user.email ?? '').toLowerCase() === PLAYER_EMAIL) return 'player';
  return null;
}

async function readSlots() {
  try { return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') ?? {}; } catch { return {}; }
}
async function writeSlots(slots) {
  try { await AsyncStorage.setItem(KEY, JSON.stringify(slots)); } catch {}
}

export async function rememberSession(session, role) {
  const slot = slotFor(session, role);
  if (!slot || !session.refresh_token) return;
  const slots = await readSlots();
  slots[slot] = {
    userId: session.user.id,
    email: session.user.email,
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  };
  await writeSlots(slots);
}

export async function clearSlots() {
  try { await AsyncStorage.removeItem(KEY); } catch {}
}

async function dropSlot(slot) {
  const slots = await readSlots();
  delete slots[slot];
  await writeSlots(slots);
}

export async function hasSlot(slot) {
  return !!(await readSlots())[slot];
}

// → { ok: true } | { ok: false, needsLink: true }
export async function switchTo(slot) {
  const target = (await readSlots())[slot];
  if (!target) return { ok: false, needsLink: true };

  let fresh;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: target.refresh_token }),
    });
    fresh = res.ok ? await res.json() : null;
  } catch {
    fresh = null;
  }
  if (!fresh?.access_token || !fresh?.refresh_token) {
    await dropSlot(slot);
    return { ok: false, needsLink: true };
  }

  const { error } = await supabase.auth.setSession({
    access_token: fresh.access_token,
    refresh_token: fresh.refresh_token,
  });
  if (error) return { ok: false, needsLink: true };
  return { ok: true };
}

// First-time link: sign straight into the other account. signInWithPassword
// replaces the local session WITHOUT revoking the current one, so the current
// account's slot (saved by App.js) stays usable for the switch back.
export async function linkAccount(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return error ? { ok: false, message: error.message } : { ok: true };
}
