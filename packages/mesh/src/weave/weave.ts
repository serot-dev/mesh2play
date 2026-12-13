// Mesh2Play — developed by Serot.Dev — MIT License
import type { ClientStatus, SendOptions, Signaler } from '@mesh2play/net';
import type { LinkPath, PeerLinks } from '../links';
import { deviceKind } from '../connection-info';
import type { NatInfo } from '../nat';
import { SealKeys, type Sealed } from './seal';

/**
 * How messages reach a player:
 * - `connecting`: no way yet (a direct link or a bridge may still open);
 * - `direct`: a direct WebRTC link;
 * - `bridge`: through another player of the room, connected to both;
 * - `network`: through a bridge elsewhere in the game (`WeaveNetwork`);
 * - `hub`: only through the hub, for room messages (no live play);
 * - `none`: no way at all.
 */
export type WeaveRoute = 'connecting' | 'direct' | 'bridge' | 'network' | 'hub' | 'none';

/** A sealed message on its way through someone else. `r` = it was sent reliably. */
export interface WeaveEnvelope extends Sealed {
  t: 'm2p.w';
  to?: string;
  from?: string;
  r?: 1;
}

/** Bridges elsewhere in the game (`WeaveNetwork`), as `Weave` uses them. */
export interface WeaveCarrier {
  /** Whether a bridge carries messages to `peer` now. */
  has(peer: string): boolean;
  /** The bridges carrying messages to `peer` now, in use first (the one in use and the standby). */
  using(peer: string): string[];
  /** Hands an envelope to the bridge serving `peer`; false if there is none. */
  send(peer: string, envelope: WeaveEnvelope, opts?: SendOptions): boolean;
  /**
   * Up to `n` bridges with room to spare, best first (this player chooses for the pair), never the
   * bridges run by the players in `avoid`: the other player of the pair cannot be reached directly,
   * so neither can its bridge.
   */
  pick(n: number, avoid?: readonly string[]): Promise<string[]>;
  /** Uses these bridges for `peer` (the first one answering carries, the next ones stand by). */
  use(peer: string, bridges: string[]): void;
  /** Stops using bridges for `peer`. */
  drop(peer: string): void;
  /** Envelopes arriving from bridges, with the player they come from. */
  onMessage(fn: (from: string, envelope: WeaveEnvelope) => void): () => void;
  /** Called when a bridge opens or goes. */
  onChange(fn: () => void): () => void;
  close(): void;
}

/** Options for `Weave`. */
export interface WeaveOptions {
  /** The room's direct links. `Weave` takes them over: use the `Weave` instead from now on. */
  links: PeerLinks;
  /** The room's signaller: it carries the sealing keys and the hub lane. */
  signaler: Signaler;
  /** This player's id (its device public key). */
  me: string;
  /**
   * Carry messages between two other players of the room who cannot connect to each other (default
   * true). Costs only their traffic, a few KB/s for a race.
   */
  bridge?: boolean;
  /** Most bytes a second carried for one pair of other players (default 64,000). */
  bridgeBytesPerSecond?: number;
  /**
   * The hub lane: messages to a player with no other way go through the hub, sealed, in batches
   * (default on, every 250 ms, reliable messages only: room state, not live play). `false` turns it off.
   * `live: true` makes it the emergency relay for live play too (every 50 ms by default, unreliable
   * messages included): only on a Node hub with long-poll and a rate limit that allows about 20
   * signals a second per player, never on shared PHP hosting.
   */
  hubLane?: false | { everyMs?: number; live?: boolean };
  /** Bridges elsewhere in the game, for pairs that find no way in the room (`WeaveNetwork`). */
  network?: WeaveCarrier;
  /** A player with no live way after this long is `hub` or `none` (default 20,000 ms, as a link's own timeout). */
  failAfterMs?: number;
  /** How long to wait for a direct link or a room bridge before asking the network for one (default 6,000 ms). */
  networkAfterMs?: number;
  /** Order of preference among possible room bridges (lower first; default: by id). E.g. not racing first. */
  rank?: (peer: string) => number;
  /**
   * A direct link that goes through TURN, `'last'` (default): while a computer of the room has
   * direct links to both players that do not go through TURN, is not busy and is not much slower
   * (40 ms at most to be chosen, 80 to keep carrying), it carries the pair instead, and the TURN
   * link waits as a standby. TURN only carries what no player can. `'direct'`: a direct link is
   * always used, TURN or not.
   */
  turn?: 'last' | 'direct';
  /** This player's network (`probeNat`), told to the neighbours: who reaches players on hard networks. */
  nat?: NatInfo | null | Promise<NatInfo | null>;
  /** Whether this device is a computer (default: `deviceKind() === 'p'`). Only computers carry pairs that have TURN. */
  computer?: boolean;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
}

