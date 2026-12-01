-- PUSH NOTIFICATIONS (Gal, 2026-12-01)
-- One row per DEVICE (a player may have a phone + a tablet). The app re-saves
-- its token + the phone's CURRENT timezone on every open / foreground, so a
-- player who travels gets their 9am reminder in local time wherever they are.
-- Read by the edge functions with the service role (send-push, checkup-reminders).

create table if not exists public.push_tokens (
  token      text primary key,                       -- ExponentPushToken[...]
  user_id    uuid not null references public.profiles(id) on delete cascade,
  timezone   text not null default 'UTC',            -- IANA, e.g. Asia/Jerusalem
  platform   text,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens(user_id);

alter table public.push_tokens enable row level security;

-- No direct client policies: the app writes ONLY through register_push_token()
-- below, which always stamps the CALLER as the owner. (A plain upsert can't
-- re-point a device another account signed in on before — RLS would hide it.)
drop policy if exists push_tokens_select_own on public.push_tokens;
create policy push_tokens_select_own on public.push_tokens
  for select using (auth.uid() = user_id);

create or replace function public.register_push_token(p_token text, p_timezone text, p_platform text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(p_token, '') = '' then return; end if;
  insert into push_tokens(token, user_id, timezone, platform, updated_at)
  values (p_token, auth.uid(), coalesce(nullif(p_timezone, ''), 'UTC'), p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, timezone = excluded.timezone,
        platform = excluded.platform, updated_at = now();
end $$;
grant execute on function public.register_push_token(text, text, text) to authenticated;

-- ── Hourly check-up reminder (9am in each player's own timezone) ──────────────
-- Needs the pg_cron + pg_net extensions (Dashboard → Database → Extensions).
-- Replace <PROJECT_REF> and <CRON_SECRET> before running this block.
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
-- select cron.schedule('checkup-reminders', '0 * * * *', $$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/checkup-reminders',
--     headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','<CRON_SECRET>'),
--     body := '{}'::jsonb);
-- $$);
