// Mesh2Play — developed by Serot.Dev — MIT License
/** Shared data: what a persistent world keeps (chunks, buildings, a town's state). */
import { canonicalJson } from '@mesh2play/core';
import { verifyValue } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import { enc } from '../text';
import type { Hub } from './hub';
import type { Account, SharedValue, State } from './state';

/** Keys per shared space; a player's own spaces together: 1,000 keys and 4 MiB (the same in the PHP hub). */
const SHARED_KEYS = 100_000, PLAYER_KEYS = 1000, PLAYER_BYTES = 4 * 1024 * 1024;
/** Writes each signer account makes a minute at most in committee spaces (`committeeSpaces`), as the PHP hub. */
const COSIGNED_PER_MINUTE = 30;

export type SharedHelpers = ReturnType<typeof sharedHelpers>;
export function sharedHelpers({ shared }: State) {
  /** A player's own spaces (`player:<id>` and `player:<id>:…`), in order: they go in its data export and with its account. */
  const ownSpaces = (id: string) =>
    [...shared.entries()].filter(([space]) => space === `player:${id}` || space.startsWith(`player:${id}:`)).sort(([x], [y]) => (x < y ? -1 : 1));

  return { ownSpaces };
}

export function sharedRoutes({ o, trusted, eligibleKey, listed, now, shared, route, authed, qStr, qInt, voucher, rateLimit, member, body, Peer, ownSpaces }: Hub): void {
  /** The account a `player:<id>` (or `player:<id>:…`) space belongs to; null for every other space. */
  const spaceOwner = (space: string) => (space.startsWith('player:') ? space.slice(7).split(':')[0]! : null);
  /**
   * Who may write a space: `player:<id>` (and `player:<id>:…`) is that player's (and your trusted
   * servers'), never another player's however much standing it has; the rest is for accounts with
   * standing (judges, your servers).
   */
  const canWrite = (a: Account, space: string) => {
    const owner = spaceOwner(space);
    return owner !== null ? owner === a.id || a.keys.some((k) => trusted.has(k)) : a.keys.some(eligibleKey);
  };
  const committeeSpace = (space: string) => listed(o.committeeSpaces, space);
  /** A value of a committee space not written for `committeeKeepDays`: as if it never was. */
  const lapsed = (space: string, v: { at?: number }) => {
    const days = o.committeeKeepDays ?? 90;
    return days > 0 && v.at !== undefined && now() - v.at > days * 86_400_000 && committeeSpace(space);
  };
  const kept = (space: string, key: string) => {
    const v = shared.get(space)?.get(key);
    return v && !lapsed(space, v) ? v : undefined;
  };
  route('GET', '/shared/:space/:key', async (req, _u, [space, key]) => {
    await authed(req);
    const v = kept(space!, key!);
    return { version: v?.version ?? 0, data: v?.data ?? null };
  });
  /** Keys of a space in order, with their versions, after `after` (100 at most): to load a world piece by piece. */
  route('GET', '/shared/:space', async (req, url, [space]) => {
    await authed(req);
    const after = qStr(url, 'after', 128) ?? '';
    const limit = Math.min(100, Math.max(1, qInt(url, 'limit', 100)));
    const keys = [...(shared.get(space!) ?? new Map()).entries()].filter(([k, v]) => k > after && !lapsed(space!, v)).sort(([x], [y]) => (x < y ? -1 : 1)).slice(0, limit);
    return { entries: keys.map(([key, v]) => ({ key, version: v.version })), cursor: keys.length ? keys[keys.length - 1]![0] : after };
  });
  /**
   * In a committee space (`committeeSpaces`): signed by two accounts at least (as `vouch` counts
   * them), each signing what is written; each signer account writes `COSIGNED_PER_MINUTE` a minute
   * at most there (two that agree cannot rewrite a whole world).
   */
  const cosigned = (space: string, key: string, version: number, data: unknown, signed: readonly (readonly [string, string])[] | undefined) => {
    if (!signed || !committeeSpace(space)) return false;
    const value = { t: 'm2p.shared', space, key, version, data };
    const by = new Set<string>();
    for (const [k, s] of signed) {
      const acc = voucher(k);
      if (acc && !by.has(acc.id) && verifyValue(k, value, s)) by.add(acc.id);
    }
    if (by.size < 2) return false;
    rateLimit([...by].map((id) => [`cw:${id}`, COSIGNED_PER_MINUTE] as [string, number]));
    return true;
  };
  /** Writes a value if `version` is the current one (0 for a new key): two writers can never overwrite each other. */
  route('PUT', '/shared/:space/:key', async (req, _u, [space, key]) => {
    const a = await member(req);
    const { version, data, signed } = await body(req, z.object({ version: z.number().int().min(0), data: z.unknown(), signed: z.array(z.tuple([Peer, z.string().max(256)])).max(9).optional() }), 80 * 1024);
    if (!canWrite(a, space!) && !cosigned(space!, key!, version, data ?? null, signed)) fail(403, 'forbidden');
    const size = enc.encode(canonicalJson(data ?? null)).length;
    if (size > 65_536) fail(413, 'too_large');
    const sp = shared.get(space!) ?? new Map<string, SharedValue>();
    if ((kept(space!, key!)?.version ?? 0) !== version) fail(409, 'conflict');
    // Full: what lapsed leaves its place.
    if (!sp.has(key!) && sp.size >= SHARED_KEYS) for (const [k, v] of sp) if (lapsed(space!, v)) sp.delete(k);
    if (!sp.has(key!) && sp.size >= SHARED_KEYS) fail(409, 'limit_reached');
    const owner = spaceOwner(space!);
    if (owner !== null) {
      // A player's own spaces have a quota (they could otherwise fill the server's disk), whoever writes them.
      let keys = 0, bytes = size;
      for (const [s2, m] of ownSpaces(owner)) for (const [k2, v] of m) {
        if (s2 === space && k2 === key) continue;
        keys++;
        bytes += enc.encode(canonicalJson(v.data ?? null)).length;
      }
      if (keys + 1 > PLAYER_KEYS || bytes > PLAYER_BYTES) fail(409, 'limit_reached');
    }
    sp.set(key!, { version: version + 1, data: data ?? null, at: now() });
    shared.set(space!, sp);
    return { version: version + 1, data: data ?? null };
  });
}
