-- ─────────────────────────────────────────────────────────────────────────────
-- LEADERBOARD (Gal, 2026-11-30) — every PLAYER, for any signed-in user.
--
-- Players can't read each other's profiles or skill rows directly (RLS), so the
-- board goes through ONE security-definer function that returns only what the
-- board shows: name, picture, signature clip, and the done step ids (the app
-- turns those into points / rank with the catalog in lib/skillLibrary.js).
-- Admins are not on the board. Paste into the Supabase SQL editor and run.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.skill_leaderboard()
returns table (id uuid, full_name text, avatar_url text, signature_video_url text, nodes text[])
language sql
security definer
stable
set search_path = public
as $$
  select p.id, p.full_name, p.avatar_url, p.signature_video_url,
         coalesce(array_agg(d.node_id) filter (where d.node_id is not null), '{}')
  from public.profiles p
  left join public.skill_draft_progress d on d.player_id = p.id
  where p.role = 'player' and auth.uid() is not null
  group by p.id, p.full_name, p.avatar_url, p.signature_video_url;
$$;

revoke all on function public.skill_leaderboard() from public, anon;
grant execute on function public.skill_leaderboard() to authenticated;
