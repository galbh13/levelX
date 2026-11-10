import { Platform } from 'react-native';
import { supabase } from './supabase';
import { ADMIN_VIDEO_BUCKET, uploadAssetToBucket, videoMeta } from './storageUpload';
import { isCloudinaryPath } from './cloudinaryVideo';
import { getCourse } from './systemCourses';

// Tutorial clips go to SUPABASE STORAGE (2026-10-27), not Cloudinary. They're
// watched on phones only, so Cloudinary's HEVC→H.264 transcode isn't needed,
// and its free plan caps a video at 100 MB. The project is on Supabase Pro;
// the real per-file ceiling is the project's global upload limit
// (Dashboard → Storage → Settings) — keep this cap at or below it.
// Lessons uploaded before this still play from Cloudinary.
const TUTORIAL_MAX_BYTES = 1024 * 1024 * 1024;

// Only Supabase-bucket paths can be removed from the client; Cloudinary assets
// need the API secret, so they're left on Cloudinary.
function bucketPaths(paths) {
  return paths.filter(p => p && !isCloudinaryPath(p));
}

// ── TUTORIALS — the coach's video courses ───────────────────────────────────
// A tutorial is a titled course holding an ordered list of lessons (one clip
// each). Tables + RLS: supabase/migrations/20261006_tutorials.sql.
//
// Players read published tutorials only and write nothing but their own
// "finished this lesson" marks. The admin authors everything from
// AdminTutorialsScreen / AdminTutorialEditScreen.

// ─── Reads ──────────────────────────────────────────────────────────────────

// ─── Which course ───────────────────────────────────────────────────────────
// Every row here is a MODULE of one of THE SYSTEM's courses (lib/systemCourses);
// its `section` column holds that course's key. Rows from before the column
// existed read as 'tutorial'.
export const sectionOf = key => {
  const c = getCourse(key);
  return { key: c.key, title: c.title.toUpperCase(), noun: 'MODULE', color: c.color };
};

// Every tutorial the caller can see (RLS hides drafts from players), each with
// its lessons attached and in order. Pass a section key to get one shelf only.
// select('*') rather than a column list so this still works before the
// `section` migration has been run.
export async function fetchTutorials(section) {
  const [tRes, vRes] = await Promise.all([
    supabase.from('tutorials')
      .select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: true }),
    supabase.from('tutorial_videos')
      // '*' so the lesson `assignment` column is picked up without breaking
      // before 20261028_lesson_assignment.sql has run.
      .select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);
  if (tRes.error) throw tRes.error;
  if (vRes.error) throw vRes.error;
  const byTutorial = {};
  (vRes.data ?? []).forEach(v => { (byTutorial[v.tutorial_id] ??= []).push(v); });
  return (tRes.data ?? [])
    .filter(t => !section || (t.section ?? 'tutorial') === section)
    .map(t => ({ ...t, videos: byTutorial[t.id] ?? [] }));
}

export async function fetchTutorial(id) {
  const all = await fetchTutorials();
  return all.find(t => t.id === id) ?? null;
}

// Set of lesson ids the signed-in player has finished. Error-swallowing: a
// missing table must not break the course screens.
export async function fetchMyProgress() {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return new Set();
    const { data, error } = await supabase
      .from('tutorial_progress').select('video_id').eq('user_id', user.id);
    if (error) return new Set();
    return new Set((data ?? []).map(r => r.video_id));
  } catch {
    return new Set();
  }
}

export async function setLessonDone(videoId, done) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  if (done) {
    await supabase.from('tutorial_progress')
      .upsert({ user_id: user.id, video_id: videoId }, { onConflict: 'user_id,video_id' });
  } else {
    await supabase.from('tutorial_progress')
      .delete().eq('user_id', user.id).eq('video_id', videoId);
  }
}

// ─── Admin writes ───────────────────────────────────────────────────────────

export async function createTutorial(title, description = '', section = 'tutorial') {
  const { data: last } = await supabase
    .from('tutorials').select('order_index')
    .order('order_index', { ascending: false }).limit(1);
  const order_index = (last?.[0]?.order_index ?? -1) + 1;
  const row = { title: title.trim(), description: description.trim() || null, order_index };
  // 'tutorial' is the column default, so plain tutorials don't depend on the
  // section migration having been run.
  if (section !== 'tutorial') row.section = section;
  const { data, error } = await supabase
    .from('tutorials')
    .insert(row)
    .select().single();
  if (error) {
    if (/section/i.test(error.message ?? '')) {
      throw new Error('Run supabase/migrations/20261027_system_courses.sql in the Supabase SQL editor first.');
    }
    throw error;
  }
  return { ...data, videos: [] };
}