/** JSON, or undefined when it is not. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

const LIVE: ReadonlySet<WeaveRoute> = new Set(['direct', 'bridge', 'network']);
/** What a neighbour tells about itself and its links (`m2p.w.links`). */
interface Neighbour {
  free: Set<string>;
  rtt: Map<string, number>;
  pc: boolean;
  busy: boolean;
  nat?: 'e' | 'h' | 'u';
}
const NAT_CODE = { easy: 'e', hard: 'h', unknown: 'u' } as const;
/** Signals of the hub lane and key exchange travel as their own channel, which WebRTC ignores. */
const LANE = 'm2p.weave';

/**
 * **Weave Relays** for a room: every player reaches every other one, directly when it can, through
 * another player when it cannot (a player of the room connected to both, or a bridge elsewhere in the
 * game), and through the hub for room messages as a last resort. Messages through anyone else are
 * sealed end to end (`SealKeys`). A drop-in for `PeerLinks`: same `send`, `broadcast`, `onMessage`,
 * `onStatus` and `open`, so `Netplay` and `Chat` work over it unchanged.
 *
 * @example
 * ```ts
 * const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
 * const weave = new Weave({ links, signaler, me });
 * weave.connectAll(await signaler.start());
 * weave.onRoute((peer, route) => console.log(peer, route)); // 'direct', 'bridge', 'hub'…
 * const play = new Netplay({ links: weave, me, players, sim, emptyInput: 0 });
 * ```
 */
export class Weave {
  private readonly keys: SealKeys;
  /** Players of the room, with when they were first known. */
  private readonly known = new Map<string, number>();
  private readonly routes = new Map<string, WeaveRoute>();
  /** Which players each neighbour has a direct link to (it tells us). */
  private readonly haves = new Map<string, Set<string>>();
  /**
   * What else each neighbour tells: the players it reaches directly without TURN (`free`), its round
   * trips to them, whether it is a computer, whether it carries all it can (`busy`), its network.
   */
  private readonly nbr = new Map<string, Neighbour>();
  /** How each direct link goes (path and round trip), checked every 3 s. */
  private readonly paths = new Map<string, { path?: LinkPath; rtt?: number }>();
  /** The computer carrying each pair that has TURN: kept while it can, so the way does not flip back and forth. */
  private readonly avoiding = new Map<string, string>();
  private natInfo: NatInfo | null = null;
  private readonly keySent = new Set<string>();
  /** Per player: outgoing messages are sealed in order. */
  private readonly outbox = new Map<string, Promise<void>>();
  /** Per player: incoming sealed messages are opened in order. */
  private readonly inbox = new Map<string, Promise<void>>();
  private readonly lane = new Map<string, WeaveEnvelope[]>();
  /** Bytes carried this second for each pair of other players. */
  private readonly carried = new Map<string, number>();
  /** When this player last carried for each pair of other players (`carrying`). */
  private readonly carriedAt = new Map<string, number>();
  /** When this player last asked the network for a bridge to each player. */
  private readonly asked = new Map<string, number>();
  /**
   * Reliable messages sent through someone else and not confirmed yet, per player. A bridge that goes,
   * or the switch to another way, used to lose what was on its way: these are sent again until the
   * other player confirms them.
   */
  private readonly pending = new Map<string, Map<number, { text: string; at: number; tries: number }>>();
  private nextId = 1;
  /** Per player, the sequence number of the next reliable message sent to it through someone else. */
  private readonly seqOut = new Map<string, number>();
  /**
   * Per player, reliable messages received through someone else are delivered in its order: the next
   * one expected, and those that arrived early. A resent message that arrives late, after a newer one,
   * used to be delivered last ("ready" then "not ready" ending as "ready").
   */
  private readonly inOrder = new Map<string, { next: number; held: Map<number, unknown> }>();
  /** When this player last sent its key to each player (sent again while no key came back). */
  private readonly keyAt = new Map<string, number>();
  /** Ids to confirm to each player, sent with the next flush. */
  private readonly acks = new Map<string, number[]>();
  private readonly pongs = new Map<number, () => void>();
  /** The list of direct links last told to the neighbours, and the ticks since. */
  private havesSent = '';
  private ticks = 0;
  private readonly msgFns = new Set<(from: string, msg: unknown) => void>();
  private readonly statusFns = new Set<(peer: string, s: ClientStatus) => void>();
  private readonly routeFns = new Set<(peer: string, route: WeaveRoute) => void>();
  private readonly offs: (() => void)[] = [];
  private readonly timers: unknown[] = [];
  private readonly now: () => number;
  private closed = false;

