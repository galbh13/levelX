import { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { F } from '../constants/fonts';
import { RANKS } from '../lib/power';
import { ProgressRing, rankColor } from './RankBadge';

// ─── SKILL PARTS — the shared pieces of the skill screens ────────────────────
// Used by SkillLibraryScreen, SkillPreviewScreen, SkillQuestScreen and
// SkillOnboardingScreen. LOOK (Gal, 2026-11-30 — the onboarding look everywhere):
// ROUND and game-like — no squares, no corner brackets, no sharp letters. Rubik
// (F.round / roundSemi / roundHeavy), ice on deep navy, kind tints (MAIN ice ·
// SUPER violet · SIDE steel), tier-coloured rank orbs (RankBadge). GOLD only for
// "you have unlocked a new skill".

export const P = {
  bg:     '#050912',
  panel:  '#070D1A',
  border: '#1A3A5C',
  lock:   '#1A3050',
  accent: '#4A9EBF',
  ice:    '#9EE7FF',
  text:   '#E8F4FF',
  muted:  '#4A6A8A',
  soft:   '#7F9AB5',
  gold:   '#FFD700',
  cream:  '#FFF4D6',
  violet: '#C9A8FF',
  steel:  '#A9C1DE',
};

export const KIND_TINT = { main: P.ice, super: P.violet, side: P.steel };

export const glow = (color, radius = 14, opacity = 0.55) => ({
  shadowColor: color, shadowOffset: { width: 0, height: 0 }, shadowOpacity: opacity, shadowRadius: radius,
});

// A name's font size that never splits a word: shrink until its LONGEST word
// fits one line of `width` (Rubik caps ≈ 0.68 em per letter, +letterSpacing).
// Gal, 2026-11-30: long one-word names (FREESTANDING) were torn in half.
export const fitName = (name, width, base, spacing = 0.5) => {
  const longest = Math.max(...String(name).split(/\s+/).map(w => w.length), 1);
  return Math.max(9, Math.min(base, Math.floor(width / (longest * (0.68 + spacing / base)))));
};

export const fmt = (n) => Number(n || 0).toLocaleString('en-US');

// Section head — a tinted round tag (optional mini ring), a rail, a count.
export function TagHead({ label, color = P.ice, pct, count, lit }) {
  return (
    <View style={styles.secHead}>
      <View style={[styles.secTag, { borderColor: color + '77', backgroundColor: color + '12' }, pct == null && { paddingLeft: 12 }]}>
        {pct != null && <ProgressRing size={16} width={2.5} pct={pct} color={color} />}
        <Text style={[styles.secLabel, { color }]}>{label}</Text>
      </View>
      <View style={[styles.secRail, { backgroundColor: color + '33' }]} />
      {count != null && <Text style={[styles.secCount, lit && { color }]}>{count}</Text>}
    </View>
  );
}

// A small round tag (kind / state chip).
export function Tag({ label, color = P.ice, solid = false }) {
  return (
    <View style={[styles.tag, { borderColor: color + '88', backgroundColor: solid ? color : color + '14' }]}>
      <Text style={[styles.tagText, { color: solid ? P.bg : color }]}>{label}</Text>
    </View>
  );
}

// The rank ladder — every rank as a coin on one track. Passed ranks filled in
// their colour, the current one ringed + glowing, the segment toward the next
// filling in the CURRENT rank colour (matches the orb), the rest dim.
export function RankLadder({ power }) {
  const cur = RANKS.findIndex(r => r.key === power.rank.key);
  const lit = power.total > 0;
  return (
    <View style={styles.ladderRow}>
      {RANKS.map((r, i) => {
        const c = rankColor(r.key);
        const past = lit && i < cur;
        const now = lit && i === cur;
        const seg = i < RANKS.length - 1 ? (i < cur ? 1 : i === cur ? power.pct : 0) : null;
        return [
          <View key={r.key} style={[styles.coin, now && styles.coinNow,
            past && { backgroundColor: c, borderColor: c },
            now && [{ borderColor: c }, glow(c, 10, 0.8)]]}>
            <Text style={[styles.coinText, now && styles.coinTextNow, past && { color: P.bg }, now && { color: c }]}>{r.key}</Text>
          </View>,
          seg !== null && (
            <View key={r.key + 's'} style={styles.seg}>
              <View style={[styles.segFill, { width: `${Math.round((lit ? seg : 0) * 100)}%`, backgroundColor: c }]} />
            </View>
          ),
        ];
      })}
    </View>
  );
}

// The win — the only gold on the screen. ONE notification per unlocked skill,
// each rising from the bottom-centre up into a stack in the middle of the page,
// 1.5 s after the one before. A round gold card (no brackets).
const TOAST_GAP = 1500;
const TOAST_HOLD = 2600;

function OneUnlock({ quest, delay, onEnd }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.spring(a, { toValue: 1, friction: 8, tension: 50, useNativeDriver: true }),
      Animated.delay(TOAST_HOLD),
      Animated.timing(a, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]);
    anim.start(({ finished }) => finished && onEnd?.());
    return () => anim.stop();
  }, []);
  return (
    <Animated.View
      style={[styles.toast, glow(P.gold, 22, 0.55), {
        opacity: a.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' }),
        transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [520, 0] }) }],
      }]}
    >
      <Text style={styles.toastLead}>NEW SKILL UNLOCKED</Text>
      <Text style={styles.toastName}>{quest.name}</Text>
    </Animated.View>
  );
}

