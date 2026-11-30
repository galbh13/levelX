import { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { F } from '../constants/fonts';
import { BRANCHES, QUESTS, questById, questState, laddersOf, nodePoints, questPoints } from '../lib/skillLibrary';
import { P, KIND_TINT, glow, fitName } from './SkillParts';
import { ProgressRing } from './RankBadge';

// ─── SKILL SHOP — the player's squares: aisles, tiles, requirement checks ────
// Used by SkillPreviewScreen (MY QUESTS + SKILL SHOP tabs).
//
// AISLES put everything on ONE page, no branch tabs: the three strength
// branches side by side in the STRENGTH aisle, and FUNCTION broken into its own
// aisles (LEGS · CORE · MOBILITY · FLEXIBILITY) so a player shopping for legs
// finds legs.
//
// In the shop a skill costs nothing — it DEMANDS its requirements (strength,
// not coach approval). A tile is READY when every requirement is met; the
// player starts it themselves on its full screen (SkillQuestScreen).

export const AISLES = [
  { key: 'strength', label: 'STRENGTH', sections: [
    { key: 'pull', label: 'PULL', glyph: BRANCHES.pull.glyph, match: q => q.branch === 'pull' },
    { key: 'push', label: 'PUSH', glyph: BRANCHES.push.glyph, match: q => q.branch === 'push' },
    { key: 'balance', label: 'BALANCE', glyph: BRANCHES.balance.glyph, match: q => q.branch === 'balance' },
  ] },
  { key: 'function', label: 'FUNCTION', sections: BRANCHES.function.groups.map(g => ({
    key: g.key, label: g.label, glyph: BRANCHES.function.glyph, match: q => q.branch === 'function' && q.group === g.key,
  })) },
];

// Every requirement of a quest, checked against `done`:
// [{ met, options: [{ quest, node, met, have, need }] }] — `have/need` = steps
// done in that node's ladder vs. the step the requirement sits on.
export function requirementStatus(quest, done) {
  return quest.requires.map(r => {
    const options = (r.any ?? [r]).map(o => {
      const rq = questById(o.quest);
      const ladder = laddersOf(rq).find(l => l.nodes.some(n => n.name === o.at));
      const need = ladder.nodes.findIndex(n => n.name === o.at) + 1;
      const have = Math.min(need, ladder.nodes.filter(n => done.has(n.id)).length);
      const node = ladder.nodes[need - 1];
      return { quest: rq, node, met: done.has(node.id), have, need };
    });
    return { met: options.some(o => o.met), options };
  });
}

export const isReady = (quest, done) => requirementStatus(quest, done).every(r => r.met);

// Quests whose requirements point at this one — "LEADS TO".
export const leadsTo = (quest) =>
  QUESTS.filter(x => x.id !== quest.id && x.requires.some(r => (r.any ?? [r]).some(o => o.quest === quest.id)));

// A ROUND card (Gal, 2026-11-30 — the onboarding look): a progress ring in
// the middle (mine: steps n/N · shop: points earned/potential), the name under it,
// one short foot line (shop: READY shows none; LOCKED names what it needs —
// Gal 2026-11-30). The border carries the KIND tint (MAIN ice · SUPER
// violet · SIDE steel); a finished quest is LIT ice; locked is dim.
// `mode`: 'mine' (owned quest) or 'shop' (ready / n of m requirements).
export function SkillTile({ quest, done, mode, selected, size, onPress }) {
  const st = questState(quest, done);
  const ready = mode === 'shop' && isReady(quest, done);
  const reqs = mode === 'shop' ? requirementStatus(quest, done) : null;
  const metCount = reqs?.filter(r => r.met).length ?? 0;
  const tint = KIND_TINT[quest.kind] ?? P.ice;

  let foot, tone, n, N;
  if (mode === 'mine') {
    tone = st.state === 'done' ? 'done' : st.state === 'locked' ? 'locked' : 'live';
    foot = st.state === 'done' ? 'COMPLETE' : st.state === 'locked' ? 'LOCKED' : st.state === 'active' ? 'IN PROGRESS' : 'START';
    n = st.count; N = st.total;
  } else {
    tone = ready ? 'live' : 'locked';
    foot = ready ? null : reqs.filter(r => !r.met)
      .map(r => r.options.map(o => o.node.name.toUpperCase()).join(' or ')).join('\n');   // one requirement per line (Gal, 2026-11-30)
    n = quest.nodes.filter(x => done.has(x.id)).reduce((a, x) => a + nodePoints(x), 0);
    N = questPoints(quest);
  }
  const ring = Math.max(34, Math.round(size * 0.3));
  const lit = tone === 'done';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile, { width: size, height: size, borderColor: tone === 'locked' ? P.lock : tint + (lit ? 'FF' : '99') },
        lit && styles.tileDone,
        (selected || lit || (tone === 'live' && mode === 'shop')) && glow(lit ? P.ice : tint, 14, selected ? 0.6 : 0.3),
        selected && { borderColor: P.ice, borderWidth: 2 },
        pressed && { opacity: 0.8, transform: [{ scale: 0.97 }] },
      ]}
    >
      {quest.kind !== 'main' && (
        <Text style={[styles.kind, { color: tone === 'locked' ? P.muted : tint }]}>{quest.kind.toUpperCase()}</Text>
      )}
      <ProgressRing size={ring} width={Math.max(3, ring * 0.09)} pct={N ? n / N : 0}
        color={lit ? P.ice : tone === 'locked' ? P.accent : tint}>
        <Text style={[styles.ringText, { fontSize: Math.max(10, ring * 0.27) }, lit && { color: P.ice }, tone === 'locked' && { color: P.soft }]}>
          {lit ? '✓' : mode === 'shop' ? <>{n}<Text style={styles.ringOf}>/{N}</Text></> : `${n}/${N}`}
        </Text>
      </ProgressRing>
      <Text style={[styles.name, { fontSize: fitName(quest.name, size - 20, size > 150 ? 15 : 12.5, 0.4) }, tone === 'locked' && { color: P.soft }, lit && { color: P.ice }]} numberOfLines={2}>
        {quest.name}
      </Text>
      {foot && <Text style={[styles.foot, tone !== 'locked' && { color: lit ? P.ice : tint }]} numberOfLines={3}>{foot}</Text>}
    </Pressable>
  );
}

