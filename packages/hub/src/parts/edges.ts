// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Edge hubs (`edges`) ask for all of their players in one request: who is there, the signals that link
 * two players, and those that wait for them. For each player an edge hub shows the pass this hub gave
 * that player (`GET /v1/ice`), so a stolen edge key alone speaks for nobody.
 */
import { toBase64Url } from '@mesh2play/core';
import { z } from 'zod';
import { EDGE_RULES, type EdgeInfo } from '../edges';
import { Fail, fail } from '../errors';
import { MAX_BODY } from '../node-handler';
import { safeEqual } from '../payments';
import { textOf } from '../text';
import type { EdgeRelayAnswer, EdgeStatus } from '../types';
import type { Hub } from './hub';
import type { SessionsHelpers } from './sessions';
import type { Account, State } from './state';
import type { StatusHelpers } from './status';

/** Runs of an edge hub kept for the staff: those that asked this recently. */
const RUN_MS = 300_000;
/** An edge hub asks for signals every 20 s at most, and says it is there every minute: silent for longer, that run is over. */
const SILENT_MS = 90_000;

export function edgesHelpers({ now, hmac, accounts, notBanned, gate, edgeRuns, viaEdge, presence }: State & StatusHelpers & SessionsHelpers) {
  /** What a player gives its edge hub: "this account is mine", for a while. It opens no session. */
  const edgePass = async (a: Account): Promise<string> => {
    const payload = toBase64Url(JSON.stringify({ sub: a.id, v: a.sv, exp: now() + EDGE_RULES.passMs }));
    return `${payload}.${await hmac(`pass|${payload}`)}`;
  };
  /** Whose pass it is. A ban, maintenance and the end of its sessions count at once, as on any request. */
  const passHolder = async (pass: string): Promise<Account> => {
    const [payload, sig, more] = pass.split('.');
    if (!payload || !sig || more !== undefined || !safeEqual(await hmac(`pass|${payload}`), sig)) fail(401, 'unauthorized');
    const claims = JSON.parse(textOf(payload!)) as { sub: string; v: number; exp: number };
    const a = accounts.get(claims.sub);
    if (!a || claims.exp < now() || a.sv !== claims.v) return fail(401, 'unauthorized');
    notBanned(a);
    gate(a);
    return a;
  };

  /** An edge hub asked something: with its `run`, for its players; without, to be in the game itself. */
  const edgeSeen = (key: string, run = '') => {
    const runs = edgeRuns.get(key) ?? new Map<string, { since: number; seen: number }>(), t = now();
    for (const [r, { seen }] of runs) if (r && seen < t - RUN_MS) runs.delete(r);
    runs.set(run, { since: runs.get(run)?.since ?? t, seen: t });
    edgeRuns.set(key, runs);
  };
  /** How an edge hub is doing, for the staff. (Never its run: whoever has it and the key gets its players' signals.) */
  const edgeStatus = (key: string): Omit<EdgeStatus, keyof EdgeInfo> => {
    const t = now(), all = [...(edgeRuns.get(key) ?? [])], here = all.filter(([run, r]) => run && r.seen >= t - SILENT_MS).map(([, r]) => r);
    const since = here.length ? Math.max(...here.map((r) => r.since)) : null;
    const peers = new Set<string>(), rooms = new Set<string>(), mine = new Set(all.map(([run]) => run));
    for (const [at, run] of viaEdge) {
      const cut = at.lastIndexOf('|'), room = at.slice(0, cut), peer = at.slice(cut + 1);
      if (!mine.has(run) || (presence.get(room)?.get(peer) ?? 0) < t) continue;
      peers.add(peer);
      rooms.add(room);
    }
    return {
      up: [...presence.values()].some((m) => (m.get(key) ?? 0) >= t), seen: all.length ? Math.max(...all.map(([, r]) => r.seen)) : null, since,
      players: peers.size, rooms: rooms.size,
      // (One that was started again is not two: the one before asked for nothing since.)
      copies: here.filter((r) => r.seen > since! || r.since === since).length,
    };
  };

  return { edgePass, passHolder, edgeSeen, edgeStatus };
}

