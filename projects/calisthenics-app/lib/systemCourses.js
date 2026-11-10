import { supabase } from './supabase';

// ── THE SYSTEM's courses — data-driven, so the coach adds one without an update ─
// A COURSE (TUTORIAL, ATHLETE = LAMBORGHINI, …) is a row of `system_courses`:
// a key, a title and a colour. It holds MODULES (rows of `tutorials` whose
// `section` = the course key), and each module holds its videos. Table + RLS:
// supabase/migrations/20261027_system_courses.sql.
//
// The list is kept in a module cache so screens can read a course SYNCHRONOUSLY
// (getCourse) and paint in its colour on the first frame. PersonalScreen and
// AdminSystemScreen refresh it (fetchCourses) every time THE SYSTEM is shown,
// which is always before any course screen opens. Until the migration has run,
// the two original courses are served from DEFAULT_COURSES.

const DEFAULT_COURSES = [
  { key: 'tutorial',    title: 'TUTORIAL',              color: '#FFD166', order_index: 0 },
  { key: 'lamborghini', title: 'ATHLETE = LAMBORGHINI', color: '#FF3B4E', order_index: 1 },
];

// The colours the coach can pick for a new course. Each one is far enough from
// the others (and from the app's ice blue) to read as its own door.
export const COURSE_COLORS = [
  '#FFD166', // gold
  '#FF3B4E', // red
  '#1FD79A', // jade
  '#5AC8FA', // sky
  '#A970FF', // purple
  '#FF8A3D', // ember
  '#FF5FA2', // pink
  '#B6F23A', // lime
];

let cache = DEFAULT_COURSES;

export function getCourses() { return cache; }

export function getCourse(key) {
  return cache.find(c => c.key === key)
    ?? DEFAULT_COURSES.find(c => c.key === key)
    ?? cache[0] ?? DEFAULT_COURSES[0];
}

export async function fetchCourses() {
  try {
    const { data, error } = await supabase
      .from('system_courses').select('*')
      .order('order_index', { ascending: true })
      .order('created_at', { ascending: true });
    if (!error && data?.length) cache = data;
  } catch {}
  return cache;
}

const MISSING_HINT = 'Run supabase/migrations/20261027_system_courses.sql in the Supabase SQL editor first.';

export async function createCourse(title, color) {
  const name = title.trim().toUpperCase();
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'course';
  const key = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  const order_index = Math.max(-1, ...cache.map(c => c.order_index ?? 0)) + 1;
  const { error } = await supabase.from('system_courses').insert({ key, title: name, color, order_index });
  if (error) {
    if (error.code === '42P01' || /system_courses/i.test(error.message ?? '')) throw new Error(MISSING_HINT);
    throw error;
  }
  await fetchCourses();
  return key;
}

// Only an EMPTY course can go — deleting one must never take modules and their
// videos with it by accident. The coach deletes the modules first.
export async function deleteCourse(key) {
  const { count, error: cErr } = await supabase
    .from('tutorials').select('id', { count: 'exact', head: true }).eq('section', key);
  if (cErr) throw cErr;
  if (count > 0) throw new Error(`This course still has ${count} module${count === 1 ? '' : 's'}. Delete them first.`);
  const { error } = await supabase.from('system_courses').delete().eq('key', key);
  if (error) throw error;
  cache = cache.filter(c => c.key !== key);
  await fetchCourses();
}

// ── Colour theme for a course's screens ─────────────────────────────────────
// Everything a course screen paints is derived from its one colour:
//   main — titles, bars, chevrons · edge — borders · dim — secondary text
//   ink  — text sitting ON a `main` fill · rgba(a) — glows · shimmer — frame
//   tone — handed to PillButton / ScreenHeader (a hex tone is accepted there)
const BG = [7, 13, 26]; // the panel ground, #070d1a

function rgbOf(hex) {
  const h = hex.replace('#', '');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
}
const toHex = rgb => '#' + rgb.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

const themes = new Map();
export function themeFor(color) {
  if (themes.has(color)) return themes.get(color);
  const rgb = rgbOf(color);
  const t = {
    main:  color,
    edge:  toHex(mix(BG, rgb, 0.35)),
    dim:   toHex(mix(BG, rgb, 0.55)),
    ink:   toHex(mix(BG, rgb, 0.08)),
    rgba:  a => `rgba(${rgb.join(',')},${a})`,
    shimmer: [
      toHex(mix(rgb, [0, 0, 0], 0.15)), color, toHex(mix(rgb, [255, 255, 255], 0.25)),
      toHex(mix(rgb, [0, 0, 0], 0.05)), toHex(mix(rgb, [255, 255, 255], 0.45)), toHex(mix(rgb, [0, 0, 0], 0.25)),
    ],
    tone:  color,
  };
  themes.set(color, t);
  return t;
}
