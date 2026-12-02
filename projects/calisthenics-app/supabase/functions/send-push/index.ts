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

// Each kind = a pool of [title, body]; one is picked at random per send.
const MESSAGES: Record<string, { pool: string[][]; screen: string }> = {
  plan_started: {
    screen: 'plan',
    pool: [
      ['Your 4-week plan is ready 🔥', 'Your coach just started your plan. Tap to see week 1.'],
      ['New mission unlocked 🗺️', 'Your 4-week plan is live. Week 1 starts now.'],
      ['The runway is set ✈️', 'Your coach built your next 4 weeks. Take a look.'],
    ],
  },
  checkup_feedback: {
    screen: 'checkup',
    pool: [
      ['Your coach replied 💬', 'Feedback on your check-up is in. Tap to see it.'],
      ['Feedback just landed 🎯', 'Your coach watched your check-up. See what they said.'],
      ['Verdict is in 🎬', 'Your check-up feedback is waiting for you.'],
    ],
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

  const [title, text] = msg.pool[Math.floor(Math.random() * msg.pool.length)];
  const result = await sendExpoPush(admin, tokens.map((t: { token: string }) => ({
    to: t.token, title, body: text, data: { screen: msg.screen },
  })));
  return json({ ok: true, ...result });
});
