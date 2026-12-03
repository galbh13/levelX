import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput, Animated, Easing } from 'react-native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import PillButton from '../components/PillButton';
import { supabase } from '../lib/supabase';
import { BRANCHES, BRANCH_ORDER, QUESTS, laddersOf, nodePoints, questPoints, pruneDone } from '../lib/skillLibrary';
import { computePower, RANKS } from '../lib/power';
import { useSkillDraft } from '../lib/skillDraft';
import { P, glow, RankLadder } from '../components/SkillParts';
import SkillQuestChart from '../components/SkillQuestChart';
import RankBadge, { ProgressRing, rankColor } from '../components/RankBadge';

// ─── SKILL ONBOARDING — place a player on the new ranking (admin, DRAFT) ─────
// AdminDashboard → ONBOARDING. Round, game-like (Gal, 2026-11-29: no squares,
// no sharp Cinzel letters).
//   • ROSTER — search + a PODIUM for the top 3 + one framed row per player, each
//     wearing a RankBadge (tier-coloured orb, ring = progress to the next rank).
//   • PLAYER — a hero (big rank orb, points, to-next, specialty), sticky branch
//     pills, then one row per quest (progress ring + where they are). A finished
//     quest is LIT. Tap a quest → a centred popup with the quest's NODE CHART
//     (SkillQuestChart, `free`): tap a step = the player is AT it (it + below +
//     what it branches from / merges, chainFor; above undone); tap the top done
//     step = back one. Requirements ignored — the coach records what they can do.
// The popup is an in-screen overlay, not <Modal> (a Modal escapes ScaledRoot).
// Writes the throw-away skill_draft_progress table (lib/skillDraft.js).

// Every node id a step needs done along with it (itself, below it, its parents).
function chainFor(quest, track, index) {
  const ladders = laddersOf(quest);
  const byTrack = Object.fromEntries(ladders.map(l => [l.track, l]));
  const out = new Set();
  const walk = (t, i) => {
    const l = byTrack[t];
    l.nodes.slice(0, i + 1).forEach(n => out.add(n.id));
    if (l.from) walk(l.from[0], byTrack[l.from[0]].nodes.findIndex(n => n.name === l.from[1]));
    if (l.after) l.after.forEach(k => walk(k, byTrack[k].nodes.length - 1));
  };
  walk(track, index);
  return [...out];
}

function placeAt(quest, l, i, done, setMany) {
  const count = l.nodes.filter(x => done.has(x.id)).length;
  if (i === count - 1) { setMany([], [l.nodes[i].id]); return; }       // step back one
  const keep = new Set(chainFor(quest, l.track, i));
  const add = [...keep].filter(id => !done.has(id));
  const drop = l.nodes.slice(i + 1).map(x => x.id).filter(id => done.has(id));
  setMany(add, drop);
}

const fmt = (n) => n.toLocaleString('en-US');
const questStats = (quest, done) => {
  const doneNodes = quest.nodes.filter(n => done.has(n.id));
  const earned = doneNodes.reduce((s, n) => s + nodePoints(n), 0);
  const max = questPoints(quest);
  // "Where they are": the last done step of the deepest ladder reached.
  let at = null;
  for (const l of laddersOf(quest)) {
    const c = l.nodes.filter(x => done.has(x.id)).length;
    if (c) at = l.nodes[c - 1].name;
  }
  return { count: doneNodes.length, total: quest.nodes.length, earned, max, full: earned === max, at };
};