// A square grid that sizes itself to the width it gets (2 columns on a narrow
// phone … 6 on a computer).
// `columns(W)` overrides the column count (the fixed slot frame uses it).
export function TileGrid({ render, columns }) {
  const [W, setW] = useState(0);
  const GAP = 10;
  // 3 across on any phone; a wide (computer) screen fits more, squares >= 160.
  const cols = W && columns ? columns(W) : W ? (W < 600 ? 3 : Math.min(6, Math.floor((W + GAP) / (160 + GAP)))) : 0;
  const size = cols ? Math.floor((W - GAP * (cols - 1)) / cols) : 0;
  return (
    <View onLayout={e => setW(Math.floor(e.nativeEvent.layout.width))} style={styles.grid}>
      {size > 0 && render(size)}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    backgroundColor: P.panel, borderWidth: 1.5, borderRadius: 26, paddingHorizontal: 8, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center', gap: 6,
  },
  tileDone: { backgroundColor: 'rgba(158,231,255,0.08)' },
  kind: { position: 'absolute', top: 9, fontFamily: F.round, fontSize: 8.5, letterSpacing: 2 },
  ringText: { fontFamily: F.round, color: P.text },
  ringOf: { fontFamily: F.roundSemi, fontSize: 9, color: P.soft },
  name: { fontFamily: F.round, letterSpacing: 0.4, color: P.text, textAlign: 'center' },
  foot: { fontFamily: F.roundSemi, fontSize: 9.5, letterSpacing: 1.2, color: P.muted, textAlign: 'center' },
});
