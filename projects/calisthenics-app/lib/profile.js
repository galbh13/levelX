import { Platform } from 'react-native';
import { supabase } from './supabase';
import { uploadAssetToBucket } from './storageUpload';
import { computeLvl, computeClassMax } from './computeLvl';
import { evaluatePrestige, prestigeStars } from './prestige';
import { DEFAULT_JOB } from './jobs';

// Player profile ("Hunter Status") helpers — the portrait + one signature video,
// plus a derived read of everything the status card shows (name · LVL · class ·
// prestige stars). See DATABASE.md `profiles` (avatar_url / signature_video_url)
// and migration 20260723_player_profiles.sql.

export const PROFILE_BUCKET   = 'profile-media';   // avatars only (Supabase Storage)
export const MAX_AVATAR_MB    = 8;
export const MAX_AVATAR_BYTES = MAX_AVATAR_MB * 1024 * 1024;
export const MAX_SIGNATURE_MB    = 50;
export const MAX_SIGNATURE_BYTES = MAX_SIGNATURE_MB * 1024 * 1024;

// ── Signature videos → Cloudinary (transcodes to H.264) ─────────────────────
// Phones record HEVC/H.265, which desktop browsers can't decode (audio plays,
// frame is black). Cloudinary transcodes server-side, so the clip plays on phone
// AND desktop. The phone only waits for a normal upload; the heavy conversion runs
// on Cloudinary, not the device. Unsigned upload preset → no secret in the client.
// (Avatars stay in Supabase Storage — images have no codec problem.)
const CLOUDINARY_CLOUD  = 'lwfbixc6';
const CLOUDINARY_PRESET = 'levelx_signatures';