// ── Popup: the quest's node chart ──────────────────────────────────────────
// Structure (Gal, 2026-11-29): a progress RING with the % is the header's
// anchor; beside it the branch · kind, the name, where they are and the points;
// a round ✕ in the corner; the chart (capsule steps); a footer with CLEAR · the
// step count · MAX OUT, so a whole quest is one tap either way.
function QuestPopup({ quest, done, setMany, onClose }) {
  const st = questStats(quest, done);
  const pct = st.max ? st.earned / st.max : 0;
  const ids = quest.nodes.map(n => n.id);
  return (
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <View style={[styles.pop, st.full && styles.popFull, glow(P.ice, 26, st.full ? 0.55 : 0.25)]}>
        <Pressable onPress={onClose} hitSlop={10} style={({ pressed }) => [styles.popX, pressed && styles.pressed]}>
          <Text style={styles.popXText}>✕</Text>
        </Pressable>

        <View style={styles.popHead}>
          <ProgressRing size={68} width={6} pct={pct} color={P.ice}>
            <Text style={styles.popPct}>{st.count}<Text style={styles.popPctSign}>/{st.total}</Text></Text>
          </ProgressRing>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.popTitle} numberOfLines={2}>{quest.name}</Text>
            {!st.full && (
              <Text style={styles.popSub} numberOfLines={1}>{st.at ? `Now: ${st.at}` : 'Not started'}</Text>
            )}
          </View>
          {/* Points — styled by how far along: none → muted, part → white,
              maxed → a lit ice plate. */}
          <View style={[styles.score, st.full && [styles.scoreFull, glow(P.ice, 14, 0.6)], !st.earned && styles.scoreNone]}>
            <Text style={[styles.scoreBig, st.full && { color: P.bg }, !st.earned && { color: P.muted }]}>{fmt(st.earned)}</Text>
            <Text style={[styles.scoreMax, st.full && { color: P.bg }]}>{st.full ? 'MAXED' : `of ${fmt(st.max)}`}</Text>
          </View>
        </View>

        <View style={styles.popRule} />
        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingVertical: 4 }} showsVerticalScrollIndicator={false}>
          <SkillQuestChart quest={quest} done={done} testing free
            onNode={(l, i) => placeAt(quest, l, i, done, setMany)} />
        </ScrollView>
        <View style={styles.popRule} />

        <View style={styles.popFoot}>
          <Pressable disabled={!st.count} onPress={() => setMany([], ids)}
            style={({ pressed }) => [styles.footBtn, !st.count && { opacity: 0.35 }, pressed && styles.pressed]}>
            <Text style={styles.footText}>CLEAR</Text>
          </Pressable>
          <Pressable disabled={st.full} onPress={() => setMany(ids, [])}
            style={({ pressed }) => [styles.footBtn, styles.footMax, st.full && { opacity: 0.35 }, pressed && styles.pressed]}>
            <Text style={[styles.footText, { color: P.bg }]}>MAX OUT</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

// ── Branch pill ─────────────────────────────────────────────────────────────
// A mastered branch (100%) is only a quietly different card — ice border, soft
// ice tint, full ice bar. No animation (Gal, 2026-11-30: "it's just the onboarding").
function BranchPill({ k, b, on, onPress }) {
  const full = b.pct >= 1;
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [styles.pill, full && styles.pillFull, on && [styles.pillOn, glow(P.ice, 12, 0.45)], pressed && styles.pressed]}>
      <Text style={[styles.pillLabel, (on || full) && { color: P.ice }]} numberOfLines={1}>{BRANCHES[k].label}</Text>
      <Text style={[styles.pillPts, (on || full) && { color: P.text }]}>{fmt(b.points)}</Text>
      <View style={styles.pillBar}><View style={[styles.pillFill, (on || full) && { backgroundColor: P.ice }, { width: `${Math.round(b.pct * 100)}%` }]} /></View>
    </Pressable>
  );
}

// ── One quest row ──────────────────────────────────────────────────────────
function QuestRow({ quest, done, onOpen }) {
  const st = questStats(quest, done);
  return (
    <Pressable onPress={onOpen}
      style={({ pressed }) => [styles.quest, st.full && [styles.questFull, glow(P.ice, 16, 0.5)], pressed && styles.pressed]}>
      <ProgressRing size={44} pct={st.count / st.total} color={st.full ? P.ice : P.accent}>
        <Text style={[styles.ringText, st.full && { color: P.ice }]}>{st.full ? '✓' : `${st.count}/${st.total}`}</Text>
      </ProgressRing>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={[styles.questName, (st.count > 0) && { color: P.text }, st.full && { color: P.ice }]} numberOfLines={1}>{quest.name}</Text>
        {!st.full && (
          <Text style={[styles.questAt, !st.at && { color: P.muted }]} numberOfLines={1}>{st.at || 'Not started'}</Text>
        )}
      </View>
      <Text style={[styles.questPts, !st.earned && { color: P.muted }]}>{fmt(st.earned)}</Text>
    </Pressable>
  );
}

