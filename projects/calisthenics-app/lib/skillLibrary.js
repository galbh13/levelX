// ─── SKILL LIBRARY — the character-builder catalog (DRAFT) ──────────────────
//
// The new progression model: every skill lives in ONE of four BRANCHES, and the
// coach builds each player their own loadout of MAIN, SUPER and SIDE quests from
// this library. Points are earned per branch; the LEVEL stays universal.
//
// This file is the single source of truth for the CATALOG. It is not seeded into
// the database: live players (App Store / Google Play) still run on `classes` /
// `class_quests`. Test progress lives in the throw-away `skill_draft_*` tables
// (admin-only RLS, see supabase/migrations/20261127_skill_draft.sql); the only
// consumer is the admin-only SkillLibraryScreen. When the model is final the
// catalog + progress move into the real schema in one cut-over.
//
// Shape:
//   BRANCHES[key]            → { key, label, color, glyph, blurb, groups? }
//   QUESTS[]                 → { id, branch, kind: 'main'|'super'|'side', name, group?, requires[], nodes[] }
//   node                     → { id, name, tier, pts? }   pts overrides the tier table
//
// Node ids are `${questId}.${n}` and are what the draft progress table stores —
// so APPENDING a step is safe, but inserting one mid-ladder re-numbers the steps
// after it (fine while it's a draft; freeze the ids before cut-over).
//
// Points come from the node's TIER (difficulty), so retuning the whole economy is
// one edit to TIER_POINTS. Use `pts` only for a deliberate exception.
// Points: see lib/power.js (steps + completion bonus → total → rank).

// First cut of the economy (2026-11-28) — each tier roughly doubles.
export const TIER_POINTS = { 1: 10, 2: 20, 3: 40, 4: 70, 5: 120 };

export const TIER_LABELS = {
  1: 'FOUNDATION',
  2: 'NOVICE',
  3: 'INTERMEDIATE',
  4: 'ADVANCED',
  5: 'ELITE',
};

export const BRANCHES = {
  pull: {
    key: 'pull', label: 'PULL', color: '#3FD8A4', glyph: '⇡',
    blurb: 'Bar strength — pull-ups, levers, muscle-ups.',
  },
  push: {
    key: 'push', label: 'PUSH', color: '#FF8A4C', glyph: '⇣',
    blurb: 'Pressing strength — push-ups, dips, HSPU.',
  },
  balance: {
    key: 'balance', label: 'BALANCE', color: '#4FB8E8', glyph: '◆',
    blurb: 'Hand balancing — the handstand and its shapes.',
  },
  function: {
    key: 'function', label: 'FUNCTION', color: '#B48CFF', glyph: '✦',
    blurb: 'Legs, core & accessories, mobility and flexibility.',
    groups: [
      { key: 'legs',     label: 'LEGS' },
      { key: 'core',     label: 'CORE & ACCESSORIES' },
      { key: 'mobility', label: 'MOBILITY' },
      { key: 'flex',     label: 'FLEXIBILITY' },
    ],
  },
};

export const BRANCH_ORDER = ['pull', 'push', 'balance', 'function'];

