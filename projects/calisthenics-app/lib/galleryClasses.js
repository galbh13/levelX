// The gallery's CLASS list — one entry per class tier (order_index), across jobs.
//
// Gallery exercises/workouts target a tier by `order_index` (class_orders), not
// by a job's class row, so Class I/II/III cover both the static and handstand
// ladders. A tier only one job reaches (handstand's Class IV, order_index 3)
// still needs a chip: the static row wins where one exists, otherwise another
// job's row stands in, renamed to the plain "Class N" the gallery reads.
import { supabase } from './supabase';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export async function loadGalleryClasses() {
  const { data } = await supabase
    .from('classes')
    .select('id, name, order_index, job')
    .order('order_index');

  const byTier = new Map();
  (data ?? []).forEach(c => {
    const prev = byTier.get(c.order_index);
    if (!prev || ((c.job ?? 'static') === 'static' && (prev.job ?? 'static') !== 'static')) {
      byTier.set(c.order_index, c);
    }
  });

  return [...byTier.values()]
    .sort((a, b) => a.order_index - b.order_index)
    .map(c => ((c.job ?? 'static') === 'static'
      ? c
      : { ...c, name: `Class ${ROMAN[c.order_index] ?? c.order_index + 1}` }));
}
