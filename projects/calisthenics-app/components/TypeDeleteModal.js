import { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, Pressable, TextInput, ActivityIndicator, Modal,
} from 'react-native';
import { F } from '../constants/fonts';
import { C } from '../constants/colors';

// The typed-DELETE confirm. Account deletion cascades away everything attached
// to the player (check-ups, workouts, billing, payments) with no undo, so a tap
// alone — however confirmed — is too cheap. The confirm button only arms once
// the word DELETE is typed out.
//
// Shared by the coach's DELETE PLAYER (PlayerAdminScreen) and the player's own
// DELETE ACCOUNT (HunterStatusScreen). `onConfirm` does the work and throws on
// failure; the error lands inside the modal and the player can retry.
export default function TypeDeleteModal({ visible, title, body, onConfirm, onClose }) {
  const [typed, setTyped] = useState('');
  const [busy,  setBusy]  = useState(false);
  const [error, setError] = useState(null);

  // Reset every time it opens — a half-typed DELETE must not survive a cancel.
  useEffect(() => {
    if (visible) { setTyped(''); setBusy(false); setError(null); }
  }, [visible]);

  const armed = typed.trim().toUpperCase() === 'DELETE' && !busy;

  async function confirm() {
    if (!armed) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
    } catch (e) {
      console.error('[TypeDeleteModal]', e);
      setError(e?.message || 'Could not delete. Try again.');
      setBusy(false);
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>

          <Text style={styles.body}>{body}</Text>

          <Text style={styles.label}>TYPE DELETE TO CONFIRM</Text>
          <TextInput
            style={styles.input}
            value={typed}
            onChangeText={setTyped}
            placeholder="DELETE"
            placeholderTextColor="#3a5a7a"
            autoCapitalize="characters"
            autoCorrect={false}
            editable={!busy}
          />

          {error && <Text style={styles.error}>{error}</Text>}

          <View style={styles.actions}>
            <Pressable style={styles.cancel} onPress={onClose} disabled={busy}>
              <Text style={styles.cancelText}>CANCEL</Text>
            </Pressable>
            <Pressable
              style={[styles.confirm, !armed && styles.confirmOff]}
              onPress={confirm}
              disabled={!armed}
            >
              {busy
                ? <ActivityIndicator size="small" color={C.alarmRed} />
                : <Text style={styles.confirmText}>DELETE</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// Bold run inside `body` — exported so callers can name who is being deleted.
export const deleteModalStrong = { fontFamily: F.bodyMed, color: '#FFFFFF' };

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,5,12,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: C.surface,
    borderWidth: 2,
    borderColor: C.alarmRed,
    borderRadius: 14,
    padding: 26,
    gap: 14,
  },
  title: {
    fontFamily: F.heading,
    fontSize: 22,
    color: C.alarmRed,
    letterSpacing: 3,
    textAlign: 'center',
  },
  body: {
    fontFamily: F.body,
    fontSize: 14,
    lineHeight: 21,
    color: C.text,
    letterSpacing: 0.3,
  },
  label: {
    fontFamily: F.heading,
    fontSize: 12,
    color: '#4a6a8a',
    letterSpacing: 2,
    marginTop: 4,
  },
  input: {
    borderWidth: 1.5,
    borderColor: 'rgba(255,42,60,0.45)',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: F.bodyMed,
    fontSize: 16,
    letterSpacing: 3,
    color: C.text,
    backgroundColor: '#0a1424',
  },
  error: {
    fontFamily: F.body,
    fontSize: 12,
    color: C.alarmRed,
    letterSpacing: 0.3,
  },
  actions: { flexDirection: 'row', gap: 12, marginTop: 6 },
  cancel: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(74,158,191,0.35)',
  },
  cancelText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: '#8fb3cc',
    letterSpacing: 2,
  },
  confirm: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.alarmRed,
    backgroundColor: 'rgba(255,42,60,0.12)',
  },
  confirmOff: { opacity: 0.4 },
  confirmText: {
    fontFamily: F.heading,
    fontSize: 14,
    color: C.alarmRed,
    letterSpacing: 2,
  },
});
