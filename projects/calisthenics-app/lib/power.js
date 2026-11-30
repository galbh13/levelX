// ─── POWER & RANK — points, overall rank, branch mastery, specialty (DRAFT) ──
//
// Pure functions over lib/skillLibrary.js. No DB.
//
// POINTS (Gal, 2026-11-28):
//   • every STEP pays its tier's points (TIER_POINTS in skillLibrary — harder
//     steps pay more). A step pays once; un-ticking it takes the points back.
//   • NO completion bonus (COMPLETION_BONUS = 0) — finishing pays nothing extra.
//   • no proof / video gate.
// RANK = from TOTAL points (not the average of branches — the average punished
// the focused player, the opposite of what the slots reward).
// BRANCHES show MASTERY: points earned / points the branch holds.
// SPECIALTY = the branch with the most points + its hardest skill reached.
//
// THE LADDER IS DATA: append { key, min } to RANKS for SS etc. `min` = total
// points, ascending. Numbers are the first cut — tune them by eye.

import { BRANCHES, BRANCH_ORDER, QUESTS, nodePoints, questPoints } from './skillLibrary';

// No bonus for finishing a quest (Gal, 2026-11-28) — points come from steps only.
export const COMPLETION_BONUS = 0;

export const RANKS = [
  { key: 'E', min: 0 },
  { key: 'D', min: 250 },    // Gal, 2026-11-29
  { key: 'C', min: 750 },
  { key: 'B', min: 1500 },
  { key: 'A', min: 3000 },
  { key: 'S', min: 5000 },
  { key: 'SS', min: 7000 },  // the whole catalog is 7870
];

export function rankIndexFor(points) {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (points >= RANKS[i].min) idx = i;
  return idx;
}

// { rank, next, toNext, pct } — pct = how far inside the current rank (0–1).
export function rankProgress(points) {
  const i = rankIndexFor(points);
  const rank = RANKS[i];
  const next = RANKS[i + 1] ?? null;
  if (!next) return { rank, next: null, toNext: 0, pct: 1 };
  return { rank, next, toNext: next.min - points, pct: (points - rank.min) / (next.min - rank.min) };
}

export const questBonus = (quest) => Math.round(questPoints(quest) * COMPLETION_BONUS);

/**
 * done          — Set of completed node ids
 * accomplished  — Set (or array) of quest ids finished AND archived
 */
export function computePower(done, accomplished = new Set()) {
  const acc = accomplished instanceof Set ? accomplished : new Set(accomplished);
  const branches = {};
  for (const k of BRANCH_ORDER) branches[k] = { key: k, points: 0, max: 0, topSkill: null, peak: 0 };

  for (const q of QUESTS) {
    const b = branches[q.branch];
    b.max += questPoints(q) + questBonus(q);
    const doneNodes = q.nodes.filter(n => done.has(n.id));
    if (!doneNodes.length) continue;
    let pts = doneNodes.reduce((s, n) => s + nodePoints(n), 0);
    if (acc.has(q.id) && doneNodes.length === q.nodes.length) pts += questBonus(q);
    b.points += pts;
    const peak = Math.max(...doneNodes.map(n => n.tier));
    if (peak > b.peak || (peak === b.peak && pts > (b.topSkill?.points ?? 0))) {
      b.peak = peak;
      b.topSkill = { quest: q, points: pts };
    }
  }

  const list = BRANCH_ORDER.map(k => branches[k]);
  list.forEach(b => { b.pct = b.max ? b.points / b.max : 0; });
  const total = list.reduce((s, b) => s + b.points, 0);
  const best = list.reduce((a, b) => (b.points > a.points ? b : a), list[0]);
  const specialty = best.points > 0
    ? { branch: best.key, label: `${BRANCHES[best.key].label} SPECIALIST`, skill: best.topSkill?.quest.name ?? null }
    : null;

  return {
    total,
    branches,
    ...rankProgress(total),
    specialty,
    // Specialty only — the skill name just took space (Gal, 2026-11-29).
    subtitle: specialty ? specialty.label : 'UNRANKED',
  };
}
