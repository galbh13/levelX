import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from './supabase';
import { QUESTS, isUnlocked, questById, questState, arrangeSlots, pruneDone } from './skillLibrary';
import { computePower, rankIndexFor, RANKS } from './power';
import { sendPush } from './push';

// ─── SKILL DRAFT — one test player's state in the throw-away tables ──────────
// Shared by SkillLibraryScreen (coach), SkillPreviewScreen (the player's SKILLS
// page) and SkillQuestScreen (one skill, full screen). Admin-only RLS on all
// tables (migrations 20261127_skill_draft*.sql) — store builds never read them.
//
//   skill_draft_progress (player_id, node_id)          steps done
//   skill_draft_loadout  (player_id, quest_id, status, set_at) quests the player
//                        owns: 'active' (live in a slot) | 'archived' (set aside).
//                        set_at = when it last went live → slot order.
// A finished quest is ACCOMPLISHED by its steps, whatever its status.

const missingTable = (err) =>
  err && (err.code === '42P01' || err.code === 'PGRST205' || err.code === '42703' ||
    /does not exist|schema cache/i.test(err.message ?? ''));

export function useSkillDraft(playerId) {
  const [done, setDone] = useState(() => new Set());
  const [loadout, setLoadout] = useState(() => new Map());   // questId → status
  const [startedAt, setStartedAt] = useState(() => new Map()); // questId → set_at
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [unlocked, setUnlocked] = useState(null);
  // FAST TAPS (2026-11-29): every step write reads the LATEST set from a ref (not
  // the last rendered one) and the DB writes run one after another through a
  // queue, so quick taps can't race each other or land out of order.
  const doneRef = useRef(done);
  const queue = useRef(Promise.resolve());
  const apply = (next) => { doneRef.current = next; setDone(next); };

  const load = useCallback(async () => {
    setError(null);
    if (!playerId) { apply(new Set()); setLoadout(new Map()); return; }
    setLoading(true);
    const [pr, lo] = await Promise.all([
      supabase.from('skill_draft_progress').select('node_id').eq('player_id', playerId),
      supabase.from('skill_draft_loadout').select('quest_id, status, set_at').eq('player_id', playerId),
    ]);
    setLoading(false);
    const err = pr.error || lo.error;
    if (err) {
      setError(missingTable(err) ? 'The database is missing part of the skill draft — run the latest skill draft SQL.' : err.message);
      return;
    }
    // Older taps could leave a branch standing on an undone gate — clean it up.
    const raw = new Set(pr.data.map(r => r.node_id));
    const clean = pruneDone(raw);
    apply(clean);
    const orphans = [...raw].filter(id => !clean.has(id));
    if (orphans.length) {
      queue.current = queue.current.then(() =>
        supabase.from('skill_draft_progress').delete().eq('player_id', playerId).in('node_id', orphans));
    }
    setLoadout(new Map(lo.data.map(r => [r.quest_id, r.status ?? 'active'])));
    setStartedAt(new Map(lo.data.map(r => [r.quest_id, r.set_at])));
  }, [playerId]);

  useEffect(() => { load(); }, [load]);

  const fail = (err) => { if (err) { setError(err.message); load(); } };

  // Commit a new done-set: prune what can no longer stand (pruneDone — a branch
  // whose gate was undone, a merge whose parents aren't complete), diff against
  // the current set, write the diff through the queue.
  const commit = (wanted) => {
    const prev = doneRef.current;
    const next = pruneDone(wanted);
    const add = [...next].filter(id => !prev.has(id));
    const drop = [...prev].filter(id => !next.has(id));
    if (!add.length && !drop.length) return { prev, next };
    apply(next);
    const pid = playerId;
    queue.current = queue.current.then(async () => {
      if (drop.length) {
        const r = await supabase.from('skill_draft_progress').delete().eq('player_id', pid).in('node_id', drop);
        if (r.error) return fail(r.error);
      }
      if (add.length) {
        const r = await supabase.from('skill_draft_progress').upsert(
          add.map(node_id => ({ player_id: pid, node_id })),
          { onConflict: 'player_id,node_id', ignoreDuplicates: true },
        );
        if (r.error) return fail(r.error);
      }
    }).catch(e => fail(e));
    return { prev, next };
  };

  // Mark the first `k` steps of ONE ladder done (the rest of it undone).
  const setLevel = useCallback((nodes, k) => {
    const ids = nodes.map(n => n.id);
    const drop = new Set(ids.slice(k));
    const wanted = new Set([...doneRef.current].filter(id => !drop.has(id)));
    ids.slice(0, k).forEach(id => wanted.add(id));
    const { prev, next } = commit(wanted);
    const newly = QUESTS.filter(x => x.requires.length && !isUnlocked(x, prev) && isUnlocked(x, next));
    if (newly.length) setUnlocked(newly);
    // RANK UP → push to the player (only upward; onboarding's setMany never fires it —
    // that's the coach placing them, not a climb).
    if (prev !== next) {
      const before = rankIndexFor(computePower(prev).total);
      const after = rankIndexFor(computePower(next).total);
      if (after > before) sendPush(playerId, 'rank_up', { rank: RANKS[after].key });
    }
  }, [playerId]);

  // Bulk write for ONBOARDING: add these node ids, drop those, in one go (no
  // unlock toasts — the coach is placing the player, not playing).
  const setMany = useCallback((add, drop) => {
    const dropS = new Set(drop);
    const wanted = new Set([...doneRef.current].filter(id => !dropS.has(id)));
    add.forEach(id => wanted.add(id));
    commit(wanted);
  }, [playerId]);

  // LIVE quests (status active — finished ones too: a finished quest keeps its
  // slot until the player ARCHIVES it), oldest start first → the slot frame.
  const live = [...loadout]
    .filter(([id, status]) => status === 'active' && questById(id))
    .sort((x, y) => String(startedAt.get(x[0]) ?? '').localeCompare(String(startedAt.get(y[0]) ?? '')))
    .map(([id]) => questById(id));
  const slots = arrangeSlots(live);

  // Make a quest LIVE (start / resume). `swapId` = the live quest it replaces,
  // which moves to ARCHIVED. The caller checks room with slotFor() first.
  const activate = useCallback(async (questId, swapId) => {
    const now = new Date().toISOString();
    const next = new Map(loadout);
    next.set(questId, 'active');
    if (swapId) next.set(swapId, 'archived');
    setLoadout(next);
    setStartedAt(new Map(startedAt).set(questId, now));
    const rows = [{ player_id: playerId, quest_id: questId, status: 'active', set_at: now }];
    if (swapId) rows.push({ player_id: playerId, quest_id: swapId, status: 'archived', set_at: startedAt.get(swapId) ?? now });
    const { error: err } = await supabase.from('skill_draft_loadout').upsert(rows, { onConflict: 'player_id,quest_id' });
    fail(err);
  }, [loadout, startedAt, playerId]);

  const archive = useCallback(async (questId) => {
    const next = new Map(loadout);
    next.set(questId, 'archived');
    setLoadout(next);
    const { error: err } = await supabase.from('skill_draft_loadout')
      .upsert({ player_id: playerId, quest_id: questId, status: 'archived' }, { onConflict: 'player_id,quest_id' });
    fail(err);
  }, [loadout, playerId]);

  // Back to the shop entirely (steps are kept — starting it again picks up there).
  const remove = useCallback(async (questId) => {
    const next = new Map(loadout);
    next.delete(questId);
    setLoadout(next);
    const { error: err } = await supabase.from('skill_draft_loadout').delete().eq('player_id', playerId).eq('quest_id', questId);
    fail(err);
  }, [loadout, playerId]);

  return {
    done, loadout, loading, error, unlocked,
    clearUnlocked: () => setUnlocked(null),
    setLevel, setMany, live, slots, activate, archive, remove,
    reload: load,
  };
}
