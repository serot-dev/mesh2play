// Mesh2Play — developed by Serot.Dev — MIT License
/** Signalling: who is in a room, the messages that link two players, witnesses, and the worlds they are in. */
import { signValue } from '@mesh2play/proof';
import { z } from 'zod';
import { fail } from '../errors';
import { WORLD_PLAYERS, mostSeats } from '../rooms';
import type { WorldConfig } from '../types';
import { WITNESS_RULES, drawSigned } from '../witness';
import type { Hub } from './hub';
import type { State } from './state';

/** More accounts than this that signalled the same attacked players: it points to nobody. */
const ATTACK_SUSPECTS = 5;

export type SignallingHelpers = ReturnType<typeof signallingHelpers>;
export function signallingHelpers({ presence, now, peerInfo }: State) {
  const alive = (room: string) => {
    const m = presence.get(room) ?? new Map<string, number>();
    for (const [p, exp] of m) {
      if (exp >= now()) continue;
      m.delete(p);
      peerInfo.delete(`${room}|${p}`);
    }
    if (m.size) presence.set(room, m);
    else presence.delete(room);
    return m;
  };
  const Tab = z.string().regex(/^[\w-]{1,64}$/);

  return { alive, Tab };
}

export function signallingRoutes({
  o, presence, alive, route, now, seats, signalAuth, body, Room, Peer, Tab, ownsKey, peerInfo, edges, hmac, edgeKeys, hubSeed, inbox, contacts, waiters,
  eligibleKey, attacked, flag, qInt, latestMail, status,
}: Hub): void {
  /** Signals are numbered from the time the hub starts: after a restart, still past the last one any player has seen. */
  let signalSeq = now();
  const roomPrefixes = Object.entries({ 'm:': WORLD_PLAYERS, 'w:': WORLD_PLAYERS, 'r:': Math.max(o.maxRoomPeers ?? 64, mostSeats(o.roomTypes)), ...o.roomLimits }).sort((x, y) => y[0].length - x[0].length);
  /** How many players a room holds at most: the longest `roomLimits` prefix, else `maxRoomPeers`. */
  const roomLimit = (room: string) =>
    Math.max(1, roomPrefixes.find(([prefix]) => room.startsWith(prefix))?.[1] ?? o.maxRoomPeers ?? 64);
  /** A player not in the room yet may come in only while there is a place. */
  const enterRoom = (m: Map<string, number>, room: string, peer: string) => {
    if (!m.has(peer) && m.size >= roomLimit(room)) fail(409, 'room_full');
  };

  /**
   * The world a room is in: `<world>:…`, or, for `joinWorld`'s rooms, `m:<world>:<app>` (its mesh)
   * and `w:<world>:<app>` (its open world); none for a game with no world (`m:<app>`) or a room
   * with seats (`r:…`: its players are in their game's mesh too).
   */
  const worldOf = (room: string): string | undefined => {
    const parts = room.split(':');
    if (parts[0] === 'm' || parts[0] === 'w') return parts.length >= 3 ? parts[1] : undefined;
    return parts[0] === 'r' ? undefined : parts[0];
  };
  /** Without configured worlds (e.g. an edge hub), report every world in use. */
  const discoveredWorlds = (): WorldConfig[] =>
    [...new Set([...presence.keys()].filter((r) => alive(r).size > 0).map(worldOf).filter((id): id is string => !!id))].sort().map((id) => ({ id, name: id }));
  route('GET', '/worlds', async () => ({
    worlds: (o.worlds?.length ? o.worlds : discoveredWorlds()).map((w) => {
      const peers = new Set<string>();
      for (const room of presence.keys()) if (room === w.id || worldOf(room) === w.id) for (const p of alive(room).keys()) peers.add(p);
      return { ...w, online: peers.size, full: w.capacity !== undefined && peers.size >= w.capacity };
    }),
  }));

  /**
   * A seat for one tab of one device: refused past `maxDevices` devices or `maxTabsPerDevice`
   * tabs on a device. Seats last 60 s and every poll renews them.
   */
  const SEAT_MS = 60_000;
  const takeSeat = (account: string, device: string, tab: string) => {
    const t = now();
    const mine = seats.get(account) ?? new Map<string, Map<string, number>>();
    for (const [d, tabs] of mine) {
      for (const [x, exp] of tabs) if (exp < t) tabs.delete(x);
      if (!tabs.size) mine.delete(d);
    }
    const tabs = mine.get(device);
    if (!tabs?.has(tab)) {
      const maxDevices = o.maxDevices ?? 3, maxTabs = o.maxTabsPerDevice ?? 3;
      if (!tabs && maxDevices > 0 && mine.size >= maxDevices) fail(409, 'device_limit');
      if (tabs && maxTabs > 0 && tabs.size >= maxTabs) fail(409, 'tab_limit');
    }
    const m = tabs ?? new Map<string, number>();
    m.set(tab, t + SEAT_MS);
    mine.set(device, m);
    seats.set(account, mine);
  };
  /** The part of a presence note other players see: device (`d`), network (`m`, `v`), place on the Netmap (`g`). */
  const publicNote = (info: string) => info.split(';').filter((kv) => ['d', 'm', 'v', 'g'].includes(kv.split('=')[0]!)).join(';');
  /** A player's short note about its device and connections (`describeConnections` in @mesh2play/weave). */
  const Info = z.string().regex(/^[\w=;.,-]{0,120}$/);

  route('POST', '/signal/announce', async (req) => {
    const a = await signalAuth(req);
    const { room, peer, tab, info } = await body(req, z.object({ room: Room, peer: Peer, tab: Tab.optional(), info: Info.optional() }));
    ownsKey(a, peer);
    takeSeat(a.id, peer, tab ?? 'main');
    const m = alive(room);
    enterRoom(m, room, peer);
    m.delete(peer); // re-inserted last: the map stays ordered by last activity
    m.set(peer, now() + 60_000);
    presence.set(room, m);
    // Kept only with the presence it describes, so it costs nothing more than presence itself.
    peerInfo.set(`${room}|${peer}`, info ?? '');
    // Most recently active first (they poll often, so they answer a newcomer fast), as in the PHP hub,
    // with the public part of each one's note (device, network, place on the Netmap): a player
    // chooses its neighbours before linking. The rest of the note stays for staff.
    const peers = [...m.keys()].filter((p) => p !== peer).reverse().slice(0, 50);
    // And how many are in it (this one too): in a big room only a few greet (`HubSignaler`).
    return { peers, notes: peers.map((p) => publicNote(peerInfo.get(`${room}|${p}`) ?? '')), n: m.size };
  });

  // Leaving a room: the place is free at once, instead of after 60 s without polling. Only the key's
  // own account can take it out; leaving a room it is not in is fine.
  route('POST', '/signal/leave', async (req) => {
    const a = await signalAuth(req);
    const { room, peer } = await body(req, z.object({ room: Room, peer: Peer }));
    ownsKey(a, peer);
    const m = alive(room);
    m.delete(peer);
    peerInfo.delete(`${room}|${peer}`);
    if (!m.size) presence.delete(room);
    return {};
  });

  // Witnesses for a shared thing (witness.ts): the computers present in the room whose keys come next
  // after a point nobody knows beforehand, which goes by the account that asks and the time.
  route('POST', '/signal/witness', async (req) => {
    const a = await signalAuth(req);
    const { room, thing } = await body(req, z.object({ room: Room, thing: z.string().regex(WITNESS_RULES.thing) }));
    const period = Math.floor(now() / WITNESS_RULES.everyMs), at = period * WITNESS_RULES.everyMs, until = at + 2 * WITNESS_RULES.everyMs;
    const players = o.edgeOnly || (o.witnessedValuePerHour ?? 0) > 0;
    if (!players && !edges.length) fail(404, 'not_found'); // it takes none
    const point = await hmac(`witness|${a.id}|${period}`), by: string[] = [];
    // (Edge hubs go first: the owner's own machines.)
    const after = (k: string) => `${edgeKeys.has(k) ? 0 : 1}${k >= point ? 0 : 1}${k}`, mine = new Set(a.keys);
    for (const p of alive(room).keys()) {
      if (mine.has(p) || !(edgeKeys.has(p) || (players && /^d=p(;|$)/.test(peerInfo.get(`${room}|${p}`) ?? '')))) continue;
      by.push(p);
      if (by.length > WITNESS_RULES.each) by.sort((x, y) => (after(x) < after(y) ? -1 : 1)).pop();
    }
    by.sort((x, y) => (after(x) < after(y) ? -1 : 1));
    const draw = { thing, by, at, until, sig: '' };
    return { ...draw, sig: signValue(await hubSeed, drawSigned(draw)) };
  });

  route('POST', '/signal/send', async (req) => {
    const a = await signalAuth(req);
    const { room, from, to, data } = await body(req, z.object({ room: Room, from: Peer, to: Peer, data: z.string().max(16_384) }));
    ownsKey(a, from);
    const m = alive(room);
    if (!m.has(to)) fail(404, 'not_found');
    // Only from inside the room: anyone used to be able to fill a player's queue from outside and push
    // its real handshake signals out of it.
    if (!m.has(from)) fail(403, 'forbidden');
    const k = `${room}|${to}`;
    const q = (inbox.get(k) ?? []).filter((x) => x.at > now() - 120_000);
    // A full queue drops the oldest signal of whoever has the most in it, not the oldest of all: one
    // sender cannot push the others' signals out.
    if (q.length >= 200) {
      const per = new Map<string, number>();
      for (const x of q) per.set(x.from, (per.get(x.from) ?? 0) + 1);
      const top = [...per].sort((x, y) => y[1] - x[1])[0]![0];
      q.splice(q.findIndex((x) => x.from === top), 1);
    }
    const id = ++signalSeq;
    q.push({ id, from, data, at: now() });
    const c = contacts.get(to) ?? new Map<string, number>();
    c.delete(a.id);
    c.set(a.id, now());
    if (c.size > 500) c.delete(c.keys().next().value!);
    contacts.set(to, c);
    inbox.set(k, q);
    for (const wake of waiters.get(k) ?? []) wake();
    return { id };
  });

  // A player under a flood (sudden loss from every peer) reports it. Three attacked players, reported by
  // three different accounts with standing, that were all signalled by the same account within
  // 10 minutes flag that account for the operator, saying how many others did too: when many had
  // (a provider's network down, a popular room), it points to nobody and nobody is flagged. The
  // caller learns nothing back.
  route('POST', '/signal/attacked', async (req) => {
    const a = await signalAuth(req);
    const { peer } = await body(req, z.object({ peer: Peer }));
    ownsKey(a, peer);
    if (!a.keys.some(eligibleKey)) return { recorded: false }; // fresh accounts could frame others
    const t = now(), since = t - 600_000; // old entries are dropped by sweep(), at most a minute late
    const fresh = (attacked.get(peer)?.at ?? -Infinity) < since;
    attacked.set(peer, { at: t, by: a.id });
    if (fresh) {
      const all = new Map<string, number>();
      for (const [acc, at] of contacts.get(peer) ?? []) {
        if (acc === a.id || at < since) continue;
        const owners = new Set<string>();
        for (const [p, r] of attacked) if (r.at >= since && (contacts.get(p)?.get(acc) ?? 0) >= since && r.by !== acc) owners.add(r.by);
        if (owners.size >= 3) all.set(acc, owners.size);
      }
      if (all.size <= ATTACK_SUSPECTS) for (const [acc, n] of all) if (n === 3) flag({ account: acc, kind: 'ddos_suspect', detail: `signalled 3 hosts reported as attacked within 10 min; accounts that did: ${all.size}`, at: t });
    }
    return { recorded: true };
  });

  route('GET', '/signal/poll', async (req, url) => {
    const a = await signalAuth(req);
    const room = Room.parse(url.searchParams.get('room') ?? '');
    const peer = ownsKey(a, url.searchParams.get('peer'));
    const after = Math.max(0, qInt(url, 'after', 0));
    const tab = Tab.safeParse(url.searchParams.get('tab') ?? 'main');
    if (!tab.success) fail(400, 'bad_request');
    const info = Info.safeParse(url.searchParams.get('info') ?? '');
    if (!info.success) fail(400, 'bad_request');
    // Polling keeps the seat too; one that lapsed (a sleeping tab) is taken again, within the limits.
    if ((seats.get(a.id)?.get(peer)?.get(tab.data!) ?? 0) < now() + SEAT_MS / 2) takeSeat(a.id, peer, tab.data!);
    // With `also`: another room this player is already in (a joinWorld player's mesh and scene),
    // polled in the same request. One it is not in is left out (announcing there comes first).
    const alsoP = url.searchParams.has('also') ? Room.safeParse(url.searchParams.get('also')) : null;
    if (alsoP && !alsoP.success) fail(400, 'bad_request');
    const also = alsoP?.data !== undefined && alsoP.data !== room && alive(alsoP.data).has(peer) ? alsoP.data : null;
    // Polling keeps a player present: without it, an idle player vanished from the room after
    // 60 s and nobody could connect to it any more. Refreshed at most every 30 s (cheap on SQLite).
    for (const r of also ? [room, also] : [room]) {
      const pm = alive(r);
      enterRoom(pm, r, peer);
      if ((pm.get(peer) ?? 0) < now() + 30_000) {
        pm.delete(peer);
        pm.set(peer, now() + 60_000);
        presence.set(r, pm);
        peerInfo.set(`${r}|${peer}`, info.data!); // with the presence, as in the PHP hub: at most every 30 s
      }
    }
    const rooms = also ? [room, also] : [room];
    const pending = () =>
      rooms
        .flatMap((r) => (inbox.get(`${r}|${peer}`) ?? []).filter((m) => m.id > after && m.at > now() - 120_000).map((m) => ({ ...m, room: r })))
        .sort((x, y) => x.id - y.id);
    const maxWait = o.signalWaitMaxMs ?? 25_000;
    const wait = Math.min(maxWait, Math.max(0, qInt(url, 'wait', 0) * 1000));
    let q = pending();
    if (!q.length && wait > 0) {
      // Long-poll: hold the request until a message arrives (in either room) or `wait` passes.
      const sets = rooms.map((r) => [`${r}|${peer}`, waiters.get(`${r}|${peer}`) ?? new Set<() => void>()] as const);
      if (sets.some(([, set]) => set.size >= 4)) fail(429, 'rate_limited'); // one device, a few tabs at most
      for (const [k, set] of sets) waiters.set(k, set);
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          for (const [k, set] of sets) {
            set.delete(done);
            if (!set.size) waiters.delete(k);
          }
          resolve();
        };
        const timer = setTimeout(done, wait);
        for (const [, set] of sets) set.add(done);
      });
      q = pending();
    }
    // With `mail=1`: the newest message waiting for this player (to it, its guild, its party). The
    // chat fetches its messages only when this grows, so a closed chat costs no requests at all.
    const mail = o.edgeOnly || url.searchParams.get('mail') !== '1' ? undefined : latestMail(a.id);
    return { messages: q.map(({ id, from, data, room: r }) => ({ id, from, data, ...(also ? { room: r } : {}) })), cursor: q.at(-1)?.id ?? after, ...(maxWait > 0 ? { longPoll: true } : {}), ...(mail !== undefined ? { mail } : {}), ...(also ? { also: true } : {}), st: status.rev };
  });
}
