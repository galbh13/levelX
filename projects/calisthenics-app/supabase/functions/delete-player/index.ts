// delete-player — the coach's "this account should never have existed" button.
//
// Two callers, both with the signed-in user's JWT:
//   • HunterStatusScreen's DELETE ACCOUNT sends { self: true } — a player
//     deleting their own account (any non-admin; see the self branch below).
//   • PlayerAdminScreen's DANGER ZONE sends { user_id }. For that path it:
//   1. verifies the caller is a real, logged-in `role = 'admin'` profile,
//   2. refuses to delete the caller themselves or any other admin,
//   3. deletes the AUTH user — which cascades the whole player away.
//
// Deleting the auth user is enough on purpose. `profiles.id` references
// `auth.users(id) on delete cascade`, and every player-scoped table
// (checkups, checkup_answers, checkup_videos, coach_messages, community_*,
//  weekly_accessories, accessory_completions, workouts, player_billing,
//  payments, …) references `profiles(id) on delete cascade` in turn. So one
// call leaves nothing behind — which is the entire point: a tester or a
// blow-in who signed up and left must not keep skewing the BUSINESS numbers.
//
// That same cascade is why this is dangerous: deleting a REAL player erases
// their payment history with them. The app makes the admin type DELETE first.
//
// It needs the service-role key (only the admin API can delete an auth user),
// which is why it lives here and not in the bundle. Same auth model, same
// secrets and same deploy as `invite-player` — see supabase/functions/README.md.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

// ── Files: the part the cascade can't reach ─────────────────────────────────
// Rows cascade; uploaded files don't. A deleted account must take its media
// with it (App Store 5.1.1(v) — deletion means the data, not just the login),
// so before the auth user goes:
//   • Supabase Storage — every player file lives under `<uid>/` in
//     `profile-media` (avatars, legacy signatures) and `checkup-videos`
//     (legacy check-up clips). The whole folder is emptied.
//   • Cloudinary — signature + check-up clips, by the public_ids on the rows.
//     Needs CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET; without them it's
//     skipped (logged) rather than blocking the delete.
// Collected BEFORE deleteUser: once the cascade runs, the public_ids are gone.
// Best-effort throughout — a stuck file must not leave a half-deleted account.
const PLAYER_BUCKETS = ['profile-media', 'checkup-videos'];
const CLOUDINARY_CLOUD = 'lwfbixc6';

// Cloudinary public_ids carry no file extension; Supabase paths always do
// (same rule as lib/cloudinaryVideo.js isCloudinaryPath).
const isCloudinaryPath = (p: unknown): p is string =>
  typeof p === 'string' && !!p && (p.startsWith('signatures/') || !/\.[a-z0-9]{2,4}$/i.test(p));

// deno-lint-ignore no-explicit-any
async function listAll(admin: any, bucket: string, prefix: string): Promise<string[]> {
  const out: string[] = [];
  const { data } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`;
    // Folders come back with no id — walk into them.
    if (item.id) out.push(path);
    else out.push(...await listAll(admin, bucket, path));
  }
  return out;
}

// deno-lint-ignore no-explicit-any
async function purgePlayerFiles(admin: any, userId: string) {
  const [{ data: prof }, { data: vids }] = await Promise.all([
    admin.from('profiles').select('signature_video_path').eq('id', userId).maybeSingle(),
    admin.from('checkup_videos').select('storage_path, checkups!inner(student_id)')
      .eq('checkups.student_id', userId),
  ]);
  const publicIds = [prof?.signature_video_path, ...(vids ?? []).map((v: { storage_path: string }) => v.storage_path)]
    .filter(isCloudinaryPath);

  for (const bucket of PLAYER_BUCKETS) {
    try {
      const paths = await listAll(admin, bucket, userId);
      if (paths.length) await admin.storage.from(bucket).remove(paths);
    } catch (e) {
      console.error(`[delete-player] storage ${bucket}:`, e);
    }
  }

  const KEY = Deno.env.get('CLOUDINARY_API_KEY');
  const SECRET = Deno.env.get('CLOUDINARY_API_SECRET');
  if (!publicIds.length) return;
  if (!KEY || !SECRET) {
    console.error('[delete-player] Cloudinary keys not set — left behind:', publicIds);
    return;
  }
  // Admin API bulk delete: up to 100 public_ids per call.
  for (let i = 0; i < publicIds.length; i += 100) {
    const qs = publicIds.slice(i, i + 100)
      .map(id => `public_ids[]=${encodeURIComponent(id)}`).join('&');
    try {
      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD}/resources/video/upload?${qs}`,
        { method: 'DELETE', headers: { Authorization: `Basic ${btoa(`${KEY}:${SECRET}`)}` } },
      );
      if (!res.ok) console.error('[delete-player] Cloudinary:', res.status, await res.text());
    } catch (e) {
      console.error('[delete-player] Cloudinary:', e);
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

  // ── 1. Authorise: the caller must be a signed-in admin ────────────────────
  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return json({ error: 'Not signed in.' }, 401);

  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user: caller }, error: callerErr } = await asCaller.auth.getUser();
  if (callerErr || !caller) return json({ error: 'Not signed in.' }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const { data: callerProfile } = await admin
    .from('profiles')
    .select('role')
    .eq('id', caller.id)
    .single();

  let body: { user_id?: string; self?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad request body.' }, 400);
  }

  // ── Self-delete: a player closing their OWN account ───────────────────────
  // The Player Card's DELETE ACCOUNT (App Store guideline 5.1.1(v) — an app
  // with accounts must let the user delete theirs from inside it). No target
  // is taken from the body: the only account this branch can touch is the
  // caller's own, read from their JWT. Admins can't use it — the coach account
  // holds every RLS override, so it stays out of reach of a stray tap.
  if (body.self === true) {
    if (callerProfile?.role === 'admin') {
      return json({ error: 'Admin accounts cannot be deleted from the app.' }, 403);
    }
    await purgePlayerFiles(admin, caller.id);
    const { error: selfErr } = await admin.auth.admin.deleteUser(caller.id);
    if (selfErr) return json({ error: selfErr.message }, 400);
    return json({ ok: true, user_id: caller.id });
  }

  if (callerProfile?.role !== 'admin') {
    return json({ error: 'Admins only.' }, 403);
  }

  // ── 2. Validate the target ────────────────────────────────────────────────

  const userId = String(body.user_id ?? '').trim();
  if (!/^[0-9a-f-]{36}$/i.test(userId)) {
    return json({ error: 'A player id is required.' }, 400);
  }

  // Deleting yourself would take the coach account (and every RLS override that
  // depends on it) down with it. Never, not even on purpose.
  if (userId === caller.id) {
    return json({ error: 'You cannot delete your own account.' }, 400);
  }

  const { data: target } = await admin
    .from('profiles')
    .select('id, email, full_name, role')
    .eq('id', userId)
    .maybeSingle();

  if (!target) return json({ error: 'No such player.' }, 404);
  if (target.role === 'admin') {
    return json({ error: 'Admin accounts cannot be deleted from the app.' }, 403);
  }

  // ── 3. Delete — the cascade does the rest ─────────────────────────────────
  await purgePlayerFiles(admin, userId);
  const { error: delErr } = await admin.auth.admin.deleteUser(userId);
  if (delErr) return json({ error: delErr.message }, 400);

  return json({
    ok: true,
    user_id: userId,
    email: target.email ?? null,
    full_name: target.full_name ?? null,
  });
});
