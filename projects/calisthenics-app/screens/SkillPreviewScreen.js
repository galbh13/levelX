import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Pressable, Modal } from 'react-native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { QUESTS, BRANCHES, FOCUS_SLOTS, questState } from '../lib/skillLibrary';
import { useSkillDraft } from '../lib/skillDraft';
import { supabase } from '../lib/supabase';
import { P, glow, fmt, fitName, KIND_TINT, TagHead, RankLadder } from '../components/SkillParts';
import RankBadge, { ProgressRing, rankColor } from '../components/RankBadge';
import { AISLES, SkillTile, TileGrid, isReady } from '../components/SkillShop';
import { computePower, RANKS } from '../lib/power';
import { useTourTarget } from '../lib/tourTargets';

// ─── SKILLS — the player's page, PREVIEW (admin-only route `SkillPreview`) ───
// Opened from SkillLibraryScreen → "OPEN … SKILLS PAGE" or from a player's
// current skills page → "◆ NEW SKILLS PAGE".
//
// MY QUESTS is a FIXED QUEST LOG of 4 slots for anything — main, side, function
// (lib/skillLibrary.js → arrangeSlots). An empty slot is a dashed "＋" square →
// the shop, showing only what he can start right now.
// Fewer live quests = a sharper focus; empty slots are fine.
// Maxed-out quests live in the ACCOMPLISHED pop-up (name-only lit squares, Gal
// 2026-11-30), unfinished set-aside ones in ARCHIVED
// (still trainable, resumable) — so the page never floods with squares.
//
// THE SYSTEM TALKS BACK: the header line under SKILLS names the player's focus
// from how many quests are live (HYPER FOCUS … FULL LOAD). FOCUS_STATES below
// holds each title + a feedback line (line not shown yet).
//
// SKILL SHOP — every skill the player doesn't own. Costs nothing, DEMANDS its
// strength requirements; MAIN / SIDE switch; aisles STRENGTH (PULL · PUSH ·
// BALANCE) and FUNCTION (LEGS · CORE · MOBILITY · FLEXIBILITY); READY first.
// Any square → SkillQuestScreen (full screen: START / chart / ARCHIVE / RESUME).

// LOOK (Gal, 2026-11-30): the onboarding look — round cards, Rubik, kind tints,
// tier-coloured rank orb. No squares, no corner brackets.

const slotCols = (W) => (W < 600 ? 2 : 4);

// The System's read on how many quests are live → [title, one-line feedback].
const FOCUS_STATES = [
  ['AWAITING ORDERS', 'No quest chosen. Pick one — the System locks on.'],
  ['HYPER FOCUS',     'One quest. Every rep goes to it — the fastest road there is.'],
  ['SUPER FOCUS',     'Two quests. Sharp, and still fast.'],
  ['SHARP FOCUS',     'Three quests. Strong balance of speed and range.'],
  ['FULL LOAD',       'Every slot taken. Archive what is not urgent.'],
];

