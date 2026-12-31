// Mesh2Play — developed by Serot.Dev — MIT License
/** Parties: a group that plays together, with its own room, and queues together. */
import { z } from 'zod';
import { fail } from '../errors';
import { randomHex } from '../text';
import type { Hub } from './hub';
import type { MatchmakingHelpers } from './matchmaking';
import type { Party, State } from './state';

export type PartiesHelpers = ReturnType<typeof partiesHelpers>;
export function partiesHelpers({ parties, partyOf, unqueue, boxes, partyInvites }: State & MatchmakingHelpers) {
  /** Leaves the current party: the next member leads; an empty party is gone. Any change cancels its queue ticket. */
  const leaveParty = (account: string) => {
    const p = parties.get(partyOf.get(account) ?? '');
    if (!p) return;
    unqueue(p.leader);
    p.members = p.members.filter((m) => m !== account);
    partyOf.delete(account);
    if (!p.members.length) {
      parties.delete(p.id);
      boxes.delete(`p:${p.id}`);
      for (const inv of partyInvites.values()) inv.delete(p.id);
    } else if (p.leader === account) p.leader = p.members[0]!;
  };

  return { leaveParty };
}

export function partiesRoutes({ parties, partyOf, route, authed, body, leaveParty, partyInvites, now, INVITE_TTL, accounts, isBanned, blocked, unqueue }: Hub): void {
  const partyView = (p: Party) => ({ id: p.id, leader: p.leader, members: p.members, max: p.max, room: `party:${p.id}` });
  const myParty = (account: string) => parties.get(partyOf.get(account) ?? '');
  const leaderOnly = (account: string) => {
    const p = myParty(account) ?? fail(404, 'not_found');
    if (p!.leader !== account) fail(403, 'forbidden');
    return p!;
  };
  route('POST', '/party', async (req) => {
    const a = await authed(req);
    const { max } = await body(req, z.object({ max: z.number().int().min(2).max(40).optional() }));
    leaveParty(a.id);
    const p: Party = { id: randomHex(8), leader: a.id, members: [a.id], max: max ?? 5 };
    parties.set(p.id, p);
    partyOf.set(a.id, p.id);
    return partyView(p);
  });
  route('GET', '/party', async (req) => {
    const a = await authed(req);
    const p = myParty(a.id);
    const inv = [...(partyInvites.get(a.id) ?? new Map<string, number>())].filter(([id, at]) => at > now() - INVITE_TTL && parties.has(id))
      .sort(([x, a1], [y, a2]) => a1 - a2 || (x < y ? -1 : 1)); // same order as the PHP hub
    return { party: p ? partyView(p) : null, invites: inv.map(([id]) => ({ party: id, from: parties.get(id)!.leader })) };
  });
  route('POST', '/party/invite', async (req) => {
    const a = await authed(req);
    const { to } = await body(req, z.object({ to: z.string().max(36) }));
    const p = leaderOnly(a.id);
    // A block, an unknown or banned account, or yourself: all look the same.
    if (to === a.id || !accounts.has(to) || isBanned(accounts.get(to)!) || blocked(a.id, to)) fail(404, 'not_found');
    const inv = partyInvites.get(to) ?? new Map<string, number>();
    for (const [id, at] of inv) if (at <= now() - INVITE_TTL) inv.delete(id);
    if (!inv.has(p.id) && inv.size >= 20) fail(409, 'limit_reached');
    inv.delete(p.id);
    inv.set(p.id, now());
    partyInvites.set(to, inv);
    return { ok: true };
  });
  route('POST', '/party/join', async (req) => {
    const a = await authed(req);
    const { id } = await body(req, z.object({ id: z.string().max(36) }));
    const at = partyInvites.get(a.id)?.get(id);
    const p = parties.get(id);
    if (at === undefined || at <= now() - INVITE_TTL || !p) fail(404, 'not_found');
    if (p!.members.length >= p!.max) fail(409, 'limit_reached');
    partyInvites.get(a.id)!.delete(id);
    leaveParty(a.id);
    unqueue(p!.leader);
    p!.members.push(a.id);
    partyOf.set(a.id, p!.id);
    return partyView(p!);
  });
  route('POST', '/party/leave', async (req) => {
    leaveParty((await authed(req)).id);
    return { ok: true };
  });
  route('POST', '/party/kick', async (req) => {
    const a = await authed(req);
    const { member } = await body(req, z.object({ member: z.string().max(36) }));
    const p = leaderOnly(a.id);
    if (member === a.id || !p.members.includes(member)) fail(404, 'not_found');
    leaveParty(member);
    return partyView(p);
  });
  route('POST', '/party/lead', async (req) => {
    const a = await authed(req);
    const { member } = await body(req, z.object({ member: z.string().max(36) }));
    const p = leaderOnly(a.id);
    if (!p.members.includes(member)) fail(404, 'not_found');
    unqueue(p.leader);
    p.leader = member;
    return partyView(p);
  });
}
