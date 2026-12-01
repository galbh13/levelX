// Send push notifications through Expo's push service (it relays to Apple APNs
// and Google FCM for us). Tokens Expo reports as dead (DeviceNotRegistered —
// app uninstalled) are deleted from push_tokens so we stop sending to them.

export type PushMessage = { to: string; title: string; body: string; data?: Record<string, unknown> };

// deno-lint-ignore no-explicit-any
export async function sendExpoPush(admin: any, messages: PushMessage[]) {
  const dead: string[] = [];
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100).map(m => ({ sound: 'default', channelId: 'default', ...m }));
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(chunk),
      });
      const out = await res.json().catch(() => ({}));
      (out?.data ?? []).forEach((r: { status: string; details?: { error?: string } }, k: number) => {
        if (r?.status === 'ok') sent++;
        else if (r?.details?.error === 'DeviceNotRegistered') dead.push(chunk[k].to);
        else console.error('[push] ticket:', JSON.stringify(r));
      });
    } catch (e) {
      console.error('[push] send:', e);
    }
  }
  if (dead.length) await admin.from('push_tokens').delete().in('token', dead);
  return { sent, dead: dead.length };
}