// Builds a quest from a compact node list: [name, tier] or [name, tier, pts].
// `opts` is either a FUNCTION group key, or { group, requires }.
//
// REQUIREMENTS — a quest is LOCKED until EVERY entry in `requires` is met:
//   at('push_up', '15 Push-Ups')               → that node of that quest is done
//   any(at('bar_lsit', …), at('dip_lsit', …))  → ONE of these is enough
// Referenced by node NAME (never by index), so reordering or extending a ladder
// never re-points an unlock. Requirements may cross branches.
//
// TRACKS — a quest can hold several ladders, like the existing app charts do
// (HANDSTAND = WALL + DISCONNECTIONS + FREESTANDING). Pass `nodes` as an object
// { 'TRACK LABEL': [[name, tier], …], … } instead of one list. Each node then
// carries `track`; ids still run 1…n across the whole quest.
//
// A track value may also be an object with steps + where it starts:
//   { after: ['A', 'B'], steps }   MERGE  — opens when tracks A and B are complete
//                                  (ONE-ARM PULL-UP: HOLD + NEGATIVES → OAPU)
//   { from: ['A', 'step'], steps } BRANCH — splits off track A once that step is
//                                  done (HANDSTAND: WALL → DISCONNECTIONS → FREESTANDING)
// The chart lays tracks out on a grid of rows so a branch starts beside the step
// it splits from, and a merge sits under the tracks it joins.
function q(id, branch, kind, name, nodes, opts) {
  const o = typeof opts === 'string' ? { group: opts } : (opts ?? {});
  const entries = Array.isArray(nodes) ? null : Object.entries(nodes)
    .map(([track, v]) => [track, Array.isArray(v) ? v : v.steps, Array.isArray(v) ? null : v.after, Array.isArray(v) ? null : v.from]);
  const flat = entries
    ? entries.flatMap(([track, list]) => list.map(t => [t, track]))
    : nodes.map(t => [t, null]);
  return {
    id, branch, kind, name, group: o.group, requires: o.requires ?? [],
    tracks: entries ? entries.map(e => e[0]) : null,
    trackAfter: entries ? Object.fromEntries(entries.filter(e => e[2]).map(e => [e[0], e[2]])) : {},
    trackFrom: entries ? Object.fromEntries(entries.filter(e => e[3]).map(e => [e[0], e[3]])) : {},
    nodes: flat.map(([[n, tier, pts], track], i) => ({ id: `${id}.${i + 1}`, name: n, tier, pts, track })),
  };
}
const at = (quest, node) => ({ quest, at: node });
const any = (...options) => ({ any: options });

// The BALANCE gate (5 Pike Push-Ups opened the whole branch) is CANCELLED
// (Gal, 2026-11-30): HANDSTAND, CROW, FROG and HEADSTAND are open from the start.

