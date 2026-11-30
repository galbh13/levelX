import { useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput, Image } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import VideoPlayer from '../components/VideoPlayer';
import { supabase } from '../lib/supabase';
import { pruneDone, BRANCHES } from '../lib/skillLibrary';
import { computePower } from '../lib/power';
import { P, glow, fmt } from '../components/SkillParts';
import RankBadge, { rankColor } from '../components/RankBadge';

// ─── LEADERBOARD (Profile tab, Gal 2026-11-30) ───────────────────────────────
// Every PLAYER (no admin) ranked by new-system points: name + picture + rank orb.
// TOP 3 (#1 wide champion card, #2 + #3 side by side) when not searching, then
// one framed row each; ME is ice. Tap anyone → an in-screen card (not <Modal> —
// ScaledRoot) with their picture, rank, specialty and SIGNATURE MOVE clip.
// Data: rpc skill_leaderboard() (supabase/migrations/20261130_skill_leaderboard.sql)
// — names / pictures / clip / done step ids only; points computed here.

// ARENA palette (Gal, 2026-11-30: "a different color, be creative") — violet
// into magenta, so the board reads as its own place, not another ice screen.
// The WHOLE screen wears it (frame shimmer, back pill, divider, search, avatar
// rings, names, points, place numbers, spinner, scrim). Only the rank orbs keep
// their tier colours — they are the rank language everywhere in the app.
const A = {
  violet: '#B48CFF', pink: '#FF7AD9', lilac: '#D9C2FF', mute: '#7D6AA8',
  deep: '#0D0820', panel: '#0E0B22', edge: '#3A2A66',
};
const ARENA_FRAME = ['#B48CFF', '#FF7AD9', '#7A5CFF', '#E070FF', '#D9C2FF', '#9C7BFF'];
const PLACE = { 1: A.pink, 2: A.violet, 3: A.lilac };

const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

function Avatar({ url, name, size, color = P.border }) {
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, borderColor: color }]}>
      {url
        ? <Image source={{ uri: url }} style={{ width: size - 4, height: size - 4, borderRadius: (size - 4) / 2 }} />
        : <Text style={[styles.initials, { fontSize: size * 0.34 }]}>{initials(name)}</Text>}
    </View>
  );
}

// Picture with the rank orb tucked on its corner.
function Face({ p, size }) {
  const c = p.me ? A.pink : p.place <= 3 && !p.searching ? PLACE[p.place] : A.edge;
  const orb = Math.round(size * 0.46);
  return (
    <View style={{ width: size, height: size }}>
      <Avatar url={p.avatar} name={p.name} size={size} color={c} />
      <View style={{ position: 'absolute', right: -orb * 0.22, bottom: -orb * 0.22 }}>
        <RankBadge rank={p.pw.rank.key} pct={p.pw.pct} size={orb} dim={!p.pw.total} />
      </View>
    </View>
  );
}

