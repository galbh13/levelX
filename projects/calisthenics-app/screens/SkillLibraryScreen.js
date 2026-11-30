import { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { supabase } from '../lib/supabase';
import { BRANCHES, BRANCH_ORDER, QUESTS, requirementsOf, questState } from '../lib/skillLibrary';
import { useSkillDraft } from '../lib/skillDraft';
import { isReady } from '../components/SkillShop';
import { P, glow, KIND_TINT, TagHead, Tag, UnlockToast } from '../components/SkillParts';
import { ProgressRing } from '../components/RankBadge';

// ─── SKILL LIBRARY — the coach's catalog (admin, DRAFT) ──────────────────────
// AdminDashboard → SKILL LIBRARY. A WORK list, not a game screen: search, two
// filter rows (branch · main/side), and one compact row per skill — name, kind,
// steps, what opens it. Tap a row → SkillQuestScreen (coach), where the guide
// "+" and (later) the editor live.
//   • TESTING ON a player → each row also shows that player's state
//     (LIVE / ARCHIVED / DONE / READY / LOCKED) and OPEN … SKILLS PAGE shows
//     exactly what the player sees.
// Test data lives in the admin-only skill_draft_* tables (lib/skillDraft.js).
// LOOK (Gal, 2026-11-30): the onboarding look — framed round rows, Rubik, kind
// tints, pill chips and search.
// Ranks are rebuilt later — lib/power.js is draft logic nothing renders now.

const KINDS = [['all', 'ALL'], ['main', 'MAIN'], ['super', 'SUPER'], ['side', 'SIDE']];

// "15 PUSH-UPS" / "HANGING L-SIT 20 SEC or PARALLETTES L-SIT 20 SEC" / "—"
const needsText = (q) => {
  const reqs = requirementsOf(q);
  if (!reqs.length) return 'open from the start';
  return 'needs ' + reqs.map(opts => opts.map(o => o.nodeName.toUpperCase()).join(' or ')).join(' + ');
};

export default function SkillLibraryScreen({ navigation }) {
  const [players, setPlayers] = useState([]);
  const [playerId, setPlayerId] = useState(null);
  const [picking, setPicking] = useState(false);
  const [search, setSearch] = useState('');
  const [branch, setBranch] = useState(null);     // null = all
  const [kind, setKind] = useState('all');

  const draft = useSkillDraft(playerId);
  const { done, loadout, loading, error } = draft;
  const testing = !!playerId;
  const player = players.find(p => p.id === playerId) ?? null;

  // Players + yourself (test on your own account first).
  useEffect(() => {
    (async () => {
      const { data: { user } = {} } = await supabase.auth.getUser();
      const { data } = await supabase.from('profiles').select('id, full_name, email, role')
        .or(`role.eq.player${user ? `,id.eq.${user.id}` : ''}`)
        .order('full_name', { ascending: true });
      const list = (data ?? []).map(p => ({
        id: p.id,
        name: p.id === user?.id ? 'ME' : (p.full_name || p.email || 'PLAYER').toUpperCase(),
      }));
      list.sort((a, b) => (a.name === 'ME' ? -1 : b.name === 'ME' ? 1 : 0));
      setPlayers(list);
    })();
  }, []);

  // Coming back from a skill / the player's page: state may have changed.
  useEffect(() => navigation.addListener('focus', () => { if (playerId) draft.reload(); }), [navigation, playerId, draft.reload]);

  const who = player?.name === 'ME' ? 'MY' : player ? `${player.name}'S` : '';
  const term = search.trim().toLowerCase();
  const shown = useMemo(() => QUESTS.filter(q =>
    (!branch || q.branch === branch) &&
    (kind === 'all' || q.kind === kind) &&
    (!term || q.name.toLowerCase().includes(term) || q.nodes.some(n => n.name.toLowerCase().includes(term)))
  ), [branch, kind, term]);

  // The test player's state for a row.
  const stateOf = (q) => {
    if (!testing) return null;
    const st = questState(q, done).state;
    if (loadout.has(q.id)) {
      if (st === 'done') return ['DONE', P.accent];
      return loadout.get(q.id) === 'archived' ? ['ARCHIVED', P.soft] : ['LIVE', P.ice];
    }
    return isReady(q, done) ? ['READY', P.ice] : ['LOCKED', P.muted];
  };

  const chip = (on, label, onPress) => (
    <Pressable key={label} onPress={onPress} style={[styles.chip, on && styles.chipOn]}>
      <Text style={[styles.chipText, on && { color: P.ice }]}>{label}</Text>
    </Pressable>
  );

  const groups = BRANCH_ORDER.filter(k => !branch || k === branch)
    .map(k => ({ k, qs: shown.filter(q => q.branch === k) }))
    .filter(g => g.qs.length);

  return (
    <ScreenFrame fill>
      <View style={{ flex: 1 }}>
        <ScreenHeader title="SKILL LIBRARY" subtitle="DRAFT · ADMIN ONLY" onBack={() => navigation.goBack()} />

        {/* Who we are testing on */}
        <View style={styles.top}>
          <Pressable onPress={() => setPicking(!picking)} style={({ pressed }) => [styles.testBar, testing && [glow(P.ice, 10, 0.35), { borderColor: P.ice }], pressed && styles.pressed]}>
            <Text style={styles.testLabel}>TESTING ON</Text>
            <Text style={[styles.testName, !testing && { color: P.soft }]} numberOfLines={1}>{player ? player.name : 'NOBODY'}</Text>
            {loading ? <ActivityIndicator size="small" color={P.ice} /> : <Text style={styles.chev}>{picking ? '▴' : '▾'}</Text>}
          </Pressable>
          {picking && (
            <ScrollView style={styles.pickList} nestedScrollEnabled>
              {[{ id: null, name: 'NOBODY' }, ...players].map(p => (
                <Pressable key={p.id ?? 'none'} onPress={() => { setPlayerId(p.id); setPicking(false); }}
                  style={({ pressed }) => [styles.pickRow, pressed && styles.pressed]}>
                  <Text style={[styles.pickText, p.id === playerId && { color: P.ice }]}>{p.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {testing && !picking && (
            <Pressable
              onPress={() => navigation.navigate('SkillPreview', { playerId, name: player?.name })}
              style={({ pressed }) => [styles.openPage, pressed && styles.pressed]}
            >
              <Text style={styles.openPageText}>OPEN {who} SKILLS PAGE</Text>
            </Pressable>
          )}
          {error && <Text style={styles.error}>{error}</Text>}

          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search a skill or a step…"
            placeholderTextColor={P.muted}
            style={styles.search}
          />
          <View style={styles.chips}>
            {chip(!branch, 'ALL', () => setBranch(null))}
            {BRANCH_ORDER.map(k => chip(branch === k, BRANCHES[k].label, () => setBranch(k)))}
          </View>
          <View style={styles.chips}>
            {KINDS.map(([k, label]) => chip(kind === k, label, () => setKind(k)))}
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {groups.length === 0 && <Text style={styles.note}>No skill matches.</Text>}
          {groups.map(({ k, qs }) => (
            <View key={k} style={styles.group}>
              <TagHead label={BRANCHES[k].label} count={qs.length} color={P.accent} />
              {qs.map(q => {
                const s = stateOf(q);
                const tint = KIND_TINT[q.kind] ?? P.ice;
                const st = testing ? questState(q, done) : null;
                return (
                  <Pressable
                    key={q.id}
                    onPress={() => navigation.navigate('SkillQuest', { questId: q.id, playerId, coach: true })}
                    style={({ pressed }) => [styles.row, { borderColor: tint + '44' }, pressed && styles.pressed]}
                  >
                    <ProgressRing size={40} width={3.5} pct={st ? st.count / st.total : 0} color={tint}>
                      <Text style={styles.ringText}>{st ? `${st.count}/${st.total}` : q.nodes.length}</Text>
                    </ProgressRing>
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={styles.nameRow}>
                        <Text style={styles.name} numberOfLines={1}>{q.name}</Text>
                        {q.kind !== 'main' && <Tag label={q.kind.toUpperCase()} color={tint} />}
                      </View>
                      <Text style={styles.meta} numberOfLines={1}>
                        {q.nodes.length} steps
                        {q.group ? `  ·  ${BRANCHES.function.groups.find(g => g.key === q.group)?.label.toLowerCase()}` : ''}
                        {'  ·  '}{needsText(q)}
                      </Text>
                    </View>
                    {s && <Tag label={s[0]} color={s[1]} />}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>

        <UnlockToast quests={draft.unlocked} onDone={draft.clearUnlocked} />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.75, transform: [{ scale: 0.985 }] },
  top: { paddingHorizontal: 16, gap: 10, marginBottom: 12 },
  body: { paddingHorizontal: 16, paddingBottom: 120, gap: 18 },
  note: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft, marginTop: 6, textAlign: 'center' },
  chev: { fontFamily: F.round, fontSize: 16, color: P.ice },

  testBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11,
  },
  testLabel: { fontFamily: F.round, fontSize: 10.5, letterSpacing: 2.5, color: P.muted },
  testName: { flex: 1, fontFamily: F.round, fontSize: 14, letterSpacing: 1.5, color: P.ice },
  pickList: { maxHeight: 260, backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 22 },
  pickRow: { paddingHorizontal: 18, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#0E1E33' },
  pickText: { fontFamily: F.roundSemi, fontSize: 14, letterSpacing: 1, color: P.text },
  openPage: { alignItems: 'center', backgroundColor: P.ice, borderRadius: 999, paddingVertical: 11 },
  openPageText: { fontFamily: F.round, fontSize: 13, letterSpacing: 2, color: P.bg },
  error: { fontFamily: F.roundSemi, fontSize: 13, color: '#FF8A9B', lineHeight: 18 },

  search: {
    fontFamily: F.roundSemi, fontSize: 14, color: P.text, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 11,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: P.border, backgroundColor: P.panel },
  chipOn: { borderColor: P.ice, backgroundColor: P.accent + '26' },
  chipText: { fontFamily: F.round, fontSize: 11.5, letterSpacing: 1.5, color: P.muted },

  group: { gap: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: P.panel,
    borderWidth: 1, borderRadius: 22, paddingLeft: 10, paddingRight: 14, paddingVertical: 9,
  },
  ringText: { fontFamily: F.round, fontSize: 10.5, color: P.soft },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flexShrink: 1, fontFamily: F.round, fontSize: 15, letterSpacing: 0.5, color: P.text },
  meta: { fontFamily: F.roundSemi, fontSize: 12, color: P.soft },
});