// Ladders are FIRST DRAFTS — the coach finalises the steps.
// KINDS (Gal, 2026-11-29): MAIN = the core ladder of each branch; SUPER = the
// three crown skills (PLANCHE · FRONT LEVER · OAHS); everything else is SIDE.
export const QUESTS = [
  // ── PULL ────────────────────────────────────────────────────────────────
  // Two roots open from day one: AUSTRALIAN PULL-UP and PULL-UP.
  q('aus_pull', 'pull', 'side', 'AUSTRALIAN PULL-UP', [
    ['5 Australian Pull-Ups', 1], ['10 Australian Pull-Ups', 1], ['15 Australian Pull-Ups', 1],
    ['20 Australian Pull-Ups', 1],
  ]),
  q('oa_aus', 'pull', 'side', 'ONE-ARM AUSTRALIAN PULL-UP', [
    ['1 One-Arm Australian each side', 2], ['3 One-Arm Australian each side', 2],
    ['5 One-Arm Australian each side', 3], ['10 One-Arm Australian each side', 3],
  ], { requires: [at('aus_pull', '20 Australian Pull-Ups')] }),
  // The pull-up ladder carries the unlocks: 8 → MUSCLE-UP (main) + PULL-OVER (side),
  // 12 → ARCHER, 16 → ONE-ARM PULL-UP, 20 → FRONT LEVER.
  q('pull_up', 'pull', 'main', 'PULL-UP', [
    ['1 Pull-Up', 1], ['2 Pull-Ups', 1], ['3 Pull-Ups', 1], ['5 Pull-Ups', 2],
    ['8 Pull-Ups', 2], ['12 Pull-Ups', 2], ['16 Pull-Ups', 3], ['20 Pull-Ups', 3],
  ]),
  // Two tracks side by side — the hold and the negatives — that MERGE into the
  // one-arm pull-up itself.
  q('oap', 'pull', 'side', 'ONE-ARM PULL-UP', {
    'ACTIVE HOLD': [['OA Active Hold 3 sec each', 2], ['OA Active Hold 7 sec each', 2], ['OA Active Hold 12 sec each', 3]],
    'NEGATIVES': [['1 OA Negative', 2], ['2 OA Negatives', 2], ['3 OA Negatives', 3]],
    'ONE-ARM PULL-UP': { after: ['ACTIVE HOLD', 'NEGATIVES'], steps: [['1 OAPU', 3], ['2 OAPU', 3], ['3 OAPU', 4]] },
  }, { requires: [at('pull_up', '16 Pull-Ups')] }),
  q('front_lever', 'pull', 'super', 'FRONT LEVER', [
    ['Tuck FL 10 sec', 2], ['Advanced Tuck FL 3 sec', 2], ['Advanced Tuck FL 8 sec', 2],
    ['Super Advanced FL 3 sec', 3], ['Super Advanced FL 8 sec', 3], ['High FL 3 sec', 3], ['High FL 8 sec', 3],
    ['Front Lever 3 sec', 4], ['Front Lever 5 sec', 4], ['Front Lever 8 sec', 4], ['Front Lever 12 sec', 5],
    ['Front Lever 16 sec', 5], ['Front Lever 20 sec', 5],
  ], { requires: [at('pull_up', '20 Pull-Ups'), at('muscle_up', '1 Muscle-Up')] }),
  q('muscle_up', 'pull', 'main', 'MUSCLE-UP', [
    ['1 Chest Pull-Up', 1], ['1 High Pull-Up (upper chest)', 1], ['1 High Pull-Up (lower chest)', 2],
    ['1 Kick-Up Muscle-Up', 2], ['3 Kick-Up Muscle-Ups', 2], ['1 Muscle-Up', 3], ['2 Muscle-Ups', 3],
    ['5 Muscle-Ups', 3],
  ], { requires: [at('pull_up', '8 Pull-Ups')] }),
  q('pull_over', 'pull', 'side', 'PULL-OVER', [
    ['1 Pull-Over', 1], ['2 Pull-Overs', 2], ['3 Pull-Overs', 2],
  ], { requires: [at('pull_up', '8 Pull-Ups')] }),
  q('archer_pull', 'pull', 'side', 'ARCHER PULL-UP', [
    ['8 Wide Pull-Ups', 2], ['1 Archer Pull-Up each side', 2], ['3 Archer Pull-Ups each side', 2],
    ['5 Archer Pull-Ups each side', 3],
  ], { requires: [at('pull_up', '12 Pull-Ups')] }),

  // ── PUSH ────────────────────────────────────────────────────────────────
  // PUSH-UP is the root. "15 Push-Ups" opens DIPS / PIKE / ARCHER, but the
  // push-up ladder itself keeps extending to 100.
  q('push_up', 'push', 'main', 'PUSH-UP', [
    ['5 Push-Ups', 1], ['10 Push-Ups', 1], ['15 Push-Ups', 1], ['25 Push-Ups', 2],
    ['50 Push-Ups', 2], ['75 Push-Ups', 3], ['100 Push-Ups', 3],
  ]),
  q('dips', 'push', 'main', 'DIPS', [
    // Same rep ladder as PULL-UP.
    ['1 Dip', 1], ['2 Dips', 1], ['3 Dips', 1], ['5 Dips', 2], ['8 Dips', 2], ['12 Dips', 2], ['16 Dips', 2],
    ['20 Dips', 3],
  ], { requires: [at('push_up', '15 Push-Ups')] }),
  // PLANCHE (Gal, 2026-11-29).
  q('planche', 'push', 'super', 'PLANCHE', [
    ['Tuck Planche 2 sec', 2], ['Tuck Planche 5 sec', 2], ['Tuck Planche 8 sec', 2],
    ['Advanced Tuck Planche 2 sec', 2], ['Advanced Tuck Planche 5 sec', 3], ['Advanced Tuck Planche 8 sec', 3],
    ['Super Advanced Planche 2 sec', 3], ['Super Advanced Planche 5 sec', 3],
    ['Ultra Super Planche 2 sec', 3], ['Ultra Super Planche 5 sec', 3],
    ['Full Planche 2 sec', 4], ['Full Planche 5 sec', 4], ['Full Planche 8 sec', 4],
    ['Full Planche 12 sec', 5], ['Full Planche 16 sec', 5], ['Full Planche 20 sec', 5],
  ], { requires: [at('dips', '20 Dips'), at('hspu', '12 Wall HSPU')] }),
  // WEIGHTED DIPS removed for now (Gal, 2026-11-29) — comes back with loads
  // CUSTOM per player (each person's equipment differs).
  q('pike_pu', 'push', 'main', 'PIKE PUSH-UP', [
    ['1 Pike Push-Up', 1], ['3 Pike Push-Ups', 1], ['5 Pike Push-Ups', 1], ['8 Pike Push-Ups', 2],
    ['3 Elevated Pike Push-Ups', 2], ['5 Elevated Pike Push-Ups', 2], ['8 Elevated Pike Push-Ups', 2],
  ], { requires: [at('push_up', '15 Push-Ups')] }),
  // HSPU (Gal, 2026-12-01) — WALL + FREESTANDING in ONE quest. WALL runs to 12;
  // at 5 Wall HSPU it SPLITS: FREESTANDING opens with Bent Arm Press (same tier
  // as 5 Wall HSPU), then the freestanding ladder. Ids hspu.1–6 = wall (unchanged),
  // hspu.7 = bent arm press, hspu.8–15 = the old fs_hspu.1–8 (SQL moves them).
  q('hspu', 'push', 'main', 'HSPU', {
    'WALL': [
      ['1 Wall HSPU', 2], ['2 Wall HSPU', 3], ['3 Wall HSPU', 3], ['5 Wall HSPU', 3], ['8 Wall HSPU', 4],
      ['12 Wall HSPU', 4],
    ],
    'FREESTANDING': { from: ['WALL', '5 Wall HSPU'], steps: [
      ['Bent Arm Press', 3],
      ['1 HSPU', 3], ['2 HSPU', 3], ['3 HSPU', 3], ['5 HSPU', 3],
      ['8 HSPU', 4], ['12 HSPU', 4], ['16 HSPU', 5], ['20 HSPU', 5],
    ] },
  }, { requires: [at('pike_pu', '8 Pike Push-Ups')] }),
  // Opens nothing yet — room for a future unlock.
  q('archer_pu', 'push', 'side', 'ARCHER PUSH-UP', [
    ['1 Knee Archer Push-Up each side', 1], ['3 Knee Archer Push-Ups each side', 2],
    ['1 Archer Push-Up each side', 2], ['3 Archer Push-Ups each side', 3], ['5 Archer Push-Ups each side', 3],
  ], { requires: [at('push_up', '15 Push-Ups')] }),
  // One L-SIT: parallettes / P-bars first, then the floor (Gal, 2026-11-28).
  q('l_sit', 'push', 'main', 'L-SIT', [
    ['Tuck L-Sit 10 sec', 1], ['One-Leg L-Sit 5 sec each', 1], ['L-Sit 2 sec', 2], ['L-Sit 5 sec', 2],
    ['L-Sit 8 sec', 2], ['L-Sit 12 sec', 3],
    // then the FLOOR (steps 1–6 are on parallettes / P-bars)
    ['Floor L-Sit 3 sec', 3], ['Floor L-Sit 5 sec', 3], ['Floor L-Sit 8 sec', 3], ['Floor L-Sit 12 sec', 4],
  ]),
  // PUSH side quests: challenges & combinations — TBD.

  // ── BALANCE ─────────────────────────────────────────────────────────────
  // HANDSTAND is ONE main quest with three tracks — the same idea as the
  // handstand chart already in the app.
  // WALL; at 20 sec it splits — WALL ends at 30 sec while DISCONNECTIONS start;
  // at disconnections 5 sec it splits again into FREESTANDING, which runs on alone
  // to 120 sec.
  q('handstand', 'balance', 'main', 'HANDSTAND', {
    'WALL': [['HS Wall 5 sec', 1], ['HS Wall 10 sec', 1], ['HS Wall 20 sec', 2], ['HS Wall 30 sec', 2]],
    'DISCONNECTIONS': { from: ['WALL', 'HS Wall 20 sec'], steps: [
      ['Disconnections 2 sec', 2], ['Disconnections 5 sec', 2], ['Disconnections 10 sec', 2],
      ['Disconnections 15 sec', 2], ['Disconnections 20 sec', 3],
    ] },
    'FREESTANDING': { from: ['DISCONNECTIONS', 'Disconnections 5 sec'], steps: [
      ['Freestanding 2 sec', 2], ['Freestanding 5 sec', 2], ['Freestanding 10 sec', 2], ['Freestanding 15 sec', 3],
      ['Freestanding 20 sec', 3], ['Freestanding 30 sec', 3], ['Freestanding 40 sec', 3], ['Freestanding 50 sec', 3],
      ['Freestanding 60 sec', 4], ['Freestanding 90 sec', 4], ['Freestanding 120 sec', 5],
    ] },
  }),
  // ── Back from the old handstand job (Gal, 2026-11-29). Steps = the old
  // versions; tiers + requirements are PLACEHOLDERS until Gal rates them.
  q('straddle_press', 'balance', 'side', 'STRADDLE PRESS', [
    ['1 Straddle Negative', 2], ['1 Straddle Press', 3], ['2 Straddle Presses', 3], ['3 Straddle Presses', 3],
  ], { requires: [at('handstand', 'Freestanding 20 sec'), at('pike_pu', '8 Pike Push-Ups')] }),
  q('pike_press', 'balance', 'side', 'PIKE PRESS', [
    ['1 Pike Negative', 2], ['1 Pike Press', 3], ['2 Pike Presses', 3], ['3 Pike Presses', 3],
  ], { requires: [at('straddle_press', '1 Straddle Press'), at('pike_flex', 'Head to Knees — rounded back')] }),
  // ONE-ARM HANDSTAND (Gal, 2026-11-29): wall-assisted, then it SPLITS into
  // HOLDS | SHIFTS, which MERGE into the 3-finger side support.
  q('oahs', 'balance', 'super', 'ONE-ARM HANDSTAND', {
    'WALL': [['OAHS Wall Assisted 10 sec', 2], ['OAHS Wall Assisted 20 sec', 2]],
    'HOLDS': { from: ['WALL', 'OAHS Wall Assisted 20 sec'], steps: [
      ['5-Finger Hold 5 sec', 3], ['5-Finger Hold 10 sec', 3], ['5-Finger Hold 15 sec', 3],
    ] },
    'SHIFTS': { from: ['WALL', 'OAHS Wall Assisted 20 sec'], steps: [
      ['Weight Shifts 3 sec × 1 round', 3], ['Weight Shifts 3 sec × 2 rounds', 3], ['Weight Shifts 3 sec × 3 rounds', 3],
    ] },
    'SIDE SUPPORT': { after: ['HOLDS', 'SHIFTS'], steps: [
      ['3-Finger Side Support 5 sec', 4], ['3-Finger Side Support 10 sec', 4], ['3-Finger Side Support 15 sec', 4],
    ] },
    // The one-arm handstand itself (Gal, 2026-11-30) — after the side support.
    'ONE-ARM HANDSTAND': { after: ['SIDE SUPPORT'], steps: [
      ['One-Arm Handstand 2 sec', 4], ['One-Arm Handstand 4 sec', 4],
      ['One-Arm Handstand 7 sec', 5], ['One-Arm Handstand 10 sec', 5], ['One-Arm Handstand 15 sec', 5],
    ] },
  }, { requires: [at('handstand', 'Freestanding 60 sec')] }),
  q('shapes', 'balance', 'side', 'SHAPES', {
    'TUCK': [['1 Tuck Rep', 2], ['3 Tuck Reps', 2], ['5 Tuck Reps', 2]],
    'STRADDLE': [['1 Straddle Rep', 2], ['3 Straddle Reps', 2], ['5 Straddle Reps', 2]],
    'MIXED': { after: ['TUCK', 'STRADDLE'], steps: [['4 Tuck + 4 Straddle', 3], ['6 Tuck + 6 Straddle', 3]] },
  }, { requires: [at('handstand', 'Freestanding 20 sec')] }),
  q('comboes', 'balance', 'side', 'COMBOES', [
    // Can't press yet? Kick up instead (Gal, 2026-11-30).
    ['Press (or kick up) to Shapes, finish with a negative press', 3],
    ['Press (or kick up) to 2 rounds of Shapes, finish with a negative press', 3],
    ['Press (or kick up) to 3 rounds of Shapes, finish with a negative press', 3],
  ], { requires: [at('shapes', '5 Tuck Reps'), at('shapes', '5 Straddle Reps')] }),
  q('seven', 'balance', 'side', 'SEVEN', {
    'ONE-LEG 7': [['One-Leg 7 — 1 rep each', 2], ['One-Leg 7 — 3 reps each', 2], ['One-Leg 7 — 5 reps each', 3]],
    'FULL 7 HOLD': [['Full 7 Hold 3 sec', 3], ['Full 7 Hold 7 sec', 3], ['Full 7 Hold 10 sec', 3], ['Full 7 Hold 15 sec', 4]],
  }, { requires: [at('pike_flex', 'Head to Knees — rounded back')] }),
  q('mexican_hs', 'balance', 'side', 'MEXICAN HANDSTAND', [
    ['Mexican Handstand 3 sec', 3], ['Mexican Handstand 10 sec', 4],
  ], { requires: [at('bridge', 'Bridge 10 sec'), at('handstand', 'Freestanding 20 sec')] }),
  q('crow_to_hs', 'push', 'side', 'CROW TO HANDSTAND', {
    'WALL': [['Crow to Handstand with Wall', 2]],
    'NEGATIVE': [['Negative Crow from Handstand', 2]],
    'CROW TO HANDSTAND': { after: ['WALL', 'NEGATIVE'], steps: [['Crow to Handstand', 3]] },
  }, { requires: [at('crow', 'Free Crow 10 sec'), at('handstand', 'Freestanding 10 sec')] }),
  q('lsit_to_hs', 'push', 'side', 'L-SIT TO HANDSTAND', {
    'WALL': [['L-Sit to Handstand with Wall', 2]],
    'NEGATIVE': [['Negative L-Sit from Handstand', 2]],
    'L-SIT TO HANDSTAND': { after: ['WALL', 'NEGATIVE'], steps: [['L-Sit to Handstand', 3]] },
  }, { requires: [at('handstand', 'Freestanding 10 sec'), at('l_sit', 'L-Sit 8 sec')] }),
  q('frog_to_hs', 'push', 'side', 'FROG TO HANDSTAND', [
    ['Frog to Handstand — wall assisted', 2], ['Frog to Handstand', 3],
  ], { requires: [at('frog', 'Frog 10 sec'), at('handstand', 'Freestanding 10 sec')] }),
  q('frog', 'balance', 'side', 'FROG', [
    // The live app's frog ladder (migration 20260522_class1_side_quests.sql).
    ['Frog Float 10 sec', 1], ['Frog 5 sec', 1], ['Frog 10 sec', 2],
  ]),
  q('crow', 'balance', 'side', 'CROW', [
    ['Floor Crow 5 sec', 1], ['Floor Crow 10 sec', 1], ['Free Crow 2 sec', 2], ['Free Crow 5 sec', 2],
    ['Free Crow 10 sec', 2],
  ]),
  q('headstand', 'balance', 'side', 'HEADSTAND', [
    ['Headstand 2 sec', 1], ['Headstand 5 sec', 1], ['Headstand 8 sec', 1], ['Headstand 12 sec', 2],
    ['Headstand 20 sec', 2],
  ]),

  // ── FUNCTION ────────────────────────────────────────────────────────────
  q('pistol', 'function', 'side', 'PISTOL SQUAT', [
    ['1 Pistol each leg', 2], ['2 Pistols each leg', 2], ['3 Pistols each leg', 2],
    ['5 Pistols each leg', 3],
  ], 'legs'),
  q('dragon_squat', 'function', 'side', 'DRAGON SQUAT', [
    ['1 Dragon Squat each leg', 3], ['2 Dragon Squats each leg', 3], ['3 Dragon Squats each leg', 3],
    ['5 Dragon Squats each leg', 4],
  ], 'legs'),
  // L-SIT (bar / parallettes / floor in one) lives in PUSH; it opens V-SIT, which
  // runs on into the I-SIT (one quest, Gal 2026-11-29). V-SIT is a PULL side quest
  // (Gal, 2026-11-30).
  q('v_sit', 'pull', 'side', 'V-SIT', [
    ['Tuck V-Sit 5 sec', 2], ['V-Sit 2 sec', 3], ['V-Sit 5 sec', 3], ['V-Sit 8 sec', 3],
    ['I-Sit 2 sec', 4], ['I-Sit 5 sec', 4],
  ], { requires: [at('l_sit', 'Floor L-Sit 12 sec')] }),
  q('bridge', 'function', 'side', 'BRIDGE', [
    ['Bridge 2 sec', 2], ['Bridge 5 sec', 2], ['Bridge 10 sec', 2],
  ], 'mobility'),
  // PIKE and STRADDLE are open from day one — many variations, a grey area.
  q('pike_flex', 'function', 'side', 'PIKE', [
    ['Hands to Ankles', 1], ['Hands to Toes', 2], ['Hands Flat on the Floor', 2],
    ['Head to Knees — rounded back', 3], ['Head to Knees — straight back', 4],
  ], 'flex'),
  q('straddle_flex', 'function', 'side', 'STRADDLE', [
    ['Straddle Sit', 1], ['Straddle Sit — touch the toes', 2], ['Pancake — hands on the floor', 2],
    ['Pancake — head on the floor', 3], ['Full Pancake', 4],
  ], 'flex'),
];

