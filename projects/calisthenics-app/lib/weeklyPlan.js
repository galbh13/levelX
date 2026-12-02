// ─── WEEKLY PLAN (Gal, 2026-12-02) ───────────────────────────────────────────
// The player says which days of a week they CAN'T train; we re-spread the week's
// training volume over the days that are left. Pure functions — no DB here.
//
// RULES (per day, never broken):
//   • at most 1 POWER + 1 ACCESSORY, or
//   • up to 2 ACCESSORIES when the day has no POWER.
// Volume = every workout on the weekly skeleton (Sun→Sat order), minus the ones
// already COMPLETED this week. Imaginary workouts aren't training volume — they
// stay on their own days.

export const ACCESSORY_CATS = new Set(['function', 'accessory', 'legs']);
export const isAccessory = (w) => ACCESSORY_CATS.has(w?.category);
export const isImaginary = (w) => w?.category === 'imaginary';

const fits = (load, kind) => (kind === 'power'
  ? load.p === 0 && load.a <= 1
  : (load.p === 0 ? load.a < 2 : load.a < 1));

// Pick k of n slots spread as evenly as possible (k <= n), e.g. 3 of 7 → 1,3,5.
function spread(n, k) {
  const out = [];
  for (let i = 0; i < k; i++) out.push(Math.min(n - 1, Math.round(((i + 0.5) * n) / k - 0.5)));
  return [...new Set(out)];
}

/**
 * @param days      [{ dateStr }] — the days that CAN be trained, chronological
 * @param volume    [workout] — workouts still to do this week, in week order
 * @param used      { [dateStr]: { p, a, ids:Set } } — already done on that day (today)
 * @returns { byDay: { [dateStr]: workout[] }, leftover: workout[] }
 */
export function planWeek(days, volume, used = {}) {
  const load = {};
  const byDay = {};
  for (const d of days) {
    const u = used[d.dateStr];
    load[d.dateStr] = { p: u?.p ?? 0, a: u?.a ?? 0, ids: new Set(u?.ids ?? []) };
    byDay[d.dateStr] = [];
  }
  const leftover = [];
  const put = (dateStr, w, kind) => {
    byDay[dateStr].push(w);
    load[dateStr][kind === 'power' ? 'p' : 'a'] += 1;
    load[dateStr].ids.add(w.id);
  };

  // POWER first, spread evenly over the days that can still take one.
  const powers = volume.filter(w => !isAccessory(w));
  const powerDays = days.filter(d => fits(load[d.dateStr], 'power'));
  const picks = spread(powerDays.length, Math.min(powers.length, powerDays.length)).map(i => powerDays[i]);
  powers.forEach((w, i) => {
    let day = picks[i];
    if (!day || load[day.dateStr].ids.has(w.id)) {
      day = powerDays.find(d => fits(load[d.dateStr], 'power') && !load[d.dateStr].ids.has(w.id));
    }
    if (day && fits(load[day.dateStr], 'power')) put(day.dateStr, w, 'power');
    else leftover.push(w);
  });

  // ACCESSORIES: each goes to the lightest day that still allows one
  // (earliest wins a tie), never the same workout twice in a day.
  for (const w of volume.filter(isAccessory)) {
    let best = null;
    for (const d of days) {
      const l = load[d.dateStr];
      if (!fits(l, 'acc') || l.ids.has(w.id)) continue;
      if (!best || l.p + l.a < load[best.dateStr].p + load[best.dateStr].a) best = d;
    }
    if (best) put(best.dateStr, w, 'acc');
    else leftover.push(w);
  }
  return { byDay, leftover };
}

/**
 * Build the volume: the weekly skeleton (Sun→Sat) minus completed instances.
 * @param templateRows  [{ day_of_week, workout_id }]
 * @param workoutsById  { id: workout }
 * @param completedIds  [workout_id] — completed this week (one entry per completion)
 */
export function weekVolume(templateRows, workoutsById, completedIds = []) {
  const done = [...completedIds];
  return [...templateRows]
    .sort((a, b) => a.day_of_week - b.day_of_week)
    .map(t => workoutsById[t.workout_id])
    .filter(w => w && !isImaginary(w))
    .filter(w => {
      const i = done.indexOf(w.id);
      if (i === -1) return true;
      done.splice(i, 1);   // that instance is already done
      return false;
    });
}
