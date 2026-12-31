// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A test bench with the same contract as the real network (WebRTC links + Weave signalling), for
 * examples that put hundreds or thousands of players in one process: a real hub in memory, a
 * simulated network (60 ± 20 ms, 2 % of the fast messages lost, a link open 300 ms after it is
 * asked for when a player linked to both passes its signals on, 1.5 s when they go through the hub)
 * and a simulated clock. Each player's device key comes from a seed, so a run can be repeated.
 * `examples/arena`, `examples/worldboss` and `examples/storm` use it.
 */
import { Rng } from '@mesh2play/core';
import { createHub, withClientIp } from '@mesh2play/hub/server';
import { publicKeyOf } from '@mesh2play/proof';
import { Mesh2Play, joinWorld, type AnyKind, type Connect, type GameLinks, type SharedKind, type World } from 'mesh2play';

type Member = { scene: string; asks: Map<string, number>; held: Map<string, number>; msg: Set<(f: string, m: unknown) => void>; status: Set<(p: string, s: 'open' | 'closed') => void> };

/** What the hub's clock says when a run starts (a seat in a room is good until a time of that clock). */
const EPOCH = Date.UTC(2026, 0, 1);

/** One turn of the event loop (in Node and in a browser). */
const channel = typeof setImmediate === 'function' ? undefined : new MessageChannel();
const turn = () => new Promise<void>((done) => {
  if (!channel) return void setImmediate(done);
  channel.port1.onmessage = () => done();
  channel.port2.postMessage(0);
});

/** The simulated network: its clock, who is linked, what was sent. */
export class SimWorldNet {
  t = 0;
  readonly rng = new Rng(42);
  readonly members = new Map<string, Member>();
  private queue: { at: number; from: string; to: string; msg: unknown }[] = [];
  sent = 0;
  /** Packets: the messages one player sends another in one frame go together (`PeerLinks` packs them). */
  packets = 0;
  private readonly inFrame = new Set<string>();
  /** Per pair and way: when the last message that must arrive does. */
  private readonly lastAt = new Map<string, number>();
  /** Per pair: how long its link takes to open (signalled through a player linked to both, or the hub). */
  private readonly delays = new Map<string, number>();
  throughMesh = 0;
  throughHub = 0;
  /** How long a message takes between two players, one way (default 60 ms, give or take 20). */
  delayOf: (a: string, b: string) => number = () => 60;
  /** Players that cannot reach each other now, though their links do not know it yet: a network split. */
  apart: ((a: string, b: string) => boolean) | undefined;

  /** Called for each message sent (to measure what an example wants: what reaches a boss, what goes beyond a fog). */
  constructor(private readonly onSend?: (from: string, to: string, msg: unknown) => void) {}

  linked(a: string, b: string): boolean {
    const A = this.members.get(a), B = this.members.get(b);
    if (!A || !B || !A.scene || A.scene !== B.scene) return false;
    const since = Math.min(A.asks.get(b) ?? Infinity, B.asks.get(a) ?? Infinity, A.held.get(b) ?? Infinity, B.held.get(a) ?? Infinity);
    return this.t - since >= (this.delays.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 300);
  }

  /** A link asked for: through the mesh if a player is linked to both now, else through the hub. */
  private ask(a: string, b: string): void {
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    const A = this.members.get(a)!, B = this.members.get(b);
    if (A.asks.has(b) || B?.asks.has(a) || A.held.has(b) || B?.held.has(a)) return;
    const carrier = [...A.asks.keys(), ...A.held.keys()].some((c) => c !== b && this.linked(a, c) && this.linked(c, b));
    if (carrier) this.throughMesh++;
    else this.throughHub++;
    this.delays.set(pair, carrier ? 300 : 1500);
  }

  /** The clock moves on by `ms`, and what is due is delivered; signatures being checked away from this thread come back before the next step. */
  async step(ms: number): Promise<void> {
    this.t += ms;
    this.inFrame.clear();
    const due = this.queue.filter((m) => m.at <= this.t).sort((a, b) => a.at - b.at);
    this.queue = this.queue.filter((m) => m.at > this.t);
    for (const m of due) for (const fn of this.members.get(m.to)?.msg ?? []) fn(m.from, m.msg);
    await turn();
  }

  /** A player's network goes (a crash): no message reaches it or leaves it any more. */
  cut(id: string): void {
    const m = this.members.get(id);
    if (m) m.scene = '';
  }

  /** How a player reaches the others (the `connect` a world takes). */
  readonly connect: Connect = async ({ me }) => this.linksOf(me);