// ─── Points ──────────────────────────────────────────────────────────────────

export const nodePoints = (node) => node.pts ?? TIER_POINTS[node.tier] ?? 0;

export const questPoints = (quest) =>
  quest.nodes.reduce((s, n) => s + nodePoints(n), 0);

export const questTierRange = (quest) => {
  const tiers = quest.nodes.map(n => n.tier);
  return [Math.min(...tiers), Math.max(...tiers)];
};

export const questById = (id) => QUESTS.find(x => x.id === id);

// ─── Requirements / unlock state ─────────────────────────────────────────────

// A requirement entry is one option or { any: [options] }; normalise to a list.
const optionsOf = (r) => (r.any ?? [r]);

// What a quest needs, resolved for display: [[{ quest, nodeName }, …]] —
// one inner list per requirement, holding its alternatives ("A or B").
export const requirementsOf = (quest) =>
  quest.requires.map(r => optionsOf(r).map(o => ({ quest: questById(o.quest), nodeName: o.at })));

// Which quests a given node unlocks: [quest].
export const unlockedBy = (questId, nodeName) =>
  QUESTS.filter(x => x.requires.some(r => optionsOf(r).some(o => o.quest === questId && o.at === nodeName)));

const nodeDone = (done, questId, nodeName) => {
  const n = questById(questId)?.nodes.find(x => x.name === nodeName);
  return !!n && done.has(n.id);
};

