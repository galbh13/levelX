import { useEffect, useMemo, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, TextInput, ActivityIndicator, Platform, Alert,
} from 'react-native';
import { F } from '../constants/fonts';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import { supabase } from '../lib/supabase';
import { useDesktopLayout } from '../constants/layout';
import { insertExercises, isNewType, WORKOUT_TYPES } from '../lib/workouts';
import TypeSkillPicker, { TypeSkillTag } from '../components/TypeSkillPicker';

// ─── WORKOUT BUILDER (admin, Gal 2026-11-30) ─────────────────────────────────
// Build a workout out of ready-made BLOCKS (gallery_blocks). Pick who it's for,
// name it, give it a TYPE · SKILL, then stack blocks and tune every exercise's
// sets × reps. Saving makes a FREE COPY: later edits to a block never change a
// workout already built from it.
//   • GIVE TO PLAYER  → a normal player workout (workouts + exercises rows)
//   • SAVE TO GALLERY → a library workout (gallery_example_workouts)
// Phone: one column with a WORKOUT / ADD BLOCKS switch. Computer: side by side.

const P = {
  bg: '#050912', panel: '#070D1A', deep: '#060B16', border: '#1A3A5C', lock: '#1A3050',
  ice: '#9EE7FF', accent: '#4A9EBF', text: '#E8F4FF', soft: '#7F9AB5', muted: '#4A6A8A',
};
const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;
const letterOf = (i) => (i < 26 ? String.fromCharCode(65 + i) : 'A' + String.fromCharCode(65 + i - 26));
const colorOf = (type) => WORKOUT_TYPES.find(t => t.k === type)?.color ?? P.ice;

function notify(msg) {
  if (Platform.OS === 'web') window.alert(msg); else Alert.alert('Builder', msg);
}

