import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, Image, StyleSheet, ScrollView, Pressable, TouchableOpacity, TextInput,
  ActivityIndicator, KeyboardAvoidingView, Platform, Modal,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { F, rr } from '../constants/fonts';
import { C } from '../constants/colors';
import { supabase } from '../lib/supabase';
import ScreenFrame from '../components/ScreenFrame';
import PillButton from '../components/PillButton';
import VideoPlayer from '../components/VideoPlayer';
import {
  fetchHunterProfile, uploadAvatar, uploadSignatureVideo, removeSignatureVideo,
  fetchPlayerNotes, savePlayerNotes, MAX_NOTE_CHARS,
  fetchPlayerStats, savePlayerStats, fetchStatHistory, STAT_BOUNDS,
} from '../lib/profile';
import { deleteOwnAccount } from '../lib/invites';
import TypeDeleteModal from '../components/TypeDeleteModal';

// Player Card accent — a bright, near-white icy blue. Really icy, so the card
// reads as the identity anchor.
const ACCENT = '#CDF3FF';

// Signature-clip frame — the padded, glowing matte the video sits inside.
const SIG_FRAME_PAD = 10;
const SIG_FRAME_BORDER = 1.5;

// Initials fallback when a player has no portrait — first letter of up to two
// name words (e.g. "Gal Ben Hamo" → "GB").
function initialsOf(name) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

// Largest {w,h} of a given aspect ratio that fits inside a box — so the signature
// clip is sized to ITS real shape (no letterbox bars, no giant dark box).
function fitWithin(boxW, boxH, ratio) {
  let w = boxW;
  let h = w / ratio;
  if (h > boxH) { h = boxH; w = h * ratio; }
  return { w, h };
}

// One field inside the PLAYER & GOALS panel. Reads as a plain line of text until
// the panel is in edit mode, where it becomes the input — so the card stays a
// profile first and a form second. (Moved here from the PROFILE tab on
// 2026-09-06: the player's own words belong ON the card, above the signature
// move, not in a separate panel one screen back.)
function NoteField({ label, hint, value, editing, onChangeText }) {
  return (
    <View style={styles.noteField}>
      <Text style={styles.noteLabel}>{label}</Text>
      {editing ? (
        <>
          <TextInput
            style={styles.noteInput}
            value={value}
            onChangeText={onChangeText}
            placeholder={hint}
            placeholderTextColor="#2a4a6a"
            multiline
            maxLength={MAX_NOTE_CHARS}
            textAlignVertical="top"
          />
          <Text style={styles.noteCounter}>{value.length}/{MAX_NOTE_CHARS}</Text>
        </>
      ) : (
        <Text style={[styles.noteText, !value && styles.noteEmpty]}>{value || hint}</Text>
      )}
    </View>
  );
}

// Roman numeral → number, for the fallback below.
const ROMAN_VALUE = { I: 1, V: 5, X: 10 };
function romanValue(word) {
  let total = 0;
  for (let i = 0; i < word.length; i++) {
    const v = ROMAN_VALUE[word[i]];
    if (!v) return null;
    total += v < (ROMAN_VALUE[word[i + 1]] ?? 0) ? -v : v;
  }
  return total || null;
}

// What the player calls their class: a NUMBER. They are never shown the class's
// real name ("Handstand III") — as far as the app tells them there is one ladder
// and they are on step N of it. `order_index` is 0-based; if it's missing, fall
// back to the numeral at the end of the name.
function classNumber({ classOrder, className }) {
  if (Number.isFinite(classOrder)) return classOrder + 1;
  const tail = (className ?? '').trim().split(/s+/).pop()?.toUpperCase() ?? '';
  return /^[IVX]+$/.test(tail) ? romanValue(tail) : (Number(tail) || null);
}

// A history row's day: "12 SEP 2026".
function historyDate(iso) {
  return new Date(iso)
    .toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
    .toUpperCase();
}

// One field inside the STATS panel — a number with its unit. Reads as
// "178 CM" until the panel is in edit mode, where it becomes a numeric input
// (the unit sits inside the box as a suffix, so the player only types digits).
function StatField({ label, unit, value, editing, onChangeText, bounds, onHistory }) {
  return (
    <View style={styles.statCell}>
      <Text style={styles.noteLabel}>{label}</Text>
      {editing ? (
        <View style={styles.statInputWrap}>
          <TextInput
            style={styles.statInput}
            value={value}
            onChangeText={onChangeText}
            placeholder={`${bounds.min}–${bounds.max}`}
            placeholderTextColor="#2a4a6a"
            keyboardType="decimal-pad"
            maxLength={5}
          />
          <Text style={styles.statUnit}>{unit}</Text>
        </View>
      ) : (
        <>
          <Text style={[styles.statValue, !value && styles.noteEmpty]}>
            {value ? `${value} ${unit}` : '—'}
          </Text>
          {onHistory && (
            <TouchableOpacity style={styles.historyLink} onPress={onHistory} hitSlop={8}>
              <Text style={styles.historyLinkText}>HISTORY ›</Text>
            </TouchableOpacity>
          )}
        </>
      )}
    </View>
  );
}