// Is this quest open for a player whose completed node ids are `done` (a Set)?
export const isUnlocked = (quest, done) =>
  quest.requires.every(r => optionsOf(r).some(o => nodeDone(done, o.quest, o.at)));

// { state: 'locked' | 'open' | 'active' | 'done', count, total }
export function questState(quest, done) {
  const count = quest.nodes.filter(n => done.has(n.id)).length;
  const state = count === quest.nodes.length ? 'done'
    : count > 0 ? 'active'
    : isUnlocked(quest, done) ? 'open' : 'locked';
  return { state, count, total: quest.nodes.length };
}

// The ladders of a quest: [{ track, nodes }] — one entry (track null) if untracked.
// The ladders of a quest: [{ track, nodes, after, from }] — after = tracks a
// MERGE waits for; from = [track, step] a BRANCH splits off; null otherwise.
// One entry (track null) if the quest has no tracks.
export const laddersOf = (quest) => quest.tracks
  ? quest.tracks.map(t => ({
      track: t, nodes: quest.nodes.filter(n => n.track === t),
      after: quest.trackAfter?.[t] ?? null, from: quest.trackFrom?.[t] ?? null,
    }))
  : [{ track: null, nodes: quest.nodes, after: null, from: null }];

export const questsForBranch = (branch, kind) =>
  QUESTS.filter(qu => qu.branch === branch && (!kind || qu.kind === kind));

