import { Platform } from 'react-native';

// ── Every player-filmed clip goes through Cloudinary ────────────────────────
//
// WHY. Phones record HEVC/H.265 inside a .mov. A phone plays that back fine —
// which is why the player watching their OWN clips never sees a problem — but
// desktop Chrome/Edge/Firefox can't decode HEVC: the audio plays, the duration
// and the scrubber are right, and the picture is a black rectangle. That is
// exactly what the coach sees on the check-up review screen when the raw file
// is served straight out of Supabase Storage.
//
// Cloudinary transcodes server-side, so one upload plays on BOTH the phone and
// the desktop. The phone only waits for a normal upload; the heavy conversion
// runs on Cloudinary. An unsigned upload preset keeps any secret out of the
// client. (Images — avatars — have no codec problem and stay in Supabase.)
//
// The signature video did this first; check-up clips now share the same path.

export const CLOUDINARY_CLOUD  = 'lwfbixc6';
export const CLOUDINARY_PRESET = 'levelx_signatures';   // unsigned preset

const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;   // big clip on a slow phone connection
// Cloudinary's ceiling for ONE upload request is 100 MB; past this, chunk it.
const CHUNK_THRESHOLD = 95 * 1024 * 1024;
const CHUNK_BYTES     = 20 * 1024 * 1024;

const NETWORK_HINT =
  'Upload failed — the connection dropped mid-upload. Stay on Wi-Fi if you can, keep the app open, and try again.';

// Always-H.264 delivery URL for a Cloudinary video public_id — the codec every
// desktop browser can decode (f_mp4 container + vc_h264 codec; q_auto for size).
export function cloudinaryH264Url(publicId) {
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD}/video/upload/f_mp4,vc_h264,q_auto/${publicId}.mp4`;
}

// Does this `storage_path` point at Cloudinary rather than a Supabase bucket?
// Cloudinary public_ids carry no file extension and live under a folder the
// preset sets; Supabase paths are `<uid>/<checkup>/<file>.<ext>`. Deleting code
// uses this so it doesn't try to remove a Cloudinary asset from a bucket.
export function isCloudinaryPath(path) {
  if (typeof path !== 'string' || !path) return false;
  // Cloudinary public_ids look like `signatures/ab12cd…` — a preset folder and
  // no file extension. Every Supabase path we write ends in one (`…/x-172.mov`),
  // so "no extension" is the reliable tell even if the preset's folder changes.
  return path.startsWith('signatures/') || !/\.[a-z0-9]{2,4}$/i.test(path);
}

// A URL the CURRENT browser can actually paint. Clips uploaded before this file
// existed are raw HEVC in Supabase Storage; Cloudinary's fetch delivery can
// transcode a remote file on the fly, which rescues them without a re-upload.
// Only worth doing on web — phones decode HEVC natively.
export function cloudinaryFetchUrl(url) {
  if (!url) return url;
  return `https://res.cloudinary.com/${CLOUDINARY_CLOUD}/video/fetch/f_mp4,vc_h264,q_auto/${encodeURIComponent(url)}`;
}

// Is this a clip we already know is H.264 (i.e. one we uploaded to Cloudinary)?
export function isCloudinaryUrl(url) {
  return typeof url === 'string' && url.includes(`res.cloudinary.com/${CLOUDINARY_CLOUD}/`);
}

// The transcoded stand-in for a legacy clip, or null when the original is the
// right thing to play: on a phone (which decodes HEVC), for a clip that already
// came from Cloudinary, or for anything that isn't a Supabase Storage file.
// Callers keep the original around as a fallback — if the fetch URL can't be
// served, playing the raw file is no worse than not trying.
export function playableVideoUrl(url) {
  if (Platform.OS !== 'web' || !url) return null;
  if (isCloudinaryUrl(url) || !url.includes('/storage/v1/object/public/')) return null;
  // The coach's own clips (exercise-videos bucket) are uploaded H.264 already.
  if (url.includes('/public/exercise-videos/')) return null;
  return cloudinaryFetchUrl(url);
}

function extOf(uri, fallback = 'mp4') {
  const ext = (String(uri).split('.').pop() ?? fallback).toLowerCase().split('?')[0];
  return ext.length <= 4 ? ext : fallback;
}

