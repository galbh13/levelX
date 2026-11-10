// One-tap jump between the coach's admin login and his own player login
// (lib/accountSwitch). `target` is where the button takes you:
//   • 'admin'  — on the player Home; renders ONLY for PLAYER_EMAIL.
//   • 'player' — on the AdminDashboard (only admins reach it).
// The first press on a device with no saved token for the other account opens a
// one-time password card to link it; after that every press is instant.
import { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, Modal, StyleSheet, ActivityIndicator,
} from 'react-native';
import { F } from '../constants/fonts';
import { supabase } from '../lib/supabase';
import { PLAYER_EMAIL, switchTo, linkAccount } from '../lib/accountSwitch';

const ICE = '#4A9EBF';
const GOLD = '#FFD166';

export default function AccountSwitchButton({ target, style, textStyle, label }) {
  const [visible, setVisible] = useState(target === 'player');
  const [busy, setBusy] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [email, setEmail] = useState(target === 'player' ? PLAYER_EMAIL : '');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (target !== 'admin') return;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setVisible((data?.session?.user?.email ?? '').toLowerCase() === PLAYER_EMAIL);
    }).catch(() => {});
    return () => { alive = false; };
  }, [target]);

  if (!visible) return null;

  async function onPress() {
    if (busy) return;
    setBusy(true);
    const res = await switchTo(target);
    setBusy(false);
    if (!res.ok) { setErr(''); setLinkOpen(true); }
  }

  async function onLink() {
    if (busy || !email.trim() || !password) return;
    setBusy(true);
    setErr('');
    const res = await linkAccount(email, password);
    setBusy(false);
    if (!res.ok) setErr(res.message || 'Sign-in failed');
    else { setPassword(''); setLinkOpen(false); }
  }

  const accent = target === 'admin' ? GOLD : ICE;

  return (
    <>
      <TouchableOpacity
        style={[styles.btn, { borderColor: accent, shadowColor: accent }, style]}
        activeOpacity={0.8}
        onPress={onPress}
        accessibilityLabel={target === 'admin' ? 'Switch to admin' : 'Switch to player'}
      >
        {busy && !linkOpen
          ? <ActivityIndicator size="small" color={accent} />
          : <Text style={[styles.label, { color: accent }, textStyle]} numberOfLines={2}>
              {label ?? (target === 'admin' ? '⇄ ADMIN' : '⇄ PLAYER')}
            </Text>}
      </TouchableOpacity>

      <Modal visible={linkOpen} transparent animationType="fade" onRequestClose={() => setLinkOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <Text style={styles.title}>{target === 'admin' ? 'LINK ADMIN' : 'LINK PLAYER'}</Text>
            <Text style={styles.note}>One time on this device. After this, one tap switches.</Text>
            <TextInput
              style={styles.input}
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor="#4a6a8a"
              autoCapitalize="none"
              keyboardType="email-address"
            />
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor="#4a6a8a"
              secureTextEntry
              onSubmitEditing={onLink}
            />
            {!!err && <Text style={styles.err}>{err}</Text>}
            <View style={styles.row}>
              <TouchableOpacity style={styles.ghost} onPress={() => setLinkOpen(false)}>
                <Text style={styles.ghostText}>CANCEL</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primary} onPress={onLink}>
                {busy
                  ? <ActivityIndicator size="small" color="#050912" />
                  : <Text style={styles.primaryText}>LINK & SWITCH</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  label: { fontFamily: F.heading, fontSize: 11, letterSpacing: 1.5, textAlign: 'center' },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(2,5,12,0.88)', alignItems: 'center', justifyContent: 'center', padding: 24,
  },
  card: {
    width: '100%', maxWidth: 420, backgroundColor: '#070d1a', borderWidth: 1, borderColor: '#1a3a5c',
    borderRadius: 16, padding: 20, gap: 12,
  },
  title: { fontFamily: F.heading, fontSize: 18, letterSpacing: 3, color: '#E8F4FF', textAlign: 'center' },
  note: { fontFamily: F.body, fontSize: 13, color: '#4a6a8a', textAlign: 'center' },
  input: {
    height: 46, borderWidth: 1, borderColor: '#1a3a5c', borderRadius: 10, paddingHorizontal: 12,
    color: '#E8F4FF', fontFamily: F.body, fontSize: 15, backgroundColor: '#0a1424',
  },
  err: { fontFamily: F.body, fontSize: 13, color: '#E11D48', textAlign: 'center' },
  row: { flexDirection: 'row', gap: 10, marginTop: 4 },
  ghost: {
    flex: 1, height: 44, borderRadius: 10, borderWidth: 1, borderColor: '#1a3a5c',
    alignItems: 'center', justifyContent: 'center',
  },
  ghostText: { fontFamily: F.heading, fontSize: 13, letterSpacing: 2, color: '#4a6a8a' },
  primary: {
    flex: 1.4, height: 44, borderRadius: 10, backgroundColor: ICE, alignItems: 'center', justifyContent: 'center',
  },
  primaryText: { fontFamily: F.heading, fontSize: 13, letterSpacing: 2, color: '#050912' },
});
