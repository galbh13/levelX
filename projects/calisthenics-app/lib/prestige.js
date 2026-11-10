// Per-class prestige gating.
//
// Prestige is no longer a single LVL threshold — each class gates on THREE
// kinds of requirement, expressed declaratively in PRESTIGE_REQUIREMENTS and
// evaluated by one pure function, evaluatePrestige():
//
//   1. minLevel        — the player's computed LVL must reach the class's
//                        `prestige_at` (still stored in the DB, drives the bar
//                        marker; passed in as `prestigeAt`).
//   2. mainQuests      — specific MAIN-quest completion (see shapes below).
//   3. requireTier2Side — at least ONE Tier-2 side-quest chain fully completed.
//                        "Tier 2" is detected structurally (a side chain whose
//                        first node is gated by a prereq in a DIFFERENT chain),
//                        the same rule SkillsScreen uses to group side quests.
//   4. requireAnySide   — at least ONE side-quest chain of ANY tier fully
//                        completed. For a class whose side quests carry no
//                        cross-chain gate, so there is no Tier 2 to ask for.
//                        Upgrade chains never count (see lib/questUpgrades.js).
//   5. sideQuests       — SPECIFIC side-quest nodes, named the same way main
//                        nodes are ({ chain, name }). For a class that gates on
//                        one particular side quest rather than "any one".
//
// Config is keyed FIRST by `job` (a job is a self-contained class ladder — see
// migration 20260714_jobs.sql), THEN by class `order_index` (0 = Class I, …).
// Each job's `order_index` restarts at 0, so the requirements never leak across
// jobs. A job with no block (e.g. 'handstand' below) — or a class with no entry
// inside its job — falls back to "level only", so the dynamic class count is
// never hardcoded and an empty job's classes just gate on their level.
//
// IMPORTANT: requirements reference quests by (chain, name), NEVER by id or by
// `lvl_reward`. The live DB's rewards drift from the migration files, but names
// are stable, so this module stays correct regardless of that drift. Names and
// chains are matched LOOSELY (case / punctuation / whitespace-insensitive, see
// `norm()`) because the live rows mix casing and hyphenation ("3 Pike Push-ups"
// vs "10 pike push ups").

// ─── Declarative requirements ───────────────────────────────────────────────
//
// mainQuests shapes:
//   • 'all'                              — every main quest in the class
//   • { chains: ['handstand'],           — every main quest in each listed chain
//       nodes:  [{ chain, name }, …],      PLUS each specific named node
//       tips:   ['push', 'pull'] }         PLUS the branch TIPS of each listed
//                                          chain (nodes nothing else in the chain
//                                          builds on), found structurally so the
//                                          live node names never need hardcoding
// Any of `chains` / `nodes` / `tips` may be omitted.
//
// A node may carry `secret: true` when it points at a HIDDEN challenge
// (`class_quests.is_hidden`, see lib/hiddenQuests.js). The requirement still
// gates prestige, but its label stays masked in the checklist until the player
// has revealed the node — otherwise the prestige panel spoils the surprise.

import { isUpgradeChain } from './questUpgrades';

