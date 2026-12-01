// checkup-reminders — runs EVERY HOUR (pg_cron, see 20261201_push_tokens.sql).
// For each device, it works out the player's LOCAL time from the timezone the
// phone last reported (the app refreshes it on every open, so it follows them
// when they travel). If it is the 9 o'clock hour there:
//   • local weekday == checkup_day        → "Today is check-up day"
//   • local weekday == checkup_day + 1    → grace day: "Last chance"
// …and only if they haven't submitted since that check-up day began.
// Protected by the CRON_SECRET header — nobody else can trigger it.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { sendExpoPush, type PushMessage } from '../_shared/expoPush.ts';

const SEND_HOUR = 9;
const DAY_IDX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function localNow(tz: string, now: Date) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
    }).formatToParts(now);
    const get = (t: string) => parts.find(p => p.type === t)?.value ?? '';
    return { weekday: DAY_IDX[get('weekday')], hour: Number(get('hour')), minute: Number(get('minute')) };
  } catch {
    return null; // unknown timezone string
  }
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Forbidden', { status: 403 });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const now = new Date();

  const { data: tokens } = await admin.from('push_tokens').select('token, user_id, timezone');
  if (!tokens?.length) return Response.json({ ok: true, sent: 0 });

  const userIds = [...new Set(tokens.map((t: { user_id: string }) => t.user_id))];
  const { data: players } = await admin.from('profiles')
    .select('id, checkup_day, role').in('id', userIds).not('checkup_day', 'is', null);
  const dayOf = new Map((players ?? []).filter((p: { role: string }) => p.role !== 'admin')
    .map((p: { id: string; checkup_day: number }) => [p.id, p.checkup_day]));

  // Who is due / on grace right now (by THEIR clock) → since when it counts.
  const due = new Map<string, { grace: boolean; since: Date }>();
  for (const t of tokens) {
    const cd = dayOf.get(t.user_id);
    if (cd == null || due.has(t.user_id)) continue;
    const l = localNow(t.timezone || 'UTC', now);
    if (!l || l.hour !== SEND_HOUR) continue;
    const isDay = l.weekday === cd;
    const isGrace = l.weekday === (cd + 1) % 7;
    if (!isDay && !isGrace) continue;
    // Start of the check-up day in their local time, as an instant.
    const msIntoToday = (l.hour * 60 + l.minute) * 60_000 + now.getUTCSeconds() * 1000;
    const since = new Date(now.getTime() - msIntoToday - (isGrace ? 86_400_000 : 0));
    due.set(t.user_id, { grace: isGrace, since });
  }
  if (!due.size) return Response.json({ ok: true, sent: 0 });

  // Drop anyone who already submitted this cycle.
  const earliest = new Date(Math.min(...[...due.values()].map(d => d.since.getTime())));
  const { data: subs } = await admin.from('checkups')
    .select('student_id, submitted_at').in('student_id', [...due.keys()])
    .gte('submitted_at', earliest.toISOString());
  for (const s of subs ?? []) {
    const d = due.get(s.student_id);
    if (d && new Date(s.submitted_at) >= d.since) due.delete(s.student_id);
  }

  const messages: PushMessage[] = tokens
    .filter((t: { user_id: string }) => due.has(t.user_id))
    .map((t: { token: string; user_id: string }) => {
      const grace = due.get(t.user_id)!.grace;
      return {
        to: t.token,
        title: grace ? 'Check-up — last chance ⏳' : 'Today is check-up day 📋',
        body: grace ? "You still haven't sent this week's check-up. Upload it today."
                    : "Upload this week's check-up for your coach.",
        data: { screen: 'checkup' },
      };
    });

  const result = await sendExpoPush(admin, messages);
  return Response.json({ ok: true, players: due.size, ...result });
});