  private linksOf(me: string): GameLinks {
    const self: Member = { scene: '', asks: new Map(), held: new Map(), msg: new Set(), status: new Set() };
    this.members.set(me, self);
    // Open links: those it asked for or holds (one whose network went stays until found closed).
    const peers = () => [...new Set([...self.asks.keys(), ...self.held.keys()])];
    const contacts = () => [...this.members].filter(([id, m]) => id !== me && self.scene && m.scene === self.scene).map(([id]) => id).slice(0, 16);
    return {
      send: (to, msg, o) => {
        if (!this.linked(me, to)) return false;
        this.sent++;
        this.onSend?.(me, to, msg);
        const pk = `${me}>${to}|${o?.reliable === false ? 'u' : 'r'}`;
        if (!this.inFrame.has(pk)) {
          this.inFrame.add(pk);
          this.packets++;
        }
        if ((o?.reliable === false && this.rng.float() < 0.02) || this.apart?.(me, to)) return true;
        let at = this.t + this.delayOf(me, to) + (this.rng.float() * 2 - 1) * 20;
        // What must arrive does so in the order it was sent, as on a real link.
        if (o?.reliable !== false) this.lastAt.set(`${me}>${to}`, (at = Math.max(at, this.lastAt.get(`${me}>${to}`) ?? 0)));
        this.queue.push({ at, from: me, to, msg: structuredClone(msg) });
        return true;
      },
      broadcast: () => 0, // no small rooms here, where everyone links with everyone
      onMessage: (fn) => (self.msg.add(fn), () => self.msg.delete(fn)),
      onStatus: (fn) => (self.status.add(fn), () => self.status.delete(fn)),
      get peers() {
        return peers();
      },
      route: (peer) => (this.linked(me, peer) ? 'direct' : 'connecting'),
      enter: async (scene) => void (self.scene = scene === 'world' ? 'w' : scene?.areas ? scene.room : ''),
      get contacts() {
        return contacts();
      },
      connect: (peer) => {
        if (self.asks.has(peer)) return;
        this.ask(me, peer);
        self.asks.set(peer, this.t);
      },
      release: (peer) => void self.asks.delete(peer),
      hold: (peer) => {
        if (self.held.has(peer)) return;
        this.ask(me, peer);
        self.held.set(peer, this.t);
      },
      unhold: (peer) => void self.held.delete(peer),
      close: () => void this.members.delete(me),
    };
  }
}

/**
 * `players` players in one open world on the simulated network, with a real hub in memory whose
 * clock is the simulated one; each one's device key comes from `seed` (the same run every time).
 * `things` as a function: each player's own (a cheat's rules). `seats`: in one room with that many
 * (more than 16: played by areas), not in the open world.
 */
export async function simPlayers(net: SimWorldNet, o: { players: number; seed: number; game: string; things: Record<string, AnyKind | SharedKind> | ((i: number) => Record<string, AnyKind | SharedKind>); sight: number; seats?: number }): Promise<World[]> {
  const hub = createHub({ secret: `${o.game}-example-secret-0123456789abcdefgh`, bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1e4 }, ...(o.seats ? { roomTypes: { match: { max: o.seats, visibility: ['private'] as const } } } : {}), now: () => EPOCH + net.t });
  const keys = new Rng(o.seed);
  /** A device key from the seed, in a store of its own (the session reads it as this device's key). */
  const seededStore = () => {
    const secretKey = [...Array(32)].map(() => keys.int(0, 255).toString(16).padStart(2, '0')).join('');
    const m = new Map<string, string>([['m2p.device', JSON.stringify({ secretKey, publicKey: publicKeyOf(secretKey) })]]);
    return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v), remove: async (k: string) => void m.delete(k) };
  };
  const fetch = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(withClientIp(new Request(i, init), '127.0.0.1'))) as typeof globalThis.fetch;
  const worlds: World[] = [];
  for (let i = 0; i < o.players; i++) {
    const session = await Mesh2Play.create({ hubUrl: `http://${o.game}.test`, fetch, store: seededStore() });
    const code = worlds[0]?.room?.code;
    worlds.push(await joinWorld({ hub: session, app: { id: o.game, version: '1' }, things: typeof o.things === 'function' ? o.things(i) : o.things, sight: o.sight, connect: net.connect, run: false, now: () => (o.seats ? EPOCH : 0) + net.t, ...(o.seats ? { room: code ? { join: code } : { create: { type: 'match', visibility: 'private' } } } : {}) }));
  }
  return worlds;
}