  constructor(private readonly o: WeaveOptions) {
    this.keys = new SealKeys(o.me);
    this.now = o.now ?? (() => Date.now());
    void Promise.resolve(o.nat).then((n) => {
      this.natInfo = n ?? null;
      if (n) this.tellHaves();
    }, () => {});
    const every = o.setInterval ?? ((fn, ms) => setInterval(fn, ms));
    this.offs.push(
      o.links.onMessage((from, raw) => this.fromLink(from, raw)),
      o.links.onStatus((peer) => {
        this.learn(peer);
        this.tellHaves();
        this.update();
      }),
      o.signaler.onMessage((m) => this.fromSignaler(m)),
    );
    if (o.network) {
      this.offs.push(
        o.network.onMessage((from, env) => this.unseal(from, env)),
        o.network.onChange(() => this.update()),
      );
    }
    this.timers.push(
      every(() => this.tick(), 1000),
      // Confirmations go out every 250 ms (or with the hub lane's own pace, if faster), lane or not.
      every(() => this.flushLane(), o.hubLane === false ? 250 : Math.min(250, o.hubLane?.everyMs ?? (o.hubLane?.live ? 50 : 250))),
    );
    for (const h of this.timers) (h as { unref?: () => void })?.unref?.();
  }

  // ---- The PeerLinks surface

  /** Connects to these players (the room's presence list), and forgets those no longer in it with no live way. */
  connectAll(peers: Iterable<string>): void {
    const present = new Set(peers);
    present.delete(this.o.me);
    this.o.links.connectAll(present);
    for (const p of present) this.learn(p);
    for (const p of [...this.known.keys()]) if (!present.has(p) && !LIVE.has(this.route(p))) this.forget(p);
    this.update();
  }

  /** Every other player this one knows of in the room, reachable or not. */
  get peers(): string[] {
    return [...this.known.keys()].sort();
  }

  /** Players that can be reached now, by any way (the hub lane too). */
  get open(): string[] {
    return [...this.known.keys()].filter((p) => this.reachable(p)).sort();
  }

  /** Players reachable for live play: directly, through a bridge, or through the hub if its lane is `live`. */
  get live(): string[] {
    return [...this.known.keys()].filter((p) => this.isLive(this.route(p))).sort();
  }

  /** Pairs of other players in the room this player carried messages for in the last 10 s, as their bridge. */
  get carrying(): number {
    const since = this.now() - 10_000;
    for (const [pair, at] of this.carriedAt) if (at < since) this.carriedAt.delete(pair);
    return this.carriedAt.size;
  }

  /** This player's network, as `probeNat` found it (null until known, or without WebRTC). */
  get nat(): NatInfo | null {
    return this.natInfo;
  }

  /**
   * Whether this player has a direct link, not through TURN, with a player on a hard network
   * (`NatInfo.mapping`): proof that it can carry for players nobody else reaches.
   */
  get reachesHard(): boolean {
    return this.o.links.open.some((p) => this.paths.get(p)?.path !== 'turn' && this.nbr.get(p)?.nat === 'h');
  }

  /** How messages reach `peer` now. */
  route(peer: string): WeaveRoute {
    if (this.o.links.open.includes(peer)) return this.bridgeFor(peer) ? 'bridge' : 'direct';
    if (this.bridgeFor(peer)) return 'bridge';
    if (this.o.network?.has(peer)) return 'network';
    const since = this.known.get(peer);
    if (since !== undefined && this.now() - since < (this.o.failAfterMs ?? 20_000)) return 'connecting';
    return this.o.hubLane !== false && this.keys.has(peer) ? 'hub' : 'none';
  }