// ── Specialist crest — right side of the hero (Gal, 2026-11-30: the chip
// under the points was crowded). The branch big, SPECIALIST small, in the
// rank colour on a soft tinted round plate.
function SpecCrest({ branch, color }) {
  return (
    <View style={[styles.crest, { borderColor: color + '88', backgroundColor: color + '14' }, glow(color, 16, 0.35)]}>
      <Text style={[styles.crestKick, { color }]}>SPECIALIST</Text>
      <Text style={styles.crestMain}>{BRANCHES[branch].label}</Text>
      <View style={[styles.crestBar, { backgroundColor: color }]} />
    </View>
  );
}

// ── Quest section head — a tinted tag (MAIN ice, SUPER violet, SIDE steel)
// with a tiny ring of how many quests in it are maxed, then a fading rail.
const SECTION_TINT = { 'MAIN QUESTS': P.ice, 'SUPER QUEST': '#C9A8FF', 'SIDE QUESTS': '#A9C1DE' };
function SectionHead({ label, quests, done }) {
  const c = SECTION_TINT[label] ?? P.ice;
  const full = quests.filter(q => questStats(q, done).full).length;
  return (
    <View style={styles.secHead}>
      <View style={[styles.secTag, { borderColor: c + '77', backgroundColor: c + '12' }]}>
        <ProgressRing size={16} width={2.5} pct={full / quests.length} color={c} />
        <Text style={[styles.secLabel, { color: c }]}>{label}</Text>
      </View>
      <View style={[styles.secRail, { backgroundColor: c + '33' }]} />
      <Text style={[styles.secCount, full === quests.length && { color: c }]}>{full}/{quests.length}</Text>
    </View>
  );
}

// ── Roster pieces ──────────────────────────────────────────────────────────
// TOP 3: a wide CHAMPION card for #1, then #2 and #3 side by side.
function Champion({ p, pw, onPress }) {
  const c = pw.total ? rankColor(pw.rank.key) : P.muted;
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [styles.champ, { borderColor: c + '99' }, glow(c, 22, pw.total ? 0.45 : 0), p.me && { borderColor: P.ice }, pressed && styles.pressed]}>
      <Text style={[styles.champPlace, { color: c }]}>1</Text>
      <RankBadge rank={pw.rank.key} pct={pw.pct} size={72} dim={!pw.total} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.champTag}>TOP PLAYER</Text>
        <Text style={styles.champName} numberOfLines={1}>{p.name}</Text>
        <Text style={[styles.rowSub, { color: c }]} numberOfLines={1}>{pw.total ? pw.subtitle : 'Not onboarded'}</Text>
      </View>
      <Text style={[styles.champPts, { color: pw.total ? P.text : P.muted }]}>{fmt(pw.total)}</Text>
    </Pressable>
  );
}

function RunnerUp({ p, pw, onPress }) {
  const c = pw.total ? rankColor(pw.rank.key) : P.muted;
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [styles.runner, { borderColor: c + '66' }, p.me && { borderColor: P.ice }, pressed && styles.pressed]}>
      <Text style={[styles.runnerPlace, { color: pw.total ? c : P.soft }]}>{p.place}</Text>
      <RankBadge rank={pw.rank.key} pct={pw.pct} size={54} dim={!pw.total} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.runnerName} numberOfLines={1}>{p.name}</Text>
        <Text style={[styles.runnerPts, { color: pw.total ? P.text : P.muted }]}>{fmt(pw.total)}</Text>
      </View>
    </Pressable>
  );
}