export const PRESTIGE_REQUIREMENTS = {
  // ── 'static' job — the original all-skills ladder (Class I / II / III) ──────
  static: {
    // Class I → Class II: only the branch tips of PUSH and PULL gate prestige
    // (a tip is gated by every node beneath it, so it stands for its branch) —
    // that keeps the gold PRESTIGE REQUIRED frame on the last two nodes of each
    // tree instead of on every node.
    0: {
      mainQuests: { tips: ['push', 'pull'] },
      requireTier2Side: true,
    },

    // Class II → Class III
    1: {
      mainQuests: {
        nodes: [
          { chain: 'handstand', name: 'Freestanding 30 sec' },
          { chain: 'hspu', name: '2 HSPU' },
          { chain: 'oapu', name: '2 OAPU' },
        ],
      },
      requireTier2Side: true,
    },

    // Class III → Class IV
    2: {
      mainQuests: {
        nodes: [
          { chain: 'front_lever', name: '1 Negative 5 sec' },
          { chain: 'front_lever', name: 'Front Lever 3 sec' },
          { chain: 'front_lever', name: '7 Front Raises' },
          { chain: 'planche',     name: '1 Negative 5 sec' },
          { chain: 'planche',     name: '5 sec Full Planche' },
        ],
      },
      requireTier2Side: true,
    },
  },

  // ── 'handstand' job ────────────────────────────────────────────────────────
  handstand: {
    // Class I → Class II: LVL 90 (classes.prestige_at) + the FOUNDATION hidden
    // challenge + both PUSH branch tips maxed. No Tier-2 side requirement — the
    // handstand ladder gates on its own main quests only.
    0: {
      mainQuests: {
        nodes: [
          { chain: 'foundation', name: 'Wall Walk 5 reps', secret: true },
          { chain: 'push',       name: '16 dips' },
          { chain: 'push',       name: '10 pike push-ups' },
        ],
      },
    },

    // Class II → Class III: LVL 90 (classes.prestige_at, set by
    // migrations/20260825_handstand_class2_prestige_at_90.sql) + the BALANCE
    // hidden challenge ("HS Scale") + HSPU up to "2 HSPU" (the chain runs past
    // it to 3 — only 2 gates prestige) + any ONE Tier-2 side chain.
    1: {
      mainQuests: {
        nodes: [
          { chain: 'balance', name: 'HS Scale', secret: true },
          { chain: 'hspu',    name: '2 HSPU' },
        ],
      },
      requireTier2Side: true,
    },

    // Class III (the handstand job's final class): LVL 90 (classes.prestige_at, set by
    // migrations/20260825_handstand_class3_prestige_at_90.sql) + three main-quest
    // nodes + any ONE side quest fully cleared.
    //
    // Two of the three nodes live on UPGRADE chains (lib/questUpgrades.js):
    // 'pike_press' is the upgraded face of STRAIGHT ARM PRESSES and
    // 'extreme_combo' the upgraded face of COMBOES. Their rows are seeded with
    // `quest_type = 'side'` but the app shows them as main quests, so they are
    // referenced here like any other main node — findNode() treats an upgrade
    // chain as main-facing.
    //
    // SHAPES is gated by its LAST node only ('6 Tuck + 6 Straddle'): the mixed
    // branch converges on it, so clearing it means the whole quest is cleared —
    // one line in the checklist instead of eight.
    //
    // The side rule here is not "any one side quest" but SEVEN specifically —
    // it is a must for the class. SEVEN runs as two parallel branches (FULL
    // HOLD / ONE LEG) that never converge, so clearing it means clearing the
    // LAST node of each branch: 'Full 7 hold — 15 sec' and 'One leg 7 — 7 rep
    // each'. Each branch tip is gated by every node beneath it, so those two
    // stand for the whole quest — and they are counted, not listed: the panel
    // shows one clean line, "Complete the SEVEN side quest · 1 / 2".
    2: {
      mainQuests: {
        nodes: [
          { chain: 'pike_press',    name: 'One Pike Press' },
          { chain: 'extreme_combo', name: 'Press to straight for 5 sec to 1 HSPU and finish with negative press (2 rounds in a row)' },
          { chain: 'shapes',        name: '6 Tuck + 6 Straddle' },
        ],
      },
      sideQuests: {
        label: 'Complete the SEVEN side quest',
        nodes: [
          { chain: 'seven', name: 'Full 7 hold — 15 sec' },
          { chain: 'seven', name: 'One leg 7 — 7 rep each' },
        ],
      },
    },
  },
};

// Resolve the requirements block for a (job, orderIndex). Unknown jobs and
// classes with no entry fall back to {} (level-only). `job` defaults to 'static'
// so legacy callers that don't pass it keep the original behaviour.
function requirementsFor(job, orderIndex) {
  return PRESTIGE_REQUIREMENTS[job ?? 'static']?.[orderIndex] ?? {};
}

// ─── Loose name matching ────────────────────────────────────────────────────
// Live quest names drift in casing and punctuation ("3 Pike Push-ups" vs
// "10 pike push ups"), so every (chain, name) lookup compares normalized forms:
// lowercased, punctuation → space, whitespace collapsed.