function assertSize(bytes, maxBytes, sizeLabel = 'clip') {
  if (!bytes || !maxBytes || bytes <= maxBytes) return;
  throw new Error(
    `That ${sizeLabel} is ${(bytes / 1024 / 1024).toFixed(0)} MB. Max is ${Math.round(maxBytes / 1024 / 1024)} MB` +
    (sizeLabel === 'clip' ? ' — lower the recording quality on your phone and try again.' : '.')
  );
}

// Upload one expo-image-picker video asset to Cloudinary. Returns
// { url, publicId } — the H.264 delivery URL to store + play, and the id to
// keep on the row.
//
// XHR rather than fetch for the same reasons lib/storageUpload.js gives: fetch
// on React Native throws away upload progress and timeout control. And on
// native the file is handed over as a { uri, name, type } DESCRIPTOR so the
// native layer streams it off disk — never fetch→blob→upload on device.
export async function uploadVideoToCloudinary(asset, opts = {}) {
  const { maxBytes = null, sizeLabel = 'clip', onProgress } = opts;
  const ext = extOf(asset.uri);
  const name = `clip.${ext}`;

  if (Platform.OS === 'web') {
    // Web (incl. levelx.expo.app in a phone browser): send the real Blob/File.
    const blob = await (await fetch(asset.uri)).blob();
    assertSize(blob.size, maxBytes, sizeLabel);
    // Cloudinary refuses a single request over 100 MB — bigger files (admin
    // uploads are uncapped) go up in chunks of one shared upload.
    if (blob.size > CHUNK_THRESHOLD) return uploadChunked(blob, name, onProgress);
    const form = new FormData();
    // Pass a filename so Cloudinary reliably detects the video resource.
    form.append('file', blob, name);
    form.append('upload_preset', CLOUDINARY_PRESET);
    return toResult(await postToCloudinary(form, { onProgress }));
  }

  // The picker reports the size, so an oversized clip is rejected BEFORE we
  // spend the user's data on it.
  assertSize(asset.fileSize, maxBytes, sizeLabel);
  const form = new FormData();
  form.append('file', { uri: asset.uri, name, type: `video/${ext === 'mov' ? 'quicktime' : ext}` });
  form.append('upload_preset', CLOUDINARY_PRESET);
  return toResult(await postToCloudinary(form, { onProgress }));
}

function toResult(data) {
  return { url: cloudinaryH264Url(data.public_id), publicId: data.public_id };
}

// Cloudinary's chunked upload: every piece carries the same X-Unique-Upload-Id
// and its byte range; the response to the LAST piece is the finished asset.
// Pieces go up one at a time, so a dropped connection costs one chunk, not the
// whole file.
async function uploadChunked(blob, name, onProgress) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const total = blob.size;
  let data = null;
  for (let start = 0; start < total; start += CHUNK_BYTES) {
    const end = Math.min(start + CHUNK_BYTES, total);
    const form = new FormData();
    form.append('file', blob.slice(start, end), name);
    form.append('upload_preset', CLOUDINARY_PRESET);
    data = await postToCloudinary(form, {
      headers: { 'X-Unique-Upload-Id': id, 'Content-Range': `bytes ${start}-${end - 1}/${total}` },
      onProgress: onProgress && (p => onProgress((start + p * (end - start)) / total)),
      needsId: end === total,
    });
  }
  return toResult(data);
}

function postToCloudinary(form, { headers = {}, onProgress, needsId = true } = {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/video/upload`);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = e => {
        if (e.lengthComputable && e.total) onProgress(e.loaded / e.total);
      };
    }
    xhr.onload = () => {
      let body = null;
      try { body = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status >= 200 && xhr.status < 300 && (!needsId || body?.public_id)) return resolve(body);
      reject(new Error(body?.error?.message || `Video upload failed (${xhr.status}).`));
    };
    xhr.onerror   = () => reject(new Error(NETWORK_HINT));
    xhr.ontimeout = () => reject(new Error('Upload timed out — try a shorter clip or a better connection.'));
    xhr.onabort   = () => reject(new Error('Upload cancelled.'));
    xhr.send(form);
  });
}