  send(peer: string, msg: unknown, opts?: SendOptions): boolean {
    if (this.closed || peer === this.o.me) return false;
    const route = this.route(peer);
    if (route === 'direct') return this.o.links.send(peer, msg, opts);
    const reliable = opts?.reliable !== false;
    if (route !== 'bridge' && route !== 'network') {
      // Only through the hub: room messages, and live play only if the lane is `live`.
      const lane = this.o.hubLane;
      if (lane === false || (!reliable && !lane?.live) || !this.keys.has(peer)) return false;
    }
    if (!reliable) {
      this.ship(peer, JSON.stringify({ m: msg }), false, opts);
      return true;
    }
    const id = this.seqOut.get(peer) ?? 1;
    this.seqOut.set(peer, id + 1);
    const q = this.pending.get(peer) ?? new Map<number, { text: string; at: number; tries: number }>();
    if (q.size >= 512) q.delete(q.keys().next().value!); // bounded: the oldest is given up
    // `b`: the oldest message still unconfirmed; the receiver no longer waits for anything before it.
    const text = JSON.stringify({ i: id, b: q.size ? q.keys().next().value! : id, m: msg });
    q.set(id, { text, at: this.now(), tries: 1 });
    this.pending.set(peer, q);
    this.ship(peer, text, true, opts);
    return true;
  }

  broadcast(msg: unknown, opts?: SendOptions): number {
    let n = 0;
    for (const p of this.known.keys()) if (this.send(p, msg, opts)) n++;
    return n;
  }

  onMessage(fn: (from: string, msg: unknown) => void): () => void {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }

  /** `open` when a player becomes reachable by any way, `closed` when it no longer is. */
  onStatus(fn: (peer: string, status: ClientStatus) => void): () => void {
    this.statusFns.add(fn);
    return () => this.statusFns.delete(fn);
  }