function norm(s) {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// A quest reads as a MAIN quest when its row says so, OR when it lives on an
// upgrade chain: those rows are seeded `quest_type = 'side'` but the app only
// ever shows them as the upgraded face of a main quest (lib/questUpgrades.js).
// Requirements may therefore name their nodes like any other main node.
function isMainFacing(q) {
  return q.quest_type === 'main' || isUpgradeChain(q.chain);
}

/** The main quest matching a { chain, name } requirement, or undefined. */
function findNode(quests, chain, name) {
  const c = norm(chain);
  const n = norm(name);
  return quests.find(
    q => isMainFacing(q) && norm(q.chain) === c && norm(q.name) === n,
  );
}

/**
 * The SIDE quest matching a { chain, name } requirement, or undefined.
 *
 * Side chains are seeded live and their slugs drift more than their names do
 * (the DB has diverged from the migrations), so the chain is a HINT: an exact
 * (chain, name) match wins, and a name-only match among side quests is the
 * fallback. Node names inside a class are unique enough for that to be safe,
 * and it keeps the requirement working if the chain is slugged differently.
 */
function findSideNode(quests, chain, name) {
  const c = norm(chain);
  const n = norm(name);
  const sides = quests.filter(q => q.quest_type === 'side' && !isUpgradeChain(q.chain));
  return (
    sides.find(q => norm(q.chain) === c && norm(q.name) === n) ??
    sides.find(q => norm(q.name) === n)
  );
}

/**
 * The branch TIPS of a main chain: its main-facing nodes that no other node in
 * the chain lists as a prerequisite. Hidden challenges are skipped — they sit
 * on top of the tips and would otherwise replace them.
 */
function chainTips(quests, chain) {
  const nodes = quests.filter(q => isMainFacing(q) && !q.is_hidden && norm(q.chain) === norm(chain));
  const built = new Set(nodes.flatMap(q => q.prerequisites ?? []));
  return nodes.filter(q => !built.has(q.id));
}

// ─── Tier-2 side chains (structural) ────────────────────────────────────────
// A side chain is Tier 2 when any of its quests is gated by a prerequisite that
// lives in a DIFFERENT chain (the cross-chain convergence gate). Mirrors the
// grouping logic in SkillsScreen so both stay in agreement.

export function tier2SideChains(quests) {
  const sideQuests   = quests.filter(q => q.quest_type === 'side' && !isUpgradeChain(q.chain));
  const chainOfQuest = new Map(quests.map(q => [q.id, q.chain]));
  const sideChains   = [...new Set(sideQuests.map(q => q.chain).filter(Boolean))];

  return sideChains.filter(chain =>
    sideQuests.some(q =>
      q.chain === chain &&
      (q.prerequisites ?? []).some(pid => {
        const pc = chainOfQuest.get(pid);
        return pc && pc !== chain;
      }),
    ),
  );
}

// ─── Prestige stars (classes overcome) ──────────────────────────────────────
// Stars reflect how many classes the player has CONQUERED, not a raw counter.
// Being in a class means you overcame every class before it, so the base is the
// current class's `order_index` (0-based). The final class has no class above it
// to advance into, so completing all its requirements (`finalClassMet`) grants
// the last star. Bounded by the real class count — never inflated.

export function prestigeStars({ orderIndex = 0, classCount = null, finalClassMet = false }) {
  const isLast = classCount != null && orderIndex >= classCount - 1;
  return (orderIndex ?? 0) + (isLast && finalClassMet ? 1 : 0);
}

// ─── Requirement highlighting ───────────────────────────────────────────────
// Quest ids that are MAIN-quest prestige requirements for a class, matched
// within the provided quest rows. Works on a full class set or just one chain's
// nodes (QuestTreeScreen passes the latter), so it can highlight requirement
// nodes inside a tree. Side-quest requirements are structural ("any 1 Tier-2
// chain") and intentionally not surfaced here.

export function requiredMainQuestIds(orderIndex, quests, job = 'static') {
  const spec = requirementsFor(job, orderIndex).mainQuests;
  if (!spec) return new Set();

  const ids = new Set();
  if (spec === 'all') {
    quests.forEach(q => { if (q.quest_type === 'main') ids.add(q.id); });
    return ids;
  }
  (spec.chains ?? []).forEach(chain => {
    quests.forEach(q => {
      if (isMainFacing(q) && norm(q.chain) === norm(chain)) ids.add(q.id);
    });
  });
  (spec.tips ?? []).forEach(chain => {
    chainTips(quests, chain).forEach(q => ids.add(q.id));
  });
  (spec.nodes ?? []).forEach(({ chain, name, secret }) => {
    // A `secret` node keeps the look it earned: a revealed hidden challenge
    // wears the gold HIDDEN CHALLENGE plaque, and repainting it as a CLASS GATE
    // would take that away. It still gates prestige — it just isn't flagged in
    // the tree.
    if (secret) return;
    const match = findNode(quests, chain, name);
    if (match) ids.add(match.id);
  });
  return ids;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function mainQuestsInChain(quests, chain) {
  return quests.filter(q => isMainFacing(q) && norm(q.chain) === norm(chain));
}

function prettyChain(chain) {
  return chain.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// Builds one breakdown item for a GROUP of quests (a whole chain, or 'all').
// `remaining` lists the names still incomplete, so the player sees exactly what
// is left without dumping the already-done nodes.
function groupItem(label, group, completedIds) {
  const total     = group.length;
  const done      = group.filter(q => completedIds.has(q.id)).length;
  const remaining = group.filter(q => !completedIds.has(q.id)).map(q => q.name);
  return { label, ok: total > 0 && done === total, detail: `${done} / ${total}`, remaining };
}

// Returns { ok, done, total, items } for the mainQuests spec. `items` is the
// per-requirement breakdown the UI renders so the player knows exactly which
// main quests gate prestige.
function checkMainQuests(spec, quests, completedIds) {
  const required = [];
  const items    = [];

  if (spec === 'all') {
    const all = quests.filter(q => q.quest_type === 'main');
    required.push(...all);
    items.push(groupItem('All main quests', all, completedIds));
  } else {
    (spec.chains ?? []).forEach(chain => {
      const group = mainQuestsInChain(quests, chain);
      required.push(...group);
      items.push(groupItem(`All ${prettyChain(chain)} quests`, group, completedIds));
    });
    (spec.tips ?? []).forEach(chain => {
      chainTips(quests, chain).forEach(q => {
        required.push(q);
        items.push({ label: q.name, ok: completedIds.has(q.id), detail: '', remaining: [] });
      });
    });
    (spec.nodes ?? []).forEach(({ chain, name, secret }) => {
      const match = findNode(quests, chain, name);
      if (match) required.push(match);
      // A named node is its own exact requirement — no `remaining` sub-list.
      // A `secret` node is NEVER named here — not before the reveal (the panel
      // would spoil the discovery) and not after (the challenge is known by its
      // plaque, not by the movement). Only the label changes: it is listed like
      // every other requirement, no special treatment.
      items.push({
        label:     secret ? 'Hidden Quest' : name,
        ok:        !!match && completedIds.has(match.id),
        detail:    '',
        remaining: [],
      });
    });
  }

  // De-dupe (a node could be matched twice if it also belongs to a listed chain)
  const uniq = new Map(required.map(q => [q.id, q]));
  const total = uniq.size;
  let done = 0;
  uniq.forEach(q => { if (completedIds.has(q.id)) done++; });

  return { ok: total > 0 && done === total, done, total, items };
}

// Returns { ok, completedChains, totalChains } for the Tier-2-side rule.
function checkTier2Side(quests, completedIds) {
  const chains = tier2SideChains(quests);
  let completedChains = 0;

  chains.forEach(chain => {
    const nodes = quests.filter(q => q.quest_type === 'side' && q.chain === chain);
    const allDone = nodes.length > 0 && nodes.every(q => completedIds.has(q.id));
    if (allDone) completedChains++;
  });

  return { ok: completedChains > 0, completedChains, totalChains: chains.length };
}

// Returns { ok, completedChains, totalChains } for the "any ONE side quest"
// rule. Upgrade chains are excluded — they are main quests wearing a side row
// (lib/questUpgrades.js), so clearing one must never satisfy a side requirement.
function checkAnySide(quests, completedIds) {
  const sideQuests = quests.filter(q => q.quest_type === 'side' && !isUpgradeChain(q.chain));
  const chains     = [...new Set(sideQuests.map(q => q.chain).filter(Boolean))];
  let completedChains = 0;

  chains.forEach(chain => {
    const nodes = sideQuests.filter(q => q.chain === chain);
    if (nodes.length > 0 && nodes.every(q => completedIds.has(q.id))) completedChains++;
  });

  return { ok: completedChains > 0, completedChains, totalChains: chains.length };
}

// Returns { ok, done, total } for a `sideQuests` spec: specific side nodes,
// counted but NOT listed. The nodes here are branch TIPS — reaching one means
// the whole branch beneath it is done — so naming them adds nothing the single
// line "Complete the SEVEN side quest · 1 / 2" doesn't already say, and the
// requirement reads cleaner as one line. A node the class doesn't carry counts
// as unmet rather than being silently dropped: an unmatched requirement must
// never read as satisfied.
function checkSideNodes(spec, quests, completedIds) {
  const nodes = spec.nodes ?? [];
  const done  = nodes.filter(({ chain, name }) => {
    const match = findSideNode(quests, chain, name);
    return !!match && completedIds.has(match.id);
  }).length;

  const total = nodes.length;
  return { ok: total > 0 && done === total, done, total };
}

// ─── Evaluator ──────────────────────────────────────────────────────────────
//
// Pure: takes everything it needs, returns { ok, checks }. `checks` is an
// ordered list the UI renders as a checklist; `ok` is true only when every
// check passes.
//
//   job          — the player's job (class ladder). Defaults to 'static'.
//   orderIndex   — current class order_index (restarts per job)
//   quests       — ALL class_quests rows for the class (main + side)
//   completedIds — Set of completed quest ids for the player
//   lvl          — player's computed LVL for the class
//   prestigeAt   — the class's prestige_at threshold
//
// Each check: { key, label, ok, detail }.

export function evaluatePrestige({ job = 'static', orderIndex, quests, completedIds, lvl, prestigeAt }) {
  const req    = requirementsFor(job, orderIndex);
  const checks = [];

  // 1. Level — always required.
  checks.push({
    key:    'level',
    label:  `Reach LVL ${prestigeAt}`,
    ok:     lvl >= prestigeAt,
    detail: `${lvl} / ${prestigeAt}`,
  });

  // 2. Main quests. `items` is the per-requirement breakdown (each chain / named
  // node) the UI lists so the player sees exactly which mains remain.
  if (req.mainQuests) {
    const { ok, done, total, items } = checkMainQuests(req.mainQuests, quests, completedIds);
    checks.push({
      key:    'main',
      label:  req.mainQuests === 'all'
        ? 'Complete all main quests'
        : 'Complete required main quests',
      ok,
      detail: `${done} / ${total}`,
      items,
    });
  }

  // 3. Tier-2 side skill.
  if (req.requireTier2Side) {
    const { ok, completedChains, totalChains } = checkTier2Side(quests, completedIds);
    checks.push({
      key:    'tier2',
      label:  'Complete 1 Tier II skill',
      ok,
      detail: totalChains > 0 ? `${completedChains} / 1` : '—',
    });
  }

  // 4. Any ONE side quest — for a class whose side quests carry no Tier-2 gate.
  if (req.requireAnySide) {
    const { ok, completedChains, totalChains } = checkAnySide(quests, completedIds);
    checks.push({
      key:    'anySide',
      label:  'Complete 1 side quest',
      ok,
      detail: totalChains > 0 ? `${completedChains} / 1` : '—',
    });
  }

  // 5. Specific side-quest nodes (e.g. handstand Class III must clear SEVEN).
  if (req.sideQuests) {
    const { ok, done, total } = checkSideNodes(req.sideQuests, quests, completedIds);
    checks.push({
      key:    'sideNodes',
      label:  req.sideQuests.label ?? 'Complete the required side quest',
      ok,
      detail: `${done} / ${total}`,
    });
  }

  return { ok: checks.every(c => c.ok), checks };
}
