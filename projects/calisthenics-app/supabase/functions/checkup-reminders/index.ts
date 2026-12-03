// checkup-reminders — THE reminder engine (name kept so the cron URL never
// changes). Runs every 30 min (pg_cron '0,30 * * * *'). For each device it
// works out the player's LOCAL time from the timezone the phone last reported
// (re-saved on every app open, so it follows them when they travel), and sends
// whatever is due in that half-hour slot:
//   08:00  4-week plan — the first day of a new week (opens the plan)
//   09:00  check-up day (and the grace day after) — only if not submitted yet
//   18:00  today's training — only if a scheduled workout is still not done
//   19:30  daily quests — only if a daily quest / imaginary workout is still open
// Check-up FEEDBACK is not here: it's sent the moment the coach replies
// (send-push, kind 'checkup_feedback').
// "Today" = the player's LOCAL date (their phone's timezone), same as the app.
// Protected by the CRON_SECRET header — nobody else can trigger it.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { sendExpoPush, type PushMessage } from '../_shared/expoPush.ts';

const SLOTS = { checkup: 9 * 60, body: 7 * 60, planWeek: 8 * 60, training: 18 * 60, quests: 19 * 60 + 30 };
const BODY_DAY = 6; // Saturday 07:00 — weigh-in + photo, first thing in the morning (NUTRITION)

// ── The voice. Each scenario is a POOL; one line is picked at random per send.
// {w} = workout title, {n} = how many are left. Add lines freely.
const COPY = {
  checkupDay: [
    ['Today is check-up day 📋', "Upload this week's check-up for your coach."],
    ['Check-up day 📋', 'Film it, fill it, send it. Your coach is waiting.'],
    ['Report time 🎬', "This week's check-up is due today."],
  ],
  checkupGrace: [
    ['Check-up — last chance ⏳', "You still haven't sent this week's check-up. Upload it today."],
    ['Your coach is still waiting 👀', 'Last day for the check-up. Make it count.'],
  ],
  trainingOne: [
    ["Today's training is waiting 💪", '{w} — still not done. Let\'s go.'],
    ['{w} is calling 📞', "Don't leave it hanging. Get it done."],
    ['Clock is ticking ⏱️', '{w} won\'t train itself.'],
  ],
  trainingMany: [
    ["Today's training is waiting 💪", '{n} workouts left today. Let\'s go.'],
    ['{n} workouts on the board 🔥', 'The day isn\'t over. Neither are you.'],
  ],
  quests: [
    ['Daily quests still open ⚡', '{n} left today. Finish before the day ends.'],
    ['Quest log not cleared 🗡️', '{n} daily quests waiting. Close them out.'],
    ['Almost there ⚡', 'Just {n} daily quests between you and a clean day.'],
  ],
  body: [
    ['Weigh-in Saturday ⚖️', 'Before breakfast: step on the scale and snap a photo. 30 seconds.'],
    ['Progress picture day 📸', 'First thing this morning — log your weight + one photo.'],
    ['Good morning ☀️', "Scale first, coffee second. Add your weight and a photo."],
  ],
  planWeek: [
    ['Week {n} starts today 🗺️', 'New week on your 4-week plan. Tap to see what it is about.'],
    ['Welcome to week {n} 🔥', 'Your coach wrote this week for you. Read it before you train.'],
    ['Week {n} is unlocked 🔓', 'Fresh goals on your 4-week plan. Take a look.'],
  ],
  steps: [
    ['Get off the couch 🛋️', 'Your steps are not going to walk themselves. Move.'],
    ['Stop being lazy 👟', "Steps aren't done. Shoes on, door open, go."],
    ['The couch is winning 😴', "Don't let it. Go finish your steps."],
    ['Your step counter is crying 📉', 'Take it for a walk. Finish your steps.'],
    ['Lazy mode detected 🚨', 'Steps still open. Get up and walk it off.'],
  ],
};
const pick = (pool: string[][], vars: Record<string, string | number> = {}) => {
  const [t, b] = pool[Math.floor(Math.random() * pool.length)];
  const fill = (s: string) => s.replace(/\{(\w)\}/g, (_, k) => String(vars[k] ?? ''));
  return [fill(t), fill(b)] as const;
};
const isSteps = (title: string | null | undefined) => /\bsteps?\b/i.test(title ?? '');
const WINDOW_MIN = 30; // cron runs every 30 min; a slot matches once
const DAY_IDX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

