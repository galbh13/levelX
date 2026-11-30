import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import { F } from '../constants/fonts';
import { QUESTS } from '../lib/skillLibrary';
import { WORKOUT_TYPES, BRANCH_TYPES, BLOCK_TYPES, FITNESS_GOALS } from '../lib/workouts';

// ─── TYPE → SKILL picker (Gal, 2026-11-30) ───────────────────────────────────
// Replaces CLASS everywhere in the library. Row 1 = TYPE pills (the 4 branches,
// optionally + IMAGINARY / DYNAMIC, + UNSORTED for filters). Row 2 = SKILL chips —
// the quests of the picked branch (lib/skillLibrary.js), scrolling sideways.
//   mode 'filter' → an ALL chip on each row; nothing picked = show everything
//   mode 'edit'   → the value being SET on an item; skill has a NONE chip
// value: { type, skill }   onChange({ type, skill })

const ICE = '#9EE7FF';
const MUTED = '#7F9AB5';

// FITNESS shows GOALS in the skill row instead of quests.
export const skillsOf = (type) => (type === 'fitness' ? FITNESS_GOALS : QUESTS.filter(q => q.branch === type));
export const skillName = (id) => QUESTS.find(q => q.id === id)?.name ?? FITNESS_GOALS.find(g => g.id === id)?.name ?? null;

export default function TypeSkillPicker({
  value, onChange, mode = 'filter', withExtra = false, withFitness = false, withUnsorted = false, compact = false,
}) {
  const types = withExtra ? WORKOUT_TYPES : withFitness ? BLOCK_TYPES : BRANCH_TYPES;
  const { type = null, skill = null } = value ?? {};
  const isGoal = type === 'fitness';
  const skills = type && BLOCK_TYPES.some(t => t.k === type) ? skillsOf(type) : [];
  const tint = types.find(t => t.k === type)?.color ?? ICE;

  const pill = (key, label, on, color, onPress) => (
    <Pressable key={key} onPress={onPress}
      style={({ pressed }) => [styles.pill, compact && styles.pillCompact,
        on && { borderColor: color, backgroundColor: color + '22' }, pressed && { opacity: 0.75 }]}>
      {color && <View style={[styles.dot, { backgroundColor: color, opacity: on ? 1 : 0.5 }]} />}
      <Text style={[styles.pillText, compact && styles.pillTextCompact, on && { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {mode === 'filter' && pill('all', 'ALL', !type, ICE, () => onChange({ type: null, skill: null }))}
        {types.map(t => pill(t.k, t.l, type === t.k, t.color, () => onChange({ type: t.k, skill: null })))}
        {withUnsorted && pill('__unsorted', 'UNSORTED', type === '__unsorted', '#FF8A9B', () => onChange({ type: '__unsorted', skill: null }))}
      </View>
      {skills.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.skillRow}>
          {pill('noskill', mode === 'filter' ? (isGoal ? 'ALL GOALS' : 'ALL SKILLS') : (isGoal ? 'NO GOAL' : 'NO SKILL'), !skill, tint, () => onChange({ type, skill: null }))}
          {skills.map(q => pill(q.id, q.name, skill === q.id, tint, () => onChange({ type, skill: q.id })))}
        </ScrollView>
      )}
    </View>
  );
}

// A small read-only "TYPE · SKILL" tag for cards.
export function TypeSkillTag({ type, skill }) {
  const t = WORKOUT_TYPES.find(x => x.k === type);
  const color = t?.color ?? '#FF8A9B';
  return (
    <View style={[styles.tag, { borderColor: color + '88', backgroundColor: color + '14' }]}>
      <Text style={[styles.tagText, { color }]} numberOfLines={1}>
        {t ? t.l : 'UNSORTED'}{skill && skillName(skill) ? ` · ${skillName(skill)}` : ''}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  skillRow: { gap: 8, paddingRight: 8 },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1.5, borderColor: '#1A3A5C',
    backgroundColor: '#070D1A', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8,
  },
  pillCompact: { paddingHorizontal: 11, paddingVertical: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontFamily: F.round, fontSize: 13, letterSpacing: 1.2, color: MUTED },
  pillTextCompact: { fontSize: 11.5 },
  tag: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  tagText: { fontFamily: F.round, fontSize: 10, letterSpacing: 1.2 },
});