export function branchSummary(branch) {
  const quests = questsForBranch(branch);
  return {
    main: quests.filter(x => x.kind === 'main').length,
    super: quests.filter(x => x.kind === 'super').length,
    side: quests.filter(x => x.kind === 'side').length,
    nodes: quests.reduce((s, x) => s + x.nodes.length, 0),
    points: quests.reduce((s, x) => s + questPoints(x), 0),
  };
}

// ─── QUEST LOG — the fixed frame of a player's MY QUESTS ─────────────────────
// ONE log of 4 slots for EVERYTHING — main, side and function quests alike
// (Gal, 2026-11-28). Fewer live quests = a sharper focus; empty slots are fine.
// Slots are DERIVED from the live quests in start order — nothing stores which
// square a quest sits in.
export const FOCUS_SLOTS = 4;

// live: the player's LIVE quests (status active), oldest start first.
export function arrangeSlots(live) {
  return { focus: live.slice(0, FOCUS_SLOTS) };
}

// Can this quest go live now? → { ok } or { ok: false, swap: [quests it could replace] }.
export function slotFor(quest, slots) {
  return slots.focus.length < FOCUS_SLOTS ? { ok: true } : { ok: false, swap: slots.focus };
}

// ─── pruneDone — keep a done-set STRUCTURALLY possible (Gal, 2026-11-29) ─────
// Within one quest: a ladder's done steps are a PREFIX (a gap drops what's above
// it); a BRANCH track (from) is cleared while its gate step is undone; a MERGE
// track (after) is cleared while any track it joins is incomplete. Repeats until
// stable, so undoing WALL also clears DISCONNECTIONS and then FREESTANDING.
// Cross-quest `requires` are NOT touched — the coach may place a player anywhere.
export function pruneDone(done) {
  const next = new Set(done);
  for (const quest of QUESTS) {
    if (!quest.nodes.some(n => next.has(n.id))) continue;
    const ladders = laddersOf(quest);
    const byTrack = Object.fromEntries(ladders.map(l => [l.track, l]));
    const complete = (t) => byTrack[t].nodes.every(n => next.has(n.id));
    let changed = true;
    while (changed) {
      changed = false;
      for (const l of ladders) {
        const gateOk = l.from
          ? next.has(byTrack[l.from[0]].nodes.find(n => n.name === l.from[1])?.id)
          : l.after ? l.after.every(complete) : true;
        let gap = !gateOk;
        for (const n of l.nodes) {
          if (gap && next.has(n.id)) { next.delete(n.id); changed = true; }
          if (!next.has(n.id)) gap = true;
        }
      }
    }
  }
  return next;
}
