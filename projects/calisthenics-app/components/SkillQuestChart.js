import { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, Animated, Easing } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { F } from '../constants/fonts';
import { laddersOf, unlockedBy, isUnlocked, nodePoints } from '../lib/skillLibrary';

// ─── SKILL QUEST CHART — one quest's steps as a node chart ───────────────────
// Built in the language of the live quest tree (QuestTreeScreen → QuestNode),
// which Gal wants everywhere (2026-11-29):
//   • cards rise in (staggered), dip on press, FLASH when a step is completed;
//   • every card carries a chip: "✓ DONE · +20" once done, "+20" before;
//   • locked steps are dimmed with a padlock; the player's next step breathes
//     (not in `free` mode — the coach's onboarding popup shows no "next" mark);
//   • SVG connectors, STATIC (Gal, 2026-11-29: the flowing dash is gone): a
//     completed link is a solid ice line over a soft wide glow; open = hairline.
//   • `free` (onboarding popup) draws CAPSULE steps instead of cards: a numbered
//     dot (filled when done — no ✓ DONE chip), the name, the points as plain text.
// Every quest — tracked or not — goes through the same grid (layout()).
// PHASES (Gal, 2026-11-29): a BRANCH track reuses a column whose track has
// already ENDED instead of opening a new column — HANDSTAND is two columns:
// WALL, then (stretched gap, "PHASE 2 · FREESTANDING") FREESTANDING under it;
// DISCONNECTIONS beside. A MERGE sits centred under the tracks it joins; a SPLIT
// (OAHS WALL → HOLDS | SHIFTS) sits centred over its branches.
// TAP: normal mode → onStep(nodes, k) keeps the first k (not done → done incl.
// above; done → undone incl. below). `free` (admin onboarding) → every step is
// tappable and onNode(ladder, i) decides. `large` = full-screen size.

const P = {
  panel: '#070D1A', border: '#1A3A5C', lock: '#1A3050', accent: '#4A9EBF',
  ice: '#9EE7FF', text: '#E8F4FF', muted: '#4A6A8A', flow: '#9FE4FF',
};

// The onboarding popup's step: a capsule.
function Capsule({ node, index, state, delay, onPress }) {
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const prev = useRef(state);
  useEffect(() => {
    const a = Animated.timing(enter, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, []);
  useEffect(() => {
    const was = prev.current;
    prev.current = state;
    if (state !== 'done' || was === 'done') return;
    burst.setValue(1);
    Animated.timing(burst, { toValue: 0, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [state, burst]);
  const done = state === 'done';
  const dip = (to) => Animated.timing(press, { toValue: to, duration: to ? 80 : 140, useNativeDriver: true }).start();
  return (
    <Animated.View style={{ flex: 1, opacity: enter, transform: [
      { translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) },
      { scale: Animated.multiply(press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.96] }), burst.interpolate({ inputRange: [0, 1], outputRange: [1, 1.05] })) },
    ] }}>
      <Pressable onPress={onPress} onPressIn={() => dip(1)} onPressOut={() => dip(0)}
        style={[styles.cap, done && styles.capDone]}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.capFlash, { opacity: burst }]} />
        <View style={[styles.capDot, done && styles.capDotDone]}>
          <Text style={[styles.capNum, done && { color: '#050912' }]}>{index + 1}</Text>
        </View>
        <Text style={[styles.capName, done && { color: P.text }]} numberOfLines={2}>{node.name}</Text>
        <Text style={[styles.capPts, done && { color: P.ice }]}>{nodePoints(node)}</Text>
      </Pressable>
    </Animated.View>
  );
}

