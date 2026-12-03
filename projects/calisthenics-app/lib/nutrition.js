// ─── NUTRITION (Gal, 2026-12-03) ─────────────────────────────────────────────
// Coach-set daily targets → a ready AI prompt the player copies into Claude /
// ChatGPT and logs every meal against. Plus a weekly check-in: weight + photo.
// Tables: nutrition_targets, body_checkins; private bucket body-photos
// (migration 20261203_nutrition.sql). Weight also goes through savePlayerStats
// so the Player Card's weight + its history stay the single source.
import { supabase } from './supabase';
import { uploadAssetToBucket } from './storageUpload';
import { savePlayerStats, fetchPlayerStats } from './profile';

export const MACROS = [
  { key: 'calories', label: 'CALORIES', unit: 'kcal' },
  { key: 'protein',  label: 'PROTEIN',  unit: 'g' },
  { key: 'carbs',    label: 'CARBS',    unit: 'g' },
  { key: 'fat',      label: 'FAT',      unit: 'g' },
];
export const CHECKIN_EVERY_DAYS = 7;
const BUCKET = 'body-photos';

export async function fetchTargets(studentId) {
  if (!studentId) return null;
  const { data, error } = await supabase
    .from('nutrition_targets').select('calories, protein, carbs, fat')
    .eq('student_id', studentId).maybeSingle();
  if (error) { console.error('[nutrition] fetchTargets:', error.message); return null; }
  return data ?? null;
}

// Coach only (RLS). Blank = cleared.
export async function saveTargets(studentId, values) {
  const row = { student_id: studentId, updated_at: new Date().toISOString() };
  for (const { key, label } of MACROS) {
    const s = String(values[key] ?? '').trim();
    if (!s) { row[key] = null; continue; }
    const n = Math.round(Number(s));
    if (!Number.isFinite(n) || n < 0 || n > 20000) throw new Error(`${label} should be a number.`);
    row[key] = n;
  }
  const { error } = await supabase.from('nutrition_targets').upsert(row, { onConflict: 'student_id' });
  if (error) throw new Error(`Didn't save — ${error.message}`);
  return row;
}

export const hasTargets = (t) => !!t && MACROS.some(m => t[m.key] != null);

// ── Coach calculator (Gal, 2026-12-03) ──────────────────────────────────────
// Maintenance = Mifflin-St Jeor BMR × activity. Then the coach types the
// calories; protein + fat come from g per kg, carbs take what's left.
// Every result is a WHOLE number (no 85.8 — 86).
export const ACTIVITY = [
  { k: 1.2,   l: 'LOW' },
  { k: 1.375, l: 'LIGHT' },
  { k: 1.55,  l: 'ACTIVE' },
  { k: 1.725, l: 'HIGH' },
];
export const PROTEIN_PER_KG = [1.6, 1.8, 2, 2.2];
export const FAT_PER_KG = [0.8, 1];

const num = (v) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };

export function maintenanceCalories({ sex, age, heightCm, weightKg, activity }) {
  const a = num(age), h = num(heightCm), w = num(weightKg);
  if (!a || !h || !w) return null;
  const bmr = 10 * w + 6.25 * h - 5 * a + (sex === 'f' ? -161 : 5);
  return Math.round(bmr * (activity || 1.2));
}

export function splitMacros({ calories, weightKg, proteinPerKg = 2, fatPerKg = 0.8 }) {
  const c = num(calories), w = num(weightKg);
  if (!c || !w) return null;
  const protein = Math.round(w * proteinPerKg);
  const fat = Math.round(w * fatPerKg);
  const carbs = Math.max(0, Math.round((c - protein * 4 - fat * 9) / 4));
  return { calories: Math.round(c), protein, carbs, fat };
}

// Whole years from a YYYY-MM-DD birthday.
export function ageFrom(birthday, now = new Date()) {
  if (!birthday) return '';
  const b = new Date(`${birthday}T00:00:00`);
  if (Number.isNaN(b.getTime())) return '';
  let a = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) a -= 1;
  return a > 0 ? String(a) : '';
}

// The prompt — Gal's own wording, the player's numbers.
export function buildPrompt(t) {
  return [
    'Hey i am counting calories',
    'My goals are:',
    `Calories: ${t?.calories ?? '—'}`,
    `Protein: ${t?.protein ?? '—'}`,
    `Carbs: ${t?.carbs ?? '—'}`,
    `Fat: ${t?.fat ?? '—'}`,
    'I will tell u what i eat(text, photo, voice recording) and u will document it',
    "First u will write the today's state, then the daily goal, nothing besides that",
    "When i tell u it's a new day just reset everything and start counting again",
  ].join('\n');
}

// ── Check-ins ───────────────────────────────────────────────────────────────
export async function fetchCheckins(studentId, limit = 30) {
  if (!studentId) return [];
  const { data, error } = await supabase
    .from('body_checkins').select('id, created_at, weight_kg, photo_path')
    .eq('student_id', studentId).order('created_at', { ascending: false }).limit(limit);
  if (error) { console.error('[nutrition] fetchCheckins:', error.message); return []; }
  const paths = (data ?? []).map(r => r.photo_path).filter(Boolean);
  let urls = {};
  if (paths.length) {
    const { data: signed } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60);
    urls = Object.fromEntries((signed ?? []).map(s => [s.path, s.signedUrl]));
  }
  return (data ?? []).map(r => ({ ...r, photoUrl: r.photo_path ? urls[r.photo_path] ?? null : null }));
}

// Weigh-in day = SATURDAY (Gal, 2026-12-03 — first thing in the morning; the
// reminder goes out 07:00 local). Due (0) from Saturday until they check in;
// otherwise the days left until next Saturday. No check-in yet = due.
export const CHECKIN_DAY = 6;
export function checkinDueIn(checkins, now = new Date()) {
  const last = checkins?.[0]?.created_at;
  if (!last) return 0;
  const sinceSat = (now.getDay() - CHECKIN_DAY + 7) % 7;          // 0 on Saturday
  const lastSat = new Date(now); lastSat.setHours(0, 0, 0, 0); lastSat.setDate(lastSat.getDate() - sinceSat);
  if (new Date(last) < lastSat) return 0;                           // this week's not done
  return 7 - sinceSat;                                              // done → next Saturday
}

// Weight (string) + optional picked photo asset. Writes the weight to the
// profile (keeps history) and files the check-in row.
export async function addCheckin(studentId, { weightKg, asset }) {
  if (!weightKg && !asset) throw new Error('Add your weight or a photo.');
  let weight = null;
  if (weightKg) {
    const cur = await fetchPlayerStats(studentId);
    const saved = await savePlayerStats(studentId, { heightCm: cur.heightCm, weightKg });
    weight = saved.weightKg ? Number(saved.weightKg) : null;
  }
  let photoPath = null;
  if (asset) {
    const ext = (asset.uri.split('.').pop() ?? 'jpg').toLowerCase().split('?')[0];
    const safeExt = ['jpg', 'jpeg', 'png', 'heic', 'webp'].includes(ext) ? ext : 'jpg';
    photoPath = `${studentId}/${Date.now()}.${safeExt}`;
    await uploadAssetToBucket(BUCKET, photoPath, asset, {
      contentType: asset.mimeType || (safeExt === 'png' ? 'image/png' : 'image/jpeg'),
      upsert: false, maxBytes: 15 * 1024 * 1024, sizeLabel: 'photo',
    });
  }
  const { error } = await supabase.from('body_checkins')
    .insert({ student_id: studentId, weight_kg: weight, photo_path: photoPath });
  if (error) throw new Error(`Didn't save — ${error.message}`);
}
