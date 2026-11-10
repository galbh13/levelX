import { uploadAdminVideo } from './storageUpload';

// ── Quest explanation videos ────────────────────────────────────────────────
// One coach clip per quest, keyed (class_id, chain) — see
// supabase/migrations/20260926_quest_videos.sql. Shared by every player in the
// class; only the admin writes.

// The quest's video row, or null. Error-swallowing on purpose: a live DB
// without the table must not break the quest tree.
export async function fetchQuestVideo(supabase, classId, chain) {
  try {
    const { data, error } = await supabase
      .from('quest_videos')
      .select('video_url, storage_path')
      .eq('class_id', classId)
      .eq('chain', chain)
      .maybeSingle();
    if (error) return null;
    return data ?? null;
  } catch {
    return null;
  }
}

// Upload a picked video asset and make it this quest's explainer (replacing
// any previous one). Returns the saved row.
export async function saveQuestVideo(supabase, classId, chain, asset, onProgress) {
  // Coach's clip → Cloudinary, up to 100 MB, served as H.264 (see uploadAdminVideo).
  const { url, path } = await uploadAdminVideo('quests', asset, { onProgress });
  const row = {
    class_id: classId, chain, video_url: url, storage_path: path,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase
    .from('quest_videos')
    .upsert(row, { onConflict: 'class_id,chain' });
  if (error) throw error;
  return row;
}

export async function removeQuestVideo(supabase, classId, chain) {
  const { error } = await supabase
    .from('quest_videos')
    .delete()
    .eq('class_id', classId)
    .eq('chain', chain);
  if (error) throw error;
}