export function UnlockToast({ quests, onDone }) {
  if (!quests?.length) return null;
  return (
    <View pointerEvents="none" style={styles.toastLayer} key={quests.map(q => q.id).join('|')}>
      {quests.map((q, i) => (
        <OneUnlock key={q.id} quest={q} delay={i * TOAST_GAP} onEnd={i === quests.length - 1 ? onDone : undefined} />
      ))}
    </View>
  );
}

export const styles = StyleSheet.create({
  pressed: { opacity: 0.72, transform: [{ scale: 0.985 }] },

  secHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, marginBottom: 2 },
  secTag: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 999, paddingLeft: 7, paddingRight: 12, paddingVertical: 5 },
  secLabel: { fontFamily: F.round, fontSize: 11.5, letterSpacing: 2 },
  secRail: { flex: 1, height: 2, borderRadius: 1 },
  secCount: { fontFamily: F.round, fontSize: 12, color: P.muted },

  tag: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, alignSelf: 'flex-start' },
  tagText: { fontFamily: F.round, fontSize: 9.5, letterSpacing: 1.5 },

  ladderRow: { flexDirection: 'row', alignItems: 'center' },
  coin: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: P.lock, backgroundColor: P.bg, alignItems: 'center', justifyContent: 'center' },
  coinNow: { width: 36, height: 36, borderRadius: 18, borderWidth: 2.5 },
  coinText: { fontFamily: F.round, fontSize: 10, color: P.muted },
  coinTextNow: { fontFamily: F.roundHeavy, fontSize: 14 },
  seg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: P.lock, marginHorizontal: 3, overflow: 'hidden' },
  segFill: { height: '100%', borderRadius: 2 },

  toastLayer: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 24 },
  toast: {
    width: '100%', maxWidth: 420, alignItems: 'center',
    backgroundColor: 'rgba(7,13,26,0.97)', borderWidth: 1.5, borderColor: P.gold, borderRadius: 28,
    paddingVertical: 16, paddingHorizontal: 20, gap: 4,
  },
  toastLead: { fontFamily: F.round, fontSize: 11, letterSpacing: 3, color: P.cream },
  toastName: { fontFamily: F.roundHeavy, fontSize: 22, letterSpacing: 1, color: P.gold, textAlign: 'center' },
});
