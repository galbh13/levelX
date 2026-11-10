import { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Modal, ActivityIndicator,
} from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from '../lib/supabase';
import { F } from '../constants/fonts';
import VideoPlayer from './VideoPlayer';
import { hapticTap } from '../lib/haptics';
import { fetchQuestVideo, saveQuestVideo, removeQuestVideo } from '../lib/questVideos';

// ── OPEN EXPLANATION VIDEO ──────────────────────────────────────────────────
// Sits in the quest tree's header. The coach records one clip per quest (what
// is inside it, how to approach it); every player in the class sees it here.
//
//  • The button is always there. No video yet → the popup says
//    "NO VIDEO AVAILABLE".
//  • Admin (isAdmin) — the same popup carries UPLOAD / REPLACE / REMOVE.

const C = {
  panel:  '#070d1a',
  accent: '#4A9EBF',
  glow:   '#00D4FF',
  text:   '#E8F4FF',
  muted:  '#4a6a8a',
  danger: '#FF4444',
  bg:     '#050912',
};

function PlayIcon({ size = 18 }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx="12" cy="12" r="11" stroke={C.glow} strokeWidth="1.6" fill="rgba(0,212,255,0.12)" />
      <Path d="M10 8.2v7.6L16 12z" fill={C.glow} />
    </Svg>
  );
}

export default function QuestVideoButton({ classId, chain, isAdmin = false, questTitle }) {
  const [video, setVideo]       = useState(null);
  const [open, setOpen]         = useState(false);
  const [busy, setBusy]         = useState(false);
  const [pct, setPct]           = useState(0);
  const [error, setError]       = useState('');
  const [ratio, setRatio]       = useState(16 / 9);
  const [boxW, setBoxW]         = useState(0);

  useEffect(() => {
    let alive = true;
    setVideo(null);
    if (classId && chain) {
      fetchQuestVideo(supabase, classId, chain).then(v => { if (alive) setVideo(v); });
    }
    return () => { alive = false; };
  }, [classId, chain]);

  const pickAndUpload = async () => {
    setError('');
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setError('Media library permission is required to add a video.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Videos,
      quality: 0.8,
    });
    if (result.canceled) return;
    setBusy(true);
    setPct(0);
    try {
      const row = await saveQuestVideo(
        supabase, classId, chain, result.assets[0], f => setPct(Math.round(f * 100)));
      setVideo(row);
      setRatio(16 / 9);
    } catch (e) {
      setError(e.message ?? 'Video upload failed.');
    }
    setBusy(false);
  };

  const remove = async () => {
    setError('');
    setBusy(true);
    try {
      await removeQuestVideo(supabase, classId, chain);
      setVideo(null);
      setOpen(false);
    } catch (e) {
      setError(e.message ?? 'Could not remove the video.');
    }
    setBusy(false);
  };

  const onPress = () => {
    hapticTap();
    setError('');
    setOpen(true);
  };

  // Portrait clips get a narrower box so they fit the card without scrolling.
  const w = ratio < 1 ? Math.min(boxW, 300) : boxW;
  const h = w ? w / ratio : 0;

  return (
    <>
      <TouchableOpacity style={styles.btn} activeOpacity={0.85} onPress={onPress}>
        <PlayIcon />
        <Text style={styles.btnText}>OPEN EXPLANATION VIDEO</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <View style={styles.card}>
            <Text style={styles.kicker}>EXPLANATION VIDEO</Text>
            {!!questTitle && <Text style={styles.title}>{questTitle}</Text>}

            <View style={styles.videoBox} onLayout={e => setBoxW(e.nativeEvent.layout.width)}>
              {video && open && w > 0 ? (
                <VideoPlayer
                  url={video.video_url}
                  width={w}
                  height={h}
                  onRatio={r => r > 0 && setRatio(r)}
                />
              ) : !video ? (
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>NO VIDEO AVAILABLE</Text>
                  {isAdmin && (
                    <Text style={styles.emptyText}>
                      Upload one and every player in this class sees it.
                    </Text>
                  )}
                </View>
              ) : null}
            </View>

            {busy && (
              <View style={styles.busyRow}>
                <ActivityIndicator color={C.glow} size="small" />
                <Text style={styles.busyText}>{pct > 0 && pct < 100 ? `UPLOADING ${pct}%` : 'WORKING…'}</Text>
              </View>
            )}
            {!!error && <Text style={styles.error}>{error}</Text>}

            {isAdmin && (
              <View style={styles.adminRow}>
                <TouchableOpacity
                  style={[styles.adminBtn, busy && styles.off]}
                  disabled={busy}
                  onPress={pickAndUpload}
                  activeOpacity={0.85}
                >
                  <Text style={styles.adminBtnText}>{video ? 'REPLACE' : 'UPLOAD VIDEO'}</Text>
                </TouchableOpacity>
                {video && (
                  <TouchableOpacity
                    style={[styles.adminBtn, styles.removeBtn, busy && styles.off]}
                    disabled={busy}
                    onPress={remove}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.adminBtnText, styles.removeText]}>REMOVE</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            <TouchableOpacity
              style={styles.close}
              onPress={() => setOpen(false)}
              disabled={busy}
              activeOpacity={0.85}
            >
              <Text style={styles.closeText}>CLOSE</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  btn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: 'rgba(0,212,255,0.65)',
    backgroundColor: 'rgba(0,212,255,0.08)',
    shadowColor: C.glow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.45,
    shadowRadius: 14,
    elevation: 6,
  },
  btnText: {
    fontFamily: F.heading,
    fontSize: 12,
    letterSpacing: 2,
    color: C.text,
  },

  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  card: {
    width: '100%',
    maxWidth: 560,
    backgroundColor: C.panel,
    borderWidth: 1.5,
    borderColor: C.glow,
    borderRadius: 18,
    paddingHorizontal: 18,
    paddingVertical: 20,
    alignItems: 'center',
    gap: 12,
    shadowColor: C.glow,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 28,
    elevation: 12,
  },
  kicker: {
    fontFamily: F.heading,
    fontSize: 11,
    letterSpacing: 3,
    color: C.glow,
  },
  title: {
    fontFamily: F.heading,
    fontSize: 20,
    letterSpacing: 2,
    color: C.text,
    textAlign: 'center',
  },
  videoBox: { width: '100%', alignItems: 'center' },
  empty: {
    width: '100%',
    paddingVertical: 28,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: C.muted,
  },
  emptyTitle: {
    fontFamily: F.heading,
    fontSize: 14,
    letterSpacing: 3,
    color: C.text,
    textAlign: 'center',
    marginBottom: 6,
  },
  emptyText: {
    fontFamily: F.body,
    fontSize: 13,
    color: C.muted,
    textAlign: 'center',
  },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  busyText: { fontFamily: F.heading, fontSize: 11, letterSpacing: 2, color: C.glow },
  error: { fontFamily: F.body, fontSize: 12, color: C.danger, textAlign: 'center' },
  adminRow: { flexDirection: 'row', gap: 10 },
  adminBtn: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: C.accent,
    backgroundColor: 'rgba(74,158,191,0.12)',
  },
  adminBtnText: { fontFamily: F.heading, fontSize: 11, letterSpacing: 2, color: C.text },
  removeBtn: { borderColor: 'rgba(255,68,68,0.6)', backgroundColor: 'rgba(255,68,68,0.08)' },
  removeText: { color: C.danger },
  off: { opacity: 0.4 },
  close: {
    marginTop: 2,
    paddingHorizontal: 28,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: C.accent,
  },
  closeText: { fontFamily: F.heading, fontSize: 12, letterSpacing: 2, color: C.bg },
});