type Tok = { token: string; user_id: string; timezone: string };
type Due = { grace: boolean; since: Date };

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
const inSlot = (mins: number, slot: number) => mins >= slot && mins < slot + WINDOW_MIN;

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) {
    return new Response('Forbidden', { status: 403 });
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  // Optional { force: 'checkup' | 'training' | 'quests', user_id } for testing.
  let force: { force?: string; user_id?: string } = {};
  try { force = await req.json(); } catch { /* empty body from cron */ }
  const now = new Date();

  const { data: tokRows } = await admin.from('push_tokens').select('token, user_id, timezone');
  const tokens: Tok[] = (tokRows ?? []).filter((t: Tok) => !force.user_id || t.user_id === force.user_id);
  if (!tokens.length) return Response.json({ ok: true, sent: 0 });

  const { data: profs } = await admin.from('profiles')
    .select('id, role, checkup_day').in('id', [...new Set(tokens.map(t => t.user_id))]);
  const prof = new Map((profs ?? []).filter((p: { role: string }) => p.role !== 'admin')
    .map((p: { id: string; checkup_day: number | null }) => [p.id, p]));

  // Bucket each player into the slot their local clock is in right now.
  const checkupDue = new Map<string, Due>();
  const trainingDue = new Set<string>();
  const bodyDue = new Set<string>();
  const questsDue = new Set<string>();
  const planDue = new Set<string>();
  const dateOf = new Map<string, string>(); // player → their LOCAL YYYY-MM-DD
  for (const t of tokens) {
    const p = prof.get(t.user_id);
    if (!p) continue;
    const l = localNow(t.timezone || 'UTC', now);
    if (!l) continue;
    if (!dateOf.has(t.user_id)) {
      try { dateOf.set(t.user_id, now.toLocaleDateString('en-CA', { timeZone: t.timezone || 'UTC' })); }
      catch { dateOf.set(t.user_id, now.toISOString().slice(0, 10)); }
    }
    const mins = l.hour * 60 + l.minute;
    const f = force.force;
    if ((f === 'checkup' || (!f && inSlot(mins, SLOTS.checkup))) && p.checkup_day != null && !checkupDue.has(t.user_id)) {
      const isDay = l.weekday === p.checkup_day;
      const isGrace = l.weekday === (p.checkup_day + 1) % 7;
      if (isDay || isGrace || f === 'checkup') {
        const msIntoToday = mins * 60_000 + now.getUTCSeconds() * 1000;
        checkupDue.set(t.user_id, { grace: isGrace, since: new Date(now.getTime() - msIntoToday - (isGrace ? 86_400_000 : 0)) });
      }
    }
    if (f === 'body' || (!f && l.weekday === BODY_DAY && inSlot(mins, SLOTS.body))) bodyDue.add(t.user_id);
    if (f === 'plan' || (!f && inSlot(mins, SLOTS.planWeek))) planDue.add(t.user_id);
    if (f === 'training' || (!f && inSlot(mins, SLOTS.training))) trainingDue.add(t.user_id);
    if (f === 'quests' || (!f && inSlot(mins, SLOTS.quests))) questsDue.add(t.user_id);
  }

  const messages: PushMessage[] = [];
  const push = (uid: string, title: string, body: string, screen: string) => {
    for (const t of tokens) if (t.user_id === uid) messages.push({ to: t.token, title, body, data: { screen } });
  };

  // ── 09:00 check-up ────────────────────────────────────────────────────────
  if (checkupDue.size) {
    const earliest = new Date(Math.min(...[...checkupDue.values()].map(d => d.since.getTime())));
    const { data: subs } = await admin.from('checkups')
      .select('student_id, submitted_at').in('student_id', [...checkupDue.keys()])
      .gte('submitted_at', earliest.toISOString());
    for (const s of subs ?? []) {
      const d = checkupDue.get(s.student_id);
      if (d && new Date(s.submitted_at) >= d.since) checkupDue.delete(s.student_id);
    }
    for (const [uid, d] of checkupDue) {
      const [t, b] = pick(d.grace ? COPY.checkupGrace : COPY.checkupDay);
      push(uid, t, b, 'checkup');
    }
  }

  // Today's workouts per player, the way the app resolves them: the date's
  // override rows win (a null workout_id row = day deliberately cleared),
  // otherwise the weekly template for that weekday. "Today" = the player's
  // LOCAL date, same as the app.
  async function todaysWorkouts(uids: string[]) {
    const out = new Map<string, { title: string; category: string | null; completed: boolean }[]>();
    if (!uids.length) return out;
    const dates = [...new Set(uids.map(u => dateOf.get(u)!))];
    const [{ data: ov }, { data: tpl }] = await Promise.all([
      admin.from('workout_override_workouts').select('student_id, specific_date, workout_id, completed')
        .in('student_id', uids).in('specific_date', dates),
      admin.from('weekly_workout_template').select('student_id, day_of_week, workout_id')
        .in('student_id', uids),
    ]);
    const ids = new Set<string>();
    const rows = new Map<string, { workout_id: string; completed: boolean }[]>();
    for (const uid of uids) {
      const date = dateOf.get(uid)!;
      const dow = new Date(date + 'T00:00:00Z').getUTCDay();
      const o = (ov ?? []).filter((r: { student_id: string; specific_date: string }) => r.student_id === uid && r.specific_date === date);
      const list = o.length
        ? o.filter((r: { workout_id: string | null }) => r.workout_id != null)
           .map((r: { workout_id: string; completed: boolean }) => ({ workout_id: r.workout_id, completed: !!r.completed }))
        : (tpl ?? []).filter((r: { student_id: string; day_of_week: number }) => r.student_id === uid && r.day_of_week === dow)
           .map((r: { workout_id: string }) => ({ workout_id: r.workout_id, completed: false }));
      // a date carries a workout at most once; a completed twin wins
      const byId = new Map<string, boolean>();
      for (const r of list) byId.set(r.workout_id, (byId.get(r.workout_id) ?? false) || r.completed);
      rows.set(uid, [...byId].map(([workout_id, completed]) => ({ workout_id, completed })));
      byId.forEach((_, id) => ids.add(id));
    }
    const { data: ws } = ids.size
      ? await admin.from('workouts').select('id, title, category').in('id', [...ids])
      : { data: [] };
    const wById = new Map((ws ?? []).map((w: { id: string; title: string; category: string | null }) => [w.id, w]));
    for (const [uid, list] of rows) {
      out.set(uid, list.filter(r => wById.has(r.workout_id)).map(r => ({
        title: wById.get(r.workout_id)!.title, category: wById.get(r.workout_id)!.category, completed: r.completed,
      })));
    }
    return out;
  }

  // ── Saturday 07:00 weigh-in + photo (only players with nutrition targets) ─
  if (bodyDue.size) {
    const uids = [...bodyDue];
    const since = new Date(now.getTime() - 6 * 86_400_000).toISOString();
    const [{ data: tg }, { data: recent }] = await Promise.all([
      admin.from('nutrition_targets').select('student_id').in('student_id', uids),
      admin.from('body_checkins').select('student_id').in('student_id', uids).gte('created_at', since),
    ]);
    const withTargets = new Set((tg ?? []).map((r: { student_id: string }) => r.student_id));
    const checked = new Set((recent ?? []).map((r: { student_id: string }) => r.student_id));
    for (const uid of uids) {
      if (!withTargets.has(uid) || checked.has(uid)) continue;
      const [t, b] = pick(COPY.body);
      push(uid, t, b, 'nutrition');
    }
  }

  // ── 08:00 new week on the 4-week plan ───────────────────────────────────
  // Week n starts on started_on + 7·(n-1). Week 1 already got 'plan_started'
  // when the coach pressed START — unless it was START TOMORROW (set on an
  // earlier day), then it gets a morning ping too.
  if (planDue.size) {
    const { data: runs } = await admin.from('plan_runs').select('student_id, started_on, updated_at')
      .in('student_id', [...planDue]);
    for (const r of runs ?? []) {
      const today = dateOf.get(r.student_id);
      if (!today) continue;
      const days = Math.round((Date.parse(today + 'T00:00:00Z') - Date.parse(r.started_on + 'T00:00:00Z')) / 86_400_000);
      if (days < 0 || days > 21 || days % 7) continue;
      const n = days / 7 + 1;
      if (n === 1 && String(r.updated_at ?? '').slice(0, 10) >= today) continue; // started today → already pinged
      const [t, b] = pick(COPY.planWeek, { n });
      push(r.student_id, t, b, 'plan');
    }
  }

  // ── 18:00 training ────────────────────────────────────────────────────────
  if (trainingDue.size) {
    const day = await todaysWorkouts([...trainingDue]);
    for (const [uid, list] of day) {
      const open = list.filter(w => !w.completed && w.category !== 'imaginary');
      if (!open.length) continue;
      const [t, b] = open.length === 1
        ? pick(COPY.trainingOne, { w: open[0].title })
        : pick(COPY.trainingMany, { n: open.length });
      push(uid, t, b, 'home');
    }
  }

  // ── 19:30 daily quests (+ imaginary workouts, which live on that board) ──
  if (questsDue.size) {
    const uids = [...questsDue];
    const [{ data: qs }, { data: done }, day] = await Promise.all([
      admin.from('daily_quests').select('id, student_id, title').in('student_id', uids).eq('active', true),
      admin.from('daily_quest_completions').select('daily_quest_id, student_id, completion_date')
        .in('student_id', uids).in('completion_date', [...new Set(uids.map(u => dateOf.get(u)!))]),
      todaysWorkouts(uids),
    ]);
    // only completions on THIS player's local today count
    const doneSet = new Set((done ?? [])
      .filter((d: { student_id: string; completion_date: string }) => d.completion_date === dateOf.get(d.student_id))
      .map((d: { daily_quest_id: string; student_id: string }) => `${d.student_id}|${d.daily_quest_id}`));
    for (const uid of uids) {
      const openQuests = (qs ?? []).filter((q: { id: string; student_id: string }) =>
        q.student_id === uid && !doneSet.has(`${uid}|${q.id}`));
      const openImag = (day.get(uid) ?? []).filter(w => !w.completed && w.category === 'imaginary');
      const n = openQuests.length + openImag.length;
      if (!n) continue;
      // An open STEPS quest gets the get-off-the-couch treatment.
      const steps = [...openQuests, ...openImag].some((q: { title?: string }) => isSteps(q.title));
      const [t, b] = pick(steps ? COPY.steps : COPY.quests, { n });
      push(uid, t, b, 'home');
    }
  }

  const result = messages.length ? await sendExpoPush(admin, messages) : { sent: 0, dead: 0 };
  return Response.json({ ok: true, checkup: checkupDue.size, training: trainingDue.size, quests: questsDue.size, plan: planDue.size, ...result });
});
