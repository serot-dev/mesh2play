// Mesh2Play — developed by Serot.Dev — MIT License
/** Limits per account and per address, and the sweep of what expired. */
import { rateKey } from '@mesh2play/core';
import { fail } from '../errors';
import { safeEqual } from '../payments';
import { textOf } from '../text';
import { MATCH_KEEP, MATCH_IDLE } from './matchmaking';
import type { MessagesHelpers } from './messages';
import type { SessionsHelpers } from './sessions';
import type { SignallingHelpers } from './signalling';
import type { State } from './state';

export function limitsHelpers({
  o, bearer, hmac, now, presence, alive, inbox, outbox, contacts, attacked, invites, INVITE_TTL, partyInvites, parties, tickets, roomBook, seats, boxes, box,
}: State & SignallingHelpers & MessagesHelpers & SessionsHelpers) {
  const buckets = new Map<string, { tokens: number; at: number }>();

  /** No address for this request: every such client shares one bucket ('local'); said once, so it is noticed. */
  let warnedNoIp = false;
  const noClientIp = () => {
    if (!warnedNoIp && !(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VITEST) {
      warnedNoIp = true;
      console.warn('mesh2play hub: no client IP for a request, so every such client shares one rate limit. Use toNodeHandler, withClientIp(req, ip), ipOf or trustedIpHeaders (behind a proxy).');
    }
    return 'local';
  };
  /**
   * The account a request is signed in as (its token's signature checked), for
   * its rate limit; `null` for the rest.
   */
  async function signedInAs(req: Request): Promise<string | null> {
    const [payload, sig] = bearer(req);
    if (!payload || !sig || payload.length > 4096) return null;
    if (!safeEqual(await hmac(`token|${payload}`), sig)) return null;
    try {
      const sub = (JSON.parse(textOf(payload)) as { sub?: unknown }).sub;
      return typeof sub === 'string' && sub.length <= 64 ? sub : null;
    } catch {
      return null;
    }
  }
  /**
   * Signed in: the account's bucket at three times the rate (a player in a room polls every 2 s,
   * bridges and handshakes on top), and the address's at 128 times (8 shares of 16: five players in
   * one share still each get their own pace). Otherwise the
   * address's, at the rate itself: sign-ups and logins cost a password hash each.
   */
  async function rateLimitFor(req: Request, addr: string) {
    const cap = o.ratePerMinute ?? 120;
    const who = await signedInAs(req);
    if (who === null) return rateLimit([[rateKey(addr), cap]]);
    // The address's share in 8 buckets by the account's last hex digit, as the PHP hub keeps it (8 rows, not one hot row).
    const shard = /[0-9a-f]$/i.test(who) ? parseInt(who.slice(-1), 16) % 8 : 0;
    rateLimit([[`ip+${rateKey(addr)}#${shard}`, cap * 16], [`a:${who}`, cap * 3]]);
  }
  /** Takes one token from each bucket, or none if any is empty (429). */
  function rateLimit(list: [string, number][]) {
    const t = now();
    const refilled = list.map(([key, cap]) => {
      const b = buckets.get(key) ?? { tokens: cap, at: t };
      // A clock set back (NTP) used to drain the bucket and block an honest client for as long.
      return [key, { tokens: Math.min(cap, b.tokens + (Math.max(0, t - b.at) / 60_000) * cap), at: Math.max(b.at, t) }] as const;
    });
    const ok = refilled.every(([, b]) => b.tokens >= 1);
    for (const [key, b] of refilled) buckets.set(key, { tokens: b.tokens - (ok ? 1 : 0), at: b.at });
    if (!ok) fail(429, 'rate_limited');
    if (buckets.size > 100_000) {
      // Bounded memory: a bucket idle for a minute is full again, the same as no bucket.
      for (const [k, v] of buckets) if (t - v.at >= 60_000) buckets.delete(k);
      if (buckets.size > 100_000) for (const k of [...buckets.keys()].slice(0, 50_000)) buckets.delete(k);
    }
  }

  /** Expired signalling state is dropped at most once a minute, so rooms and inboxes cannot pile up. */
  let sweptAt = 0;
  function sweep() {
    const t = now();
    if (t - sweptAt < 60_000) return;
    sweptAt = t;
    for (const room of [...presence.keys()]) if (!alive(room).size) presence.delete(room);
    for (const [k, q] of inbox) {
      const live = q.filter((m) => m.at > t - 120_000);
      if (live.length) inbox.set(k, live);
      else inbox.delete(k);
    }
    for (const [run, q] of outbox) {
      const live = q.filter((m) => m.at > t - 120_000);
      if (live.length) outbox.set(run, live);
      else outbox.delete(run);
    }
    for (const [p, c] of contacts) {
      for (const [acc, at] of c) if (at < t - 600_000) c.delete(acc);
      if (!c.size) contacts.delete(p);
    }
    for (const [p, r] of attacked) if (r.at < t - 600_000) attacked.delete(p);
    for (const [to, m] of invites) {
      for (const [from, i] of m) if (i.at < t - INVITE_TTL) m.delete(from);
      if (!m.size) invites.delete(to);
    }
    for (const [to, m] of partyInvites) {
      for (const [id, at] of m) if (at <= t - INVITE_TTL || !parties.has(id)) m.delete(id);
      if (!m.size) partyInvites.delete(to);
    }
    for (const [id, x] of tickets) if (x.room ? x.matchedAt! < t - MATCH_KEEP : x.seen < t - MATCH_IDLE) tickets.delete(id);
    roomBook.sweep();
    for (const [acc, devices] of seats) {
      for (const [d, tabs] of devices) {
        for (const [x, exp] of tabs) if (exp < t) tabs.delete(x);
        if (!tabs.size) devices.delete(d);
      }
      if (!devices.size) seats.delete(acc);
    }
    for (const k of [...boxes.keys()]) box(k); // drops messages past their 30 days
  }

  return { noClientIp, rateLimitFor, rateLimit, sweep };
}
