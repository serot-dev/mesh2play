// Mesh2Play — developed by Serot.Dev — MIT License
/** Playing alone: sealed loot, offline sessions, and the beacon. */
import { fromHex } from '@mesh2play/core';
import { sha256, type AttemptEntry, AttemptChain } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import type { BeaconView } from '../types';
import type { Hub } from './hub';
import type { State } from './state';

/** Offline branches remembered per checkpoint; more than one is already flagged. */
const MAX_BRANCHES = 16;
/** Loot boxes and offline sessions remembered per account: their names are the player's word, and each takes a place for ever. */
const MAX_MARKS = 10_000;

export type OfflineHelpers = ReturnType<typeof offlineHelpers>;
export function offlineHelpers({ loot, offline }: State) {
  const marks = new Map<string, number>(); // account → how many entries of `loot` and `offline` are its
  const countMarks = () => {
    for (const m of [loot, offline]) for (const k of m.keys()) {
      const id = k.slice(0, k.indexOf('|'));
      marks.set(id, (marks.get(id) ?? 0) + 1);
    }
  };

  return { marks, countMarks };
}

export function offlineRoutes({ now, hmac, route, marks, authed, body, loot, member, offline, offlineLen, flag }: Hub): void {
  /** The beacon's chain of this season: another one every week, or the week before would tell what comes. */
  let beaconChain: { season: number; values: string[] } | undefined;
  async function beacon(): Promise<BeaconView> {
    const N = 10_080; // a season: a week of one-minute epochs, from 1 (0 is the commitment)
    const minute = Math.floor(now() / 60_000), season = Math.floor(minute / N), epoch = (minute % N) + 1;
    if (beaconChain?.season !== season) {
      const values = new Array<string>(N + 1);
      values[N] = sha256(await hmac(`beacon-seed|${season}`));
      for (let i = N - 1; i >= 0; i--) values[i] = sha256(fromHex(values[i + 1]!)); // same rule as BeaconVerifier
      beaconChain = { season, values };
    }
    return { season, epoch, value: beaconChain.values[epoch]!, commitment: beaconChain.values[0]! };
  }

  route('GET', '/beacon', async () => beacon());
  const addMark = (id: string) => {
    const n = marks.get(id) ?? 0;
    if (n >= MAX_MARKS) fail(409, 'limit_reached');
    marks.set(id, n + 1);
  };

  route('POST', '/loot/reveal', async (req) => {
    const a = await authed(req);
    const { boxId } = await body(req, z.object({ boxId: z.string().min(1).max(128) }));
    const n = loot.get(`${a.id}|${boxId}`) ?? 0;
    // Same seed until claimed: retrying, reloading or reconnecting never re-rolls.
    return { boxId, n, seed: await hmac(`loot|${a.id}|${boxId}|${n}`) };
  });

  route('POST', '/loot/claim', async (req) => {
    const a = await member(req);
    const { boxId, n } = await body(req, z.object({ boxId: z.string().min(1).max(128), n: z.number().int().min(0) }));
    const k = `${a.id}|${boxId}`;
    if ((loot.get(k) ?? 0) !== n) fail(409, 'conflict');
    if (n === 0) addMark(a.id);
    loot.set(k, n + 1);
    return { boxId, n: n + 1 };
  });

  /** Whether `entries` continue the chain at `fromHead` (length `fromLength`) up to `head` (length `length`). */
  const extends_ = (fromHead: string, fromLength: number, entries: unknown[], head: string, length: number): boolean => {
    if (fromLength + entries.length !== length) return false;
    let prev = fromHead;
    for (const [n, raw] of entries.entries()) {
      const e = raw as AttemptEntry;
      if (!e || typeof e !== 'object' || e.i !== fromLength + n || e.prev !== prev) return false;
      try {
        prev = AttemptChain.hashEntry(e);
      } catch {
        return false;
      }
    }
    return prev === head;
  };

  route('POST', '/offline/sync', async (req) => {
    const a = await member(req);
    const s = await body(req, z.object({
      checkpoint: z.string().max(128), head: z.string().max(128), length: z.number().int().min(0).max(1e9),
      // An extension of a session already sent: its head then and the entries since, so the hub
      // can check by hashing that the new head really continues it.
      from: z.object({ head: z.string().max(128), length: z.number().int().min(0) }).optional(),
      entries: z.array(z.unknown()).max(5000).optional(),
    }), 512 * 1024);
    const k = `${a.id}|${s.checkpoint}`;
    if (!offline.has(k)) addMark(a.id);
    const heads = offline.get(k) ?? new Set<string>();
    const before = heads.size; // before a longer head replaces its shorter self below
    // The answer to an earlier sync was lost and the player played on: not a second session but
    // the same one, longer. Proven by the entries, it replaces the shorter head.
    if (s.from && s.entries && !heads.has(s.head) && heads.has(s.from.head) && offlineLen.get(`${k}|${s.from.head}`) === s.from.length
      && extends_(s.from.head, s.from.length, s.entries, s.head, s.length)) {
      heads.delete(s.from.head);
      offlineLen.delete(`${k}|${s.from.head}`);
    }
    if (heads.size < MAX_BRANCHES && !heads.has(s.head)) {
      heads.add(s.head); // capped: a cheater could otherwise post endless branches
      offlineLen.set(`${k}|${s.head}`, s.length);
    }
    offline.set(k, heads);
    const flagged = heads.size > 1;
    // Once per new branch: resending the same heads used to add a flag every time and push the
    // operator's other flags out of the list.
    if (flagged && heads.size > before) flag({ account: a.id, kind: 'offline_branch', detail: s.checkpoint, at: now() });
    return { accepted: !flagged, flagged, branches: heads.size };
  });
}