export function edgesRoutes({
  o, now, route, body, authed, staff, edges, edgeKeys, edgeSeen, edgeStatus, passHolder, ownsKey, takeSeat, present, absent, viaEdge, whoIsIn, deliver, latestMail, inbox, outbox, waiters, status,
  Room, Peer, Tab, Info,
}: Hub): void {
  const Pass = z.string().max(1024), Run = z.string().regex(/^[0-9a-f]{32}$/), Id = z.number().int().min(0);
  const Batch = z.object({
    run: Run, after: Id, wait: z.number().int().min(0).max(60).optional(),
    enter: z.array(z.object({ pass: Pass, peer: Peer, room: Room, tab: Tab, info: Info, after: Id.optional() })).max(EDGE_RULES.enter).optional(),
    leave: z.array(z.object({ peer: Peer, room: Room })).max(EDGE_RULES.enter).optional(),
    send: z.array(z.object({ pass: Pass, from: Peer, to: Peer, room: Room, data: z.string().max(16_384) })).max(EDGE_RULES.send).optional(),
    rooms: z.array(Room).max(EDGE_RULES.rooms).optional(),
  });
  const recent = <T extends { id: number; at: number }>(list: readonly T[] | undefined, after: number) => (list ?? []).filter((m) => m.id > after && m.at > now() - 120_000);

  /** The edge hubs this hub lists, and how each one is doing. */
  route('GET', '/admin/edges', async (req) => {
    await staff(req, 'flags');
    return { edges: edges.map((e): EdgeStatus => ({ ...e, ...edgeStatus(e.key) })) };
  });

  route('POST', '/edge/relay', async (req): Promise<EdgeRelayAnswer> => {
    const me = await authed(req);
    const key = me.keys.find((k) => edgeKeys.has(k)) ?? fail(403, 'forbidden');
    // `run` is this edge hub's own, new each time it starts: whoever has its key and not that gets no signal of its players.
    const { run, after, wait = 0, enter = [], leave = [], send = [], rooms = [] } = await body(req, Batch, MAX_BODY);
    edgeSeen(key, run);
    const holders = new Map<string, Promise<Account>>();
    const holder = (pass: string) => {
      const h = holders.get(pass) ?? passHolder(pass);
      holders.set(pass, h);
      return h;
    };
    /** One player's part: what goes wrong with it is told of it alone. */
    const each = async <T>(fn: () => Promise<T>): Promise<T | { error: string; status: number }> => {
      try {
        return await fn();
      } catch (e) {
        if (e instanceof Fail) return { error: e.code, status: e.status };
        throw e;
      }
    };
    for (const { peer, room } of leave) if (viaEdge.get(`${room}|${peer}`) === run) absent(room, peer);
    const entered: EdgeRelayAnswer['entered'] = [], sent: EdgeRelayAnswer['sent'] = [];
    for (const x of enter) entered.push(await each(async () => {
      const a = await holder(x.pass);
      ownsKey(a, x.peer);
      takeSeat(a.id, x.peer, x.tab);
      present(x.room, x.peer, x.info, run);
      const waiting = x.after === undefined ? [] : recent(inbox.get(`${x.room}|${x.peer}`), x.after).map(({ id, from, data }) => ({ id, from, data }));
      return { mail: latestMail(a.id), ...(x.after === undefined ? {} : { messages: waiting }) };
    }));
    for (const x of send) sent.push(await each(async () => {
      const a = await holder(x.pass);
      ownsKey(a, x.from);
      return { id: deliver(a.id, x.room, x.from, x.to, x.data) };
    }));
    // (Of those that are in through it still.)
    const pending = () => recent(outbox.get(run), after).filter((m) => viaEdge.get(`${m.room}|${m.to}`) === run);
    const maxWait = o.signalWaitMaxMs ?? 25_000, ms = Math.min(maxWait, wait * 1000);
    if (ms > 0 && !pending().length) {
      const set = waiters.get(run) ?? new Set<() => void>();
      if (set.size >= 4) fail(429, 'rate_limited');
      waiters.set(run, set);
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          set.delete(done);
          if (!set.size) waiters.delete(run);
          resolve();
        };
        const timer = setTimeout(done, ms);
        set.add(done);
      });
    }
    const messages = pending().slice(0, EDGE_RULES.messages).map(({ id, room, to, from, data }) => ({ id, room, to, from, data }));
    // (One more than a player is told: the edge hub leaves out whoever asks.)
    return { entered, sent, rooms: rooms.map((r) => whoIsIn(r, 51)), messages, cursor: messages.at(-1)?.id ?? after, ...(maxWait > 0 ? { longPoll: true } : {}), st: status.rev };
  });
}