function RosterRow({ p, pw, onPress }) {
  const c = pw.total ? rankColor(pw.rank.key) : P.muted;
  return (
    <Pressable onPress={onPress}
      style={({ pressed }) => [styles.row, p.me && [styles.rowMe, glow(P.ice, 14, 0.35)], pressed && styles.pressed]}>
      <Text style={styles.place}>{p.place}</Text>
      <RankBadge rank={pw.rank.key} pct={pw.pct} size={48} dim={!pw.total} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.rowName} numberOfLines={1}>{p.name}</Text>
        <Text style={[styles.rowSub, { color: pw.total ? c : P.muted }]} numberOfLines={1}>
          {pw.total ? pw.subtitle : 'Not onboarded'}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Text style={[styles.rowPts, { color: pw.total ? P.text : P.muted }]}>{fmt(pw.total)}</Text>
        <Text style={styles.rowNext}>{pw.next ? `${fmt(pw.toNext)} to ${pw.next.key}` : 'TOP'}</Text>
      </View>
    </Pressable>
  );
}

export default function SkillOnboardingScreen({ navigation, route }) {
  // Opened from a player's ONBOARDING checklist (Manage Player) → straight onto
  // that player; BACK then returns to the hub, not the roster.
  const directId = route?.params?.playerId ?? null;
  const [players, setPlayers] = useState([]);
  const [totals, setTotals] = useState({});
  const [rosterLoading, setRosterLoading] = useState(true);
  const [playerId, setPlayerId] = useState(directId);
  const [branch, setBranch] = useState('pull');
  const [query, setQuery] = useState('');
  const [openQuest, setOpenQuest] = useState(null);

  const draft = useSkillDraft(playerId);
  const { done, loading, error, setMany } = draft;
  const player = players.find(p => p.id === playerId) ?? null;
  const power = useMemo(() => computePower(done), [done]);

  const loadRoster = useCallback(async () => {
    setRosterLoading(true);
    const { data: { user } = {} } = await supabase.auth.getUser();
    const [{ data: profs }, { data: prog }] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, role').eq('role', 'player'),
      supabase.from('skill_draft_progress').select('player_id, node_id'),
    ]);
    const sets = {};
    (prog ?? []).forEach(r => {
      if (!sets[r.player_id]) sets[r.player_id] = new Set();
      sets[r.player_id].add(r.node_id);
    });
    const t = {};
    const roster = (profs ?? []).filter(p => p.id !== user?.id);
    roster.forEach(p => { t[p.id] = computePower(pruneDone(sets[p.id] ?? new Set())); });
    setTotals(t);
    setPlayers(roster.map(p => ({
      id: p.id,
      name: (p.full_name || p.email || 'PLAYER').toUpperCase(),
    })));
    setRosterLoading(false);
  }, []);
  useEffect(() => { loadRoster(); }, [loadRoster]);

  const open = (id) => { setPlayerId(id); setBranch('pull'); setOpenQuest(null); };
  const back = () => {
    if (playerId && !directId) { setPlayerId(null); setOpenQuest(null); loadRoster(); }
    else navigation.goBack();
  };

  // ── ROSTER ────────────────────────────────────────────────────────────────
  if (!playerId) {
    const empty = computePower(new Set());
    const ranked = [...players].sort((a, b) =>
      (totals[b.id]?.total ?? 0) - (totals[a.id]?.total ?? 0) || (a.me ? -1 : b.me ? 1 : a.name.localeCompare(b.name)))
      .map((p, i) => ({ ...p, place: i + 1 }));
    const q = query.trim().toUpperCase();
    const searching = !!q;
    const podium = !searching && ranked.length >= 3 ? ranked.slice(0, 3) : [];
    const list = searching ? ranked.filter(p => p.name.includes(q)) : ranked.slice(podium.length);
    const pw = (p) => totals[p.id] ?? empty;

    return (
      <ScreenFrame fill>
        <View style={{ flex: 1 }}>
          <ScreenHeader title="ONBOARDING" onBack={back} />
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.search}>
              <Text style={styles.searchIcon}>⌕</Text>
              <TextInput value={query} onChangeText={setQuery} placeholder="Search player" placeholderTextColor={P.muted}
                style={styles.searchInput} autoCorrect={false} autoCapitalize="none" />
              {!!query && <Pressable onPress={() => setQuery('')} hitSlop={10}><Text style={styles.searchClear}>✕</Text></Pressable>}
            </View>

            {rosterLoading ? <ActivityIndicator color={P.ice} style={{ marginTop: 30 }} /> : (
              <>
                {podium.length > 0 && (
                  <View style={{ gap: 10 }}>
                    <Champion p={podium[0]} pw={pw(podium[0])} onPress={() => open(podium[0].id)} />
                    <View style={styles.runners}>
                      {podium.slice(1).map(p => <RunnerUp key={p.id} p={p} pw={pw(p)} onPress={() => open(p.id)} />)}
                    </View>
                    {list.length > 0 && <View style={styles.divider} />}
                  </View>
                )}
                {!list.length && searching && <Text style={styles.empty}>No player matches</Text>}
                {list.map(p => <RosterRow key={p.id} p={p} pw={pw(p)} onPress={() => open(p.id)} />)}
              </>
            )}
          </ScrollView>
        </View>
      </ScreenFrame>
    );
  }

  // ── PLAYER ────────────────────────────────────────────────────────────────
  const quests = QUESTS.filter(q => q.branch === branch);
  const mains = quests.filter(q => q.kind === 'main');
  const supers = quests.filter(q => q.kind === 'super');
  const sides = quests.filter(q => q.kind === 'side');
  const rc = power.total ? rankColor(power.rank.key) : P.muted;

  return (
    <ScreenFrame fill>
      <View style={{ flex: 1 }}>
        <ScreenHeader
          title={player?.name ?? 'PLAYER'}
          onBack={back}
          right={
            // Nutrition is part of onboarding: set this player's targets
            // (calculator included) without leaving the flow.
            <PillButton label="NUTRITION" tone="#3BE8A0" size="sm"
              onPress={() => navigation.navigate('Nutrition', { studentId: playerId })} />
          }
        />

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} stickyHeaderIndices={[1]}>
          {/* HERO — the rank orb */}
          <View style={[styles.hero, glow(P.ice, 18, 0.2)]}>
            <View style={styles.heroTop}>
              <RankBadge rank={power.rank.key} pct={power.pct} size={96} dim={!power.total} />
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[styles.heroLabel, { color: rc }]}>RANK {power.rank.key}</Text>
                <Text style={styles.heroPts}>{fmt(power.total)} <Text style={styles.heroUnit}>pts</Text></Text>
                {loading ? <ActivityIndicator size="small" color={P.ice} style={{ alignSelf: 'flex-start' }} /> : (
                  <Text style={styles.heroNext}>
                    {power.next ? <><Text style={{ color: rc }}>{fmt(power.toNext)}</Text> to rank {power.next.key}</> : 'Top rank reached'}
                  </Text>
                )}
                {!power.specialty && !loading && <Text style={styles.heroHint}>Tap a quest to place them</Text>}
              </View>
              {power.specialty && <SpecCrest branch={power.specialty.branch} color={rc} />}
            </View>
            <RankLadder power={power} />
          </View>

          {/* Branch pills (sticky) */}
          <View style={styles.stickyWrap}>
            <View style={styles.pills}>
              {BRANCH_ORDER.map(k => {
                const b = power.branches[k];
                return <BranchPill key={k} k={k} b={b} on={branch === k} onPress={() => setBranch(k)} />;
              })}
            </View>
            {error && <Text style={styles.error}>{error}</Text>}
          </View>

          {[['MAIN QUESTS', mains], ['SUPER QUEST', supers], ['SIDE QUESTS', sides]].filter(([, qs]) => qs.length).map(([label, qs]) => (
            <View key={label} style={styles.section}>
              <SectionHead label={label} quests={qs} done={done} />
              {qs.map(q => <QuestRow key={q.id} quest={q} done={done} onOpen={() => setOpenQuest(q)} />)}
            </View>
          ))}
        </ScrollView>

        {openQuest && <QuestPopup quest={openQuest} done={done} setMany={setMany} onClose={() => setOpenQuest(null)} />}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.78 },
  body: { paddingHorizontal: 16, paddingBottom: 140, gap: 12 },
  kicker: { fontFamily: F.roundSemi, fontSize: 13, letterSpacing: 2, color: P.accent, marginLeft: 6 },
  error: { fontFamily: F.body, fontSize: 13, color: '#FF8A9B', lineHeight: 18, marginTop: 8 },
  empty: { fontFamily: F.roundSemi, fontSize: 14, color: P.muted, textAlign: 'center', marginTop: 20 },

  // search
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, borderRadius: 23,
    backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, paddingHorizontal: 18,
  },
  searchIcon: { fontSize: 20, color: P.accent, marginTop: -2 },
  searchInput: { flex: 1, fontFamily: F.body, fontSize: 15, color: P.text, outlineStyle: 'none' },
  searchClear: { fontSize: 14, color: P.soft },

  // top 3
  champ: {
    flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: P.panel,
    borderWidth: 1.5, borderRadius: 26, paddingLeft: 18, paddingRight: 18, paddingVertical: 14, marginTop: 4,
  },
  champPlace: { fontFamily: F.roundHeavy, fontSize: 34, width: 26, textAlign: 'center' },
  champTag: { fontFamily: F.roundSemi, fontSize: 10.5, letterSpacing: 2, color: P.soft },
  champName: { fontFamily: F.round, fontSize: 18, letterSpacing: 0.5, color: P.text },
  champPts: { fontFamily: F.roundHeavy, fontSize: 22 },
  runners: { flexDirection: 'row', gap: 10 },
  runner: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: P.panel,
    borderWidth: 1, borderRadius: 22, paddingVertical: 10, paddingLeft: 14, paddingRight: 12,
  },
  runnerPlace: { fontFamily: F.roundHeavy, fontSize: 26, width: 22, textAlign: 'center' },
  runnerName: { fontFamily: F.round, fontSize: 14, color: P.text },
  runnerPts: { fontFamily: F.round, fontSize: 15 },
  divider: { height: 1, backgroundColor: P.border, marginVertical: 4, marginHorizontal: 20 },

  // roster rows — every row framed; ME is ice
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 22, paddingLeft: 12, paddingRight: 16, paddingVertical: 10,
  },
  rowMe: { borderColor: P.ice },
  place: { fontFamily: F.round, fontSize: 14, color: P.muted, width: 20, textAlign: 'center' },
  rowName: { fontFamily: F.roundSemi, fontSize: 16, letterSpacing: 0.5, color: P.text },
  rowSub: { fontFamily: F.roundSemi, fontSize: 11.5, letterSpacing: 1 },
  rowPts: { fontFamily: F.round, fontSize: 18 },
  rowNext: { fontFamily: F.roundSemi, fontSize: 11, color: P.soft },

  // hero
  hero: {
    gap: 18, backgroundColor: P.panel, borderWidth: 1, borderColor: P.border,
    borderRadius: 28, paddingVertical: 18, paddingHorizontal: 18, marginTop: 4,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  heroLabel: { fontFamily: F.round, fontSize: 12, letterSpacing: 2.5 },
  heroPts: { fontFamily: F.roundHeavy, fontSize: 30, color: P.text },
  heroUnit: { fontFamily: F.roundSemi, fontSize: 15, color: P.soft },
  heroNext: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft },
  heroHint: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft },
  crest: {
    alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderRadius: 24,
    paddingHorizontal: 16, paddingVertical: 12, minWidth: 104, gap: 3, alignSelf: 'center',
  },
  crestKick: { fontFamily: F.round, fontSize: 9.5, letterSpacing: 2.5 },
  crestMain: { fontFamily: F.roundHeavy, fontSize: 24, letterSpacing: 1.5, color: P.text },
  crestBar: { width: 26, height: 3, borderRadius: 2, marginTop: 2, opacity: 0.9 },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6, marginBottom: 2 },
  secTag: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 999, paddingLeft: 7, paddingRight: 12, paddingVertical: 5 },
  secLabel: { fontFamily: F.round, fontSize: 11.5, letterSpacing: 2 },
  secRail: { flex: 1, height: 2, borderRadius: 1 },
  secCount: { fontFamily: F.round, fontSize: 12, color: P.muted },
  chip: { alignSelf: 'flex-start', borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: '#060B16', marginTop: 2 },
  chipText: { fontFamily: F.roundSemi, fontSize: 11.5, letterSpacing: 1, color: P.text },

  // branch pills
  stickyWrap: { backgroundColor: P.bg, paddingVertical: 8 },
  pills: { flexDirection: 'row', gap: 8 },
  pill: { flex: 1, overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: P.border, backgroundColor: P.panel, paddingVertical: 9, paddingHorizontal: 10, gap: 4, alignItems: 'center' },
  pillOn: { borderColor: P.ice, backgroundColor: '#0A1A2E' },
  pillFull: { borderColor: P.ice + '88', backgroundColor: 'rgba(158,231,255,0.08)' },

  pillLabel: { fontFamily: F.roundSemi, fontSize: 11, letterSpacing: 1, color: P.muted },
  pillPts: { fontFamily: F.round, fontSize: 16, color: P.soft },
  pillBar: { alignSelf: 'stretch', height: 4, borderRadius: 2, backgroundColor: P.lock, overflow: 'hidden' },
  pillFill: { height: '100%', borderRadius: 2, backgroundColor: P.accent },

  // quests
  section: { gap: 8, marginTop: 4 },
  quest: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 22, paddingLeft: 10, paddingRight: 16, paddingVertical: 9,
  },
  questFull: { borderColor: P.ice, backgroundColor: 'rgba(158,231,255,0.08)' },
  ringText: { fontFamily: F.round, fontSize: 11, color: P.soft },
  questName: { fontFamily: F.roundSemi, fontSize: 15, letterSpacing: 0.6, color: P.soft },
  questAt: { fontFamily: F.bodyMed, fontSize: 12, color: P.accent },
  questPts: { fontFamily: F.round, fontSize: 16, color: P.ice },

  // popup
  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(2,5,12,0.8)', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 },
  pop: {
    width: '100%', maxWidth: 480, maxHeight: '90%', backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 30, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 14, gap: 12,
  },
  popFull: { borderColor: P.ice },
  popX: {
    position: 'absolute', top: 14, right: 14, zIndex: 3, width: 32, height: 32, borderRadius: 16,
    borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16', alignItems: 'center', justifyContent: 'center',
  },
  popXText: { fontSize: 13, color: P.soft },
  popHead: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingRight: 46 },
  popPct: { fontFamily: F.roundHeavy, fontSize: 18, color: P.text },
  popPctSign: { fontFamily: F.roundSemi, fontSize: 11, color: P.soft },
  score: {
    alignItems: 'center', minWidth: 74, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 18, borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16',
  },
  scoreFull: { backgroundColor: P.ice, borderColor: P.ice },
  scoreNone: { borderStyle: 'dashed' },
  scoreBig: { fontFamily: F.roundHeavy, fontSize: 22, lineHeight: 26, color: P.text },
  scoreMax: { fontFamily: F.roundSemi, fontSize: 10.5, letterSpacing: 1, color: P.soft },
  popTitle: { fontFamily: F.round, fontSize: 19, letterSpacing: 0.6, color: P.text },
  popSub: { fontFamily: F.roundSemi, fontSize: 12, color: P.ice },
  popPts: { fontFamily: F.roundSemi, fontSize: 12, color: P.muted },
  popRule: { height: 1, backgroundColor: P.border, marginHorizontal: 4 },
  popFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  footBtn: { borderRadius: 999, borderWidth: 1, borderColor: P.border, paddingHorizontal: 16, paddingVertical: 8 },
  footMax: { backgroundColor: P.ice, borderColor: P.ice },
  footText: { fontFamily: F.round, fontSize: 12, letterSpacing: 1.5, color: P.soft },
});
