import {
  View, Text, StyleSheet, ScrollView,
} from 'react-native';
import { F } from '../constants/fonts';
import { C } from '../constants/colors';
import ScreenFrame from '../components/ScreenFrame';
import ScreenHeader from '../components/ScreenHeader';
import CheckupTemplateEditor from '../components/CheckupTemplateEditor';

// ─── Admin — GLOBAL check-up questions (v2, 2026-12-02) ─────────────────────────
// Reached from CHECKUP EDITOR on the AdminDashboard. PART 1 questions are ONE
// global set every player gets — written here once. PART 2 exercises are per
// player (Manage Player → CHECK-UP), written in the onboarding session.
export default function AdminCheckupTemplateScreen({ navigation }) {
  return (
    <ScreenFrame fill>
      <View style={styles.card}>
        <ScreenHeader title="CHECK-UP TEMPLATES" onBack={() => navigation.goBack()} />
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.intro}>
            Part 1 questions — every player gets these. Part 2 exercises are set per
            player from their Manage · Check-up screen.
          </Text>
          <View style={styles.editorWrap}>
            <Text style={styles.editingFor}>EDITING · ALL PLAYERS</Text>
            <CheckupTemplateEditor scope={{ global: true }} />
          </View>
        </ScrollView>
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 80 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: 22, paddingTop: 12, paddingBottom: 48 },

  intro: {
    fontFamily: F.body, fontSize: 15, color: C.text, opacity: 0.85,
    lineHeight: 22, letterSpacing: 0.3, marginBottom: 22,
  },

  pickerLabel: {
    fontFamily: F.bodyMed, fontSize: 13, color: C.textMuted,
    letterSpacing: 2.5, textTransform: 'uppercase', marginBottom: 10,
  },
  pickerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 },
  classPill: {
    borderWidth: 1.5, borderColor: C.lockedBorder, backgroundColor: C.surface,
    borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, minWidth: 96,
  },
  classPillActive: {
    borderColor: C.iceGlow, backgroundColor: 'rgba(74,158,191,0.14)',
    shadowColor: C.iceGlow, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 8,
  },
  classJob: { fontFamily: F.heading, fontSize: 10, color: C.textMuted, letterSpacing: 1.5 },
  classJobActive: { color: C.iceGlow },
  className: { fontFamily: F.heading, fontSize: 15, color: C.textMuted, letterSpacing: 1, marginTop: 2 },
  classNameActive: { color: C.text },

  editorWrap: {
    borderTopWidth: 1, borderTopColor: C.cardBorder, paddingTop: 20,
  },
  editingFor: {
    fontFamily: F.heading, fontSize: 13, color: C.iceGlow, letterSpacing: 2, marginBottom: 18,
  },

  applyBlock: {
    marginTop: 28, paddingTop: 20,
    borderTopWidth: 1, borderTopColor: C.cardBorder, gap: 14,
  },
  applyHint: {
    fontFamily: F.bodyMed, fontSize: 13, color: C.textMuted,
    letterSpacing: 0.4, lineHeight: 19,
  },
  appliedMsg: { fontFamily: F.heading, fontSize: 13, color: '#E0B858', letterSpacing: 1 },
  emptyLine: { fontFamily: F.bodyMed, fontSize: 14, color: C.textMuted, letterSpacing: 0.5 },
});
