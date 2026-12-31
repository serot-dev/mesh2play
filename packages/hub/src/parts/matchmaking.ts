// Mesh2Play — developed by Serot.Dev — MIT License
/** Matchmaking: one ticket per account, or per party; close skills meet. */
import { z } from 'zod';
import { fail } from '../errors';
import { randomHex } from '../text';
import type { Hub } from './hub';
import type { State, Ticket } from './state';

/** A ticket waits 30 s without a poll before it leaves its queue; a match is shown for 2 min. */
export const MATCH_IDLE = 30_000, MATCH_KEEP = 120_000;
/** The biggest match, and the longest a player may ask to wait for a full one. */
const MATCH_MAX = 100, WAIT_MAX = 600, WAIT_DEFAULT = 30;
/** Players only meet those who ask for the same: nobody else's `min` starts a match they wanted full. */
type Queue = Pick<Ticket, 'queue' | 'size' | 'min' | 'waitSeconds'>;
const sameQueue = (a: Queue, b: Queue) => a.queue === b.queue && a.size === b.size && a.min === b.min && a.waitSeconds === b.waitSeconds;
/** How far apart in skill players may be: 100, widening by 10 per second the oldest has waited. */
const matchWindow = (waitedMs: number) => 100 + Math.floor(waitedMs / 1000) * 10;

export type MatchmakingHelpers = ReturnType<typeof matchmakingHelpers>;
export function matchmakingHelpers({ tickets, now }: State) {
  /** The ticket an account is in (its own, or its party leader's). */
  const ticketOf = (account: string) => {
    for (const [id, t] of tickets) if (t.members.includes(account)) return [id, t] as const;
    return undefined;
  };
  /** Tickets still waiting in a queue, oldest first (polled in the last 30 s: closed games drop out). */
  const waitingIn = (q: Queue) =>
    [...tickets.entries()].filter(([, t]) => !t.room && sameQueue(t, q) && t.seen > now() - MATCH_IDLE)
      .sort(([a, x], [b, y]) => x.joined - y.joined || (a < b ? -1 : 1));
  const ticketView = (account: string) => {
    const [, t] = ticketOf(account) ?? [];
    if (!t || (t.room && t.matchedAt! < now() - MATCH_KEEP)) return { status: 'none' as const };
    if (t.room) return { status: 'matched' as const, queue: t.queue, room: t.room, players: t.players! };
    const waiting = waitingIn(t).reduce((n, [, x]) => n + x.members.length, 0);
    return { status: 'waiting' as const, queue: t.queue, size: t.size, waiting, since: t.joined };
  };
  /** Takes an account out of any queue (with its whole party ticket, if it was in one). */
  const unqueue = (account: string) => {
    const found = ticketOf(account);
    if (found) tickets.delete(found[0]);
  };

  return { ticketOf, waitingIn, ticketView, unqueue };
}

export function matchmakingRoutes({ waitingIn, now, blocked, tickets, route, authed, body, Room, parties, partyOf, unqueue, ticketView, ticketOf }: Hub): void {
  /**
   * Forms every match it can (same rule as the PHP hub): each waiting ticket, oldest first, takes
   * the next ones within its skill window that fit (a party counts all its members) and that
   * nobody in the group blocked. A ticket nobody is close to never holds up the others. A match is
   * full, or has `min` players once its oldest has waited `waitSeconds`.
   */
  function tryMatch(q: Queue) {
    const { size } = q;
    let list = waitingIn(q);
    let left = list.reduce((n, [, t]) => n + t.members.length, 0); // players from the i-th ticket on
    for (let i = 0; i < list.length; i++) {
      const [firstId, first] = list[i]!;
      const enough = now() - first.joined >= q.waitSeconds * 1000 ? q.min : size;
      if (left < enough) break; // the ones after it have waited less, and are fewer
      left -= first.members.length;
      const window = matchWindow(now() - first.joined);
      const group = [firstId];
      let players = [...first.members];
      for (const [id, t] of list.slice(i + 1)) {
        if (players.length === size) break;
        if (players.length + t.members.length > size || Math.abs(t.skill - first.skill) > window) continue;
        if (t.members.some((m) => players.some((p) => blocked(m, p)))) continue;
        group.push(id);
        players = [...players, ...t.members];
      }
      if (players.length < enough) continue;
      const room = `match:${randomHex(8)}`;
      players.sort();
      for (const id of group) Object.assign(tickets.get(id)!, { room, players, matchedAt: now() });
      list = list.filter(([id]) => !group.includes(id));
      left = list.reduce((n, [, t]) => n + t.members.length, 0);
      i = -1; // start again from the oldest left
    }
  }
  route('POST', '/match', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({ queue: Room, size: z.number().int().min(2).max(MATCH_MAX), min: z.number().int().min(1).optional(), waitSeconds: z.number().int().min(0).max(WAIT_MAX).optional(), skill: z.number().int().min(0).max(1_000_000).optional(), party: z.literal(true).optional() }));
    const min = b.min ?? b.size;
    if (min > b.size) fail(400, 'bad_request');
    const q: Queue = { queue: b.queue, size: b.size, min, waitSeconds: min < b.size ? (b.waitSeconds ?? WAIT_DEFAULT) : 0 };
    const t = now();
    for (const [id, x] of tickets) if ((x.room ? x.matchedAt! < t - MATCH_KEEP : x.seen < t - MATCH_IDLE)) tickets.delete(id);
    let members = [a.id];
    if (b.party) {
      // The leader queues the whole party.
      const p = parties.get(partyOf.get(a.id) ?? '') ?? fail(404, 'not_found');
      if (p!.leader !== a.id) fail(403, 'forbidden');
      if (p!.members.length > b.size) fail(400, 'bad_request');
      members = [...p!.members];
    }
    for (const m of members) unqueue(m);
    tickets.set(a.id, { ...q, skill: b.skill ?? 0, joined: t, seen: t, members });
    tryMatch(q);
    return ticketView(a.id);
  });
  /** Poll it every few seconds while waiting: it keeps the ticket alive and forms matches. */
  route('GET', '/match', async (req) => {
    const a = await authed(req);
    const [, t] = ticketOf(a.id) ?? [];
    if (t && !t.room) {
      t.seen = now();
      tryMatch(t);
    }
    return ticketView(a.id);
  });
  route('DELETE', '/match', async (req) => {
    unqueue((await authed(req)).id);
    return { ok: true };
  });
}
