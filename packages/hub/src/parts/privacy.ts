// Mesh2Play — developed by Serot.Dev — MIT License
/** Privacy (GDPR art. 15, 17 and 20): export and erase an account. */
import { z } from 'zod';
import { verifyPassword } from '../auth/passwords';
import { fail } from '../errors';
import { ownVerdict } from '../justice';
import type { Hub } from './hub';
import type { MatchmakingHelpers } from './matchmaking';
import type { OfflineHelpers } from './offline';
import type { PartiesHelpers } from './parties';
import type { SharedHelpers } from './shared';
import type { Account, State } from './state';

export type PrivacyHelpers = ReturnType<typeof privacyHelpers>;
export function privacyHelpers({
  economy, boards, boardTop, keyOwner, saves, justice, claims, marks, loot, offline, offlineLen, characters, seats, roomBook, friends, invites,
  leaveParty, unqueue, ownSpaces, shared, partyInvites, boxes, guildOf, guilds, accounts, revoke,
}: State & MatchmakingHelpers & PartiesHelpers & SharedHelpers & OfflineHelpers) {
  /**
   * Erases an account's personal data and everything it holds (GDPR art. 17); the pseudonymous id
   * stays only in receipts and orders (fraud and accounting records). `DELETE /me` and expired guests.
   */
  function erase(a: Account): void {
    economy.sweep();
    economy.eraseAccount(a.id);
    // Leaderboards are public: scores under the account id or one of its keys go with it.
    const mine = new Set([a.id, ...a.keys, ...(a.retired ?? [])]);
    for (const [id, b] of boards) for (const p of mine) if (b.delete(p)) boardTop.delete(id);
    for (const k of [...a.keys, ...(a.retired ?? [])]) keyOwner.delete(k);
    saves.delete(a.id);
    justice.erase(a.id);
    for (const had of claims.values()) had.delete(a.id);
    marks.delete(a.id);
    for (const m of [loot, offline, offlineLen]) for (const k of [...m.keys()]) if (k.startsWith(`${a.id}|`)) m.delete(k); // as the PHP hub does
    characters.delete(a.id);
    seats.delete(a.id);
    roomBook.erase(a.id);
    for (const [other] of friends.get(a.id) ?? new Map()) {
      friends.get(other)?.delete(a.id);
      invites.get(other)?.delete(a.id);
    }
    friends.delete(a.id);
    invites.delete(a.id);
    leaveParty(a.id);
    unqueue(a.id);
    for (const [space] of ownSpaces(a.id)) shared.delete(space);
    partyInvites.delete(a.id);
    boxes.delete(`a:${a.id}`);
    for (const [k, list] of boxes) boxes.set(k, list.filter((m) => m.from !== a.id && m.to !== a.id));
    const gid = guildOf.get(a.id);
    if (gid) {
      const g = guilds.get(gid)!;
      g.members = g.members.filter((m) => m !== a.id);
      if (!g.members.length) {
        guilds.delete(gid);
        boxes.delete(`g:${gid}`);
      } else if (g.owner === a.id) g.owner = g.members[0]!;
      guildOf.delete(a.id);
    }
    // The pseudonymous id stays only in receipts and orders (fraud and accounting records).
    accounts.delete(a.id);
    revoke(a.id);
  }

  return { erase };
}

export function privacyRoutes({
  route, authed, economy, guildOf, now, view, saves, myCharacters, charView, friends, guilds, boxes, justice, ownSpaces, ledger, receipts, body,
  Password, throttle, erase,
}: Hub): void {
  route('GET', '/me/export', async (req) => {
    const a = await authed(req);
    economy.sweep();
    const g = guildOf.get(a.id);
    return {
      exportedAt: now(),
      account: { ...view(a), google: a.googleSub !== null },
      save: saves.get(a.id) ?? null,
      characters: myCharacters(a.id).map((c) => ({ ...charView(c), save: c.save })),
      ...economy.exportAccount(a.id),
      friends: [...(friends.get(a.id) ?? new Map())].map(([account, status]) => ({ account, status })),
      guild: g ? guilds.get(g) ?? null : null,
      messages: [...boxes.values()].flat().filter((m) => m.from === a.id || m.to === a.id).sort((x, y) => x.id - y.id),
      reports: justice.by(a.id),
      verdicts: justice.list({ account: a.id }).map(ownVerdict),
      shared: ownSpaces(a.id).flatMap(([space, keys]) => [...keys].sort(([x], [y]) => (x < y ? -1 : 1)).map(([key, v]) => ({ space, key, version: v.version, data: v.data }))),
      ledger: (ledger.byPlayer.get(a.id) ?? []).map((l) => ({ seq: l.seq, id: l.id, receipt: receipts.get(l.id)!.r })),
    };
  });

  route('DELETE', '/me', async (req) => {
    const a = await authed(req);
    const b = await body(req, z.object({ confirm: z.literal('DELETE'), password: Password.optional() }));
    if (a.hash) {
      // Re-authenticate, under the same brake as a password change: a stolen session must not be
      // able to guess the password here without limit.
      const lockKey = `password:${a.id}`;
      if (throttle.lockedFor(lockKey)) fail(429, 'locked');
      throttle.fail(lockKey);
      if (!(await verifyPassword(b.password ?? '', a.hash))) fail(401, 'invalid_credentials');
      throttle.succeed(lockKey);
    }
    erase(a);
    return { deleted: true };
  });
}