export async function updateTutorial(id, patch) {
  const { error } = await supabase
    .from('tutorials')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) {
    if ('assignment' in patch && /assignment/i.test(error.message ?? '')) {
      throw new Error('Run supabase/migrations/20261028_module_assignment.sql in the Supabase SQL editor first.');
    }
    throw error;
  }
}

// Deletes the tutorial (lessons cascade) and then tries to clear the clips out
// of storage. The storage half is best-effort — a leftover file costs space,
// a failed delete must not resurrect the row.
export async function deleteTutorial(tutorial) {
  const { error } = await supabase.from('tutorials').delete().eq('id', tutorial.id);
  if (error) throw error;
  const paths = bucketPaths((tutorial.videos ?? []).map(v => v.storage_path));
  if (paths.length) {
    try { await supabase.storage.from(ADMIN_VIDEO_BUCKET).remove(paths); } catch {}
  }
}

// Persist an order: `rows` is the list in its new order, each gets its index.
export async function saveOrder(table, rows) {
  await Promise.all(rows.map((r, i) =>
    supabase.from(table).update({ order_index: i }).eq('id', r.id)));
}

// Upload a picked clip and append it to the tutorial as its last lesson.
export async function addLesson(tutorialId, asset, { title, orientation, durationSec, orderIndex, onProgress }) {
  const { ext, contentType } = videoMeta(asset);
  const path = `tutorials/${tutorialId}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const url = await uploadAssetToBucket(ADMIN_VIDEO_BUCKET, path, asset, {
    contentType, upsert: false, maxBytes: TUTORIAL_MAX_BYTES, sizeLabel: 'video', onProgress,
  });
  const { data, error } = await supabase
    .from('tutorial_videos')
    .insert({
      tutorial_id: tutorialId,
      title: title.trim(),
      video_url: url,
      storage_path: path,
      orientation,
      duration_sec: durationSec ?? null,
      order_index: orderIndex,
    })
    .select().single();
  if (error) throw error;
  return data;
}

export async function updateLesson(id, patch) {
  const { error } = await supabase.from('tutorial_videos').update(patch).eq('id', id);
  if (error) {
    if ('assignment' in patch && /assignment/i.test(error.message ?? '')) {
      throw new Error('Run supabase/migrations/20261028_lesson_assignment.sql in the Supabase SQL editor first.');
    }
    throw error;
  }
}

export async function deleteLesson(lesson) {
  const { error } = await supabase.from('tutorial_videos').delete().eq('id', lesson.id);
  if (error) throw error;
  if (bucketPaths([lesson.storage_path]).length) {
    try { await supabase.storage.from(ADMIN_VIDEO_BUCKET).remove([lesson.storage_path]); } catch {}
  }
}

// ─── Clip inspection ────────────────────────────────────────────────────────

// Orientation + length of a picked clip, so the coach doesn't have to say which
// is which. The picker reports width/height (and duration in ms) on native; on
// web it often doesn't, so we read the file's own metadata off a throwaway
// <video>. Falls back to landscape if nothing can be read — the coach can flip it.
export async function inspectClip(asset) {
  let w = asset.width, h = asset.height;
  let durationSec = asset.duration ? Math.round(asset.duration / 1000) : null;

  if ((!w || !h || !durationSec) && Platform.OS === 'web' && typeof document !== 'undefined') {
    const meta = await new Promise(resolve => {
      const v = document.createElement('video');
      const done = (m) => { clearTimeout(t); v.removeAttribute('src'); resolve(m); };
      const t = setTimeout(() => done(null), 6000);
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => done({ w: v.videoWidth, h: v.videoHeight, d: v.duration });
      v.onerror = () => done(null);
      v.src = asset.uri;
    });
    if (meta) {
      if (!w || !h) { w = meta.w; h = meta.h; }
      if (!durationSec && Number.isFinite(meta.d)) durationSec = Math.round(meta.d);
    }
  }
  return {
    orientation: w && h && h > w ? 'portrait' : 'landscape',
    durationSec: durationSec || null,
  };
}

// ─── Formatting ─────────────────────────────────────────────────────────────

export function fmtDuration(sec) {
  if (!sec) return null;
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function totalDuration(videos) {
  const sum = (videos ?? []).reduce((a, v) => a + (v.duration_sec ?? 0), 0);
  if (!sum) return null;
  const m = Math.round(sum / 60);
  return m < 1 ? '<1 MIN' : `${m} MIN`;
}

// The file name without its extension, tidied — the default lesson title.
export function titleFromFile(asset) {
  const n = asset?.fileName ?? '';
  const base = n.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_-]+/g, ' ').trim();
  return base && !/^(IMG|VID|PXL|MOV)\s?\d/i.test(base) ? base : '';
}