// Always-H.264 delivery URL for a Cloudinary video public_id — the codec desktop
// browsers can decode (f_mp4 container + vc_h264 codec; q_auto for size).
function cloudinaryH264Url(publicId) {
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD}/video/upload/f_mp4,vc_h264,q_auto/${publicId}.mp4`;
}

// Everything the Hunter Status screen renders for ONE player. The identity line
// (LVL / class / stars) is computed the SAME way HomeScreen and the leaderboard
// do it — nothing is stored for it. Works for the signed-in player OR any group
// co-member (co-member reads of profiles / class_quests / completions are allowed
// by the shares_group_with RLS the leaderboard already relies on).
export async function fetchHunterProfile(userId) {
  if (!userId) return null;

  const { data: p } = await supabase
    .from('profiles')
    .select('id, full_name, avatar_url, signature_video_url, class_id, job, prestige_count')
    .eq('id', userId)
    .single();
  if (!p) return null;

  const [classRes, lvlVal, maxLvlVal, questsRes, complRes, classCountRes] = await Promise.all([
    p.class_id
      ? supabase.from('classes').select('name, prestige_at, order_index').eq('id', p.class_id).single()
      : Promise.resolve({ data: null }),
    computeLvl(userId, p.class_id),
    computeClassMax(p.class_id),
    p.class_id
      ? supabase.from('class_quests').select('id, name, chain, quest_type, prerequisites').eq('class_id', p.class_id)
      : Promise.resolve({ data: [] }),
    supabase.from('student_quest_completions').select('quest_id').eq('student_id', userId),
    // Per-job class count — stars reflect classes overcome within the player's own
    // job ladder, not the total across every job.
    supabase.from('classes').select('id', { count: 'exact', head: true }).eq('job', p.job ?? DEFAULT_JOB),
  ]);

  const prestigeEval = evaluatePrestige({
    job:          p.job ?? DEFAULT_JOB,
    orderIndex:   classRes.data?.order_index ?? 0,
    quests:       questsRes.data ?? [],
    completedIds: new Set((complRes.data ?? []).map(c => c.quest_id)),
    lvl:          lvlVal ?? 0,
    prestigeAt:   classRes.data?.prestige_at ?? 80,
  });
  const stars = prestigeStars({
    orderIndex:    classRes.data?.order_index ?? 0,
    classCount:    classCountRes.count ?? null,
    finalClassMet: prestigeEval.ok,
  });

  return {
    id:                p.id,
    fullName:          p.full_name ?? null,
    avatarUrl:         p.avatar_url ?? null,
    signatureVideoUrl: p.signature_video_url ?? null,
    className:         classRes.data?.name ?? null,
    // 0-based in the DB; the card shows it as "CLASS 3" (players only ever know
    // their ladder by number — the class NAMES are a job-level detail they
    // aren't shown yet).
    classOrder:        classRes.data?.order_index ?? null,
    lvl:               lvlVal ?? 0,
    maxLvl:            maxLvlVal ?? 0,
    stars,
    prestigeReady:     prestigeEval.ok,
  };
}

// Upload/replace a file in the profile-media bucket, then point the given profile
// column at it and delete the PREVIOUS file (these are permanent, so replace
// instead of accumulate). `kind` = 'avatar' | 'signature'; `urlCol`/`pathCol` are
// the profile columns to write. Shared by the two public helpers below.
async function replaceProfileFile(userId, asset, { kind, urlCol, pathCol, maxBytes, defaultExt, contentPrefix, sizeLabel }) {
  const ext  = (asset.uri.split('.').pop() ?? defaultExt).toLowerCase().split('?')[0];
  const path = `${userId}/${kind}-${Date.now()}.${ext}`;

  // Goes through the shared uploader: on the APK a fetched Blob has no bytes in
  // JS, so uploading one fails with a bare "Network request failed".
  const publicUrl = await uploadAssetToBucket(PROFILE_BUCKET, path, asset, {
    contentType: `${contentPrefix}/${ext === 'jpg' ? 'jpeg' : ext}`,
    upsert: true, maxBytes, sizeLabel,
  });

  // Read the old path BEFORE overwriting so we can drop the stale file after.
  const { data: prev } = await supabase.from('profiles').select(pathCol).eq('id', userId).single();

  const { error: updErr } = await supabase
    .from('profiles')
    .update({ [urlCol]: publicUrl, [pathCol]: path })
    .eq('id', userId);
  if (updErr) throw updErr;

  const oldPath = prev?.[pathCol];
  if (oldPath && oldPath !== path) {
    await supabase.storage.from(PROFILE_BUCKET).remove([oldPath]).catch(() => {});
  }
  return publicUrl;
}

// Replace the player's portrait. `asset` is an expo-image-picker Images asset.
export function uploadAvatar(userId, asset) {
  return replaceProfileFile(userId, asset, {
    kind: 'avatar', urlCol: 'avatar_url', pathCol: 'avatar_path',
    maxBytes: MAX_AVATAR_BYTES, defaultExt: 'jpg', contentPrefix: 'image', sizeLabel: 'image',
  });
}

// Replace the player's signature-move clip. Uploads the raw clip to Cloudinary
// (which transcodes to H.264), then stores the H.264 delivery URL + the Cloudinary
// public_id on the profile. `asset` is an expo-image-picker Videos asset.
export async function uploadSignatureVideo(userId, asset) {
  const form = new FormData();

  if (Platform.OS === 'web') {
    // Web (incl. levelx.expo.app in a phone browser): send the real Blob/File.
    const res = await fetch(asset.uri);
    const blob = await res.blob();
    if (blob.size > MAX_SIGNATURE_BYTES) {
      throw new Error(`That clip is ${(blob.size / 1024 / 1024).toFixed(0)} MB. Max is ${MAX_SIGNATURE_MB} MB.`);
    }
    const ext = (asset.uri.split('.').pop() ?? 'mp4').toLowerCase().split('?')[0];
    // Pass a filename so Cloudinary reliably detects the video resource.
    form.append('file', blob, `signature.${ext.length <= 4 ? ext : 'mp4'}`);
  } else {
    // Native RN: FormData takes a { uri, name, type } file descriptor.
    const ext = (asset.uri.split('.').pop() ?? 'mp4').toLowerCase().split('?')[0];
    form.append('file', { uri: asset.uri, name: `signature.${ext}`, type: `video/${ext}` });
  }
  form.append('upload_preset', CLOUDINARY_PRESET);

  const resp = await fetch(
    `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/video/upload`,
    { method: 'POST', body: form },
  );
  const data = await resp.json();
  if (!resp.ok || !data.public_id) {
    throw new Error(data?.error?.message || 'Video upload failed.');
  }

  const url = cloudinaryH264Url(data.public_id);
  const { error } = await supabase
    .from('profiles')
    .update({ signature_video_url: url, signature_video_path: data.public_id })
    .eq('id', userId);
  if (error) throw error;
  return url;
}

// Clear the signature clip: its DB pointers (+ a LEGACY Supabase file if any).
// Cloudinary assets aren't deleted from the client (that needs a signed API call);
// they're small and just fall out of use — acceptable.
export async function removeSignatureVideo(userId) {
  const { data: prev } = await supabase
    .from('profiles').select('signature_video_path').eq('id', userId).single();
  const { error } = await supabase
    .from('profiles')
    .update({ signature_video_url: null, signature_video_path: null })
    .eq('id', userId);
  if (error) throw error;
  // Legacy clips lived in Supabase Storage (path like `<uid>/signature-…`);
  // Cloudinary public_ids look like `signatures/…`. Only clean up the former.
  const p = prev?.signature_video_path;
  if (p && !p.startsWith('signatures/')) {
    await supabase.storage.from(PROFILE_BUCKET).remove([p]).catch(() => {});
  }
}

// ── The player's own words (PROFILE tab) ────────────────────────────────────
// `bio` + `end_goal` on `profiles` (migration 20260904_profile_bio_goal.sql).
// Free text, written by the player on the PLAYER & GOALS node, read by nobody
// else — nothing is derived from them.

export const MAX_NOTE_CHARS = 600;

// Read them. Fetched SEPARATELY from fetchHunterProfile on purpose: if the live
// schema hasn't got the columns yet, PostgREST fails the WHOLE select, and
// folding them into the Player Card's query would take that screen down with
// them. Here a missing column just means "no notes yet" — the screen still
// renders, and the save path reports the real error loudly.
export async function fetchPlayerNotes(userId) {
  if (!userId) return { bio: '', endGoal: '' };
  const { data, error } = await supabase
    .from('profiles').select('bio, end_goal').eq('id', userId).maybeSingle();
  if (error) {
    console.error('[profile] fetchPlayerNotes:', error.message);
    return { bio: '', endGoal: '' };
  }
  return { bio: data?.bio ?? '', endGoal: data?.end_goal ?? '' };
}

// Write them. `.select()` on the update is deliberate — PostgREST reports an
// update that matched NO rows as a happy success, so without it a row hidden by
// RLS looks exactly like a save that worked (same reasoning as savePlayerContact).
export async function savePlayerNotes(userId, { bio, endGoal }) {
  const { data, error } = await supabase
    .from('profiles')
    .update({
      bio:      (bio ?? '').trim().slice(0, MAX_NOTE_CHARS) || null,
      end_goal: (endGoal ?? '').trim().slice(0, MAX_NOTE_CHARS) || null,
    })
    .eq('id', userId)
    .select('id');
  if (error) throw new Error(`Didn't save — ${error.message}`);
  if (!data?.length) {
    throw new Error("Didn't save — the profile row wasn't writable (row-level security).");
  }
}

