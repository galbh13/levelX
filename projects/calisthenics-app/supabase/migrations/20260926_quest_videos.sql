-- Quest EXPLANATION VIDEOS — one coach-recorded clip per quest
-- ─────────────────────────────────────────────────────────────────────────────
-- Every main / side quest can carry one video from the coach: what is inside
-- the quest and the best way to approach it. The player sees an
-- "OPEN EXPLANATION VIDEO" button on the quest tree; the admin adds, replaces
-- or removes the clip from the same button when viewing any player's tree.
--
-- A QUEST is (class_id, chain) — the same key QuestTreeScreen loads its nodes
-- by — so the video is shared by every player in that class. The clip itself
-- lives on Cloudinary (H.264, plays on desktop too); this row holds its URL.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.quest_videos (
  class_id      uuid not null references public.classes(id) on delete cascade,
  chain         text not null,
  video_url     text not null,
  storage_path  text,                       -- Cloudinary public_id
  updated_at    timestamptz not null default now(),
  primary key (class_id, chain)
);

alter table public.quest_videos enable row level security;

-- Every signed-in player can watch.
drop policy if exists "read quest videos" on public.quest_videos;
create policy "read quest videos"
  on public.quest_videos for select to authenticated
  using ( true );

-- Only the coach authors them.
drop policy if exists "admin all quest videos" on public.quest_videos;
create policy "admin all quest videos"
  on public.quest_videos for all to authenticated
  using ( public.is_admin() ) with check ( public.is_admin() );