  /**
   * The round trip to `peer` in ms, by the way that reaches it now (null if no answer within
   * `timeoutMs`). Feed `rankHosts` with what the players measure to each candidate host: one only
   * reachable through bridges measures slower, and one a player cannot reach gives no sample.
   */
  ping(peer: string, timeoutMs = 3000): Promise<number | null> {
    const id = this.nextId++;
    const start = this.now();
    return new Promise((resolve) => {
      const done = (v: number | null) => {
        this.pongs.delete(id);
        resolve(v);
      };
      this.pongs.set(id, () => done(this.now() - start));
      if (!this.send(peer, { t: 'm2p.w.ping', id }, { reliable: false })) return done(null);
      const h = (this.o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)))(() => this.pongs.has(id) && done(null), timeoutMs);
      (h as { unref?: () => void })?.unref?.();
    });
  }

  /** Every change of the way to a player (for the game's messages and for the record). */
  onRoute(fn: (peer: string, route: WeaveRoute) => void): () => void {
    this.routeFns.add(fn);
    return () => this.routeFns.delete(fn);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    const stop = this.o.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
    for (const h of this.timers) stop(h);
    for (const off of this.offs) off();
    this.o.network?.close();
    this.o.links.close();
  }

  // ---- Inside

  private reachable(peer: string): boolean {
    const r = this.route(peer);
    return LIVE.has(r) || r === 'hub';
  }

  private isLive(route: WeaveRoute): boolean {
    return LIVE.has(route) || (route === 'hub' && this.o.hubLane !== false && !!this.o.hubLane?.live);
  }

  /**
   * The player of the room that carries messages to `peer`, if any. With no direct link: one with a
   * direct link to us and one to `peer`, those without TURN first. With a direct link through TURN
   * (and `turn: 'last'`): a computer reaching both without TURN, not busy and not much slower.
   */
  private bridgeFor(peer: string): string | undefined {
    const rank = this.o.rank ?? (() => 0);
    const free = (c: string) => this.paths.get(c)?.path !== 'turn' && !!this.nbr.get(c)?.free.has(peer);
    const by = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : 1);
    if (!this.o.links.open.includes(peer)) {
      const all = this.o.links.open.filter((c) => c !== peer && this.haves.get(c)?.has(peer));
      return all.filter(free).sort(by)[0] ?? all.sort(by)[0];
    }
    if ((this.o.turn ?? 'last') !== 'last' || this.paths.get(peer)?.path !== 'turn') {
      this.avoiding.delete(peer);
      return undefined;
    }
    const viaTurn = this.paths.get(peer)?.rtt;
    const cost = (c: string) => {
      const a = this.paths.get(c)?.rtt;
      const b = this.nbr.get(c)?.rtt.get(peer);
      return a === undefined || b === undefined ? undefined : a + b;
    };
    const fits = (c: string, slack: number) => {
      const via = cost(c);
      return via === undefined || viaTurn === undefined || via <= viaTurn + slack;
    };
    // The one carrying already stays while it reaches both without TURN and is at most 80 ms slower
    // (busy or not: its own pairs make it busy); a new one must be idle and at most 40 ms slower.
    const kept = this.avoiding.get(peer);
    if (kept && this.o.links.open.includes(kept) && free(kept) && this.nbr.get(kept)?.pc && fits(kept, 80)) return kept;
    const pick = this.o.links.open
      .filter((c) => c !== peer && free(c) && !!this.nbr.get(c)?.pc && !this.nbr.get(c)?.busy && fits(c, 40))
      .sort((a, b) => (cost(a) ?? 1e6) - (cost(b) ?? 1e6) || by(a, b))[0];
    // Kept only once its round trip is known: one chosen before is weighed again as new.
    if (pick && cost(pick) !== undefined && viaTurn !== undefined) this.avoiding.set(peer, pick);
    else this.avoiding.delete(peer);
    return pick;
  }

  private learn(peer: string): void {
    if (peer === this.o.me || this.known.has(peer)) return;
    this.known.set(peer, this.now());
    void this.sendKey(peer);
  }

  private forget(peer: string): void {
    this.known.delete(peer);
    this.haves.delete(peer);
    this.nbr.delete(peer);
    this.paths.delete(peer);
    this.avoiding.delete(peer);
    this.lane.delete(peer);
    this.keySent.delete(peer);
    this.pending.delete(peer);
    this.inOrder.delete(peer);
    this.seqOut.delete(peer);
    this.keyAt.delete(peer);
    this.acks.delete(peer);
    this.o.network?.drop(peer);
    if (this.routes.get(peer) !== undefined) {
      const was = this.routes.get(peer)!;
      this.routes.delete(peer);
      if (LIVE.has(was) || was === 'hub') this.statusFns.forEach((fn) => fn(peer, 'closed'));
    }
  }

  private async sendKey(peer: string): Promise<void> {
    this.keySent.add(peer);
    this.keyAt.set(peer, this.now());
    const pub = await this.keys.publicKey;
    if (!this.closed) this.o.signaler.send({ t: 'rtc', to: peer, ch: LANE, data: JSON.stringify({ k: 'key', pub }) });
  }

  /**
   * Tells the neighbours which players this one reaches directly, so they can use it as a bridge:
   * when it changes, and every 15 s for good measure. Sent every second, a host with dozens of
   * players spent hundreds of KB a second on it.
   */
  private tellHaves(force = false): void {
    if (this.o.bridge === false) return;
    const open = this.o.links.open;
    const free = open.filter((p) => this.paths.get(p)?.path !== 'turn');
    const pc = this.o.computer ?? deviceKind() === 'p';
    const busy = this.carrying >= 4;
    const nat = this.natInfo ? NAT_CODE[this.natInfo.mapping] : undefined;
    const rtt: Record<string, number> = {};
    for (const p of free) {
      const r = this.paths.get(p)?.rtt;
      if (r !== undefined) rtt[p] = Math.round(r);
    }
    // Round trips count as a change when they move by 20 ms or so (checked every 3 s at most).
    const sig = `${open.join()}|${free.join()}|${pc}|${busy}|${nat}|${free.map((p) => (rtt[p] === undefined ? '' : Math.round(rtt[p] / 20))).join()}`;
    if (!force && sig === this.havesSent) return;
    this.havesSent = sig;
    const msg = { t: 'm2p.w.links', open, free, rtt, ...(pc ? { pc: 1 } : {}), ...(busy ? { busy: 1 } : {}), ...(nat ? { nat } : {}) };
    for (const p of open) this.o.links.send(p, msg);
  }

  /** Checks how each direct link goes (through TURN or not, and its round trip): every 3 s. */
  private async checkPaths(): Promise<void> {
    const open = this.o.links.open;
    const seen = await Promise.all(open.map(async (p) => [p, await this.o.links.stats?.(p)] as const));
    if (this.closed) return;
    for (const p of [...this.paths.keys()]) if (!open.includes(p)) this.paths.delete(p);
    for (const [p, st] of seen) this.paths.set(p, { path: st?.path, rtt: st?.rtt });
    this.tellHaves();
    this.update();
  }

  /**
   * Seals `text` for `peer` and sends it by the way that reaches it when it is sealed: directly (a
   * message sent again after the link opened), through a room bridge, a network bridge, or the hub.
   * Messages to one player are sealed and sent in order.
   */
  private ship(peer: string, text: string, reliable: boolean, opts?: SendOptions): void {
    const prev = this.outbox.get(peer) ?? Promise.resolve();
    const next = prev.then(async () => {
      const s = await this.keys.seal(peer, text);
      if (!s || this.closed) return;
      const env: WeaveEnvelope = { t: 'm2p.w', n: s.n, c: s.c, ...(reliable ? { r: 1 as const } : {}) };
      const route = this.route(peer);
      if (route === 'direct') return void this.o.links.send(peer, env, opts);
      if (route === 'bridge') return void this.o.links.send(this.bridgeFor(peer)!, { ...env, to: peer }, opts);
      if (route === 'network') return void this.o.network!.send(peer, env, opts);
      if (this.o.hubLane === false) return;
      const q = this.lane.get(peer) ?? [];
      if (q.length < 64) q.push(env); // a burst beyond that waits for the next resend
      this.lane.set(peer, q);
    });
    this.outbox.set(peer, next.catch(() => {}));
  }

  private unseal(from: string, env: WeaveEnvelope): void {
    const prev = this.inbox.get(from) ?? Promise.resolve();
    const next = prev.then(async () => {
      const text = await this.keys.open(from, env);
      if (text === null || this.closed) return;
      const p = parse(text) as { i?: unknown; b?: unknown; m?: unknown; a?: unknown } | undefined;
      if (!p || typeof p !== 'object') return;
      if (Array.isArray(p.a)) for (const id of p.a) this.pending.get(from)?.delete(id as number); // confirmed
      if (!('m' in p)) {
        // The sender gave up on what came before `b`: stop waiting for it.
        if (typeof p.b === 'number') this.inOrderDeliver(from, -1, p.b, undefined);
        return;
      }
      if (typeof p.i !== 'number') return this.deliver(from, p.m);
      // Confirmed only if kept: one dropped (too many waiting) must be sent again.
      if (!this.inOrderDeliver(from, p.i, typeof p.b === 'number' ? p.b : p.i, p.m)) return;
      const ids = this.acks.get(from) ?? [];
      ids.push(p.i);
      this.acks.set(from, ids);
    });
    this.inbox.set(from, next.catch(() => {}));
  }

  /**
   * Delivers reliable message `i` from `from` in order, once; `b` is the oldest the sender still waits
   * on (`i` = -1: only that news). True if the message is delivered or kept (so it can be confirmed).
   */
  private inOrderDeliver(from: string, i: number, b: number, m: unknown): boolean {
    const st = this.inOrder.get(from) ?? { next: i < 0 ? b : Math.min(b, i), held: new Map<number, unknown>() };
    this.inOrder.set(from, st);
    if (i >= 0) {
      if (i < st.next || st.held.has(i)) return true; // sent again, or through two bridges: delivered once
      if (st.held.size >= 1024) return false; // too many waiting: not kept, so not confirmed
      st.held.set(i, m);
    }
    if (b > st.next) {
      // The sender gave up on what came before `b`: deliver what did arrive, in order, and move on.
      for (const k of [...st.held.keys()].filter((k) => k < b).sort((x, y) => x - y)) {
        this.deliver(from, st.held.get(k));
        st.held.delete(k);
      }
      st.next = b;
    }
    while (st.held.has(st.next)) {
      const msg = st.held.get(st.next);
      st.held.delete(st.next);
      st.next++;
      this.deliver(from, msg);
    }
    return true;
  }

  private deliver(from: string, msg: unknown): void {
    this.learn(from);
    const m = msg as { t?: unknown; id?: unknown } | null;
    if (m?.t === 'm2p.w.ping' && typeof m.id === 'number') return void this.send(from, { t: 'm2p.w.pong', id: m.id }, { reliable: false });
    if (m?.t === 'm2p.w.pong' && typeof m.id === 'number') return void this.pongs.get(m.id)?.();
    this.msgFns.forEach((fn) => fn(from, msg));
  }

  private fromLink(from: string, raw: unknown): void {
    const m = raw as { t?: unknown; to?: unknown; from?: unknown; open?: unknown } | null;
    if (m?.t === 'm2p.w.links') {
      const ids = (v: unknown) => new Set(Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string').slice(0, 64) : []);
      const x = raw as { open?: unknown; free?: unknown; rtt?: unknown; pc?: unknown; busy?: unknown; nat?: unknown };
      if (Array.isArray(x.open)) this.haves.set(from, ids(x.open));
      const rtt = new Map<string, number>();
      if (x.rtt && typeof x.rtt === 'object')
        for (const [p, ms] of Object.entries(x.rtt as Record<string, unknown>).slice(0, 64))
          if (typeof ms === 'number' && ms >= 0 && ms < 10_000) rtt.set(p, ms);
      this.nbr.set(from, {
        free: ids(x.free),
        rtt,
        pc: x.pc === 1,
        busy: x.busy === 1,
        ...(x.nat === 'e' || x.nat === 'h' || x.nat === 'u' ? { nat: x.nat } : {}),
      });
      return this.update();
    }
    if (m?.t === 'm2p.w') {
      const env = raw as WeaveEnvelope;
      if (typeof m.to === 'string' && m.to !== this.o.me) return this.carry(from, m.to, env);
      if (typeof m.from === 'string') return this.unseal(m.from, env); // a bridge brought it: only its author's key opens it
      return this.unseal(from, env); // sent again directly, once the link opened
    }
    this.deliver(from, raw);
  }

  /** As a bridge in the room: passes a sealed message on, within the budget for that pair. */
  private carry(from: string, to: string, env: WeaveEnvelope): void {
    if (this.o.bridge === false || !this.o.links.open.includes(to)) return;
    const pair = from < to ? `${from}|${to}` : `${to}|${from}`;
    const size = (env.c?.length ?? 0) + 64;
    const budget = this.o.bridgeBytesPerSecond ?? 64_000;
    const used = (this.carried.get(pair) ?? 0) + size;
    const total = (this.carried.get('*') ?? 0) + size;
    // Over the pair's budget, or over four times it in all (one player cannot make this one carry
    // towards everyone in the room at once): dropped this second.
    if (used > budget || total > budget * 4) return;
    this.carried.set(pair, used);
    this.carried.set('*', total);
    this.carriedAt.set(pair, this.now());
    this.o.links.send(to, { t: 'm2p.w', from, n: env.n, c: env.c, ...(env.r ? { r: 1 } : {}) }, { reliable: !!env.r });
  }

  private fromSignaler(raw: unknown): void {
    const m = raw as { t?: string; ch?: string; from?: string; data?: unknown } | null;
    if (m?.t !== 'rtc' || m.ch !== LANE || typeof m.from !== 'string' || typeof m.data !== 'string' || m.from === this.o.me) return;
    const d = parse(m.data) as { k?: unknown; pub?: unknown; b?: unknown } | null;
    const from = m.from; // the hub vouches for it
    if (d?.k === 'key' && typeof d.pub === 'string') {
      const changed = this.keys.keyOf(from) !== undefined && this.keys.keyOf(from) !== d.pub;
      if (changed) this.inOrder.delete(from); // a new page of that player counts from 1 again
      this.keys.setPeerKey(from, d.pub);
      this.learn(from);
      // A new page of that player needs ours again; and a key that comes again means ours was lost
      // (keys are only sent again while unanswered): answered at most every 5 s, so two never echo.
      if (changed || !this.keySent.has(from) || this.now() - (this.keyAt.get(from) ?? -Infinity) >= 5000) void this.sendKey(from);
      return this.update();
    }
    if (d?.k === 'lane' && Array.isArray(d.b)) {
      for (const env of d.b.slice(0, 64)) this.unseal(from, env as WeaveEnvelope);
      return;
    }
    // Only the lower id of a pair chooses its bridges; anyone else's choice is ignored.
    if (d?.k === 'via' && Array.isArray(d.b) && this.o.network && from < this.o.me) {
      this.o.network.use(from, d.b.filter((x): x is string => typeof x === 'string').slice(0, 3));
    }
  }

  private flushLane(): void {
    // Confirmations of what came through someone else, one message per player.
    for (const [peer, ids] of this.acks) {
      if (ids.length) this.ship(peer, JSON.stringify({ a: ids.slice(-256) }), false, { reliable: false });
      this.acks.delete(peer);
    }
    for (const [peer, q] of this.lane) {
      if (!q.length) continue;
      this.lane.set(peer, []);
      // A signal holds at most 16 KB: send in parts.
      let part: WeaveEnvelope[] = [];
      let size = 0;
      const out = () => {
        if (part.length) this.o.signaler.send({ t: 'rtc', to: peer, ch: LANE, data: JSON.stringify({ k: 'lane', b: part }) });
        part = [];
        size = 0;
      };
      for (const env of q) {
        const s = env.c.length + env.n.length + 32;
        if (size + s > 15_000) out();
        part.push(env);
        size += s;
      }
      out();
    }
  }

  private tick(): void {
    this.carried.clear();
    // A key that got no answer (the signal was lost, or the player was not in the room's list yet)
    // goes again every 5 s: without keys, no bridge and no hub lane between these two.
    for (const peer of this.known.keys()) {
      if (!this.keys.has(peer) && this.now() - (this.keyAt.get(peer) ?? -Infinity) >= 5000) void this.sendKey(peer);
    }
    // Reliable messages not confirmed in time go again, by whichever way works now (20 tries): after
    // 1.5 s through a bridge, 6 s through the hub (a PHP hub polled every 2 s takes that long to confirm).
    const t = this.now();
    for (const [peer, q] of this.pending) {
      const wait = LIVE.has(this.route(peer)) ? 1500 : 6000;
      let gaveUp = false;
      for (const [id, p] of q) {
        if (t - p.at < wait) continue;
        if (p.tries >= 20) {
          q.delete(id);
          gaveUp = true;
          continue;
        }
        p.at = t;
        p.tries++;
        this.ship(peer, p.text, true);
      }
      // Tell the receiver not to wait for what was given up, or what came after it would wait for good.
      if (gaveUp) this.ship(peer, JSON.stringify({ b: q.size ? q.keys().next().value! : (this.seqOut.get(peer) ?? 1) }), false, { reliable: false });
    }
    this.tellHaves(++this.ticks % 15 === 0);
    if (this.ticks % 3 === 0) void this.checkPaths();
    this.askNetwork();
    this.update();
  }

  /**
   * A pair with no live way after `networkAfterMs` asks for bridges elsewhere in the game. The lower
   * id chooses (so both use the same ones) and tells the other through the hub; it asks again, at
   * most every 15 s, while there is still no way.
   */
  private askNetwork(): void {
    const net = this.o.network;
    if (!net) return;
    for (const [peer, since] of this.known) {
      if (this.o.me > peer || !this.keys.has(peer)) continue;
      // Ask while there is no live way, or while a network pair has lost its standby: the bridge
      // carrying it should never be the only one. (The hub lane is not a bridge.)
      const route = this.route(peer);
      if (route === 'direct' || route === 'bridge' || (route === 'network' && net.using(peer).length >= 2)) continue;
      if (this.now() - since < (this.o.networkAfterMs ?? 6000) || this.now() - (this.asked.get(peer) ?? -Infinity) < 15_000) continue;
      this.asked.set(peer, this.now());
      const keep = net.using(peer); // a bridge carrying now stays in the plan: only the missing ones are new
      void net.pick(2, [peer]).then((picked) => {
        const bridges = [...new Set([...keep, ...picked])].slice(0, 2);
        if (!bridges.length || this.closed) return;
        net.use(peer, bridges);
        this.o.signaler.send({ t: 'rtc', to: peer, ch: LANE, data: JSON.stringify({ k: 'via', b: bridges }) });
      });
    }
  }

  /** Emits route and status changes. */
  private update(): void {
    if (this.closed) return;
    for (const peer of this.known.keys()) {
      const route = this.route(peer);
      const was = this.routes.get(peer);
      if (route === was) continue;
      this.routes.set(peer, route);
      this.routeFns.forEach((fn) => fn(peer, route));
      const isUp = LIVE.has(route) || route === 'hub';
      const wasUp = was !== undefined && (LIVE.has(was) || was === 'hub');
      if (isUp !== wasUp) this.statusFns.forEach((fn) => fn(peer, isUp ? 'open' : 'closed'));
    }
  }
}