// ── The player's body stats (Player Card → STATS node) ──────────────────────
// `height_cm` + `weight_kg` on `profiles` (migration 20260920_profile_body_stats.sql).
// Player-written, like the notes above — and fetched separately for the SAME
// reason: a column the live schema hasn't caught up with must not take the whole
// Player Card down with it.

// Sane bounds, so a slipped keypress can't store "1750 cm".
export const STAT_BOUNDS = {
  heightCm: { min: 80,  max: 260 },
  weightKg: { min: 25,  max: 300 },
};

// Read them. A missing column just means "not filled in yet".
export async function fetchPlayerStats(userId) {
  if (!userId) return { heightCm: '', weightKg: '' };
  const { data, error } = await supabase
    .from('profiles').select('height_cm, weight_kg').eq('id', userId).maybeSingle();
  if (error) {
    console.error('[profile] fetchPlayerStats:', error.message);
    return { heightCm: '', weightKg: '' };
  }
  return {
    heightCm: data?.height_cm == null ? '' : String(data.height_cm),
    weightKg: data?.weight_kg == null ? '' : String(data.weight_kg),
  };
}

// Blank clears the column; anything else must parse as a number inside bounds.
function parseStat(raw, key, label) {
  const s = String(raw ?? '').trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  const { min, max } = STAT_BOUNDS[key];
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`${label} should be a number between ${min} and ${max}.`);
  }
  return Math.round(n * 10) / 10;
}