// ─── Player Card — a player's profile ───────────────────────────────────────
// A two-page swipeable card (SAME interaction as ExerciseDetailScreen's info⇄video
// pager, NOT a modal): a horizontal paging ScrollView with page dots up top.
//   • PAGE 0 — IDENTITY: portrait, name, an ACHIEVEMENTS node (class · LVL, both
//     DERIVED and read-only), a STATS node (height · weight, player-written) and
//     the PLAYER & GOALS node.
//   • PAGE 1 — SIGNATURE MOVE: the player's best clip (swipe left to reach it).
// Viewing your OWN card (userId === signed-in user) unlocks edit affordances —
// tap the portrait to change it, and the SIGNATURE page holds the ＋ ADD /
// REPLACE / REMOVE actions (so "to share your signature you swipe left, then add
// the video"). The NAME is never editable.
//
// ENTRY POINT: the PLAYER CARD panel on the PROFILE tab, which passes the signed-in
// player's own id (2026-09-04). Before that it hung off the community group roster,
// and when that layer was deleted this screen was left with no way in at all —
// hence the re-home. The read-only branch (`userId !== meId`) is kept: nothing
// reaches it today, but it is what makes the card safe to point at ANOTHER player,
// which is the whole reason a card like this exists.
export default function HunterStatusScreen({ navigation, route }) {
  const userId = route.params?.userId ?? null;
  const [meId, setMeId] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(null); // 'avatar' | 'signature' | null
  const [errorMsg, setErrorMsg] = useState('');
  // DELETE ACCOUNT — own card only, never for the coach (the server refuses
  // admins too; hiding it just keeps the button off a card it can't serve).
  const [myRole, setMyRole] = useState(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  // Pager: 0 = identity (left), 1 = signature move (right). Land on identity.
  const [size, setSize] = useState(null);
  const [page, setPage] = useState(0);
  const pagerRef = useRef(null);
  // Signature clip aspect ratio (w/h). Default portrait — phone recordings are
  // vertical — then corrected from the video's real metadata on web (native's
  // WebView can't report it, so the default stands there).
  const [vidRatio, setVidRatio] = useState(9 / 16);

  // PLAYER & GOALS — the player's own two paragraphs. Fetched separately from
  // fetchHunterProfile on purpose (see lib/profile), so a column the live schema
  // hasn't got yet can't take the whole card down with it.
  const [bio, setBio] = useState('');
  const [endGoal, setEndGoal] = useState('');
  const [identity, setIdentity] = useState('');
  const [notesSaved, setNotesSaved] = useState({ bio: '', endGoal: '', identity: '' });
  const [editingNotes, setEditingNotes] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);

  // STATS — height + weight, the only numbers on the card the player types in
  // themselves (ACHIEVEMENTS above them is derived and read-only). Fetched
  // separately for the same schema-drift reason as the notes.
  const [heightCm, setHeightCm] = useState('');
  const [weightKg, setWeightKg] = useState('');
  const [statsSaved, setStatsSaved] = useState({ heightCm: '', weightKg: '' });
  const [editingStats, setEditingStats] = useState(false);
  const [savingStats, setSavingStats] = useState(false);

  // HISTORY sheet — every height/weight this player has ever had, read on demand
  // (nothing loads it until the button is pressed). `metric` doubles as the
  // sheet's visibility.
  const [history, setHistory] = useState(null); // { metric, unit, label, rows, loading, error }

  const openHistory = useCallback(async (metric, unit, label) => {
    setHistory({ metric, unit, label, rows: [], loading: true, error: '' });
    try {
      const rows = await fetchStatHistory(userId ?? meId, metric);
      setHistory(h => (h && h.metric === metric ? { ...h, rows, loading: false } : h));
    } catch (e) {
      setHistory(h => (h && h.metric === metric
        ? { ...h, loading: false, error: e.message ?? 'Could not load the history.' }
        : h));
    }
  }, [userId, meId]);

  // The signature page's stage — the box left over once the action buttons have
  // taken their room. MEASURED, not guessed: the old code subtracted a hardcoded
  // `reserve` from the page height, which on a tall phone left the clip short and
  // on a short one pushed REPLACE CLIP / REMOVE off the bottom of the frame.
  const [stage, setStage] = useState(null);
  const onStageLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    setStage(prev => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  };

  const isSelf = !!userId && userId === meId;

  const load = useCallback(async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      setMeId(user?.id ?? null);
      if (user?.id) {
        supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
          .then(({ data: r }) => setMyRole(r?.role ?? null), () => {});
      }
      const id = userId ?? user?.id;
      const [profile, notes, stats] = await Promise.all([
        fetchHunterProfile(id),
        fetchPlayerNotes(id),
        fetchPlayerStats(id),
      ]);
      setData(profile);
      setNotesSaved(notes);
      setStatsSaved(stats);
      // Same guard as the notes: never clobber numbers being typed right now.
      setEditingStats(e => {
        if (!e) { setHeightCm(stats.heightCm); setWeightKg(stats.weightKg); }
        return e;
      });
      // Never clobber a draft the player is in the middle of typing.
      setEditingNotes(e => {
        if (!e) { setBio(notes.bio); setEndGoal(notes.endGoal); setIdentity(notes.identity); }
        return e;
      });
    } catch (e) {
      console.error('[HunterStatusScreen] load:', e);
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const onLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    setSize(prev => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  };
  const onScroll = (e) => {
    if (!size) return;
    const p = Math.round(e.nativeEvent.contentOffset.x / size.width);
    if (p !== page) setPage(p);
  };
  const goToPage = (p) => {
    if (size && pagerRef.current) pagerRef.current.scrollTo({ x: p * size.width, animated: true });
    setPage(p);
  };

  async function pickAndUpload(kind) {
    setErrorMsg('');
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      setErrorMsg('Media library permission is required.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync(
      kind === 'avatar'
        ? { mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.8 }
        : { mediaTypes: ImagePicker.MediaTypeOptions.Videos, quality: 0.7 }
    );
    if (result.canceled) return;

    setBusy(kind);
    try {
      if (kind === 'avatar') {
        const url = await uploadAvatar(meId, result.assets[0]);
        setData(d => ({ ...d, avatarUrl: url }));
      } else {
        const url = await uploadSignatureVideo(meId, result.assets[0]);
        setData(d => ({ ...d, signatureVideoUrl: url }));
      }
    } catch (e) {
      setErrorMsg(e.message ?? 'Upload failed.');
    }
    setBusy(null);
  }

  async function handleRemoveSignature() {
    setBusy('signature');
    try {
      await removeSignatureVideo(meId);
      setData(d => ({ ...d, signatureVideoUrl: null }));
    } catch (e) {
      setErrorMsg(e.message ?? 'Could not remove the clip.');
    }
    setBusy(null);
  }

  async function saveNotes() {
    if (!meId) return;
    setSavingNotes(true);
    setErrorMsg('');
    try {
      await savePlayerNotes(meId, { bio, endGoal, identity });
      const next = { bio: bio.trim(), endGoal: endGoal.trim(), identity: identity.trim() };
      setNotesSaved(next);
      setBio(next.bio);
      setEndGoal(next.endGoal);
      setIdentity(next.identity);
      setEditingNotes(false);
    } catch (e) {
      setErrorMsg(e.message ?? 'Could not save.');
    }
    setSavingNotes(false);
  }

  function cancelNotes() {
    setBio(notesSaved.bio);
    setEndGoal(notesSaved.endGoal);
    setIdentity(notesSaved.identity);
    setErrorMsg('');
    setEditingNotes(false);
  }

  async function saveStats() {
    if (!meId) return;
    setSavingStats(true);
    setErrorMsg('');
    try {
      const next = await savePlayerStats(meId, { heightCm, weightKg });
      setStatsSaved(next);
      setHeightCm(next.heightCm);
      setWeightKg(next.weightKg);
      setEditingStats(false);
    } catch (e) {
      setErrorMsg(e.message ?? 'Could not save.');
    }
    setSavingStats(false);
  }

  function cancelStats() {
    setHeightCm(statsSaved.heightCm);
    setWeightKg(statsSaved.weightKg);
    setErrorMsg('');
    setEditingStats(false);
  }

  // ── Page 0 — identity ──
  const identityPage = size && data && (
    <ScrollView
      style={{ width: size.width, height: size.height }}
      contentContainerStyle={styles.identityContent}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      <Pressable
        style={styles.portraitWrap}
        disabled={!isSelf || busy === 'avatar'}
        onPress={() => pickAndUpload('avatar')}
      >
        <View style={styles.portraitRing}>
          {data.avatarUrl ? (
            <Image source={{ uri: data.avatarUrl }} style={styles.portrait} />
          ) : (
            <View style={[styles.portrait, styles.portraitEmpty]}>
              <Text style={styles.portraitInitials}>{initialsOf(data.fullName)}</Text>
            </View>
          )}
          {busy === 'avatar' && (
            <View style={styles.portraitBusy}><ActivityIndicator color={ACCENT} /></View>
          )}
        </View>
        {isSelf && busy !== 'avatar' && (
          <Text style={styles.portraitHint}>{data.avatarUrl ? 'TAP TO CHANGE' : 'TAP TO ADD PHOTO'}</Text>
        )}
      </Pressable>

      <Text style={styles.name} numberOfLines={2}>{data.fullName?.toUpperCase() ?? '—'}</Text>

      {/* ACHIEVEMENTS — what the player has EARNED: their class and their level.
          Derived exactly the way HomeScreen and the leaderboard derive them, so
          there is nothing to edit here. (The prestige medallion used to sit above
          this; dropped 2026-09-20 — class + LVL already say where the player
          stands, and the gem read as a second, competing badge.) */}
      <View style={styles.notes}>
        <View style={styles.notesHeader}>
          <View style={styles.notesBar} />
          <Text style={styles.notesTitle} numberOfLines={1}>ACHIEVEMENTS</Text>
        </View>
        <View style={styles.notesDivider} />

        {/* One line, one type — CLASS and LEVEL are the same kind of fact and
            read as a single rank, so neither gets a label or a size of its own. */}
        <View style={styles.achieveRow}>
          <Text style={styles.achieveText}>CLASS {classNumber(data) ?? '—'}</Text>
          <Text style={styles.achieveText}>LEVEL {data.lvl}</Text>
        </View>
      </View>

      {/* STATS — the player's body numbers, height first. Player-written (the
          one editable node besides PLAYER & GOALS); both optional, and a blank
          field clears it. */}
      {(isSelf || statsSaved.heightCm || statsSaved.weightKg) && (
        <View style={styles.notes}>
          <View style={styles.notesHeader}>
            <View style={styles.notesBar} />
            <Text style={styles.notesTitle} numberOfLines={1}>STATS</Text>
            {isSelf && !editingStats && (
              <PillButton
                label={statsSaved.heightCm || statsSaved.weightKg ? 'EDIT' : '＋ ADD'}
                tone="ice"
                size="sm"
                onPress={() => setEditingStats(true)}
              />
            )}
          </View>
          <View style={styles.notesDivider} />

          <View style={styles.statRow}>
            <StatField
              label="HEIGHT" unit="CM"
              value={editingStats ? heightCm : statsSaved.heightCm}
              editing={editingStats}
              onChangeText={setHeightCm}
              bounds={STAT_BOUNDS.heightCm}
              onHistory={() => openHistory('height_cm', 'CM', 'HEIGHT')}
            />
            <StatField
              label="WEIGHT" unit="KG"
              value={editingStats ? weightKg : statsSaved.weightKg}
              editing={editingStats}
              onChangeText={setWeightKg}
              bounds={STAT_BOUNDS.weightKg}
              onHistory={() => openHistory('weight_kg', 'KG', 'WEIGHT')}
            />
          </View>

          {editingStats && (
            <View style={styles.notesActions}>
              <PillButton
                label={savingStats ? 'SAVING…' : 'SAVE'}
                tone="jade"
                onPress={saveStats}
                loading={savingStats}
              />
              {!savingStats && (
                <PillButton label="CANCEL" tone="muted" size="sm" onPress={cancelStats} />
              )}
            </View>
          )}
        </View>
      )}

      {/* PLAYER & GOALS — the player's own words, sitting on the card itself and
          directly above the signature move. Read-only when this is somebody
          else's card; on your own it flips to a form with EDIT. */}
      {(isSelf || notesSaved.bio || notesSaved.endGoal || notesSaved.identity) && (
        <View style={styles.notes}>
          <View style={styles.notesHeader}>
            <View style={styles.notesBar} />
            <Text style={styles.notesTitle} numberOfLines={1}>PLAYER & GOALS</Text>
            {isSelf && !editingNotes && (
              <PillButton
                label={notesSaved.bio || notesSaved.endGoal || notesSaved.identity ? 'EDIT' : '＋ WRITE'}
                tone="ice"
                size="sm"
                onPress={() => setEditingNotes(true)}
              />
            )}
          </View>
          <View style={styles.notesDivider} />

          <NoteField
            label="PLAYER DESCRIPTION"
            hint={isSelf
              ? 'Who are you as a player? Where you started, what you train for, what drives you.'
              : 'Nothing written yet.'}
            value={bio}
            editing={editingNotes}
            onChangeText={setBio}
          />
          <View style={styles.noteDivider} />
          <NoteField
            label="END GOAL"
            hint={isSelf
              ? "The one thing you're chasing. Name it — a skill, a hold, a number."
              : 'Nothing written yet.'}
            value={endGoal}
            editing={editingNotes}
            onChangeText={setEndGoal}
          />
          <View style={styles.noteDivider} />
          {/* IDENTITY — who the player IS (not what they want). Its own column,
              because other features read it. */}
          <NoteField
            label="IDENTITY"
            hint={isSelf
              ? 'Who you are becoming. Say it as a fact — "I am an athlete who…"'
              : 'Nothing written yet.'}
            value={identity}
            editing={editingNotes}
            onChangeText={setIdentity}
          />

          {editingNotes && (
            <View style={styles.notesActions}>
              <PillButton
                label={savingNotes ? 'SAVING…' : 'SAVE'}
                tone="jade"
                onPress={saveNotes}
                loading={savingNotes}
              />
              {!savingNotes && (
                <PillButton label="CANCEL" tone="muted" size="sm" onPress={cancelNotes} />
              )}
            </View>
          )}
        </View>
      )}

      {/* The identity page can report its own failure now that it can save. */}
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {/* Swipe teaser — tells the player the signature move lives one swipe left,
          and doubles as a tap target to get there. */}
      <Pressable style={styles.swipeTeaser} onPress={() => goToPage(1)}>
        <View style={styles.swipeTeaserText}>
          <Text style={styles.swipeTeaserTitle}>SIGNATURE MOVE</Text>
          <Text style={styles.swipeTeaserSub}>
            {isSelf && !data.signatureVideoUrl
              ? 'Swipe left to add your best clip'
              : 'Swipe left to watch'}
          </Text>
        </View>
        <Text style={styles.swipeTeaserArrow}>‹</Text>
      </Pressable>

      {/* DELETE ACCOUNT — the player closing their own account. Last, small and
          red, behind the typed-DELETE confirm (App Store 5.1.1(v)). */}
      {isSelf && myRole && myRole !== 'admin' && (
        <Pressable style={styles.deleteAccount} onPress={() => setDeleteOpen(true)}>
          <Text style={styles.deleteAccountText}>DELETE ACCOUNT</Text>
        </Pressable>
      )}
    </ScrollView>
  );

  // ── Page 1 — signature move ──
  const signaturePage = size && data && (
    // A COLUMN, not a scroller: the stage takes every pixel the buttons don't,
    // and the buttons sit outside it — so the clip is as big as the page allows
    // and the actions can never be clipped by the card frame. The page carries no
    // SIGNATURE MOVE heading any more (the card title + the page dots already say
    // where you are); that row was 34px of the clip's height.
    <View style={{ width: size.width, height: size.height }}>
      <View style={styles.sigStage} onLayout={onStageLayout}>
        {!stage ? null : data.signatureVideoUrl ? (() => {
          // Fit the clip to its real shape inside the MEASURED stage, so it's never
          // a giant dark box (desktop) or a letterboxed one (phone). Sized to sit
          // INSIDE the icy frame — subtract the frame's padding + border so the
          // framed box lands at the right width.
          const inset = 2 * (SIG_FRAME_PAD + SIG_FRAME_BORDER);
          const { w, h } = fitWithin(stage.width - inset, stage.height - inset, vidRatio);
          return (
            // Framed container — the rounded/glowing border lives on this View, NOT on
            // the <video> (a rounded <video> paints black in Chromium — see VideoPlayer),
            // so the clip reads as "contained in a frame" without that bug.
            <View style={styles.videoFrame}>
              <VideoPlayer
                url={data.signatureVideoUrl}
                width={w}
                height={h}
                onRatio={setVidRatio}
              />
            </View>
          );
        })() : (
          <View style={styles.videoEmpty}>
            <Text style={styles.muted}>
              {isSelf ? 'Show off your proudest rep — add your best clip.' : 'No signature clip yet.'}
            </Text>
          </View>
        )}
      </View>

      {isSelf && (
        <View style={styles.actions}>
          <PillButton
            label={
              busy === 'signature' ? 'WORKING…'
                : data.signatureVideoUrl ? 'REPLACE CLIP' : '＋  ADD SIGNATURE VIDEO'
            }
            tone="gold"
            onPress={() => pickAndUpload('signature')}
            loading={busy === 'signature'}
          />
          {data.signatureVideoUrl && busy !== 'signature' && (
            <PillButton
              label="REMOVE"
              tone="danger"
              variant="outline"
              size="sm"
              onPress={handleRemoveSignature}
            />
          )}
        </View>
      )}

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
    </View>
  );

  return (
    <ScreenFrame fill ready={!loading}>
      <View style={styles.card}>
        {/* Top bar: BACK · page dots · spacer (keeps the dots centered). */}
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.pill}>
            <Text style={styles.pillText}>← BACK</Text>
          </TouchableOpacity>

          <View style={styles.dots}>
            <TouchableOpacity onPress={() => goToPage(0)} hitSlop={8}>
              <View style={[styles.dot, page === 0 && styles.dotActive]} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => goToPage(1)} hitSlop={8}>
              <View style={[styles.dot, page === 1 && styles.dotActive]} />
            </TouchableOpacity>
          </View>

          <View style={styles.pillSpacer} />
        </View>

        <Text style={styles.title} numberOfLines={1}>PLAYER CARD</Text>

        {/* Swipeable pager — identity (left) ⇄ signature move (right). */}
        <KeyboardAvoidingView
          style={styles.pagerArea}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          onLayout={onLayout}
        >
          {loading ? (
            <View style={styles.center}><ActivityIndicator size="large" color={ACCENT} /></View>
          ) : !data ? (
            <View style={styles.center}><Text style={styles.muted}>Profile unavailable.</Text></View>
          ) : size ? (
            <ScrollView
              ref={pagerRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              scrollEventThrottle={16}
              style={styles.pager}
            >
              {identityPage}
              {signaturePage}
            </ScrollView>
          ) : null}
        </KeyboardAvoidingView>

        {/* HISTORY sheet — one metric's whole track, newest first. Append-only
            on the server, so this is a record and not a form. */}
        <Modal
          visible={!!history}
          transparent
          animationType="fade"
          onRequestClose={() => setHistory(null)}
        >
          <View style={styles.historyOverlay}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setHistory(null)} />
            <View style={styles.historySheet}>
              <View style={styles.notesHeader}>
                <View style={styles.notesBar} />
                <Text style={styles.notesTitle} numberOfLines={1}>{history?.label} HISTORY</Text>
                <PillButton label="CLOSE" tone="ice" size="sm" onPress={() => setHistory(null)} />
              </View>
              <View style={styles.notesDivider} />

              {history?.loading ? (
                <ActivityIndicator color={ACCENT} />
              ) : history?.error ? (
                <Text style={styles.error}>{history.error}</Text>
              ) : !history?.rows.length ? (
                <Text style={styles.muted}>
                  Nothing logged yet — every change you save from here on is kept.
                </Text>
              ) : (
                <ScrollView style={styles.historyList} showsVerticalScrollIndicator={false}>
                  {history.rows.map((r, i) => (
                    <View key={r.id} style={[styles.historyRow, i === 0 && styles.historyRowLatest]}>
                      <Text style={styles.historyValue} numberOfLines={1}>{r.value} {history.unit}</Text>
                      <Text style={styles.historyWhen} numberOfLines={1}>{historyDate(r.recordedAt)}</Text>
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>

        <TypeDeleteModal
          visible={deleteOpen}
          title="DELETE ACCOUNT"
          body="Your account and everything in it — check-ups, workouts, clips, progress and payment history — will be gone for good. There is no undo."
          onClose={() => setDeleteOpen(false)}
          onConfirm={async () => {
            // deleteOwnAccount signs out, which drops the app to the login
            // screen and unmounts this one — nothing to navigate.
            await deleteOwnAccount();
          }}
        />
      </View>
    </ScreenFrame>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, backgroundColor: C.bg },

  // ── Top bar (BACK · dots · spacer) ──
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 14, paddingVertical: 12,
  },
  pill: {
    paddingHorizontal: 16, paddingVertical: 9,
    borderRadius: 22, borderWidth: 1.5, borderColor: ACCENT,
    backgroundColor: 'rgba(205,243,255,0.10)',
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.45, shadowRadius: 10,
  },
  pillText: { fontFamily: F.heading, color: ACCENT, fontSize: 14, letterSpacing: 2 },
  pillSpacer: { width: 84 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 9, height: 9, borderRadius: 999, backgroundColor: 'rgba(205,243,255,0.28)' },
  dotActive: {
    backgroundColor: ACCENT,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.8, shadowRadius: 8,
  },

  title: {
    fontFamily: F.heading, fontSize: 26, color: ACCENT, letterSpacing: 6,
    textTransform: 'uppercase', textAlign: 'center', paddingBottom: 12,
    textShadowColor: 'rgba(205,243,255,0.5)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 18,
  },

  pagerArea: { flex: 1 },
  pager: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  muted: { fontFamily: F.bodyMed, fontSize: 15, color: '#5a7a9a', letterSpacing: 0.6, textAlign: 'center', lineHeight: 22 },

  // ── Page 0 — identity ──
  identityContent: { alignItems: 'center', paddingHorizontal: 24, paddingTop: 10, paddingBottom: 30 },
  portraitWrap: { alignItems: 'center', marginTop: 4 },
  portraitRing: {
    width: 140, height: 140, borderRadius: 70,
    borderWidth: 2, borderColor: ACCENT,
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.surface,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.5, shadowRadius: 20,
  },
  portrait: { width: 124, height: 124, borderRadius: 62 },
  portraitEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(205,243,255,0.10)' },
  portraitInitials: {
    fontFamily: F.heading, fontSize: 52, color: ACCENT, letterSpacing: 2,
    textShadowColor: 'rgba(205,243,255,0.6)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14,
  },
  portraitBusy: {
    ...StyleSheet.absoluteFillObject, borderRadius: 70,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(5,9,18,0.55)',
  },
  portraitHint: { fontFamily: F.heading, fontSize: 12, color: '#5a7a9a', letterSpacing: 2, marginTop: 12 },
  name: {
    fontFamily: F.heading, fontSize: 40, color: '#FFFFFF', letterSpacing: 3,
    textAlign: 'center', marginTop: 20,
    textShadowColor: 'rgba(255,255,255,0.65)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 18,
  },
  // ── PLAYER & GOALS panel (identity page) ──
  // The app's standard panel language (accent bar · glow title · hairline
  // divider), painted in the card's ice rather than the house blue so it reads
  // as part of the card and not as a transplanted PROFILE-tab box.
  notes: {
    alignSelf: 'stretch', marginTop: 26,
    backgroundColor: '#070d1a',
    borderRadius: rr(14), borderWidth: 1.5, borderColor: 'rgba(205,243,255,0.30)',
    paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.18, shadowRadius: 14,
  },
  notesHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  notesBar: {
    width: 4, height: 22, borderRadius: 2, backgroundColor: ACCENT,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.9, shadowRadius: 6,
  },
  notesTitle: {
    flex: 1, fontFamily: F.heading, fontSize: 18, color: ACCENT, letterSpacing: 2,
    textShadowColor: 'rgba(205,243,255,0.35)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 12,
  },
  notesDivider: { height: 1, backgroundColor: 'rgba(205,243,255,0.22)', marginTop: 14, marginBottom: 16 },
  notesActions: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 18 },

  noteField: { gap: 8 },
  noteLabel: { fontFamily: F.heading, fontSize: 12, color: '#5a7a9a', letterSpacing: 3 },
  noteText: { fontFamily: F.bodyMed, fontSize: 15, color: C.text, letterSpacing: 0.3, lineHeight: 23 },
  noteEmpty: { color: '#3a5a7a', fontStyle: 'italic' },
  noteDivider: { height: 1, backgroundColor: 'rgba(205,243,255,0.16)', marginVertical: 16 },
  noteInput: {
    fontFamily: F.bodyMed, fontSize: 15, color: C.text, letterSpacing: 0.3, lineHeight: 22,
    minHeight: 92, borderRadius: rr(12), borderWidth: 1, borderColor: 'rgba(205,243,255,0.45)',
    backgroundColor: C.lockedBg, paddingHorizontal: 12, paddingVertical: 10,
  },
  noteCounter: { fontFamily: F.bodyMed, fontSize: 11, color: '#2a4a6a', letterSpacing: 1, alignSelf: 'flex-end' },

  // ── ACHIEVEMENTS / STATS cells ──
  // Two cells side by side in one panel; they wrap on a narrow phone rather
  // than squeezing a value onto two lines.
  statRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  statCell: { flexGrow: 1, flexBasis: 120, gap: 8 },
  statValue: { fontFamily: F.heading, fontSize: 18, color: ACCENT, letterSpacing: 1.5 },
  statInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statInput: {
    flex: 1, fontFamily: F.heading, fontSize: 18, color: C.text, letterSpacing: 1.5,
    borderRadius: rr(12), borderWidth: 1, borderColor: 'rgba(205,243,255,0.45)',
    backgroundColor: C.lockedBg, paddingHorizontal: 12, paddingVertical: 9,
  },
  statUnit: { fontFamily: F.heading, fontSize: 13, color: '#5a7a9a', letterSpacing: 2 },
  achieveRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 10 },
  achieveText: { fontFamily: F.heading, fontSize: 18, color: ACCENT, letterSpacing: 1.5 },
  historyLink: { alignSelf: 'flex-start', marginTop: 2 },
  historyLinkText: { fontFamily: F.heading, fontSize: 14, color: '#7fa8c8', letterSpacing: 2 },

  // ── HISTORY sheet ──
  historyOverlay: {
    flex: 1, backgroundColor: 'rgba(2,5,12,0.84)',
    justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20,
  },
  historySheet: {
    width: '100%', maxWidth: 460, maxHeight: '76%',
    backgroundColor: '#070d1a',
    borderRadius: rr(16), borderWidth: 1.5, borderColor: 'rgba(205,243,255,0.30)',
    paddingHorizontal: 16, paddingTop: 16, paddingBottom: 18,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.22, shadowRadius: 18,
  },
  historyList: { alignSelf: 'stretch' },
  // A row is two facts of equal weight — the number and the day it was true — so
  // they're the same size and the same type. There is a whole sheet of room here;
  // nothing in this list should have to be squinted at.
  historyRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16,
    paddingVertical: 18, borderBottomWidth: 1, borderBottomColor: 'rgba(205,243,255,0.14)',
  },
  // The newest measurement is the one on the card right now — say so quietly.
  historyRowLatest: { borderBottomColor: 'rgba(205,243,255,0.30)' },
  historyValue: { fontFamily: F.heading, fontSize: 24, color: ACCENT, letterSpacing: 1.5 },
  // Shrinks before the number does on a narrow phone; neither ever wraps.
  historyWhen: {
    fontFamily: F.heading, fontSize: 24, color: '#7fa8c8', letterSpacing: 1.5,
    flexShrink: 1, textAlign: 'right',
  },

  // Swipe teaser at the bottom of the identity page.
  swipeTeaser: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    alignSelf: 'stretch', marginTop: 34,
    borderRadius: rr(14), borderWidth: 1, borderColor: 'rgba(205,243,255,0.35)',
    backgroundColor: 'rgba(205,243,255,0.06)', paddingVertical: 16, paddingHorizontal: 18,
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.15, shadowRadius: 10,
  },
  swipeTeaserText: { flex: 1, gap: 4 },
  swipeTeaserTitle: { fontFamily: F.heading, fontSize: 18, color: ACCENT, letterSpacing: 2 },
  swipeTeaserSub: { fontFamily: F.bodyMed, fontSize: 13, color: '#5a7a9a', letterSpacing: 0.4 },
  swipeTeaserArrow: { fontFamily: F.heading, fontSize: 34, color: ACCENT, marginTop: -4 },

  deleteAccount: {
    alignSelf: 'center',
    marginTop: 28,
    marginBottom: 8,
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: rr(12),
    borderWidth: 1,
    borderColor: 'rgba(255,42,60,0.45)',
  },
  deleteAccountText: {
    fontFamily: F.heading,
    fontSize: 12,
    color: C.alarmRed,
    letterSpacing: 2.5,
  },

  // ── Page 1 — signature move ──
  // The stage soaks up the leftover height; the actions row underneath keeps its
  // own bottom padding so the pills clear the card frame and the tab bar.
  sigStage: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 16, paddingTop: 4,
  },
  // Icy frame around the signature clip — a matte inset + glowing accent border
  // so the video reads as "mounted in a frame" rather than a raw tacked-on box.
  videoFrame: {
    padding: SIG_FRAME_PAD,
    borderRadius: rr(18),
    borderWidth: SIG_FRAME_BORDER,
    borderColor: 'rgba(205,243,255,0.55)',
    backgroundColor: C.lockedBg,
    alignSelf: 'center',
    overflow: 'hidden',
    shadowColor: ACCENT, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.35, shadowRadius: 16,
  },
  videoEmpty: {
    alignSelf: 'stretch', flex: 1, minHeight: 160, borderRadius: rr(12),
    borderWidth: 1, borderColor: 'rgba(205,243,255,0.25)', borderStyle: 'dashed',
    backgroundColor: C.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24,
  },
  actions: {
    flexDirection: 'row', gap: 12, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap',
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18,
  },
  error: { fontFamily: F.bodyMed, fontSize: 14, color: '#FF6B6B', letterSpacing: 0.4, textAlign: 'center', marginTop: 16, lineHeight: 20 },
});