function ChartNode({ quest, node, state, tappable, large, delay, onPress, showOpens }) {
  const enter = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const burst = useRef(new Animated.Value(0)).current;
  const prev = useRef(state);

  useEffect(() => {
    const a = Animated.timing(enter, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, []);

  // One-shot flash the moment THIS step becomes done.
  useEffect(() => {
    const was = prev.current;
    prev.current = state;
    if (state !== 'done' || was === 'done') return;
    burst.setValue(1);
    const a = Animated.timing(burst, { toValue: 0, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [state, burst]);

  useEffect(() => {
    if (state !== 'available') return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1150, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [state, pulse]);

  const done = state === 'done';
  const locked = state === 'locked';
  const pts = nodePoints(node);
  const opens = showOpens ? unlockedBy(quest.id, node.name) : [];
  const scale = Animated.multiply(
    Animated.multiply(enter.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }), press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.95] })),
    burst.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }),
  );
  const dip = (to) => Animated.timing(press, { toValue: to, duration: to ? 90 : 150, useNativeDriver: true }).start();

  return (
    <Animated.View style={{ flex: 1, opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }, { scale }] }}>
      {state === 'available' && (
        <Animated.View pointerEvents="none" style={[styles.halo, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.2, 0.9] }) }]} />
      )}
      <Animated.View pointerEvents="none" style={[styles.burst, { opacity: burst }]} />
      <Pressable
        disabled={!tappable}
        onPress={onPress}
        onPressIn={() => tappable && dip(1)}
        onPressOut={() => tappable && dip(0)}
        style={[styles.card, large && styles.cardLarge, done && styles.cardDone, locked && styles.cardLocked]}
      >
        <Text numberOfLines={2} style={[styles.name, large && styles.nameLarge, done && { color: P.accent }, locked && { color: P.muted }]}>
          {node.name.toUpperCase()}
        </Text>
        {opens.length > 0 && <Text style={styles.opens} numberOfLines={1}>→ {opens.map(u => u.name).join(' · ')}</Text>}
        <View style={styles.bottom}>
          {locked && <Text style={styles.lock}>🔒</Text>}
          {done ? (
            <View style={styles.doneChip}><Text style={[styles.doneText, large && styles.chipLarge]}>✓ DONE · +{pts}</Text></View>
          ) : (
            <View style={[styles.ptsChip, locked && { opacity: 0.45 }]}><Text style={[styles.ptsText, large && styles.chipLarge]}>+{pts}</Text></View>
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}

// Grid layout: every track gets a column and a start row.
//   plain track            → a new column, row 0
//   BRANCH (from)          → reuse the leftmost column whose track has ENDED by
//                            the row the branch needs (= a new PHASE in that
//                            column); otherwise a new column one row under its gate
//   MERGE (after)          → centred under the tracks it joins
//   SPLIT parent           → centred over its branches (they hang under it)
function layout(ladders) {
  const T = {};
  ladders.forEach(l => { T[l.track] = { ...l }; });
  const splits = ladders.filter(l => {
    const last = l.nodes[l.nodes.length - 1]?.name;
    return !l.after && ladders.filter(k => k.from?.[0] === l.track && k.from[1] === last).length >= 2;
  }).map(l => l.track);

  const colEnd = [];                       // per integer column: first free row
  let col = 0;
  for (const l of ladders) {
    const t = T[l.track];
    if (t.after) {
      t.col = t.after.reduce((s, k) => s + T[k].col, 0) / t.after.length;
      t.row = Math.max(...t.after.map(k => T[k].row + T[k].nodes.length));
      continue;
    }
    if (t.from) {
      const [pk, step] = t.from;
      const need = T[pk].row + T[pk].nodes.findIndex(n => n.name === step) + 1;
      const reuse = splits.includes(pk) ? -1
        : colEnd.findIndex((end, c) => end <= need && c !== T[pk].col);
      if (reuse >= 0) {
        t.col = reuse;
        t.row = need;
        // No natural gap left between the two phases → stretch one in (PG).
        t.phaseGap = need === colEnd[reuse];
        t.phase = ladders.find(o => o !== l && T[o.track].col === reuse && !T[o.track].after && T[o.track].row + T[o.track].nodes.length === colEnd[reuse])?.track ?? null;
      } else {
        t.col = col++;
        t.row = need;
      }
    } else {
      t.col = col++;
      t.row = 0;
    }
    colEnd[t.col] = t.row + t.nodes.length;
  }
  if (splits.length) {
    col = 0;
    const seen = {};
    for (const l of ladders) {
      const t = T[l.track];
      if (t.after || splits.includes(l.track) || t.phase !== undefined) continue;
      seen[t.col] = seen[t.col] ?? col++;
      t.col = seen[t.col];
    }
    for (const s of [...splits].reverse()) {
      const kids = ladders.filter(k => k.from?.[0] === s).map(k => T[k.track].col);
      T[s].col = kids.reduce((a, b) => a + b, 0) / kids.length;
    }
    for (const l of ladders) {
      const t = T[l.track];
      if (t.after) t.col = t.after.reduce((s, k) => s + T[k].col, 0) / t.after.length;
    }
  }
  const cols = Math.max(...Object.values(T).map(t => Math.floor(t.col))) + 1;
  const rows = Math.max(...Object.values(T).map(t => t.row + t.nodes.length));
  const phaseRows = [...new Set(Object.values(T).filter(t => t.phase && t.phaseGap).map(t => t.row))].sort((a, b) => a - b);
  return { T, cols, rows, phaseRows };
}

export default function SkillQuestChart({ quest, done, testing, onStep, large = false, free = false, onNode }) {
  const [W, setW] = useState(0);
  const ladders = laddersOf(quest);
  // INDEPENDENCE (Gal, 2026-11-30): a quest the player started is fully tickable
  // even if its requirements are not met — requirements are only a recommendation.
  const open = true;


  const { T, cols, rows, phaseRows } = layout(ladders);
  const tracks = Object.values(T);
  const titled = tracks.filter(t => t.row === 0 && !t.after && t.track);
  const showTitles = titled.length > 1;
  const GAP = 12, H = free ? 58 : large ? 90 : 74, VG = free ? 18 : 24, PG = 40, HEAD = showTitles ? 24 : 0;
  const maxCol = large ? 420 : 300;
  const colW = W ? Math.min((W - GAP * (cols - 1)) / cols, maxCol) : 0;
  const totalW = cols * colW + GAP * (cols - 1);
  const x0 = W ? (W - totalW) / 2 : 0;
  const x = (c) => x0 + c * (colW + GAP);
  const y = (r) => HEAD + r * (H + VG) + PG * phaseRows.filter(p => p <= r).length;
  const height = y(rows) - VG;

  const complete = (k) => T[k].nodes.every(n => done.has(n.id));
  const nodeDone = (k, step) => done.has(T[k].nodes.find(n => n.name === step)?.id);
  const gateOf = (t) => free || (open && (t.after ? t.after.every(complete) : t.from ? nodeDone(...t.from) : true));
  const stateOf = (t, i, count) => {
    const n = t.nodes[i];
    if (!testing) return 'neutral';
    if (done.has(n.id)) return 'done';
    if (free) return 'todo';
    return gateOf(t) && i === count ? 'available' : 'locked';
  };

  // ── connectors ──
  const paths = [];
  const link = (key, x1, y1, x2, y2, fromDone, toState) => {
    const d = Math.abs(x1 - x2) < 0.5
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} L ${x1} ${y2 - VG / 2} L ${x2} ${y2 - VG / 2} L ${x2} ${y2}`;
    if (testing && fromDone && toState === 'done') {
      paths.push(<Path key={key + 'g'} d={d} stroke={P.ice} strokeWidth={8} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.12} />);
      paths.push(<Path key={key + 'l'} d={d} stroke={P.ice} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity={0.95} />);
    } else {
      const live = !testing || free || toState === 'available' || fromDone;
      paths.push(<Path key={key} d={d} stroke={live ? P.accent : P.muted} strokeWidth={1.5} fill="none" opacity={live ? 0.7 : 0.3} />);
    }
  };
  const labels = [];
  if (W) for (const t of tracks) {
    const cx = x(t.col) + colW / 2;
    const count = t.nodes.filter(n => done.has(n.id)).length;
    t.nodes.forEach((n, i) => {
      if (i > 0) link(n.id, cx, y(t.row + i - 1) + H, cx, y(t.row + i), done.has(t.nodes[i - 1].id), stateOf(t, i, count));
    });
    const first = y(t.row);
    const st0 = stateOf(t, 0, count);
    if (t.from) {
      const pT = T[t.from[0]];
      const pi = pT.nodes.findIndex(n => n.name === t.from[1]);
      link(t.track + 'from', x(pT.col) + colW / 2, y(pT.row + pi) + H, cx, first, nodeDone(...t.from), st0);
    }
    if (t.after) t.after.forEach(k => {
      const pT = T[k];
      link(t.track + 'after' + k, x(pT.col) + colW / 2, y(pT.row + pT.nodes.length - 1) + H, cx, first, complete(k), st0);
    });
    if (t.phase) {
      // The next PHASE sits under the previous track but is NOT linked to it —
      // the phases are separate (Gal, 2026-11-30); only the label marks it.
      const pT = T[t.phase];
      const prevEnd = y(pT.row + pT.nodes.length - 1) + H;
      const phaseNo = 2 + tracks.filter(o => o.phase && o.col === t.col && o.row < t.row).length;
      labels.push(
        <View key={t.track + 'pl'} pointerEvents="none" style={[styles.phase, { left: x(t.col), width: colW, top: (prevEnd + first - VG / 2) / 2 - 11 }]}>
          <Text style={styles.phaseText} numberOfLines={1}>PHASE {phaseNo} · {t.track}</Text>
        </View>,
      );
    }
  }

  return (
    <View onLayout={e => setW(Math.floor(e.nativeEvent.layout.width))} style={{ height: W ? height : 1 }}>
      {W > 0 && (
        <Svg width={W} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">{paths}</Svg>
      )}
      {W > 0 && labels}
      {W > 0 && tracks.map(t => {
        const count = t.nodes.filter(n => done.has(n.id)).length;
        return [
          showTitles && titled.includes(t) && (
            <Text key={t.track + 'h'} numberOfLines={1} style={[styles.trackTitle, { left: x(t.col), width: colW, top: 0 }]}>{t.track}</Text>
          ),
          ...t.nodes.map((n, i) => {
            const state = stateOf(t, i, count);
            const tappable = free || (testing && gateOf(t));
            return (
              <View key={n.id} style={{ position: 'absolute', left: x(t.col), top: y(t.row + i), width: colW, height: H }}>
                {free ? (
                  <Capsule node={n} index={i} state={state} delay={Math.min((t.row + i) * 35, 500)} onPress={() => onNode(t, i)} />
                ) : (
                  <ChartNode quest={quest} node={n} state={state} tappable={tappable} large={large}
                    delay={Math.min((t.row + i) * 45, 600)} showOpens
                    onPress={() => onStep(t.nodes, state === 'done' ? i : i + 1)} />
                )}
              </View>
            );
          }),
        ];
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  trackTitle: { position: 'absolute', textAlign: 'center', fontFamily: F.round, fontSize: 11, letterSpacing: 2.5, color: P.ice },
  phase: { position: 'absolute', alignItems: 'center' },
  phaseText: {
    fontFamily: F.round, fontSize: 10, letterSpacing: 2, color: P.ice, backgroundColor: '#050912',
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1, borderColor: P.accent, overflow: 'hidden',
  },

  card: {
    flex: 1, backgroundColor: P.panel, borderWidth: 1.5, borderColor: P.border, borderRadius: 22,
    paddingHorizontal: 8, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', gap: 6,
    shadowColor: P.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.1, shadowRadius: 8,
  },
  cardLarge: { paddingHorizontal: 12 },
  cardDone: { backgroundColor: 'rgba(74,158,191,0.10)', borderColor: P.accent, shadowOpacity: 0.32, shadowRadius: 12 },
  cardLocked: { opacity: 0.45 },
  halo: {
    position: 'absolute', top: -3, left: -3, right: -3, bottom: -3, borderRadius: 25,
    borderWidth: 1.5, borderColor: P.accent, backgroundColor: 'rgba(74,158,191,0.06)',
    shadowColor: P.accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 1, shadowRadius: 14,
  },
  burst: {
    position: 'absolute', top: -5, left: -5, right: -5, bottom: -5, borderRadius: 27,
    borderWidth: 2.5, borderColor: P.ice, backgroundColor: 'rgba(158,231,255,0.14)',
    shadowColor: P.ice, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 1, shadowRadius: 22,
  },

  name: { fontFamily: F.round, fontSize: 12.5, letterSpacing: 0.6, lineHeight: 15, color: P.text, textAlign: 'center' },
  nameLarge: { fontSize: 15, lineHeight: 18 },
  opens: { fontFamily: F.round, fontSize: 9.5, letterSpacing: 0.5, color: P.ice, textAlign: 'center' },
  bottom: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  lock: { fontSize: 11, opacity: 0.75 },
  doneChip: { backgroundColor: 'rgba(74,158,191,0.15)', borderWidth: 1, borderColor: P.accent, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  doneText: { fontFamily: F.round, fontSize: 10.5, letterSpacing: 1, color: P.accent },
  ptsChip: { borderWidth: 1, borderColor: P.accent, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 },
  ptsText: { fontFamily: F.round, fontSize: 10.5, letterSpacing: 0.5, color: P.text },
  chipLarge: { fontSize: 12.5 },

  // capsule (onboarding popup)
  cap: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 7, paddingRight: 12,
    borderRadius: 18, borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16', overflow: 'hidden',
  },
  capDone: { borderColor: 'rgba(158,231,255,0.55)', backgroundColor: 'rgba(158,231,255,0.09)' },
  capFlash: { backgroundColor: 'rgba(158,231,255,0.35)' },
  capDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: P.lock, alignItems: 'center', justifyContent: 'center' },
  capDotDone: { backgroundColor: P.ice, borderColor: P.ice },
  capNum: { fontFamily: F.round, fontSize: 11.5, color: P.muted },
  capName: { flex: 1, fontFamily: F.round, fontSize: 14, lineHeight: 17, color: '#7F9AB5', textAlign: 'center' },
  capPts: { fontFamily: F.round, fontSize: 12, color: P.muted },
});
