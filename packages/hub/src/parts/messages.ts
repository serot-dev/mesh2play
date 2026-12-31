// Mesh2Play — developed by Serot.Dev — MIT License
/** Messages: to a friend, your guild, your party, or a public channel; kept for their readers. */
import { z } from 'zod';
import { fail } from '../errors';
import { cleanText } from '../text';
import type { Hub } from './hub';
import type { State } from './state';

export type MessagesHelpers = ReturnType<typeof messagesHelpers>;
export function messagesHelpers({ o, boxes, now, guildOf, partyOf }: State) {
  const lim = (v: number | undefined, def: number, max: number) => (v === undefined ? def : Number.isSafeInteger(v) && v >= 1 && v <= max ? v : (() => { throw new Error('Invalid chatLimits'); })());
  const MAIL_BOX = lim(o.chatLimits?.keep, 200, 2000), MAIL_TTL = lim(o.chatLimits?.keepDays, 30, 365) * 86_400_000;

  const box = (k: string) => {
    const list = (boxes.get(k) ?? []).filter((m) => m.at > now() - MAIL_TTL);
    if (list.length) boxes.set(k, list);
    else boxes.delete(k);
    return list;
  };
  /** Id of the newest message to an account, its guild or its party (0 if none). */
  const latestMail = (id: string) => {
    const g = guildOf.get(id), p = partyOf.get(id);
    let n = 0;
    for (const k of [`a:${id}`, ...(g ? [`g:${g}`] : []), ...(p ? [`p:${p}`] : [])]) n = Math.max(n, boxes.get(k)?.at(-1)?.id ?? 0);
    return n;
  };

  return { lim, MAIL_BOX, box, latestMail };
}

export function messagesRoutes({ o, lim, route, authed, body, now, guildOf, partyOf, friends, box, mailSeq, boxes, MAIL_BOX, qInt, qStr }: Hub): void {
  const MAIL_MAX = lim(o.chatLimits?.maxLength, 500, 4000), MAIL_PER_MINUTE = lim(o.chatLimits?.perMinute, 30, 10_000);
  /** Send times per sender in the last minute (chat rate limit). */
  const sentAt = new Map<string, number[]>();
  /** Public channels this hub offers (`chatChannels`, default `['global']`). */
  const channels = new Set(o.chatChannels ?? ['global']);
  for (const c of channels) if (!/^[\w.:-]{1,32}$/.test(c)) throw new Error(`createHub: chat channel ${JSON.stringify(c)} must be 1–32 characters of [A-Za-z0-9_.:-]`);
  route('POST', '/messages', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({
      to: z.string().max(36).optional(), guild: z.literal(true).optional(), party: z.literal(true).optional(), channel: z.string().max(32).optional(), text: z.string().max(4000),
    }));
    if ((a.mutedUntil ?? 0) > now()) fail(403, 'muted');
    const text = cleanText(b.text, MAIL_MAX) ?? fail(400, 'bad_request');
    if ([b.to, b.guild, b.party, b.channel].filter((x) => x !== undefined).length !== 1) fail(400, 'bad_request'); // exactly one
    const g = guildOf.get(a.id), p = partyOf.get(a.id);
    // Not a friend looks like an unknown account, as everywhere else.
    if (b.to !== undefined && friends.get(a.id)?.get(b.to) !== 'friends') fail(404, 'not_found');
    if ((b.guild && !g) || (b.party && !p) || (b.channel !== undefined && !channels.has(b.channel))) fail(404, 'not_found');
    // What this sender sent in the last minute (kept per sender: no scan of every box on each message).
    const recent = (sentAt.get(a.id) ?? []).filter((t) => t > now() - 60_000);
    if (recent.length >= MAIL_PER_MINUTE) fail(429, 'rate_limited');
    recent.push(now());
    sentAt.set(a.id, recent);
    if (sentAt.size > 50_000) for (const [id, ts] of sentAt) if (!ts.some((t) => t > now() - 60_000)) sentAt.delete(id);
    const [k, where] = b.to !== undefined ? [`a:${b.to}`, { to: b.to }] : b.guild ? [`g:${g}`, { guild: g! }] : b.party ? [`p:${p}`, { party: p! }] : [`c:${b.channel}`, { channel: b.channel! }];
    const list = box(k);
    list.push({ id: ++mailSeq.n, from: a.id, ...where, text, at: now() });
    boxes.set(k, list.slice(-MAIL_BOX));
    return { id: mailSeq.n };
  });
  /**
   * Messages to me, my guild and my party, and the public `channels` I ask for, after `after`,
   * oldest first (100 at most; go on from `cursor`). Lines from players I blocked are left out.
   */
  route('GET', '/messages', async (req, url) => {
    const a = await authed(req);
    const after = Math.max(0, qInt(url, 'after', 0));
    const asked = (qStr(url, 'channels', 300) ?? '').split(',').filter(Boolean);
    if (asked.length > 8 || asked.some((c) => !channels.has(c))) fail(400, 'bad_request');
    const g = guildOf.get(a.id), p = partyOf.get(a.id);
    const keys = [`a:${a.id}`, ...(g ? [`g:${g}`] : []), ...(p ? [`p:${p}`] : []), ...[...new Set(asked)].map((c) => `c:${c}`)];
    const mine = friends.get(a.id);
    const all = keys.flatMap(box).filter((m) => m.id > after && mine?.get(m.from) !== 'blocked').sort((x, y) => x.id - y.id).slice(0, 100);
    return { messages: all, cursor: all.length ? all[all.length - 1]!.id : after };
  });
}
