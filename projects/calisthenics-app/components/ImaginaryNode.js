import { useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, Modal, Pressable, Animated, ScrollView, useWindowDimensions,
} from 'react-native';
import { F } from '../constants/fonts';
import { ShimmerFrame } from './Shimmer';

// ─── Imaginary node ─────────────────────────────────────────────────────────
// An IMAGINARY workout (mental rehearsal, ghost reps) lives in DAILY QUESTS, not
// TODAY'S TRAINING: tapping it marks it done on the spot and opens THIS window —
// no Workout Mode, no sets, no reps. Just what to do: the description, and the
// exercise names when there are any. Same system-window voice as QuestGate, in
// the imaginary purple.
const SL = {
  panel:  '#0a1322',
  border: '#1a3a5c',
  text:   '#E8F4FF',
  muted:  '#8FB4CC',
};

export default function ImaginaryNode({ visible, workout, accent = '#A970FF', onClose, onExecute, onUndo }) {
  const anim = useRef(new Animated.Value(0)).current;
  const { width: winW, height: winH } = useWindowDimensions();

  useEffect(() => {
    if (!visible) { anim.setValue(0); return; }
    const open = Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 6.5, tension: 90 });
    open.start();
    return () => open.stop();
  }, [visible, anim]);

  const hot = accent;
  const done = !!workout?.completed;
  const exercises = workout?.exercises ?? [];
  const purpose = (workout?.purpose ?? '').trim();
  const panelW = Math.min(460, winW - 40);

  const cardOpacity = anim.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] });
  const cardScale   = anim.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });

  return (
    <Modal visible={!!visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

        <Animated.View
          style={[
            styles.frameOuter,
            { width: panelW, shadowColor: hot, opacity: cardOpacity, transform: [{ scale: cardScale }] },
          ]}
        >
          <View style={[styles.contentClip, { maxHeight: winH - 80 }]}>
            <View style={styles.headerRow}>
              <View style={[styles.headerDot, { backgroundColor: hot, shadowColor: hot }]} />
              <Text style={[styles.headerText, { color: hot }]}>{done ? 'IMAGINARY · CLEARED' : 'IMAGINARY TRAINING'}</Text>
            </View>
            <View style={styles.headerRule} />

            <Text
              style={[styles.title, { textShadowColor: hot + '99' }]}
              numberOfLines={3}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {(workout?.title ?? '').toUpperCase()}
            </Text>

            <ScrollView style={[styles.scroll, { maxHeight: Math.max(160, winH - 380) }]} contentContainerStyle={styles.scrollBody}>
              {!!purpose && <Text style={styles.purpose}>{purpose}</Text>}

              {exercises.length > 0 && (
                <View style={styles.list}>
                  {exercises.map((ex, i) => (
                    <View key={ex.id ?? i} style={[styles.exRow, { borderColor: hot + '44' }]}>
                      <View style={[styles.exBadge, { borderColor: hot + '99' }]}>
                        <Text style={[styles.exBadgeText, { color: hot }]}>{ex.letter || i + 1}</Text>
                      </View>
                      <Text style={styles.exName} numberOfLines={2}>{(ex.name ?? '').toUpperCase()}</Text>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>

            {/* Not done → EXECUTED is the hot control. Done → it reads as such,
                with a quiet way back. CLOSE is always there. */}
            {done ? (
              <View style={[styles.doneBadge, { borderColor: hot + '77', backgroundColor: hot + '14' }]}>
                <Text style={[styles.doneBadgeText, { color: hot }]}>✓ EXECUTED</Text>
              </View>
            ) : (
              <Pressable
                onPress={onExecute}
                style={({ pressed }) => [
                  styles.execBtn,
                  { borderColor: hot, shadowColor: hot, backgroundColor: '#1c1236' },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.execText}>EXECUTED</Text>
              </Pressable>
            )}

            <View style={styles.btnRow}>
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [styles.closeBtn, { borderColor: hot + '99' }, pressed && styles.pressed]}
              >
                <Text style={[styles.closeText, { color: hot }]}>CLOSE</Text>
              </Pressable>
              {done && (
                <Pressable
                  onPress={onUndo}
                  style={({ pressed }) => [styles.closeBtn, { borderColor: SL.border }, pressed && styles.pressed]}
                >
                  <Text style={[styles.closeText, { color: SL.muted }]}>MARK UNDONE</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Decorative border sits OVER the card — it must never take the tap
              (on web it swallowed CLOSE). */}
          <View pointerEvents="none" style={styles.border}>
            <ShimmerFrame
              style={StyleSheet.absoluteFill}
              colors={[hot + '55', hot, '#E6D6FF', hot]}
              radius={22}
              thickness={2.5}
              duration={4200}
              active={!!visible}
            />
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const R = 22;

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2,5,12,0.88)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  frameOuter: {
    maxWidth: 460,
    borderRadius: R,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.55,
    shadowRadius: 34,
    elevation: 26,
  },
  contentClip: {
    width: '100%',
    borderRadius: R,
    overflow: 'hidden',
    backgroundColor: SL.panel,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 20,
    alignItems: 'center',
  },
  border: { ...StyleSheet.absoluteFillObject, borderRadius: R },

  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerDot: {
    width: 8, height: 8, borderRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 8,
  },
  headerText: { fontFamily: F.body, fontSize: 12, letterSpacing: 4 },
  headerRule: {
    alignSelf: 'stretch',
    height: 1,
    backgroundColor: SL.border,
    marginTop: 14,
    marginBottom: 18,
  },
  title: {
    fontFamily: F.heading,
    fontSize: 28,
    lineHeight: 32,
    color: '#FFFFFF',
    letterSpacing: 1.5,
    textAlign: 'center',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 18,
  },

  // flexShrink (not flex:1) — Yoga collapses a flex:1 child of an auto-height
  // card to zero on native.
  scroll: { alignSelf: 'stretch', flexShrink: 1, marginTop: 12 },
  scrollBody: { paddingBottom: 4 },
  purpose: {
    fontFamily: F.bodyMed,
    fontSize: 14,
    lineHeight: 21,
    color: SL.muted,
    textAlign: 'left',
  },
  list: { marginTop: 16, gap: 8 },
  exRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 12,
    backgroundColor: '#0d1628',
  },
  exBadge: {
    width: 28, height: 28, borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
  },
  exBadgeText: { fontFamily: F.heading, fontSize: 13 },
  exName: { flex: 1, fontFamily: F.body, fontSize: 13, letterSpacing: 1.5, color: SL.text },

  execBtn: {
    alignSelf: 'stretch',
    marginTop: 18,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 16,
  },
  execText: { fontFamily: F.heading, fontSize: 24, letterSpacing: 3, color: '#FFFFFF' },
  doneBadge: {
    marginTop: 18,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderRadius: 999,
  },
  doneBadgeText: { fontFamily: F.body, fontSize: 12, letterSpacing: 3 },

  btnRow: { alignSelf: 'stretch', flexDirection: 'row', gap: 10, marginTop: 12 },
  closeBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: '#0d1628',
    alignItems: 'center',
  },
  closeText: { fontFamily: F.body, fontSize: 13, letterSpacing: 3 },
  pressed: { opacity: 0.75, transform: [{ scale: 0.98 }] },
});