export default function WorkoutBuilderScreen({ navigation, route }) {
  const { wide } = useDesktopLayout();
  const [players, setPlayers] = useState([]);
  const [playerId, setPlayerId] = useState(route?.params?.studentId ?? null);
  const [picking, setPicking] = useState(false);
  const [pickQuery, setPickQuery] = useState('');
  const [name, setName] = useState('');
  const [tag, setTag] = useState({ type: 'pull', skill: null });
  const [blocks, setBlocks] = useState([]);           // the library
  const [stack, setStack] = useState([]);             // [{ _id, block, exercises: [...] }]
  const [filter, setFilter] = useState({ type: null, skill: null });
  const [search, setSearch] = useState('');
  const [pane, setPane] = useState('add');            // phone: 'build' | 'add'
  const [saving, setSaving] = useState(null);         // 'player' | 'gallery'
  const [error, setError] = useState(null);

  useEffect(() => {
    supabase.from('profiles').select('id, full_name, email').eq('role', 'player').order('full_name', { ascending: true })
      .then(({ data }) => setPlayers(data ?? []));
    supabase.from('gallery_blocks').select('*').order('name', { ascending: true })
      .then(({ data, error: e }) => {
        if (e) setError('Blocks need the new SQL — run supabase/migrations/20261130_types_skills_blocks.sql.');
        setBlocks(data ?? []);
      });
  }, []);

  const player = players.find(p => p.id === playerId) ?? null;
  const pickList = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    if (!q) return players;
    return players.filter(p => (p.full_name ?? '').toLowerCase().includes(q) || (p.email ?? '').toLowerCase().includes(q));
  }, [players, pickQuery]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return blocks.filter(b => (!filter.type || b.type_key === filter.type)
      && (!filter.skill || b.skill === filter.skill)
      && (!q || (b.name ?? '').toLowerCase().includes(q) || (b.exercises ?? []).some(e => (e.name ?? '').toLowerCase().includes(q))));
  }, [blocks, filter, search]);
  const usedCount = (id) => stack.filter(s => s.block.id === id).length;
  const exCount = stack.reduce((n, s) => n + s.exercises.length, 0);

  // ── stack ops ──
  const addBlock = (b) => {
    setStack(prev => [...prev, {
      _id: uid(), block: b,
      exercises: (b.exercises ?? []).map(e => ({ ...e, _id: uid(), sets: String(e.sets ?? ''), reps: String(e.reps ?? '') })),
    }]);
    if (!name.trim() && stack.length === 0) setName(b.name);
    if (stack.length === 0 && isNewType(b.type_key)) setTag({ type: b.type_key, skill: b.skill ?? null });
  };
  const move = (i, d) => setStack(prev => {
    const j = i + d; if (j < 0 || j >= prev.length) return prev;
    const n = [...prev]; [n[i], n[j]] = [n[j], n[i]]; return n;
  });
  const drop = (i) => setStack(prev => prev.filter((_, k) => k !== i));
  const setEx = (si, ei, field, v) => setStack(prev => prev.map((s, k) => k !== si ? s
    : { ...s, exercises: s.exercises.map((e, m) => m !== ei ? e : { ...e, [field]: v }) }));
  const dropEx = (si, ei) => setStack(prev => prev.map((s, k) => k !== si ? s
    : { ...s, exercises: s.exercises.filter((_, m) => m !== ei) }));

  // Flatten the stack into exercise rows. A superset inside a block stays a
  // superset; groups never leak between blocks (each block gets its own range).
  const flat = () => stack.flatMap((s, si) => s.exercises.map(e => ({
    name: e.name, gallery_id: e.gallery_id ?? null, variation: e.variation ?? null,
    sets: (e.sets ?? '').trim() || '3', reps: (e.reps ?? '').trim() || '—', rest: e.rest ?? null,
    superset_group: e.superset_group != null ? si * 100 + Number(e.superset_group) : null,
  })));

  const check = () => {
    if (!name.trim()) return 'Give the workout a name.';
    if (!stack.length || !exCount) return 'Add at least one block.';
    if (!tag.type) return 'Pick a TYPE.';
    return null;
  };

  async function giveToPlayer() {
    const why = check() || (!playerId ? 'Pick the player first.' : null);
    if (why) { notify(why); return; }
    setSaving('player');
    const { data: { user } = {} } = await supabase.auth.getUser();
    const { data: w, error: e1 } = await supabase.from('workouts').insert({
      title: name.trim().toUpperCase(), purpose: '', assigned_to: playerId, created_by: user?.id,
      category: tag.type, branches: null,
    }).select().single();
    if (e1) { setSaving(null); notify(`Couldn't save: ${e1.message}`); return; }
    const rows = flat().map((e, i) => ({ ...e, workout_id: w.id, letter: letterOf(i), notes: '', branch: null }));
    const { error: e2 } = await insertExercises(rows);
    setSaving(null);
    if (e2) { notify(`Workout made, but the exercises didn't save: ${e2.message}`); return; }
    notify(`"${name.trim().toUpperCase()}" is in ${(player?.full_name || 'the player').toUpperCase()}'S workouts.`);
    navigation.goBack();
  }

  async function saveToGallery() {
    const why = check();
    if (why) { notify(why); return; }
    setSaving('gallery');
    const { error: e } = await supabase.from('gallery_example_workouts').insert({
      title: name.trim().toUpperCase(), description: null, category: tag.type, skill: tag.skill ?? null,
      class_orders: [0], class_order: 0, branches: null, exercises: flat(),
    });
    setSaving(null);
    if (e) { notify(`Couldn't save: ${e.message}`); return; }
    notify(`"${name.trim().toUpperCase()}" saved to the gallery.`);
    navigation.goBack();
  }

  // ── pieces ──
  const setupCard = (
    <View style={styles.card}>
      <Text style={styles.label}>FOR</Text>
      <Pressable onPress={() => setPicking(true)} style={({ pressed }) => [styles.playerPill, player && styles.playerPillOn, pressed && styles.pressed]}>
        <Text style={[styles.playerText, !player && { color: P.soft }]} numberOfLines={1}>
          {player ? (player.full_name || player.email).toUpperCase() : 'CHOOSE A PLAYER'}
        </Text>
        <Text style={styles.chev}>▾</Text>
      </Pressable>
      <Text style={styles.label}>NAME</Text>
      <TextInput value={name} onChangeText={setName} placeholder="e.g. PULL-UP STRENGTH · 8–12"
        placeholderTextColor={P.muted} style={styles.input} autoCapitalize="characters" />
      <Text style={styles.label}>TYPE · SKILL</Text>
      <TypeSkillPicker mode="edit" withExtra value={tag} onChange={setTag} compact />
    </View>
  );

  const buildPane = (
    <View style={styles.pane}>
      <View style={styles.paneHead}>
        <Text style={styles.paneTitle}>THE WORKOUT</Text>
        <Text style={styles.paneCount}>{stack.length} block{stack.length === 1 ? '' : 's'} · {exCount} exercise{exCount === 1 ? '' : 's'}</Text>
      </View>
      {stack.length === 0 ? (
        <View style={styles.empty}>
          <Text style={styles.emptyBig}>＋</Text>
          <Text style={styles.emptyText}>Add blocks to start building.</Text>
        </View>
      ) : stack.map((s, si) => {
        const c = colorOf(s.block.type_key);
        return (
          <View key={s._id} style={[styles.blockCard, { borderColor: c + '66' }]}>
            <View style={styles.blockHead}>
              <View style={[styles.order, { borderColor: c }]}><Text style={[styles.orderText, { color: c }]}>{si + 1}</Text></View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.blockName} numberOfLines={2}>{s.block.name}</Text>
                <TypeSkillTag type={s.block.type_key} skill={s.block.skill} />
              </View>
              <Pressable onPress={() => move(si, -1)} disabled={si === 0} style={[styles.iconBtn, si === 0 && styles.iconOff]}><Text style={styles.iconText}>↑</Text></Pressable>
              <Pressable onPress={() => move(si, 1)} disabled={si === stack.length - 1} style={[styles.iconBtn, si === stack.length - 1 && styles.iconOff]}><Text style={styles.iconText}>↓</Text></Pressable>
              <Pressable onPress={() => drop(si)} style={[styles.iconBtn, styles.iconDel]}><Text style={[styles.iconText, { color: '#FF8A9B' }]}>✕</Text></Pressable>
            </View>
            {s.exercises.map((e, ei) => (
              <View key={e._id} style={styles.exRow}>
                <Text style={styles.exName} numberOfLines={2}>{e.name}</Text>
                <TextInput value={e.sets} onChangeText={v => setEx(si, ei, 'sets', v)} placeholder="sets"
                  placeholderTextColor={P.muted} style={styles.num} />
                <Text style={styles.times}>×</Text>
                <TextInput value={e.reps} onChangeText={v => setEx(si, ei, 'reps', v)} placeholder="reps"
                  placeholderTextColor={P.muted} style={styles.num} />
                <Pressable onPress={() => dropEx(si, ei)} hitSlop={8}><Text style={styles.exDel}>✕</Text></Pressable>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );

  const addPane = (
    <View style={styles.pane}>
      <View style={styles.paneHead}>
        <Text style={styles.paneTitle}>ADD BLOCKS</Text>
        <Text style={styles.paneCount}>{shown.length} shown</Text>
      </View>
      <TypeSkillPicker value={filter} onChange={setFilter} withFitness compact />
      <TextInput value={search} onChangeText={setSearch} placeholder="Search blocks or exercises…"
        placeholderTextColor={P.muted} style={[styles.input, { marginTop: 4 }]} />
      {error ? <Text style={styles.err}>{error}</Text> : shown.length === 0 ? (
        <View style={styles.empty}><Text style={styles.emptyText}>No blocks here. Make one in Gallery → BLOCKS → + NEW.</Text></View>
      ) : shown.map(b => {
        const n = usedCount(b.id);
        const c = colorOf(b.type_key);
        return (
          <Pressable key={b.id} onPress={() => addBlock(b)} style={({ pressed }) => [styles.libCard, n > 0 && { borderColor: c + 'AA' }, pressed && styles.pressed]}>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.libName} numberOfLines={2}>{b.name}</Text>
              <TypeSkillTag type={b.type_key} skill={b.skill} />
              <Text style={styles.libEx} numberOfLines={2}>{(b.exercises ?? []).map(e => e.name).join(' · ') || 'No exercises'}</Text>
            </View>
            <View style={[styles.addBtn, { borderColor: c, backgroundColor: c + '1A' }]}>
              <Text style={[styles.addText, { color: c }]}>＋</Text>
              {n > 0 && <View style={[styles.badge, { backgroundColor: c }]}><Text style={styles.badgeText}>{n}</Text></View>}
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <ScreenFrame fill maxWidth={wide ? 1500 : undefined}>
      <View style={{ flex: 1 }}>
        <ScreenHeader title="BUILDER" onBack={() => navigation.goBack()} />
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {setupCard}
          {wide ? (
            <View style={styles.cols}>
              <View style={{ flex: 1 }}>{addPane}</View>
              <View style={{ flex: 1.2 }}>{buildPane}</View>
            </View>
          ) : (<>
            <View style={styles.switch}>
              {[['build', `THE WORKOUT${stack.length ? ` · ${stack.length}` : ''}`], ['add', 'ADD BLOCKS']].map(([k, l]) => (
                <Pressable key={k} onPress={() => setPane(k)} style={[styles.switchBtn, pane === k && styles.switchOn]}>
                  <Text style={[styles.switchText, pane === k && { color: P.bg }]}>{l}</Text>
                </Pressable>
              ))}
            </View>
            {pane === 'build' ? buildPane : addPane}
          </>)}
        </ScrollView>

        <View style={styles.bar}>
          <Pressable onPress={saveToGallery} disabled={!!saving} style={({ pressed }) => [styles.barBtn, styles.barGhost, pressed && styles.pressed]}>
            {saving === 'gallery' ? <ActivityIndicator color={P.ice} /> : <Text style={styles.barGhostText}>SAVE TO GALLERY</Text>}
          </Pressable>
          <Pressable onPress={giveToPlayer} disabled={!!saving} style={({ pressed }) => [styles.barBtn, styles.barSolid, !playerId && { opacity: 0.55 }, pressed && styles.pressed]}>
            {saving === 'player' ? <ActivityIndicator color={P.bg} /> : <Text style={styles.barSolidText}>GIVE TO PLAYER</Text>}
          </Pressable>
        </View>

        {picking && (
          <View style={styles.overlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPicking(false)} />
            <View style={[styles.sheet, wide && styles.sheetWide]}>
              <View style={styles.sheetHead}>
                <Text style={styles.sheetTitle}>WHO IS IT FOR?</Text>
                <Pressable onPress={() => setPicking(false)} hitSlop={10} style={styles.sheetClose}>
                  <Text style={styles.sheetCloseText}>✕</Text>
                </Pressable>
              </View>
              <View style={styles.searchWrap}>
                <Text style={styles.searchIcon}>⌕</Text>
                <TextInput value={pickQuery} onChangeText={setPickQuery} autoFocus
                  placeholder="Search players by name or email…" placeholderTextColor={P.muted}
                  style={styles.searchInput} />
                {!!pickQuery && (
                  <Pressable onPress={() => setPickQuery('')} hitSlop={8}><Text style={styles.searchClear}>✕</Text></Pressable>
                )}
              </View>
              <Text style={styles.sheetCount}>{pickList.length} player{pickList.length === 1 ? '' : 's'}</Text>
              <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {pickList.length === 0 ? (
                  <Text style={styles.sheetEmpty}>No player matches "{pickQuery}".</Text>
                ) : pickList.map(p => {
                  const on = p.id === playerId;
                  const label = p.full_name || p.email || '?';
                  const initials = label.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
                  return (
                    <Pressable key={p.id} onPress={() => { setPlayerId(p.id); setPicking(false); setPickQuery(''); }}
                      style={({ pressed }) => [styles.sheetRow, on && styles.sheetRowOn, pressed && styles.pressed]}>
                      <View style={[styles.avatar, on && { borderColor: P.ice, backgroundColor: 'rgba(158,231,255,0.15)' }]}>
                        <Text style={[styles.avatarText, on && { color: P.ice }]}>{initials}</Text>
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={[styles.sheetName, on && { color: P.ice }]} numberOfLines={1}>{label.toUpperCase()}</Text>
                        {!!p.email && !!p.full_name && <Text style={styles.sheetEmail} numberOfLines={1}>{p.email}</Text>}
                      </View>
                      {on && <Text style={styles.sheetCheck}>✓</Text>}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: 18, paddingBottom: 140, gap: 18 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  cols: { flexDirection: 'row', gap: 18, alignItems: 'flex-start' },

  card: { backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 28, padding: 18, gap: 10 },
  label: { fontFamily: F.round, fontSize: 11, letterSpacing: 2.5, color: P.soft, marginTop: 4 },
  playerPill: { flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: P.border, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: P.deep },
  playerPillOn: { borderColor: P.ice },
  playerText: { flex: 1, fontFamily: F.round, fontSize: 15, letterSpacing: 1.5, color: P.ice },
  chev: { fontSize: 14, color: P.soft },
  input: { fontFamily: F.round, fontSize: 15, color: P.text, borderWidth: 1.5, borderColor: P.border, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 12, backgroundColor: P.deep },

  switch: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 999, borderWidth: 1, borderColor: P.border, backgroundColor: P.panel },
  switchBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 999 },
  switchOn: { backgroundColor: P.ice },
  switchText: { fontFamily: F.round, fontSize: 12.5, letterSpacing: 2, color: P.soft },

  pane: { gap: 12 },
  paneHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  paneTitle: { fontFamily: F.roundHeavy, fontSize: 18, letterSpacing: 2, color: P.text },
  paneCount: { fontFamily: F.roundSemi, fontSize: 12, color: P.soft },
  empty: { alignItems: 'center', paddingVertical: 36, borderWidth: 1, borderStyle: 'dashed', borderColor: P.border, borderRadius: 26, gap: 6 },
  emptyBig: { fontFamily: F.round, fontSize: 30, color: P.accent },
  emptyText: { fontFamily: F.roundSemi, fontSize: 13.5, color: P.soft, textAlign: 'center', paddingHorizontal: 20 },
  err: { fontFamily: F.roundSemi, fontSize: 13, color: '#FF8A9B', textAlign: 'center' },

  blockCard: { backgroundColor: P.panel, borderWidth: 1.5, borderRadius: 26, padding: 14, gap: 8 },
  blockHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 2 },
  order: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  orderText: { fontFamily: F.roundHeavy, fontSize: 15 },
  blockName: { fontFamily: F.round, fontSize: 16, color: P.text },
  iconBtn: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: P.border, alignItems: 'center', justifyContent: 'center', backgroundColor: P.deep },
  iconOff: { opacity: 0.3 },
  iconDel: { borderColor: 'rgba(255,138,155,0.5)' },
  iconText: { fontFamily: F.round, fontSize: 14, color: P.text },
  exRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 999, backgroundColor: P.deep, paddingLeft: 16, paddingRight: 10, paddingVertical: 6 },
  exName: { flex: 1, fontFamily: F.roundSemi, fontSize: 14, color: P.text },
  num: { width: 64, textAlign: 'center', fontFamily: F.round, fontSize: 15, color: P.ice, borderWidth: 1, borderColor: P.border, borderRadius: 999, paddingVertical: 6, backgroundColor: P.bg },
  times: { fontFamily: F.round, fontSize: 13, color: P.soft },
  exDel: { fontSize: 13, color: P.muted, paddingHorizontal: 4 },

  libCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: P.panel, borderWidth: 1, borderColor: P.border, borderRadius: 24, paddingLeft: 16, paddingRight: 12, paddingVertical: 12 },
  libName: { fontFamily: F.round, fontSize: 15, color: P.text },
  libEx: { fontFamily: F.roundSemi, fontSize: 12, color: P.soft },
  addBtn: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  addText: { fontFamily: F.round, fontSize: 22, lineHeight: 26 },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { fontFamily: F.roundHeavy, fontSize: 10, color: P.bg },

  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 10, padding: 14, paddingBottom: 18, backgroundColor: 'rgba(5,9,18,0.96)', borderTopWidth: 1, borderTopColor: P.border },
  barBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: 999, minHeight: 50 },
  barGhost: { borderWidth: 1.5, borderColor: P.ice },
  barGhostText: { fontFamily: F.round, fontSize: 13, letterSpacing: 2, color: P.ice },
  barSolid: { backgroundColor: P.ice },
  barSolidText: { fontFamily: F.roundHeavy, fontSize: 13.5, letterSpacing: 2, color: P.bg },

  overlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(2,5,12,0.85)', alignItems: 'center', justifyContent: 'center', padding: 18, zIndex: 60 },
  sheet: { width: '100%', maxWidth: 620, height: '88%', backgroundColor: P.panel, borderWidth: 1.5, borderColor: P.border, borderRadius: 32, padding: 22, gap: 14 },
  sheetWide: { maxWidth: 860, height: '82%', padding: 30 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontFamily: F.roundHeavy, fontSize: 22, letterSpacing: 3, color: P.text, textAlign: 'center' },
  sheetClose: { position: 'absolute', right: 0, width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: P.border, alignItems: 'center', justifyContent: 'center', backgroundColor: P.deep },
  sheetCloseText: { fontFamily: F.round, fontSize: 15, color: P.soft },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1.5, borderColor: P.ice, borderRadius: 999, paddingHorizontal: 22, backgroundColor: P.deep, minHeight: 60 },
  searchIcon: { fontSize: 24, color: P.ice },
  searchInput: { flex: 1, fontFamily: F.round, fontSize: 18, color: P.text, paddingVertical: 16, outlineStyle: 'none' },
  searchClear: { fontSize: 16, color: P.soft, paddingHorizontal: 4 },
  sheetCount: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft, paddingHorizontal: 8 },
  sheetEmpty: { fontFamily: F.roundSemi, fontSize: 15, color: P.soft, textAlign: 'center', paddingVertical: 30 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 999, borderWidth: 1, borderColor: P.border, backgroundColor: P.deep },
  sheetRowOn: { borderColor: P.ice, backgroundColor: 'rgba(158,231,255,0.08)' },
  avatar: { width: 48, height: 48, borderRadius: 24, borderWidth: 1.5, borderColor: P.border, alignItems: 'center', justifyContent: 'center', backgroundColor: P.panel },
  avatarText: { fontFamily: F.roundHeavy, fontSize: 16, color: P.soft },
  sheetName: { fontFamily: F.round, fontSize: 18, letterSpacing: 1, color: P.text },
  sheetEmail: { fontFamily: F.roundSemi, fontSize: 13, color: P.soft },
  sheetCheck: { fontFamily: F.roundHeavy, fontSize: 20, color: P.ice, paddingRight: 8 },
});