export default function SkillPreviewScreen({ navigation, route }) {
  // Opened by the coach → route.params.playerId. As the PLAYER's own Skills tab
  // (new system, lib/skillSystem.js) there are no params: it's the signed-in user.
  const { playerId: paramId, name: nameParam } = route?.params ?? {};
  const [selfId, setSelfId] = useState(null);
  useEffect(() => {
    if (paramId) return;
    supabase.auth.getUser().then(({ data }) => setSelfId(data?.user?.id ?? null));
  }, [paramId]);
  const playerId = paramId ?? selfId;
  const isRoot = !paramId;
  const tourRankRef = useTourTarget('skills.rank');
  const tourLogRef = useTourTarget('skills.log');
  const tourShopRef = useTourTarget('skills.shop');
  const [name, setName] = useState(nameParam ?? null);
  useEffect(() => {
    if (name || !playerId) return;
    supabase.from('profiles').select('full_name, email').eq('id', playerId).maybeSingle()
      .then(({ data }) => setName((data?.full_name || data?.email || 'PLAYER').toUpperCase()));
  }, [playerId, name]);

  const draft = useSkillDraft(playerId);
  const { done, loadout, loading, error } = draft;
  const [tab, setTab] = useState('mine');
  const [kind, setKind] = useState('main');          // shop MAIN / SIDE switch
  const [slotPick, setSlotPick] = useState(null);    // shop filtered to one slot
  const [popup, setPopup] = useState(null);          // 'done' | 'archived' | null
  const scrollRef = useRef(null);

  // Back from a skill's full screen: it may have started / archived / ticked.
  useEffect(() => navigation.addListener('focus', () => draft.reload()), [navigation, draft.reload]);

  const owned = useMemo(() => QUESTS.filter(q => loadout.has(q.id)), [loadout]);
  // ACCOMPLISHED = finished AND archived by the player (a finished live quest
  // stays in its slot until he presses ARCHIVE).
  // ACCOMPLISHED also takes quests MAXED without ever being started — e.g. placed
  // by the coach in ONBOARDING (Gal, 2026-11-30). Partly-done ones stay in the
  // shop until the player decides.
  const accomplished = QUESTS.filter(q => questState(q, done).state === 'done' &&
    (!loadout.has(q.id) || loadout.get(q.id) === 'archived'));
  const archived = owned.filter(q => loadout.get(q.id) === 'archived' && questState(q, done).state !== 'done');
  const shop = useMemo(() => QUESTS.filter(q => !loadout.has(q.id) && questState(q, done).state !== 'done'), [loadout, done]);
  const S = draft.slots;
  const liveCount = S.focus.length;
  const readyCount = shop.filter(q => isReady(q, done)).length;

  const openQuest = (id) => navigation.navigate('SkillQuest', { questId: id, playerId });
  const goTab = (t) => { setTab(t); if (t === 'mine') setSlotPick(null); scrollRef.current?.scrollTo({ y: 0, animated: false }); };
  const fillSlot = (slotKey) => { setSlotPick(slotKey); goTab('shop'); };

  const readyFirst = (qs) => [...qs].sort((x, y) => Number(isReady(y, done)) - Number(isReady(x, done)));
  const grid = (qs, mode, columns) => (
    <TileGrid columns={columns} render={(size) => qs.map(q => (
      <SkillTile key={q.id} quest={q} done={done} mode={mode} size={size} onPress={() => openQuest(q.id)} />
    ))} />
  );
  const head = (title, count, color = P.ice) => <TagHead label={title} count={count} color={color} />;

  // One fixed slot: its live quest, or an empty "＋" square → the shop, startable only.
  const slotCard = (key, label, q, pick, size) => {
    if (!q) {
      return (
        <Pressable key={key} onPress={() => fillSlot(pick)} style={({ pressed }) => [styles.slot, styles.slotEmpty, { width: size, height: size }, pressed && styles.pressed]}>
          <View style={styles.plusDot}><Text style={styles.plus}>＋</Text></View>
          <Text style={styles.slotHint}>OPEN SLOT</Text>
        </Pressable>
      );
    }
    const st = questState(q, done);
    const tint = KIND_TINT[q.kind] ?? P.ice;
    const full = st.state === 'done';
    const ring = Math.round(size * 0.36);
    return (
      <Pressable key={key} onPress={() => openQuest(q.id)}
        style={({ pressed }) => [styles.slot, { width: size, height: size, borderColor: full ? P.ice : tint + 'AA' }, full && styles.slotFull, glow(full ? P.ice : tint, 16, full ? 0.5 : 0.3), pressed && styles.pressed]}>
        <Text style={[styles.slotLabel, { color: tint }]} numberOfLines={1}>{BRANCHES[q.branch].label}{q.kind !== 'main' ? ` · ${q.kind.toUpperCase()}` : ''}</Text>
        <ProgressRing size={ring} width={Math.max(4, ring * 0.08)} pct={st.count / st.total} color={full ? P.ice : tint}>
          <Text style={[styles.slotCount, { fontSize: ring * 0.26 }]}>{full ? '✓' : st.count}<Text style={styles.slotOf}>{full ? '' : `/${st.total}`}</Text></Text>
        </ProgressRing>
        <Text style={[styles.slotName, { fontSize: fitName(q.name, size - 32, size > 190 ? 17 : 14) }, full && { color: P.ice }]} numberOfLines={2}>{q.name}</Text>
      </Pressable>
    );
  };

  const foldBar = (key, label, qs) => qs.length > 0 && (
    <Pressable key={key} onPress={() => setPopup(key)} style={({ pressed }) => [styles.fold, pressed && styles.pressed]}>
      <Text style={styles.foldText}>{label}</Text>
      <View style={styles.foldBubble}><Text style={styles.foldCount}>{qs.length}</Text></View>
    </Pressable>
  );
  const popupList = popup === 'done' ? accomplished : popup === 'archived' ? archived : [];
  // RANK — total points (steps + finished-and-archived bonus), lib/power.js.
  const power = useMemo(() => computePower(done, new Set(accomplished.map(q => q.id))), [done, loadout]);
  const rc = power.total ? rankColor(power.rank.key) : P.muted;
  const [focusTitle] = FOCUS_STATES[Math.min(liveCount, FOCUS_STATES.length - 1)];

  const pickSlot = slotPick ? { match: () => true } : null;
  const shopKind = readyFirst(shop.filter(q => q.kind === kind));

  // The shop's aisles for a list of quests (STRENGTH / FUNCTION sections).
  const aisles = (list) => AISLES.map(aisle => {
    const secs = aisle.sections.map(sec => {
      const qs = list.filter(sec.match);
      return qs.length ? (
        <View key={`${aisle.key}:${sec.key}`} style={styles.section}>
          {head(sec.label, qs.length, KIND_TINT[kind] ?? P.ice)}
          {grid(qs, 'shop')}
        </View>
      ) : null;
    }).filter(Boolean);
    if (!secs.length) return null;
    return [
      <View key={`aisle-${aisle.key}`} style={styles.aisleHead}>
        <Text style={styles.aisleTitle}>{aisle.label}</Text>
      </View>,
      ...secs,
    ];
  });

  return (
    <ScreenFrame fill>
      <View style={{ flex: 1 }}>
        <ScreenHeader title="SKILLS" onBack={isRoot ? undefined : () => navigation.goBack()} />

        <View style={styles.tabs}>
          {[['mine', 'MY QUESTS'], ['shop', 'SKILL SHOP']].map(([k, label]) => (
            <Pressable key={k} ref={k === 'shop' ? tourShopRef : undefined} onPress={() => goTab(k)} style={[styles.tab, tab === k && [styles.tabOn, glow(P.ice, 12, 0.4)]]}>
              <Text style={[styles.tabText, tab === k && { color: P.bg }]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {loading ? (
          <ActivityIndicator color={P.ice} style={{ marginTop: 40 }} />
        ) : error ? (
          <Text style={[styles.note, { color: '#FF8A9B', paddingHorizontal: 16 }]}>{error}</Text>
        ) : (
          <ScrollView ref={scrollRef} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {tab === 'mine' ? (<>
              <Pressable ref={tourRankRef} onPress={() => setPopup('rank')} style={({ pressed }) => [styles.rank, glow(rc, 16, power.total ? 0.25 : 0), pressed && styles.pressed]}>
                <RankBadge rank={power.rank.key} pct={power.pct} size={64} dim={!power.total} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.rankKick, { color: rc }]}>RANK {power.rank.key}</Text>
                  <Text style={styles.rankPts}>{fmt(power.total)} <Text style={styles.rankUnit}>pts</Text></Text>
                  <Text style={styles.rankNext} numberOfLines={1}>
                    {power.next ? <><Text style={{ color: rc }}>{fmt(power.toNext)}</Text> to rank {power.next.key}</> : 'Top rank reached'}
                  </Text>
                </View>
                {power.specialty && (
                  <View style={[styles.crest, { borderColor: rc + '88', backgroundColor: rc + '14' }]}>
                    <Text style={[styles.crestKick, { color: rc }]}>SPECIALIST</Text>
                    <Text style={styles.crestMain}>{BRANCHES[power.specialty.branch].label}</Text>
                  </View>
                )}
              </Pressable>
              <View ref={tourLogRef} collapsable={false} style={styles.section}>
                {head('QUEST LOG', `${liveCount}/${FOCUS_SLOTS}`)}
                <TileGrid columns={slotCols} render={(size) =>
                  Array.from({ length: FOCUS_SLOTS }, (_, i) => slotCard(`slot${i}`, 'QUEST', S.focus[i], 'any', size))} />
              </View>
              <View style={styles.folds}>
                {foldBar('done', 'ACCOMPLISHED', accomplished)}
                {foldBar('archived', 'ARCHIVED', archived)}
              </View>
            </>) : pickSlot ? (<>
              <View style={[styles.pickBar, glow(P.ice, 10, 0.3)]}>
                <Text style={styles.pickText}>CHOOSE YOUR NEXT QUEST</Text>
                <Pressable onPress={() => setSlotPick(null)} hitSlop={10} style={styles.xBtn}><Text style={styles.xText}>✕</Text></Pressable>
              </View>
              {(() => {
                // Choosing for a slot shows EVERYTHING (ready first) — the player
                // decides what they're capable of (Gal, 2026-11-30).
                const qs = readyFirst(shop.filter(q => pickSlot.match(q)));
                return qs.length ? aisles(qs) : <Text style={styles.note}>Nothing you can start here yet — keep working your live quests, or check ARCHIVED.</Text>;
              })()}
            </>) : (<>
              <View style={styles.kinds}>
                {[['main', 'MAIN'], ['super', 'SUPER'], ['side', 'SIDE']].map(([k, label]) => {
                  const c = KIND_TINT[k];
                  return (
                    <Pressable key={k} onPress={() => setKind(k)} style={[styles.kind, kind === k && [{ backgroundColor: c + '22', borderColor: c }, glow(c, 10, 0.35)]]}>
                      <Text style={[styles.kindText, kind === k && { color: c }]}>{label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {aisles(shopKind)}
              {shopKind.length === 0 && <Text style={styles.note}>Nothing left here — you own them all.</Text>}
            </>)}
          </ScrollView>
        )}

        <Modal visible={!!popup} transparent animationType="fade" onRequestClose={() => setPopup(null)}>
          <View style={styles.scrim}>
            <View style={[styles.sheet, glow(P.ice, 18, 0.35)]}>
              <View style={styles.sheetHead}>
                <Text style={styles.sheetTitle}>{popup === 'rank' ? 'RANK' : popup === 'done' ? 'ACCOMPLISHED' : 'ARCHIVED'}</Text>
                <Pressable onPress={() => setPopup(null)} hitSlop={12} style={styles.xBtn}><Text style={styles.xText}>✕</Text></Pressable>
              </View>
              <ScrollView contentContainerStyle={{ paddingBottom: 6, gap: 18 }} showsVerticalScrollIndicator={false}>
                {popup === 'rank' ? (<>
                  <View style={styles.rankHero}>
                    <RankBadge rank={power.rank.key} pct={power.pct} size={112} dim={!power.total} />
                    <Text style={[styles.rankKick, { color: rc, marginTop: 10 }]}>RANK {power.rank.key}{power.specialty ? `  ·  ${power.subtitle}` : ''}</Text>
                    <Text style={styles.rankHeroPts}>{fmt(power.total)} <Text style={styles.rankUnit}>pts</Text></Text>
                    <Text style={styles.rankNext}>
                      {power.next ? <><Text style={{ color: rc }}>{fmt(power.toNext)}</Text> to rank {power.next.key}</> : 'Top rank reached'}
                    </Text>
                  </View>
                  <RankLadder power={power} />
                  <View style={{ gap: 8 }}>
                    {Object.values(power.branches).map(b => {
                      const full = b.pct >= 1;
                      return (
                        <View key={b.key} style={[styles.brRow, full && styles.brFull]}>
                          <Text style={[styles.brLabel, full && { color: P.ice }]}>{BRANCHES[b.key].label}</Text>
                          <View style={styles.brBar}><View style={[styles.brFill, full && { backgroundColor: P.ice }, { width: `${Math.round(b.pct * 100)}%` }]} /></View>
                          <Text style={[styles.brPts, full && { color: P.ice }]}>{fmt(b.points)}</Text>
                        </View>
                      );
                    })}
                  </View>
                </>) : (
                  <TileGrid render={(size) => popupList.map(q => {
                    // Plain squares (Gal, 2026-11-30): ACCOMPLISHED = just the name, lit;
                    // ARCHIVED = the name + "3 of 8 steps" + a thin bar. No rings.
                    const qs = questState(q, done);
                    const fin = qs.state === 'done';
                    return (
                      <Pressable key={q.id} onPress={() => { setPopup(null); openQuest(q.id); }}
                        style={({ pressed }) => [styles.archTile, { width: size, height: size }, fin && [styles.archTileDone, glow(P.ice, 12, 0.35)], pressed && styles.pressed]}>
                        <Text style={[styles.archName, { fontSize: fitName(q.name, size - 28, size > 150 ? 16 : 13) }, fin && { color: P.ice }]} numberOfLines={3}>{q.name}</Text>
                        {!fin && (
                          <View style={styles.archFoot}>
                            <Text style={styles.archSteps}>{qs.count} of {qs.total} steps</Text>
                            <View style={styles.archBar}><View style={[styles.archFill, { width: `${(qs.count / qs.total) * 100}%` }]} /></View>
                          </View>
                        )}
                      </Pressable>
                    );
                  })} />
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 120, gap: 16 },
  note: { fontFamily: F.roundSemi, fontSize: 14, color: P.soft, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },

  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 16, marginBottom: 14, padding: 4, borderRadius: 999, borderWidth: 1, borderColor: P.border, backgroundColor: P.panel },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 999 },
  tabOn: { backgroundColor: P.ice },
  tabText: { fontFamily: F.round, fontSize: 13, letterSpacing: 2, color: P.soft },
  focusTitle: { color: '#9EE7FF', letterSpacing: 5 },

  rank: {
    flexDirection: 'row', alignItems: 'center', gap: 16, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 28, paddingHorizontal: 16, paddingVertical: 14,
  },
  rankKick: { fontFamily: F.round, fontSize: 11.5, letterSpacing: 2.5 },
  rankPts: { fontFamily: F.roundHeavy, fontSize: 26, color: P.text },
  rankUnit: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft },
  rankNext: { fontFamily: F.roundSemi, fontSize: 12.5, color: P.soft },
  crest: { alignItems: 'center', borderWidth: 1.5, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8, gap: 1 },
  crestKick: { fontFamily: F.round, fontSize: 8, letterSpacing: 2 },
  crestMain: { fontFamily: F.roundHeavy, fontSize: 17, letterSpacing: 1, color: P.text },
  rankHero: { alignItems: 'center', gap: 4, paddingTop: 16 },
  rankHeroPts: { fontFamily: F.roundHeavy, fontSize: 34, color: P.text },
  brRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  brFull: { borderColor: P.ice + '88', backgroundColor: 'rgba(158,231,255,0.08)' },
  brLabel: { width: 74, fontFamily: F.round, fontSize: 11.5, letterSpacing: 1.5, color: P.soft },
  brBar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: P.lock, overflow: 'hidden' },
  brFill: { height: '100%', borderRadius: 3, backgroundColor: P.accent },
  brPts: { minWidth: 44, textAlign: 'right', fontFamily: F.round, fontSize: 14, color: P.text },

  folds: { flexDirection: 'row', gap: 10, marginTop: 4 },
  fold: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: P.panel,
    borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingLeft: 18, paddingRight: 8, paddingVertical: 8,
  },
  foldText: { flex: 1, fontFamily: F.round, fontSize: 12, letterSpacing: 2, color: P.soft },
  foldBubble: { minWidth: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(158,231,255,0.12)', borderWidth: 1, borderColor: P.ice + '66' },
  foldCount: { fontFamily: F.round, fontSize: 13, color: P.ice },

  scrim: { flex: 1, backgroundColor: 'rgba(2,5,12,0.82)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  sheet: { width: '100%', maxWidth: 520, maxHeight: '86%', backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 30, padding: 18, gap: 14 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontFamily: F.round, fontSize: 15, letterSpacing: 4, color: P.ice },
  xBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16', alignItems: 'center', justifyContent: 'center' },
  xText: { fontSize: 13, color: P.soft },

  section: { gap: 10 },
  archTile: { alignItems: 'center', justifyContent: 'center', padding: 12, backgroundColor: P.panel, borderWidth: 1.5, borderColor: P.border, borderRadius: 26 },
  archTileDone: { borderColor: P.ice, backgroundColor: 'rgba(158,231,255,0.08)' },
  archFoot: { alignSelf: 'stretch', alignItems: 'center', gap: 6, marginTop: 10 },
  archSteps: { fontFamily: F.roundSemi, fontSize: 11, color: P.soft },
  archBar: { alignSelf: 'stretch', height: 4, borderRadius: 2, backgroundColor: P.lock, overflow: 'hidden' },
  archFill: { height: '100%', borderRadius: 2, backgroundColor: P.accent },
  archName: { fontFamily: F.round, letterSpacing: 0.5, color: P.soft, textAlign: 'center' },

  slot: {
    backgroundColor: P.panel, borderWidth: 1.5, borderColor: P.ice, borderRadius: 30,
    padding: 14, alignItems: 'center', justifyContent: 'space-between',
  },
  slotFull: { backgroundColor: 'rgba(158,231,255,0.08)' },
  slotEmpty: { borderStyle: 'dashed', borderColor: P.border, justifyContent: 'center', gap: 10 },
  slotLabel: { fontFamily: F.round, fontSize: 10, letterSpacing: 2.5 },
  slotName: { fontFamily: F.round, letterSpacing: 0.5, color: P.text, textAlign: 'center' },
  slotCount: { fontFamily: F.roundHeavy, color: P.text },
  slotOf: { fontFamily: F.roundSemi, fontSize: 12, color: P.soft },
  plusDot: { width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: P.accent + '88', alignItems: 'center', justifyContent: 'center' },
  plus: { fontFamily: F.round, fontSize: 26, color: P.accent, lineHeight: 30 },
  slotHint: { fontFamily: F.round, fontSize: 10, letterSpacing: 2, color: P.muted },

  pickBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#0A1A2E',
    borderWidth: 1.5, borderColor: P.ice, borderRadius: 999, paddingLeft: 18, paddingRight: 6, paddingVertical: 6,
  },
  pickText: { fontFamily: F.round, fontSize: 13, letterSpacing: 2, color: P.ice },

  kinds: { flexDirection: 'row', gap: 6, borderWidth: 1, borderColor: P.border, backgroundColor: P.panel, borderRadius: 999, padding: 4 },
  kind: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: 'transparent' },
  kindText: { fontFamily: F.round, fontSize: 12, letterSpacing: 2.5, color: P.muted },

  aisleHead: { marginTop: 14, alignItems: 'center' },
  aisleTitle: { fontFamily: F.roundHeavy, fontSize: 22, letterSpacing: 6, color: P.text },
});
