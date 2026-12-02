-- One push registration per platform per player (Gal, 2026-12-02). Every app
-- reinstall made a NEW Expo token, and the old ones kept receiving — the same
-- reminder landed 5 times on one phone. register_push_token now drops the
-- player's older tokens on the same platform. (Already applied to live.)
create or replace function public.register_push_token(p_token text, p_timezone text, p_platform text)
returns void language plpgsql security definer set search_path = public as $fn$
begin
  if auth.uid() is null or coalesce(p_token, '') = '' then return; end if;
  insert into push_tokens(token, user_id, timezone, platform, updated_at)
  values (p_token, auth.uid(), coalesce(nullif(p_timezone, ''), 'UTC'), p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id, timezone = excluded.timezone,
        platform = excluded.platform, updated_at = now();
  delete from push_tokens
   where user_id = auth.uid() and platform is not distinct from p_platform and token <> p_token;
end $fn$;

-- one-time cleanup: keep only the newest token per player per platform
delete from push_tokens t using push_tokens n
 where t.user_id = n.user_id and t.platform is not distinct from n.platform and t.updated_at < n.updated_at;