export default function LeaderboardScreen({ navigation }) {
  const [rows, setRows] = useState([]);
  const [meId, setMeId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  const [stageW, setStageW] = useState(null);
  const [ratio, setRatio] = useState(9 / 16);

  const load = useCallback(async () => {
    setError(null);
    const [{ data: { user } = {} }, { data, error: err }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc('skill_leaderboard'),
    ]);
    setLoading(false);
    if (err) { setError(err.message); return; }
    setMeId(user?.id ?? null);
    setRows((data ?? []).map(r => ({
      id: r.id,
      name: (r.full_name || 'PLAYER').toUpperCase(),
      avatar: r.avatar_url,
      clip: r.signature_video_url,
      pw: computePower(pruneDone(new Set(r.nodes ?? []))),
    })));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const ranked = useMemo(() => [...rows]
    .sort((a, b) => b.pw.total - a.pw.total || a.name.localeCompare(b.name))
    .map((p, i) => ({ ...p, place: i + 1, me: p.id === meId })), [rows, meId]);
  const q = query.trim().toUpperCase();
  const podium = !q && ranked.length >= 3 ? ranked.slice(0, 3) : [];
  const rest = (q ? ranked.filter(p => p.name.includes(q)) : ranked.slice(podium.length)).map(p => ({ ...p, searching: !!q }));
  const sel = ranked.find(p => p.id === open) ?? null;

  const sub = (pw) => (pw.total ? pw.subtitle : 'Not ranked yet');

  return (
    <ScreenFrame fill colors={ARENA_FRAME}>
      <View style={{ flex: 1 }}>
        <ScreenHeader title="LEADERBOARD" onBack={() => navigation.goBack()} backTone={A.violet}
          dividerStyle={{ backgroundColor: A.violet + '66' }}
          titleStyle={{ color: A.lilac, textShadowColor: A.violet, textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14 }} />
        {loading ? <ActivityIndicator color={A.pink} style={{ marginTop: 40 }} /> : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {error && <Text style={styles.error}>{error}</Text>}
            <TextInput value={query} onChangeText={setQuery} placeholder="Search a player…"
              placeholderTextColor={A.mute} style={styles.search} />

            {podium.length === 3 && (() => {
              const [a, b, c] = podium;
              const ca = a.pw.total ? rankColor(a.pw.rank.key) : P.muted;
              return (<>
                <Pressable onPress={() => setOpen(a.id)}
                  style={({ pressed }) => [styles.champ, { borderColor: a.me ? A.pink : A.violet }, glow(A.violet, 26, 0.55), pressed && styles.pressed]}>
                  <View style={styles.champBar} />
                  <Text style={styles.champPlace}>1</Text>
                  <Face p={a} size={76} />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={styles.champTag}>TOP PLAYER</Text>
                    <Text style={styles.champName} numberOfLines={1}>{a.name}</Text>
                    <Text style={[styles.sub, !a.pw.total && { color: A.mute }]} numberOfLines={1}>{sub(a.pw)}</Text>
                  </View>
                  <Text style={styles.champPts}>{fmt(a.pw.total)}<Text style={styles.ptsUnit}> pts</Text></Text>
                </Pressable>
                <View style={styles.runners}>
                  {[b, c].map(p => {
                    const cp = p.pw.total ? rankColor(p.pw.rank.key) : P.muted;
                    return (
                      <Pressable key={p.id} onPress={() => setOpen(p.id)}
                        style={({ pressed }) => [styles.runner, { borderColor: p.me ? A.pink : A.edge }, pressed && styles.pressed]}>
                        <Text style={[styles.runnerPlace, { color: PLACE[p.place] }]}>{p.place}</Text>
                        <Face p={p} size={54} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={styles.runnerName} numberOfLines={1}>{p.name}</Text>
                          <Text style={styles.runnerPts}>{fmt(p.pw.total)}<Text style={styles.ptsUnit}> pts</Text></Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </>);
            })()}

            {rest.map(p => {
              const cp = p.pw.total ? rankColor(p.pw.rank.key) : P.muted;
              return (
                <Pressable key={p.id} onPress={() => setOpen(p.id)}
                  style={({ pressed }) => [styles.row, p.me && [styles.rowMe, glow(A.pink, 14, 0.45)], pressed && styles.pressed]}>
                  <View style={[styles.placeDot, p.me && { borderColor: A.pink }]}><Text style={[styles.place, p.me && { color: A.pink }]}>{p.place}</Text></View>
                  <Face p={p} size={46} />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text style={styles.rowName} numberOfLines={1}>{p.name}</Text>
                    <Text style={[styles.sub, !p.pw.total && { color: A.mute }]} numberOfLines={1}>{sub(p.pw)}</Text>
                  </View>
                  <Text style={[styles.rowPts, !p.pw.total && { color: A.mute }]}>{fmt(p.pw.total)}</Text>
                </Pressable>
              );
            })}
            {!error && ranked.length === 0 && <Text style={styles.note}>No players yet.</Text>}
            {q && rest.length === 0 && <Text style={styles.note}>No player matches.</Text>}
          </ScrollView>
        )}

        {/* SIGNATURE MOVE — just the clip, as big as the screen allows (Gal,
            2026-11-30: name / rank around it only cramped the video). */}
        {sel && (
          <View style={styles.overlay} onLayout={e => setStageW(e.nativeEvent.layout)}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(null)} />
            {sel.clip ? (stageW?.width > 0 && (() => {
              const maxW = stageW.width - 40, maxH = stageW.height - 110;
              let w = maxW, h = w / ratio;
              if (h > maxH) { h = maxH; w = h * ratio; }
              return (
                <View style={[styles.videoFrame, glow(A.violet, 28, 0.5)]}>
                  <VideoPlayer key={sel.id} url={sel.clip} width={Math.floor(w)} height={Math.floor(h)} onRatio={setRatio} />
                </View>
              );
            })()) : (
              <View style={[styles.noClip, glow(A.violet, 20, 0.35)]}><Text style={styles.noClipText}>No signature move yet.</Text></View>
            )}
            <Pressable onPress={() => setOpen(null)} hitSlop={10} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕  CLOSE</Text>
            </Pressable>
          </View>
        )}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 120, gap: 10 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  error: { fontFamily: F.roundSemi, fontSize: 13, color: A.pink, textAlign: 'center' },
  note: { fontFamily: F.roundSemi, fontSize: 13, color: A.mute, textAlign: 'center', marginTop: 10 },
  search: {
    fontFamily: F.roundSemi, fontSize: 14, color: A.lilac, backgroundColor: A.panel,
    borderWidth: 1, borderColor: A.edge, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11, marginBottom: 4,
  },

  avatar: { borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: A.deep, overflow: 'hidden' },
  initials: { fontFamily: F.round, color: A.lilac },
  sub: { fontFamily: F.roundSemi, fontSize: 11.5, letterSpacing: 1, color: A.violet },
  ptsUnit: { fontFamily: F.roundSemi, fontSize: 11, color: A.pink },
  champBar: { position: 'absolute', left: 0, top: 18, bottom: 18, width: 4, borderRadius: 2, backgroundColor: A.pink },
  placeDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 1, borderColor: A.edge, alignItems: 'center', justifyContent: 'center', backgroundColor: A.deep },

  champ: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: 'rgba(120,70,220,0.14)',
    borderWidth: 1.5, borderRadius: 30, paddingLeft: 14, paddingRight: 18, paddingVertical: 16,
  },
  champPlace: { fontFamily: F.roundHeavy, fontSize: 34, width: 26, textAlign: 'center', color: A.pink },
  champTag: { fontFamily: F.round, fontSize: 10, letterSpacing: 3, color: A.pink },
  champName: { fontFamily: F.round, fontSize: 18, letterSpacing: 0.5, color: '#FFFFFF' },
  champPts: { fontFamily: F.roundHeavy, fontSize: 22, color: A.lilac },
  runners: { flexDirection: 'row', gap: 10 },
  runner: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(120,70,220,0.07)',
    borderWidth: 1.5, borderRadius: 26, paddingHorizontal: 12, paddingVertical: 12,
  },
  runnerPlace: { fontFamily: F.roundHeavy, fontSize: 24, width: 18, textAlign: 'center', color: A.violet },
  runnerName: { fontFamily: F.round, fontSize: 14, color: '#F3EAFF' },
  runnerPts: { fontFamily: F.roundHeavy, fontSize: 16, color: A.lilac },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: A.panel,
    borderWidth: 1, borderColor: A.edge, borderRadius: 24, paddingLeft: 12, paddingRight: 16, paddingVertical: 10,
  },
  rowMe: { borderColor: A.pink, backgroundColor: 'rgba(255,122,217,0.07)' },
  place: { fontFamily: F.round, fontSize: 12, color: A.violet, textAlign: 'center' },
  rowName: { fontFamily: F.roundSemi, fontSize: 16, letterSpacing: 0.5, color: '#F3EAFF' },
  rowPts: { fontFamily: F.round, fontSize: 18, color: A.lilac },

  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(10,4,24,0.9)', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 },
  card: { width: '100%', maxWidth: 480, maxHeight: '92%', backgroundColor: A.panel, borderWidth: 1.5, borderColor: A.violet, borderRadius: 30, padding: 16, gap: 12 },
  x: { position: 'absolute', top: 14, right: 14, zIndex: 3, width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16', alignItems: 'center', justifyContent: 'center' },
  xText: { fontSize: 13, color: P.soft },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingRight: 40 },
  cardName: { fontFamily: F.roundHeavy, fontSize: 20, color: P.text },
  cardRank: { fontFamily: F.round, fontSize: 12, letterSpacing: 1 },
  cardSpec: { fontFamily: F.roundSemi, fontSize: 11.5, letterSpacing: 1.5, color: P.soft },
  sigLabel: { fontFamily: F.round, fontSize: 11, letterSpacing: 3, color: A.pink, textAlign: 'center', marginTop: 4 },
  stage: { alignSelf: 'stretch', alignItems: 'center' },
  videoFrame: { padding: 4, borderRadius: 18, borderWidth: 1.5, borderColor: A.violet, backgroundColor: A.deep },
  closeBtn: { marginTop: 18, borderWidth: 1.5, borderColor: A.violet, backgroundColor: A.panel, borderRadius: 999, paddingHorizontal: 22, paddingVertical: 9 },
  closeText: { fontFamily: F.round, fontSize: 12, letterSpacing: 2, color: A.lilac },
  noClip: { width: '80%', backgroundColor: A.panel, alignItems: 'center', justifyContent: 'center', paddingVertical: 34, borderRadius: 22, borderWidth: 1, borderStyle: 'dashed', borderColor: A.edge },
  noClipText: { fontFamily: F.roundSemi, fontSize: 13, color: P.muted },
});