// The number a player is ALREADY carrying is their first measurement — it just
// predates the history table. So before anything is appended for a metric, make
// sure the value standing on the profile has a row of its own; otherwise the
// history of a player who set 70.5 kg yesterday would open on "nothing logged
// yet" and the number on the card would belong to no date at all. Stamped with
// now(), because the day it was really set was never recorded.
//
// Only ever fires when the metric has NO rows, so it can't duplicate. A rejected
// insert (someone else's card — RLS allows appends to your own rows only) is not
// an error the caller needs to hear about.
async function seedStatHistory(userId, metric, value) {
  if (value == null) return;
  const { count, error } = await supabase
    .from('profile_body_stat_history')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('metric', metric);
  if (error || count) return;
  await supabase.from('profile_body_stat_history').insert([{ user_id: userId, metric, value }]);
}

// Write them, and APPEND every change to the history table — a weight is only
// interesting as a line, not a point (migration 20260920_body_stat_history.sql).
// `.select()` on the update for the same reason as savePlayerNotes: PostgREST
// calls an update that matched no rows a success.
export async function savePlayerStats(userId, { heightCm, weightKg }) {
  const payload = {
    height_cm: parseStat(heightCm, 'heightCm', 'Height'),
    weight_kg: parseStat(weightKg, 'weightKg', 'Weight'),
  };

  // Read what's there FIRST, so only an actual change is filed. Re-saving the
  // same number (or opening EDIT and tapping SAVE) must not stamp a new row.
  const { data: prev } = await supabase
    .from('profiles').select('height_cm, weight_kg').eq('id', userId).maybeSingle();

  const { data, error } = await supabase
    .from('profiles').update(payload).eq('id', userId).select('id');
  if (error) throw new Error(`Didn't save — ${error.message}`);
  if (!data?.length) {
    throw new Error("Didn't save — the profile row wasn't writable (row-level security).");
  }

  const rows = [];
  for (const [metric, next] of [['height_cm', payload.height_cm], ['weight_kg', payload.weight_kg]]) {
    const before = prev?.[metric] == null ? null : Number(prev[metric]);
    // File the number being replaced first, if it never got a row of its own —
    // otherwise the track would start at the CHANGE and lose where it came from.
    if (before != null) await seedStatHistory(userId, metric, before);
    if (next != null && next !== before) rows.push({ user_id: userId, metric, value: next });
  }
  if (rows.length) {
    // The number IS saved by now; a history table the live schema hasn't caught
    // up with must not turn a good save into an error the player sees.
    const { error: histErr } = await supabase.from('profile_body_stat_history').insert(rows);
    if (histErr) console.error('[profile] body stat history:', histErr.message);
  }

  return {
    heightCm: payload.height_cm == null ? '' : String(payload.height_cm),
    weightKg: payload.weight_kg == null ? '' : String(payload.weight_kg),
  };
}

// One metric's whole track, newest first — what the HISTORY button reads.
// `metric` is 'height_cm' | 'weight_kg'.
export async function fetchStatHistory(userId, metric) {
  if (!userId) return [];

  // Catch up a player whose number predates this table (see seedStatHistory):
  // their current value is logged on first read, so the list opens on the value
  // they're actually carrying rather than on "nothing logged yet".
  const { data: cur } = await supabase
    .from('profiles').select(metric).eq('id', userId).maybeSingle();
  if (cur?.[metric] != null) await seedStatHistory(userId, metric, Number(cur[metric]));

  const { data, error } = await supabase
    .from('profile_body_stat_history')
    .select('id, value, recorded_at')
    .eq('user_id', userId)
    .eq('metric', metric)
    .order('recorded_at', { ascending: false })
    .limit(200);
  if (error) {
    console.error('[profile] fetchStatHistory:', error.message);
    throw new Error(`Couldn't load the history — ${error.message}`);
  }
  return (data ?? []).map(r => ({
    id: r.id,
    value: Number(r.value),
    recordedAt: r.recorded_at,
  }));
}
