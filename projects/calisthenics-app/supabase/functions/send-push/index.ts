// send-push — the coach pings ONE player from the app (admin-only).
// Body: { user_id, kind }. kind decides the wording + where a tap lands:
//   'plan_started' → "Your 4-week plan is ready" → opens the 4-WEEK PLAN.
// Add new kinds to MESSAGES.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { sendExpoPush } from '../_shared/expoPush.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MESSAGES: Record<string, { title: string; body: string; screen: string }> = {
  plan_started: {
    title: 'Your 4-week plan is ready 🔥',
    body: 'Your coach just started your plan. Tap to see week 1.',
    screen: 'plan',
  },
  checkup_feedback: {
    title: 'Your coach replied 💬',
    body: 'Feedback on your check-up is in. Tap to see it.',
    screen: 'checkup',
  },
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  const authHeader = req.headers.get('Authorization') ?? '';
  const asCaller = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await asCaller.auth.getUser();
  if (!user) return json({ error: 'Not signed in.' }, 401);
  const { data: me } = await admin.from('profiles').select('role').eq('id', user.id).single();
  if (me?.role !== 'admin') return json({ error: 'Admins only.' }, 403);

  let body: { user_id?: string; kind?: string };
  try { body = await req.json(); } catch { return json({ error: 'Bad request body.' }, 400); }
  const msg = MESSAGES[body.kind ?? ''];
  if (!msg) return json({ error: 'Unknown kind.' }, 400);
  if (!/^[0-9a-f-]{36}$/i.test(body.user_id ?? '')) return json({ error: 'A player id is required.' }, 400);

  const { data: tokens } = await admin.from('push_tokens').select('token').eq('user_id', body.user_id);
  if (!tokens?.length) return json({ ok: true, sent: 0, note: 'Player has no device with notifications on.' });

  const result = await sendExpoPush(admin, tokens.map((t: { token: string }) => ({
    to: t.token, title: msg.title, body: msg.body, data: { screen: msg.screen },
  })));
  return json({ ok: true, ...result });
});
