import { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { BRANCHES, questById, questState, slotFor, nodePoints, questPoints } from '../lib/skillLibrary';
import { useSkillDraft } from '../lib/skillDraft';
import { P, glow, fmt, KIND_TINT, TagHead, Tag, UnlockToast } from '../components/SkillParts';
import { ProgressRing } from '../components/RankBadge';
import SkillQuestChart from '../components/SkillQuestChart';
import { requirementStatus } from '../components/SkillShop';

// ─── ONE SKILL, FULL SCREEN (admin-only route `SkillQuest`, DRAFT) ───────────
// Every square in the skill screens opens here — like the live quest page.
// params: { questId, playerId? }
//   no player       → catalog: the path, what it needs, where it leads, guide
//   player, not his → SHOP: REQUIRES ✓/✕ + progress; START once every strength
//                     requirement is met — the player's own call. It goes LIVE in
//                     a free slot (slotFor); slots full → pick one to SWAP OUT
//                     (that one moves to ARCHIVED).
//   player, his     → the node chart, ONE TAP per node (done ⇄ undone) — also
//                     while ARCHIVED (you improve even when not training it).
//                     LIVE → ARCHIVE or RETURN TO SHOP; ARCHIVED → RESUME or
//                     RETURN TO SHOP. Steps are always kept.
//                     All steps done → ACCOMPLISHED, the slot frees itself.
// LOOK (Gal, 2026-11-30): the onboarding look — a HERO (progress ring n/N, status,
// points plate styled by completion), round panels and pills, Rubik, kind tints.
// THE GUIDE is the slot for the coach's full write-up per skill (instructions,
// cues, variations, video) — content comes with the library editor.

export default function SkillQuestScreen({ navigation, route }) {
  const { questId, playerId, coach = false } = route.params ?? {};
  const quest = questById(questId);
  const draft = useSkillDraft(playerId);
  const { done, loadout, loading, error } = draft;
  const [armed, setArmed] = useState(null);   // 'archive' | 'shop' — two-tap confirm

  useEffect(() => navigation.addListener('focus', () => { if (playerId) draft.reload(); }), [navigation, playerId, draft.reload]);

  if (!quest) return null;
  const player = !!playerId;
  const owned = player && loadout.has(quest.id);
  const archived = owned && loadout.get(quest.id) === 'archived';
  const reqs = requirementStatus(quest, done);
  const ready = reqs.every(r => r.met);
  const st = questState(quest, done);
  const branch = BRANCHES[quest.branch];
  const tint = KIND_TINT[quest.kind] ?? P.ice;
  const earned = quest.nodes.filter(n => done.has(n.id)).reduce((a, n) => a + nodePoints(n), 0);
  const maxPts = questPoints(quest);
  const open = (id) => navigation.push('SkillQuest', { questId: id, playerId });

  // Maxed counts even if never started (onboarding placed it) — nothing to START.
  const mastered = player && st.state === 'done';
  const isLive = owned && !archived;   // finished-but-live stays until archived
  const plan = player && !isLive ? slotFor(quest, draft.slots) : { ok: true };

  const status = !player ? null
    : mastered ? 'ACCOMPLISHED ✓'
    : owned ? `${archived ? 'ARCHIVED · ' : ''}${st.count} OF ${st.total} STEPS`
    : ready ? 'READY TO START' : 'LOCKED';

  const confirm = (key, run) => { if (armed !== key) { setArmed(key); return; } setArmed(null); run(); };

  // START / RESUME: straight in when a slot is free; otherwise pick a live
  // quest to swap out (it moves to ARCHIVED).
  const goLive = (verb) => plan.ok ? (
    <Pressable
      onPress={() => draft.activate(quest.id)}
      style={({ pressed }) => [styles.cta, styles.ctaOn, glow(P.ice, 14, 0.45), pressed && { opacity: 0.8 }]}
    >
      <Text style={[styles.ctaText, { color: P.bg }]}>{verb === 'start' ? 'START THIS SKILL' : 'RESUME THIS QUEST'}</Text>
    </Pressable>
  ) : (
    <View style={styles.swapBox}>
      <Text style={styles.swapLead}>Your slots are full — {verb === 'start' ? 'start it' : 'resume it'} in place of:</Text>
      <View style={styles.chips}>
        {plan.swap.map(x => (
          <Pressable key={x.id} onPress={() => draft.activate(quest.id, x.id)} style={({ pressed }) => [styles.chip, pressed && { opacity: 0.7 }]}>
            <Text style={styles.chipText}>⇄ {x.name}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.swapNote}>The one you swap out moves to ARCHIVED, steps kept.</Text>
    </View>
  );

  // THE GUIDE — one small pill (coach: + to write it; player: coming soon). It
  // sits IN the top row when that row's middle is empty (Gal, 2026-11-30).
  const guidePill = coach || !player ? (
    <Pressable style={({ pressed }) => [styles.guidePill, styles.guideAdd, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.guideText, { color: P.accent }]}>＋ WRITE THE GUIDE</Text>
    </Pressable>
  ) : (
    <View style={styles.guidePill}><Text style={styles.guideText}>GUIDE · COMING SOON</Text></View>
  );
  const startShown = !owned && player && !mastered && plan.ok;
  const guideInRow = !startShown && !(!owned && reqs.length > 0) && !archived;

  return (
    <ScreenFrame fill>
      <View style={{ flex: 1 }}>
        <ScreenHeader
          title={quest.name}
          onBack={() => navigation.goBack()}
        />

        {loading ? <ActivityIndicator color={P.ice} style={{ marginTop: 40 }} /> : (
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
            {error && <Text style={styles.error}>{error}</Text>}

            {/* ONE LINE (Gal, 2026-11-30): steps ring · the action (START) or
                what it still needs (requirement chips; none shown when it's open)
                · points plate. */}
            <View style={[styles.hero, mastered && styles.heroFull, glow(mastered ? P.ice : tint, 18, mastered ? 0.5 : 0.2)]}>
              <ProgressRing size={56} width={5} pct={player ? st.count / st.total : 0} color={mastered ? P.ice : tint}>
                <Text style={styles.heroCount}>{player ? st.count : 0}<Text style={styles.heroOf}>/{st.total}</Text></Text>
              </ProgressRing>
              <View style={styles.mid}>
                {/* INDEPENDENCE (Gal, 2026-11-30): the player starts ANY quest — they
                    judge what they're capable of. Requirements are a recommendation. */}
                {!owned && player && !mastered && plan.ok ? (
                  <Pressable onPress={() => draft.activate(quest.id)}
                    style={({ pressed }) => [styles.cta, styles.ctaOn, { alignSelf: 'stretch' }, glow(P.ice, 14, 0.45), pressed && { opacity: 0.8 }]}>
                    <Text style={[styles.ctaText, { color: P.bg }]}>START</Text>
                  </Pressable>
                ) : !owned && reqs.length > 0 ? (
                  <View style={styles.reqChips}>
                    {reqs.map((r, ri) => <View key={ri} style={styles.reqOneLine}>{r.options.map((o, j) => (
                      <Pressable key={o.node.id} onPress={() => open(o.quest.id)}
                        style={({ pressed }) => [styles.reqChip, player && o.met && styles.reqChipOk, pressed && { opacity: 0.7 }]}>
                        <Text style={[styles.reqChipText, player && o.met && { color: P.ice }]} numberOfLines={1}>
                          {j > 0 ? 'or ' : ''}{player ? (o.met ? '✓ ' : '') : ''}{o.node.name.toUpperCase()}{player && !o.met ? `  ${o.have}/${o.need}` : ''}
                        </Text>
                      </Pressable>
                    ))}</View>)}
                  </View>
                ) : archived ? (
                  <Text style={styles.statusText}>ARCHIVED</Text>
                ) : guidePill}
              </View>
              <View style={[styles.score, mastered && [styles.scoreFull, glow(P.ice, 14, 0.6)], !earned && styles.scoreNone]}>
                <Text style={[styles.scoreBig, mastered && { color: P.bg }, !earned && { color: P.muted }]}>{fmt(earned)}</Text>
                <Text style={[styles.scoreMax, mastered && { color: P.bg }]}>{mastered ? 'MAXED' : `of ${fmt(maxPts)}`}</Text>
              </View>
            </View>

            {/* Not met yet → still startable. The requirements show ONCE: here only
                when START holds the top row (otherwise they are already up there). */}
            {startShown && !ready && (
              <View style={styles.recWrap}>
                <View style={styles.reqChips}>
                  {reqs.map((r, ri) => <View key={ri} style={styles.reqOneLine}>{r.options.map((o, j) => (
                      <Pressable key={o.node.id} onPress={() => open(o.quest.id)}
                        style={({ pressed }) => [styles.reqChip, player && o.met && styles.reqChipOk, pressed && { opacity: 0.7 }]}>
                        <Text style={[styles.reqChipText, player && o.met && { color: P.ice }]} numberOfLines={1}>
                          {j > 0 ? 'or ' : ''}{player ? (o.met ? '✓ ' : '') : ''}{o.node.name.toUpperCase()}{player && !o.met ? `  ${o.have}/${o.need}` : ''}
                        </Text>
                      </Pressable>
                    ))}</View>)}
                </View>
              </View>
            )}
            {/* Slots full → pick one to swap out. */}
            {!owned && player && !mastered && !plan.ok && goLive('start')}

            {/* THE GUIDE — below only when the top row's middle is taken. */}
            {!guideInRow && guidePill}

            <Text style={[styles.pathLabel, { color: tint }]}>{owned ? 'YOUR PATH' : 'THE PATH'}</Text>
            <SkillQuestChart quest={quest} done={done} testing={owned || mastered} onStep={draft.setLevel} large />



            {owned && !mastered && archived && goLive('resume')}

            {/* LIVE → ARCHIVE (a finished one → ACCOMPLISHED); unfinished → RETURN
                TO SHOP too. Two taps each. */}
            {owned && (isLive || !mastered) && (
              <View style={styles.manage}>
                {isLive && (
                  <Pressable
                    onPress={() => confirm('archive', () => draft.archive(quest.id))}
                    style={({ pressed }) => [styles.returnBtn, armed === 'archive' && styles.returnBtnArmed, pressed && { opacity: 0.8 }]}
                  >
                    <Text style={[styles.returnText, armed === 'archive' && { color: P.ice }]}>
                      {armed === 'archive' ? 'TAP AGAIN TO ARCHIVE' : 'ARCHIVE'}
                    </Text>
                  </Pressable>
                )}
                {!mastered && <Pressable
                  onPress={() => confirm('shop', () => draft.remove(quest.id))}
                  style={({ pressed }) => [styles.returnBtn, armed === 'shop' && styles.returnBtnArmed, pressed && { opacity: 0.8 }]}
                >
                  <Text style={[styles.returnText, armed === 'shop' && { color: P.ice }]}>
                    {armed === 'shop' ? 'TAP AGAIN TO RETURN IT' : 'RETURN TO SHOP'}
                  </Text>
                </Pressable>}
              </View>
            )}
          </ScrollView>
        )}

        <UnlockToast quests={draft.unlocked} onDone={draft.clearUnlocked} />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 16, paddingBottom: 120, gap: 14 },
  error: { fontFamily: F.roundSemi, fontSize: 13, color: '#FF8A9B' },

  hero: {
    flexDirection: 'row', alignItems: 'center', gap: 12, alignSelf: 'center', width: '100%', maxWidth: 560,
    backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingLeft: 8, paddingRight: 8, paddingVertical: 8,
  },
  recWrap: { alignItems: 'center', gap: 6, alignSelf: 'center', width: '100%', maxWidth: 560 },
  recLabel: { fontFamily: F.round, fontSize: 10, letterSpacing: 2.5, color: P.muted },
  mid: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  reqChips: { gap: 6, alignItems: 'center' },   // one requirement per line
  reqOneLine: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  reqChip: { borderWidth: 1, borderColor: P.lock, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#060B16' },
  reqChipOk: { borderColor: P.ice + '88', backgroundColor: 'rgba(158,231,255,0.08)' },
  reqChipText: { fontFamily: F.round, fontSize: 11, letterSpacing: 0.8, color: P.soft },
  guidePill: { alignSelf: 'center', borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 7 },
  pathLabel: { fontFamily: F.round, fontSize: 11.5, letterSpacing: 3, textAlign: 'center', marginTop: 4 },
  heroFull: { borderColor: P.ice, backgroundColor: '#0A1A2E' },
  heroCount: { fontFamily: F.roundHeavy, fontSize: 18, color: P.text },
  heroOf: { fontFamily: F.roundSemi, fontSize: 11, color: P.soft },
  statusText: { fontFamily: F.round, fontSize: 12.5, letterSpacing: 1.5, color: P.soft },
  score: { alignItems: 'center', justifyContent: 'center', minWidth: 64, height: 56, paddingHorizontal: 12, borderRadius: 28, borderWidth: 1, borderColor: P.border, backgroundColor: '#060B16' },
  scoreFull: { backgroundColor: P.ice, borderColor: P.ice },
  scoreNone: { borderStyle: 'dashed' },
  scoreBig: { fontFamily: F.roundHeavy, fontSize: 22, lineHeight: 26, color: P.text },
  scoreMax: { fontFamily: F.roundSemi, fontSize: 10.5, letterSpacing: 1, color: P.soft },

  panel: { backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 26, padding: 16, gap: 10, alignSelf: 'center', width: '100%', maxWidth: 560 },
  label: { fontFamily: F.round, fontSize: 11, letterSpacing: 3, color: P.muted },
  reqLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  markDot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: P.lock, alignItems: 'center', justifyContent: 'center' },
  markOk: { backgroundColor: P.ice, borderColor: P.ice },
  mark: { fontFamily: F.round, fontSize: 11 },
  ok: { color: P.ice },
  no: { color: P.muted },
  reqRow: { flex: 1, fontFamily: F.roundSemi, fontSize: 14, color: P.text, lineHeight: 20 },
  reqStrong: { fontFamily: F.round, letterSpacing: 0.5, color: P.ice },
  reqSoft: { fontFamily: F.roundSemi, color: P.soft },
  cta: { alignItems: 'center', borderWidth: 1.5, borderColor: P.lock, borderRadius: 999, paddingVertical: 12, paddingHorizontal: 14 },
  ctaOn: { borderColor: P.ice, backgroundColor: P.ice },
  ctaText: { fontFamily: F.round, fontSize: 14, letterSpacing: 2, color: P.soft, textAlign: 'center' },

  coachBtn: { alignSelf: 'center', paddingVertical: 6 },
  coachText: { fontFamily: F.roundSemi, fontSize: 11, letterSpacing: 1.5, color: P.accent, textDecorationLine: 'underline' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  chip: { borderWidth: 1.2, borderColor: P.ice, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: P.accent + '1A' },
  chipText: { fontFamily: F.round, fontSize: 12, letterSpacing: 1, color: P.ice },

  guide: { backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 26, padding: 16, alignSelf: 'center', width: '100%', maxWidth: 560 },
  guideAdd: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderStyle: 'dashed' },
  guidePlus: { fontFamily: F.round, fontSize: 28, lineHeight: 32, color: P.accent },
  guideNone: { fontFamily: F.round, fontSize: 12, letterSpacing: 3, color: P.muted, textAlign: 'center' },
  guideText: { fontFamily: F.round, fontSize: 10.5, letterSpacing: 2, color: P.muted },

  manage: { flexDirection: 'row', justifyContent: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10 },
  swapBox: { gap: 10, marginTop: 6, alignItems: 'center' },
  swapLead: { fontFamily: F.roundSemi, fontSize: 14, color: P.text, textAlign: 'center' },
  swapNote: { fontFamily: F.roundSemi, fontSize: 12, color: P.muted, textAlign: 'center' },
  returnBtn: { alignSelf: 'center', borderWidth: 1, borderColor: P.border, backgroundColor: P.panel, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 20 },
  returnBtnArmed: { borderColor: P.ice, backgroundColor: P.accent + '1A' },
  returnText: { fontFamily: F.round, fontSize: 12, letterSpacing: 2, color: P.soft, textAlign: 'center' },
});
