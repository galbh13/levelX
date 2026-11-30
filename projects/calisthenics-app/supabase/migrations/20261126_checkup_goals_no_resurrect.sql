-- ─────────────────────────────────────────────────────────────────────────────
-- Milestones came back from the dead.
--
-- checkup_goals.result_checkup_id is ON DELETE SET NULL, and "result IS NULL" is
-- exactly how an ACTIVE goal is defined. So whenever the space policy deleted an
-- old check-up (replace-on-submit, or the 14-day backstop), every goal that
-- check-up had CLOSED silently re-opened as this week's milestone. The coach's
-- editor then opened pre-filled with last week's goals, the new ones were added
-- on top, and the next submission closed the whole pile at once (10/10 on a
-- 6-goal cap).
--
-- Fix: a closed goal dies with the check-up that closed it. There is no history
-- under the space policy anyway — the score is only ever read off the CURRENT
-- submission. Goals merely WRITTEN on a deleted check-up (source_checkup_id) still
-- survive via SET NULL: that is the live week's mission and must stay.
--
-- SECURITY DEFINER because the purge runs as the player, and players have no
-- delete policy on checkup_goals.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.checkup_goals_drop_closed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.checkup_goals where result_checkup_id = old.id;
  return old;
end $$;

drop trigger if exists checkup_goals_drop_closed on public.checkups;
create trigger checkup_goals_drop_closed
  before delete on public.checkups
  for each row execute function public.checkup_goals_drop_closed();

-- One-time cleanup of the zombies already resurrected: an "active" goal that
-- existed before the player's latest SUBMITTED check-up was even started should
-- have been closed by it — it is an old week that came back. The coach's real
-- next-week goals are written after that submission, so they are untouched.
delete from public.checkup_goals g
using (
  select student_id, max(created_at) as started
  from public.checkups
  where submitted_at is not null
  group by student_id
) latest
where g.student_id = latest.student_id
  and g.result_checkup_id is null
  and g.created_at < latest.started;
