// Mesh2Play — developed by Serot.Dev — MIT License
import type { ClientStatus, SendOptions } from '../transport/transport';
import type { RtcSignal, Signaler } from '../transport/webrtc';
import { verifyValue } from '@mesh2play/proof';
import type { LinkPath, PeerLinks } from './links';
import { deviceKind } from './connection-info';
import type { NatInfo } from './nat';
import { estimate, validCoord, type Coord, type Netmap } from './netmap';
import { Probe } from './probe';
import { SealKeys, type Sealed } from './seal';
import type { SignalRelay } from './relay';

/**
 * How messages reach a player:
 * - `connecting`: no way yet (a direct link or a bridge may still open);
 * - `direct`: a direct WebRTC link;
 * - `bridge`: through another player connected to both (of the room, or a neighbour on the game's
 *   mesh): when there is no direct link, when the direct link goes through TURN, or when it is a
 *   detour much faster than the direct link;
 * - `hub`: only through the hub, for room messages (no live play);
 * - `none`: no way at all.
 */
export type WeaveRoute = 'connecting' | 'direct' | 'bridge' | 'hub' | 'none';

/** A sealed message on its way through someone else. `r` = it was sent reliably; `g` = a signal to open a link. */
export interface WeaveEnvelope extends Sealed {
  t: 'm2p.w';
  to?: string;
  from?: string;
  r?: 1;
  g?: 1;
}

/** Options for `Weave`. */
export interface WeaveOptions {
  /** The direct links (to the room and to the game's mesh). `Weave` takes them over: use the `Weave` instead from now on. */
  links: PeerLinks;
  /** The room's signaller (or a `SignalerSet` with the room in it): it carries the sealing keys and the hub lane. */
  signaler: Signaler;
  /**
   * Who is a player of the room (default: anyone linked). The others linked are neighbours on the
   * game's mesh: they carry messages and get carried, but are never sent the room's messages and
   * what they send as the room's is dropped.
   */
  member?: (peer: string) => boolean;
  /**
   * Messages of the layers above that any linked player may send before it is a member (a newcomer
   * looking for its place in the open world, `Areas`): delivered at once, and the sender is not learned.
   */
  pass?: (msg: unknown) => boolean;
  /**
   * A player that `member` does not know sent something for the scene (a newcomer the hub's presence
   * has not told of yet, reached through another): ask who is there now. What it sent waits 3 s.
   */
  stranger?(peer: string): void;
  /** This player's id (its device public key). */
  me: string;
  /**
   * Carry messages between two other players connected to this one who cannot connect well to each
   * other (default true). Costs only their traffic, a few KB/s for a race.
   */
  bridge?: boolean;
  /** Most bytes a second carried for one pair of other players (default 64,000). */
  bridgeBytesPerSecond?: number;
  /**
   * The hub lane: messages to a player with no other way go through the hub, sealed, in batches
   * (default on, every 250 ms, reliable messages only: room state, not live play). `false` turns it off.
   */
  hubLane?: false | { everyMs?: number };
  /** A player with no live way after this long is `hub` or `none` (default 20,000 ms, as a link's own timeout). */
  failAfterMs?: number;
  /**
   * How long a player of the room may go without a live way (or only through TURN) before this
   * player introduces it to a carrier: one of this player's neighbours, a computer that is not busy,
   * near both on the Netmap, preferably one proven to reach hard networks. The other player links
   * to it, and it carries the pair (default 6,000 ms; asked again every 15 s while needed).
   */
  meetAfterMs?: number;
  /** This player's place on the Netmap: fed with every link's round trip and told to the neighbours. */
  netmap?: Netmap;
  /** Where a player is on the Netmap when there is no link to it (its presence note), to choose carriers near both. */
  placeOf?: (peer: string) => Coord | undefined;
  /**
   * Take a detour (default true): a direct link much slower than going through a computer linked to
   * both (by 20 ms and a fifth at least, both round trips measured) goes through it. Internet routes
   * are often not the shortest: a neighbour in between can beat them.
   */
  detours?: boolean;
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
  /**
   * Signs with this player's device key (its id is its public key). With it, two players swap their
   * sealing keys through a player linked to both (each key signed once per page), and the WebRTC
   * signals of `relay` go that way too, sealed: a link opens in a few round trips, not through the
   * hub's polls. With no such player, or no answer within 1.5 s, the hub as before.
   */
  sign?: (value: unknown) => string;
  /** Checks a signature by a player's device key (default `verifyValue`: ids are public keys). */
  verify?: (player: string, value: unknown, signature: string) => boolean;
  /** The signaller of the links (`PeerLinks`): its signals go through the mesh when they can (needs `sign`). */
  relay?: SignalRelay;
  /**
   * Pass on other players' signals and keys (a few hundred bytes to open a link) even if this player
   * carries no messages (`bridge: false`; default true).
   */
  carrySignals?: boolean;
  /**
   * Watches the direct links (`Probe`, default on): a player whose network went is dropped within
   * about two seconds instead of the half minute a link takes to notice, and a link that broke
   * while the player is still there is dropped too (its messages go through a player linked with both).
   */
  probe?: boolean;
  /**
   * Which players are edge hubs (those the hub lists): always there, linked with most players. They are
   * asked who they reach, not told by a list, tried first to open a link, and introduced sooner to a
   * pair that cannot link.
   */
  isEdge?: (peer: string) => boolean;
  /**
   * This is an edge hub: it tells each player, of those it asks about, which are linked here, and
   * carries within `bytesPerSecond` in all (default 12,000,000), `bridgeBytesPerSecond` for a pair.
   */
  edge?: { readonly bytesPerSecond?: number };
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

/** A reliable message sent through someone else, until the other player confirms it (`unsealed`: until its key comes). */
interface Waiting {
  readonly text: string;
  at: number;
  tries: number;
  unsealed: boolean;
}
const LIVE: ReadonlySet<WeaveRoute> = new Set(['direct', 'bridge']);
/** What a neighbour tells about itself and its links (`m2p.w.links`). */
interface Neighbour {
  free: Set<string>;
  rtt: Map<string, number>;
  pc: boolean;
  busy: boolean;
  nat?: 'e' | 'h' | 'u';
  /** It reaches a player on a hard network without TURN. */
  proven: boolean;
  /** Its place on the Netmap, and how sure it is. */
  co?: Coord;
  err?: number;
}
const NAT_CODE = { easy: 'e', hard: 'h', unknown: 'u' } as const;
/** A sealing key signed by its player's device key, passed through the mesh. */
const KEY = 'm2p.w.key';
/** How long signals wait for the other's key through the mesh before going through the hub. */
const KEY_WAIT_MS = 1500;
/** A link in use that was lost is opened again at once, but not twice within this long. */
const RELINK_MS = 10_000;
/** To an edge hub: "which of these are linked with you?"; and its answer, again as it changes. */
const ASK = 'm2p.w.ask';
const HAVE = 'm2p.w.have';
/** Most players one asks an edge hub about at once. */
const ASKED = 256;
/** An edge hub is introduced to a pair with no live way this soon (WebRTC usually takes one or two seconds). */
const EDGE_MEET_MS = 2000;
/** Going through an edge hub (TCP: a lost packet holds up the next) weighs this much more than through a player. */
const EDGE_MS = 15;
/** Signals of the hub lane and key exchange travel as their own channel, which WebRTC ignores. */
const LANE = 'm2p.weave';

/**
 * **Weave** for a room: every player reaches every other one, directly when it can, through another
 * player when it cannot or when that is much faster (a player of the room, or a neighbour on the
 * game's mesh, connected to both: `GameMesh` finds them), and through the hub for room messages as a
 * last resort. Messages through anyone else are sealed end to end (`SealKeys`). A drop-in for
 * `PeerLinks`: same `send`, `broadcast`, `onMessage`, `onStatus` and `open`, so `Chat` works over it
 * unchanged.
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
  /** Links kept for a layer above that is not the scene's (`hold`). */
  private readonly held = new Set<string>();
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
  /** …and in all, the second before. */
  private load = 0;
  /** When this player last carried for each pair of other players (`carrying`). */
  private readonly carriedAt = new Map<string, number>();
  /** When this player last introduced each player of the room to carriers, and when a carrier was last suggested to it. */
  private readonly asked = new Map<string, number>();
  private readonly suggested = new Map<string, number>();
  /** Since when each player of the room has had no live way (or only TURN). */
  private readonly stuck = new Map<string, number>();
  /**
   * Room messages from a player not known as one of the room yet (its link opened before the room's
   * presence said so): kept 3 s, delivered if it turns out to be one, dropped otherwise.
   */
  private readonly early = new Map<string, { at: number; msgs: unknown[] }>();
  /**
   * Reliable messages sent through someone else and not confirmed yet, per player. A bridge that goes,
   * or the switch to another way, used to lose what was on its way: these are sent again until the
   * other player confirms them.
   */
  private readonly pending = new Map<string, Map<number, Waiting>>();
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
  /** This page's sealing key, signed by the device key (once). */
  private certP: Promise<{ pub: string; at: number; s: string } | null> | undefined;
  /** Per player: its newest key passed through the mesh (time it was signed, and the check already done). */
  private readonly certs = new Map<string, { at: number; ok: string }>();
  /** Per player: the one that passed its key or signals on lately (it reaches that player). */
  private readonly cameVia = new Map<string, { c: string; at: number }>();
  /** Signals waiting for the other's key through the mesh. */
  private readonly sigQueue = new Map<string, RtcSignal[]>();
  /** Per player: the carrier this player's signed key last went through to it (sealed signals follow it). */
  private readonly certVia = new Map<string, string>();
  /** Players signalled through the mesh whose link has not opened yet, and when it last could not. */
  private readonly meshTried = new Set<string>();
  private readonly meshFailed = new Map<string, number>();
  /** Players whose link is open, to tell one that went from one that never opened; and when each was linked again. */
  private readonly wasOpen = new Set<string>();
  private readonly relinked = new Map<string, number>();
  /** Per player: when a signal of its links last came through the hub (its own way to this player). */
  private readonly hubSignalled = new Map<string, number>();
  private ticks = 0;
  /** What each edge hub was last asked about, and the players it said it does not reach. */
  private readonly askedEdge = new Map<string, string>();
  private readonly lacks = new Map<string, Set<string>>();
  private askDue = false;
  /** As an edge hub: whom each player asks about; who asks about each; and the round trip last told of each. */
  private readonly asks = new Map<string, readonly string[]>();
  private readonly askers = new Map<string, Set<string>>();
  private readonly toldRtt = new Map<string, number>();
  private readonly probe: Probe;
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
      o.links.onStatus((peer, s, reason) => {
        if (s === 'open') {
          this.meshTried.delete(peer);
          this.wasOpen.add(peer);
        } else if (s === 'closed') {
          // Signalled through the mesh, and it could not open (one let go meanwhile did not fail):
          // through the hub for a minute.
          if (this.meshTried.delete(peer) && (o.links.retryAt(peer) ?? 0) > this.now()) this.meshFailed.set(peer, this.now());
          // Lost, not closed by either side (one that leaves, or no longer needs it: if it does, it asks).
          if (this.wasOpen.delete(peer) && reason !== 'closed' && reason !== 'channel_closed') queueMicrotask(() => this.relink(peer));
        }
        if (s !== 'closed') this.learn(peer); // (one just let go stays forgotten)
        else this.unasked(peer);
        if (s !== 'connecting') this.answer(peer);
        this.askEdges();
        this.tellHaves();
        this.update();
      }),
      o.signaler.onMessage((m) => this.fromSignaler(m)),
    );
    this.timers.push(
      every(() => this.tick(), 1000),
      // Confirmations go out every 250 ms (or with the hub lane's own pace, if faster), lane or not.
      every(() => this.flushLane(), o.hubLane === false ? 250 : Math.min(250, o.hubLane?.everyMs ?? 250)),
    );
    const links = o.links;
    this.probe = new Probe({
      me: o.me, now: this.now,
      links: { send: (p, m, x) => links.send(p, m, x), get peers() { return links.open; } },
      // Players linked with both, as they said: they ping it for this one.
      through: (p) => links.open.filter((c) => c !== p && !!this.haves.get(c)?.has(p)),
    });
    // (Without it, this player watches nobody, but still answers those that watch it.)
    if (o.probe !== false) {
      this.offs.push(this.probe.onDown((peer) => {
        links.drop(peer);
        this.relink(peer);
      }));
      this.timers.push(every(() => this.probe.tick(), 200));
    }
    for (const h of this.timers) (h as { unref?: () => void })?.unref?.();
    if (o.relay && o.sign) o.relay.use((m) => this.meshSignal(m), (from) => this.hubSignalled.set(from, this.now()));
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

  /** Links to one more player and keeps it (an area neighbour), without forgetting the others. */
  connect(peer: string): void {
    if (peer === this.o.me || this.closed) return;
    this.o.links.connectAll([peer]);
    this.learn(peer);
    this.update();
  }

  /**
   * Keeps a link with `peer` for a layer above that is not the scene's (a tree: `Topic`): it is not a
   * member and gets none of the scene's messages, but the link stays while held (`unhold`).
   */
  hold(peer: string): void {
    if (peer === this.o.me || this.closed) return;
    this.held.add(peer);
    this.askEdges();
    this.o.links.connectAll([peer]);
  }

  /** That layer no longer needs the link: it closes unless something else uses it. */
  unhold(peer: string): void {
    this.held.delete(peer);
  }

  /** No longer keeps `peer` (an area neighbour left behind), unless it carries for someone. */
  release(peer: string): void {
    if (this.known.has(peer) && !this.carries(peer)) this.forget(peer);
  }

  /**
   * Forgets the players no longer members (after leaving a room, or the open world), except those
   * carrying for someone. Returns them: their links can close.
   */
  tidy(): string[] {
    const gone = [...this.known.keys()].filter((p) => !this.isMember(p) && !this.carries(p));
    gone.forEach((p) => this.forget(p));
    return gone;
  }

  /** Every other player this one knows of in the room, reachable or not. */
  get peers(): string[] {
    return [...this.known.keys()].sort();
  }

  /** Whether this player's upload is full (`PeerLinks.full`): it takes on no more pairs meanwhile. */
  get full(): boolean {
    return this.o.links.full;
  }

  /** Players that can be reached now, by any way (the hub lane too). */
  get open(): string[] {
    return [...this.known.keys()].filter((p) => this.reachable(p)).sort();
  }

  /** Players reachable for live play: directly, or through another player. */
  get live(): string[] {
    return [...this.known.keys()].filter((p) => LIVE.has(this.route(p))).sort();
  }

  /** Pairs of other players in the room this player carried messages for in the last 10 s, as their bridge. */
  get carrying(): number {
    const since = this.now() - 10_000;
    for (const [pair, at] of this.carriedAt) if (at < since) this.carriedAt.delete(pair);
    return this.carriedAt.size;
  }

  /** Whether `peer` is a player of the room (`member`), not only a neighbour on the game's mesh. */
  isMember(peer: string): boolean {
    return this.o.member?.(peer) ?? true;
  }

  /**
   * Whether the link to `peer` is in use for the room: a player of the room, carrying for one, or
   * carried through by one. A mesh that tidies its links never closes these.
   */
  inUse(peer: string): boolean {
    return this.known.has(peer) || this.held.has(peer) || this.carries(peer);
  }

  /** Whether `peer` carries messages for this player now, or this player carries through it. */
  private carries(peer: string): boolean {
    for (const c of this.avoiding.values()) if (c === peer) return true;
    for (const p of this.known.keys()) if (this.routes.get(p) === 'bridge' && this.bridgeFor(p) === peer) return true;
    const since = this.now() - 10_000;
    for (const [pair, at] of this.carriedAt) if (at >= since && pair.split('|').includes(peer)) return true;
    return false;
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
    if (this.o.links.isOpen(peer)) return this.bridgeFor(peer) ? 'bridge' : 'direct';
    if (this.bridgeFor(peer)) return 'bridge';
    const since = this.known.get(peer);
    if (since !== undefined && this.now() - since < (this.o.failAfterMs ?? 20_000)) return 'connecting';
    return this.o.hubLane !== false && this.keys.has(peer) ? 'hub' : 'none';
  }

  send(peer: string, msg: unknown, opts?: SendOptions): boolean {
    if (this.closed || peer === this.o.me) return false;
    const route = this.route(peer);
    if (route === 'direct') return this.o.links.send(peer, msg, opts);
    const reliable = opts?.reliable !== false;
    if (route !== 'bridge') {
      // Only through the hub: room messages, no live play.
      if (this.o.hubLane === false || !reliable || !this.keys.has(peer)) return false;
    }
    if (!reliable) {
      this.ship(peer, JSON.stringify({ m: msg }), false, opts);
      return true;
    }
    const id = this.seqOut.get(peer) ?? 1;
    this.seqOut.set(peer, id + 1);
    const q = this.pending.get(peer) ?? new Map<number, Waiting>();
    if (q.size >= 512) q.delete(q.keys().next().value!); // bounded: the oldest is given up
    // `b`: the oldest message still unconfirmed; the receiver no longer waits for anything before it.
    const text = JSON.stringify({ i: id, b: q.size ? q.keys().next().value! : id, m: msg });
    const w: Waiting = { text, at: this.now(), tries: 1, unsealed: !this.keys.has(peer) };
    q.set(id, w);
    this.pending.set(peer, q);
    // (Without that player's key yet, it goes as soon as it comes: `keyed`.)
    if (!w.unsealed) this.ship(peer, text, true, opts);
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
   * `timeoutMs`). Feed `rankByRtt` with what the players measure to each candidate: one only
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
      if (!this.send(peer, { t: 'm2p.w.ping', id }, { reliable: false, urgent: true })) return done(null);
      const h = (this.o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)))(() => this.pongs.has(id) && done(null), timeoutMs);
      (h as { unref?: () => void })?.unref?.();
    });
  }

  /** The round trip last measured on the link to `peer`, in ms (none: not linked, or not measured yet). */
  rttOf(peer: string): number | undefined {
    return this.paths.get(peer)?.rtt;
  }

  /** Whether `peer`, linked with this player, is a computer (it says so once linked, and when it changes; undefined: not said yet). */
  computer(peer: string): boolean | undefined {
    return this.nbr.get(peer)?.pc;
  }

  /** Which way the link to `peer` went when last looked at (`'local'`: on this player's network; see `PeerLinks.path`). */
  pathOf(peer: string): LinkPath | undefined {
    return this.paths.get(peer)?.path;
  }

  /** Where `peer` is on the Netmap, as its presence note or (a neighbour) its links tell. */
  placeOf(peer: string): Coord | undefined {
    return this.o.placeOf?.(peer) ?? this.nbr.get(peer)?.co;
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
    this.sigQueue.clear();
    this.o.links.close();
  }

  // ---- Inside

  private reachable(peer: string): boolean {
    const r = this.route(peer);
    return LIVE.has(r) || r === 'hub';
  }

  /**
   * The player that carries messages to `peer`, if any (a player of the room or a neighbour on the
   * mesh, connected to both). With no direct link: the one through which it is nearest, those without
   * TURN first (kept while it can). With a direct link through TURN (`turn: 'last'`): a computer reaching both without TURN,
   * not busy, at most 40 ms slower (80 to keep carrying). With a direct link that is slow
   * (`detours`): a computer through which the measured round trip is shorter by 20 ms and a fifth
   * (kept while it stays 5 ms shorter). The one carrying is kept while it can, so the way does not
   * flip back and forth.
   */
  private bridgeFor(peer: string): string | undefined {
    const rank = this.o.rank ?? (() => 0);
    const free = (c: string) => this.paths.get(c)?.path !== 'turn' && !!this.nbr.get(c)?.free.has(peer);
    const by = (a: string, b: string) => rank(a) - rank(b) || (a < b ? -1 : 1);
    const open = this.o.links.open;
    const cost = (c: string) => {
      const a = this.paths.get(c)?.rtt;
      const b = this.nbr.get(c)?.rtt.get(peer);
      return a === undefined || b === undefined ? undefined : a + b + (this.o.isEdge?.(c) ? EDGE_MS : 0);
    };
    if (!this.o.links.isOpen(peer)) {
      const all = open.filter((c) => c !== peer && this.haves.get(c)?.has(peer));
      const good = all.filter(free), kept = this.avoiding.get(peer);
      if (kept !== undefined && good.includes(kept)) return kept;
      const busy = (c: string) => Number(this.nbr.get(c)?.busy ?? false);
      const pick = (good.length ? good : all).sort((a, b) => rank(a) - rank(b) || busy(a) - busy(b) || (cost(a) ?? 1e6) - (cost(b) ?? 1e6) || by(a, b))[0];
      if (pick !== undefined && good.includes(pick) && cost(pick) !== undefined) this.avoiding.set(peer, pick);
      else this.avoiding.delete(peer);
      return pick;
    }
    const p = this.paths.get(peer);
    const turn = p?.path === 'turn';
    const direct = p?.rtt;
    if (turn ? (this.o.turn ?? 'last') !== 'last' : this.o.detours === false || direct === undefined) {
      this.avoiding.delete(peer);
      return undefined;
    }
    // Through TURN: an unknown round trip is fine (TURN is the last resort anyway). A detour: only
    // when both round trips are measured and clearly shorter.
    const fits = (c: string, keep: boolean) => {
      const via = cost(c);
      if (turn) return via === undefined || direct === undefined || via <= direct + (keep ? 80 : 40);
      return via !== undefined && via <= direct! - (keep ? 5 : Math.max(20, direct! / 5));
    };
    const ok = (c: string) => c !== peer && open.includes(c) && free(c) && !!this.nbr.get(c)?.pc;
    // The one carrying already stays while it can (busy or not: its own pairs make it busy).
    const kept = this.avoiding.get(peer);
    if (kept && ok(kept) && fits(kept, true)) return kept;
    const pick = open.filter((c) => ok(c) && !this.nbr.get(c)?.busy && fits(c, false)).sort((a, b) => (cost(a) ?? 1e6) - (cost(b) ?? 1e6) || by(a, b))[0];
    // Kept only once its round trip is known: one chosen before is weighed again as new.
    if (pick && cost(pick) !== undefined && direct !== undefined) this.avoiding.set(peer, pick);
    else this.avoiding.delete(peer);
    return pick;
  }

  /** That player's key is here: what waited for it goes now, in order. */
  private keyed(peer: string): void {
    for (const w of this.pending.get(peer)?.values() ?? []) {
      if (!w.unsealed) continue;
      w.unsealed = false;
      w.at = this.now();
      this.ship(peer, w.text, true);
    }
  }

  private learn(peer: string): void {
    if (peer === this.o.me || this.known.has(peer) || !this.isMember(peer)) return;
    const early = this.early.get(peer);
    if (early) {
      this.early.delete(peer);
      queueMicrotask(() => early.msgs.forEach((m) => this.deliver(peer, m)));
    }
    this.known.set(peer, this.now());
    this.askEdges();
    void this.sendKey(peer);
  }

  /**
   * A link in use that was lost (a network that changed, a phone that slept) is opened again at once,
   * not when the layers above next ask for it. One that keeps closing waits for them: once every 10 s.
   */
  private relink(peer: string): void {
    if (this.closed || !(this.held.has(peer) || (this.known.has(peer) && this.isMember(peer)))) return;
    const now = this.now();
    for (const [p, at] of this.relinked) if (now - at >= RELINK_MS) this.relinked.delete(p);
    if (this.relinked.has(peer)) return;
    this.relinked.set(peer, now);
    this.o.links.connectAll([peer]);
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
    this.stuck.delete(peer);
    this.asked.delete(peer);
    this.cameVia.delete(peer);
    this.certVia.delete(peer);
    if (this.routes.get(peer) !== undefined) {
      const was = this.routes.get(peer)!;
      this.routes.delete(peer);
      if (LIVE.has(was) || was === 'hub') this.statusFns.forEach((fn) => fn(peer, 'closed'));
    }
  }

  /**
   * This player's sealing key to `peer`: signed, directly or through a player linked to both, when
   * it can (unless `hub`); else through the hub, which vouches for the sender.
   */
  private async sendKey(peer: string, hub = false): Promise<void> {
    this.keySent.add(peer);
    this.keyAt.set(peer, this.now());
    if (!hub && (await this.sendCert(peer))) return;
    const pub = await this.keys.publicKey;
    if (!this.closed) this.o.signaler.send({ t: 'rtc', to: peer, ch: LANE, data: JSON.stringify({ k: 'key', pub }) });
  }

  /** This page's sealing key, signed by the device key once (null without `sign`). */
  private certificate(): Promise<{ pub: string; at: number; s: string } | null> {
    this.certP ??= (async () => {
      if (!this.o.sign) return null;
      const pub = await this.keys.publicKey;
      const at = Date.now();
      return { pub, at, s: this.o.sign({ k: KEY, pub, at }) };
    })().catch(() => null);
    return this.certP;
  }

  /** The signed key to `peer` through the mesh: directly, or through a player that reaches it. False if neither. */
  private async sendCert(peer: string): Promise<boolean> {
    const c = await this.certificate();
    if (!c || this.closed) return false;
    const msg = { t: KEY, pub: c.pub, at: c.at, s: c.s };
    if (this.o.links.isOpen(peer)) return this.o.links.send(peer, msg);
    const via = this.carrierTo(peer);
    if (!via || !this.o.links.send(via, { ...msg, to: peer })) return false;
    this.certVia.set(peer, via);
    return true;
  }

  /** A player linked to `peer` (that passed its key or signals on lately, else one that says it reaches it). */
  private carrierTo(peer: string): string | undefined {
    const open = this.o.links.open;
    const v = this.cameVia.get(peer);
    // Unless it says it does not reach that player (a neighbour cannot make itself the way to anyone).
    if (v && this.now() - v.at < 30_000 && v.c !== peer && open.includes(v.c) && (this.haves.get(v.c)?.has(peer) ?? true)) return v.c;
    const by = (a: string, b: string) => (this.paths.get(a)?.rtt ?? 1e6) - (this.paths.get(b)?.rtt ?? 1e6) || (a < b ? -1 : 1);
    // An edge hub most likely reaches it too: tried unless it said it does not (it says so at once).
    return open.filter((c) => c !== peer && this.haves.get(c)?.has(peer)).sort(by)[0] ?? open.filter((c) => c !== peer && this.o.isEdge?.(c) && !this.lacks.get(c)?.has(peer)).sort(by)[0];
  }

  /**
   * Asks each edge hub linked with which players of interest it is linked too (those of the scene, those
   * held, those being linked with): it answers, and again as that changes.
   */
  private askEdges(): void {
    if (this.askDue || !this.o.isEdge || this.closed) return;
    this.askDue = true;
    queueMicrotask(() => {
      this.askDue = false;
      if (this.closed) return;
      for (const a of this.askedEdge.keys()) if (!this.o.links.isOpen(a)) this.unasked(a);
      for (const a of this.o.links.open) {
        if (!this.o.isEdge!(a)) continue;
        const about = [...new Set([...this.known.keys(), ...this.held, ...this.sigQueue.keys()])].filter((p) => p !== a && !this.o.isEdge!(p)).slice(0, ASKED).sort();
        const sig = about.join();
        if (sig === (this.askedEdge.get(a) ?? '')) continue;
        // Of those not asked about any more, what it said no longer holds.
        for (const said of [this.haves.get(a), this.lacks.get(a)]) for (const p of said ?? []) if (!about.includes(p)) said!.delete(p);
        this.askedEdge.set(a, sig);
        this.o.links.send(a, { t: ASK, p: about });
      }
    });
  }

  /** An edge hub's answer: the players it reaches, with its round trip to each, and those it does not. */
  private edgeSays(a: string, raw: unknown): void {
    if (!this.o.isEdge?.(a)) return;
    const m = raw as { h?: unknown; n?: unknown };
    const have = this.haves.get(a) ?? new Set<string>(), lack = this.lacks.get(a) ?? new Set<string>();
    this.haves.set(a, have);
    this.lacks.set(a, lack);
    const n = this.nbr.get(a) ?? { free: new Set<string>(), rtt: new Map<string, number>(), pc: true, busy: false, proven: true };
    this.nbr.set(a, n);
    n.free = have; // (its links are its own: none goes through TURN)
    if (m.h && typeof m.h === 'object')
      for (const [p, ms] of Object.entries(m.h as Record<string, unknown>).slice(0, ASKED)) {
        const news = !have.has(p);
        if (news && have.size >= 4 * ASKED) continue;
        have.add(p);
        lack.delete(p);
        if (typeof ms === 'number' && ms >= 0 && ms < 10_000) n.rtt.set(p, ms);
        // Now there is a way through the mesh: the keys go by it, not when the hub is polled next.
        if (news && this.known.has(p) && !this.keys.has(p)) void this.sendKey(p);
      }
    if (Array.isArray(m.n))
      for (const p of m.n.slice(0, ASKED)) {
        if (typeof p !== 'string') continue;
        have.delete(p);
        n.rtt.delete(p);
        if (lack.size < 4 * ASKED) lack.add(p);
        if (this.cameVia.get(p)?.c === a) this.cameVia.delete(p);
        if (this.keys.has(p)) continue;
        // Signals waiting for that player's key through it, and this player's key: by the hub, now.
        this.flushSignals(p, true, false);
        if (this.known.has(p) && this.certVia.get(p) === a) {
          this.certVia.delete(p);
          void this.sendKey(p, true);
        }
      }
    this.update();
  }

  /** That link is gone, and what was asked and told through it. */
  private unasked(peer: string): void {
    this.askedEdge.delete(peer);
    if (this.lacks.delete(peer)) {
      this.haves.delete(peer);
      this.nbr.delete(peer);
    }
    for (const p of this.asks.get(peer) ?? []) if (this.askers.get(p)?.delete(peer) && !this.askers.get(p)!.size) this.askers.delete(p);
    this.asks.delete(peer);
    this.toldRtt.delete(peer);
  }

  /** As an edge hub: a player asks which of these are linked here. */
  private whichHere(from: string, raw: unknown): void {
    if (!this.o.edge) return;
    const p = (raw as { p?: unknown }).p;
    if (!Array.isArray(p)) return;
    for (const x of this.asks.get(from) ?? []) this.askers.get(x)?.delete(from);
    const about = p.filter((x): x is string => typeof x === 'string' && x.length <= 128 && x !== from && x !== this.o.me).slice(0, ASKED);
    this.asks.set(from, about);
    for (const x of about) {
      const set = this.askers.get(x) ?? new Set<string>();
      this.askers.set(x, set.add(from));
    }
    this.tellAbout(from, about);
  }

  /** As an edge hub: what it knows of these players, to one that asked. */
  private tellAbout(to: string, about: readonly string[]): void {
    const h: Record<string, number | null> = {}, n: string[] = [];
    for (const x of about) {
      if (!this.o.links.isOpen(x)) n.push(x);
      else h[x] = this.paths.get(x)?.rtt ?? null;
    }
    this.o.links.send(to, { t: HAVE, h, n });
  }

  /** As an edge hub: `peer` came, went, or is nearer or farther than told: those that asked about it hear. */
  private answer(peer: string): void {
    if (!this.o.edge) return;
    const ms = this.paths.get(peer)?.rtt;
    if (ms !== undefined) this.toldRtt.set(peer, ms);
    for (const to of this.askers.get(peer) ?? []) this.tellAbout(to, [peer]);
  }

  /**
   * A signal of the links (`relay`): through the mesh when a player linked to both can pass it on,
   * sealed (it holds the addresses). Until the other's key is here, it waits 1.5 s at most. False:
   * through the hub (no such player, a link that failed this way lately, or a link of its own).
   */
  private meshSignal(msg: RtcSignal): boolean {
    const to = msg.to;
    if (this.closed || msg.ch === LANE || typeof to !== 'string' || to === this.o.me) return false;
    // Even with a link open here, a signal goes through a carrier: the other side started over, and
    // its new link is not open.
    if (this.now() - (this.meshFailed.get(to) ?? -Infinity) < 60_000) return false;
    // It signals this player through the hub (no carrier on its side, or its key did not get here):
    // without its key, answered the same way at once.
    if (!this.keys.has(to) && this.now() - (this.hubSignalled.get(to) ?? -Infinity) < 10_000) return false;
    const via = this.carrierTo(to);
    if (!via) return false;
    if (!this.o.links.isOpen(to)) this.meshTried.add(to);
    const q = this.sigQueue.get(to);
    if (q || !this.keys.has(to)) {
      if (q) {
        if (q.length < 64) q.push(msg);
        return true;
      }
      this.sigQueue.set(to, [msg]);
      void this.sendCert(to);
      const h = (this.o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)))(() => this.flushSignals(to, true), KEY_WAIT_MS);
      (h as { unref?: () => void })?.unref?.();
      return true;
    }
    this.shipSignal(to, via, msg);
    return true;
  }

  /** Signals waiting for `peer`'s key: through the mesh now that it is here, or through the hub (`hub`, or no way left). */
  private flushSignals(peer: string, hub = false, failed = hub): void {
    const q = this.sigQueue.get(peer);
    if (!q) return;
    this.sigQueue.delete(peer);
    if (failed) this.meshFailed.set(peer, this.now()); // its key did not come back this way: the hub for this pair
    const via = hub || !this.keys.has(peer) ? undefined : this.carrierTo(peer);
    for (const m of q) {
      if (via) this.shipSignal(peer, via, m);
      else this.o.signaler.send(m);
    }
  }

  /**
   * A signal sealed for `peer` and handed to `via` (in order with everything else to `peer`). This
   * player's signed key goes first through the same carrier, unless it already did: whatever way
   * `peer` got it, it opens the signal.
   */
  private shipSignal(peer: string, via: string, msg: RtcSignal): void {
    const rest: Partial<RtcSignal> = { ...msg };
    delete rest.t;
    delete rest.to;
    delete rest.from;
    const text = JSON.stringify({ s: rest });
    this.inTurn(this.outbox, peer, async () => {
      if (this.certVia.get(peer) !== via) {
        const c = await this.certificate();
        if (c && this.o.links.send(via, { t: KEY, pub: c.pub, at: c.at, s: c.s, to: peer })) this.certVia.set(peer, via);
      }
      const sealed = await this.keys.seal(peer, text);
      if (!sealed || this.closed) return;
      // The carrier gone meanwhile: through the hub.
      const env = { t: 'm2p.w' as const, n: sealed.n, c: sealed.c, r: 1 as const, g: 1 as const };
      if (!this.o.links.send(via, { ...env, to: peer })) this.o.signaler.send(msg);
    });
  }

  /**
   * A sealing key signed by its player's device key: passed on to the player it is for (as a
   * carrier), or taken. A newer page's key replaces an older one; an older one changes nothing.
   */
  private certIn(link: string, raw: unknown): void {
    const x = raw as { to?: unknown; from?: unknown; pub?: unknown; at?: unknown; s?: unknown };
    if (typeof x.pub !== 'string' || x.pub.length > 512 || typeof x.at !== 'number' || !Number.isFinite(x.at) || typeof x.s !== 'string' || x.s.length > 256) return;
    if (typeof x.to === 'string' && x.to !== this.o.me) {
      // As a carrier: on to the player it is for, if linked, 20 a second at most from each.
      if (x.from !== undefined || this.o.carrySignals === false) return;
      if (!this.o.links.isOpen(x.to)) return void (this.o.edge && this.tellAbout(link, [x.to]));
      const k = `k|${link}`;
      const n = (this.carried.get(k) ?? 0) + 1;
      const all = (this.carried.get('k|*') ?? 0) + 1;
      if (n > 20 || (!this.o.edge && all > 200)) return;
      this.carried.set(k, n);
      this.carried.set('k|*', all);
      this.o.links.send(x.to, { t: KEY, from: link, pub: x.pub, at: x.at, s: x.s });
      return;
    }
    const by = typeof x.from === 'string' ? x.from : link;
    if (by === this.o.me || (x.from !== undefined && x.from === link)) return;
    const seen = this.certs.get(by);
    if (seen && x.at < seen.at) return; // an older page's key
    const ok = `${x.pub}|${x.at}|${x.s}`;
    if (seen?.ok !== ok) {
      if (!(this.o.verify ?? verifyValue)(by, { k: KEY, pub: x.pub, at: x.at }, x.s)) return;
      if (this.certs.size >= 4096) this.certs.delete(this.certs.keys().next().value!);
      this.certs.set(by, { at: x.at, ok });
    }
    if (x.from !== undefined) this.cameVia.set(by, { c: link, at: this.now() });
    const changed = this.keys.keyOf(by) !== undefined && this.keys.keyOf(by) !== x.pub;
    if (changed) this.inOrder.delete(by); // a new page of that player counts from 1 again
    this.keys.setPeerKey(by, x.pub);
    this.learn(by);
    this.keyed(by);
    // Answered with ours: at once if new, else at most every 5 s (two never echo).
    if (changed || !this.keySent.has(by) || this.now() - (this.keyAt.get(by) ?? -Infinity) >= 5000) void this.sendKey(by);
    this.flushSignals(by);
    this.update();
  }

  /**
   * Tells the neighbours which players this one reaches directly, so they can use it as a bridge:
   * when it changes, and every 15 s for good measure. Sent every second, a host with dozens of
   * players spent hundreds of KB a second on it.
   */
  private tellHaves(force = false): void {
    if (this.o.edge) return this.tellAsEdge(force);
    // A player that carries for nobody still tells its place and network, with no links to offer.
    const carries = this.o.bridge !== false;
    const open = carries ? this.o.links.open : [];
    const free = open.filter((p) => this.paths.get(p)?.path !== 'turn');
    const pc = this.o.computer ?? deviceKind() === 'p';
    const busy = this.carrying >= 4 || this.o.links.full;
    const nat = this.natInfo ? NAT_CODE[this.natInfo.mapping] : undefined;
    const rtt: Record<string, number> = {};
    for (const p of free) {
      const r = this.paths.get(p)?.rtt;
      if (r !== undefined) rtt[p] = Math.round(r);
    }
    // Round trips count as a change when they move by 20 ms or so (checked every 3 s at most).
    const proven = this.reachesHard;
    const map = this.o.netmap;
    const co = map ? [map.coord.x, map.coord.y, map.coord.h, map.error].map((n) => Math.round(n * 10) / 10) : undefined;
    // The place counts as a change when it moves by 10 ms or so.
    const sig = `${open.join()}|${free.join()}|${pc}|${busy}|${nat}|${proven}|${free.map((p) => (rtt[p] === undefined ? '' : Math.round(rtt[p] / 20))).join()}|${co ? co.slice(0, 3).map((n) => Math.round(n / 10)).join() : ''}`;
    if (!force && sig === this.havesSent) return;
    this.havesSent = sig;
    const msg = { t: 'm2p.w.links', open, free, rtt, ...(pc ? { pc: 1 } : {}), ...(busy ? { busy: 1 } : {}), ...(nat ? { nat } : {}), ...(proven ? { v: 1 } : {}), ...(co ? { co } : {}) };
    for (const p of this.o.links.open) this.o.links.send(p, msg);
  }

  /** An edge hub tells its place and how busy it is; whom it reaches, to whoever asks. */
  private tellAsEdge(force: boolean): void {
    const map = this.o.netmap, busy = this.load > this.budget() * 0.8;
    const co = map ? [map.coord.x, map.coord.y, map.coord.h, map.error].map((n) => Math.round(n * 10) / 10) : undefined;
    const sig = `${busy}|${co ? co.slice(0, 3).map((n) => Math.round(n / 10)).join() : ''}`;
    if (!force && sig === this.havesSent) return;
    this.havesSent = sig;
    for (const p of this.o.links.open) this.o.links.send(p, { t: 'm2p.w.links', pc: 1, v: 1, ...(busy ? { busy: 1 } : {}), ...(co ? { co } : {}) });
  }

  /** The most this player carries for others in a second, in all. */
  private budget(): number {
    return this.o.edge ? (this.o.edge.bytesPerSecond ?? 12_000_000) : (this.o.bridgeBytesPerSecond ?? 64_000) * 4;
  }

  /** Checks how each direct link goes (through TURN or not, and its round trip): every 3 s. */
  private async checkPaths(): Promise<void> {
    const open = this.o.links.open;
    const seen = await Promise.all(open.map(async (p) => [p, await this.o.links.stats?.(p)] as const));
    if (this.closed) return;
    for (const p of [...this.paths.keys()]) if (!open.includes(p)) this.paths.delete(p);
    for (const [p, st] of seen) {
      this.paths.set(p, { path: st?.path, rtt: st?.rtt });
      // Every measured round trip moves this player's place on the Netmap (TURN ones too: they are
      // the real cost of that pair, but the server's detour would skew the map, so they are left out).
      const n = this.nbr.get(p);
      if (st?.rtt !== undefined && st.path !== 'turn' && n?.co) this.o.netmap?.observe(p, st.rtt, n.co, n.err);
      if (this.o.edge && st?.rtt !== undefined && Math.abs(st.rtt - (this.toldRtt.get(p) ?? -Infinity)) >= 20) this.answer(p);
    }
    this.tellHaves();
    this.update();
  }

  /**
   * Seals `text` for `peer` and sends it by the way that reaches it when it is sealed: directly (a
   * message sent again after the link opened), through another player linked to both, or the hub.
   * Messages to one player are sealed and sent in order.
   */
  private ship(peer: string, text: string, reliable: boolean, o?: SendOptions): void {
    // (Through somebody else, what replaces what is by player too.)
    const opts = o?.key === undefined ? o : { ...o, key: `${peer}|${o.key}` };
    this.inTurn(this.outbox, peer, async () => {
      const s = await this.keys.seal(peer, text);
      if (!s || this.closed) return;
      const env: WeaveEnvelope = { t: 'm2p.w', n: s.n, c: s.c, ...(reliable ? { r: 1 as const } : {}) };
      const route = this.route(peer);
      if (route === 'direct') return void this.o.links.send(peer, env, opts);
      if (route === 'bridge') return void this.o.links.send(this.bridgeFor(peer)!, { ...env, to: peer }, opts);
      if (this.o.hubLane === false) return;
      const q = this.lane.get(peer) ?? [];
      if (q.length < 64) q.push(env); // a burst beyond that waits for the next resend
      this.lane.set(peer, q);
    });
  }

  private unseal(from: string, env: WeaveEnvelope): void {
    // (Nothing of a player whose key is not here can be opened: nothing is kept for one made up.)
    if (!this.keys.has(from)) return;
    this.inTurn(this.inbox, from, async () => {
      const text = await this.keys.open(from, env);
      if (text === null || this.closed) return;
      const p = parse(text) as { i?: unknown; b?: unknown; m?: unknown; a?: unknown; s?: unknown } | undefined;
      if (!p || typeof p !== 'object') return;
      // A signal to open a link, sealed by its sender: to the links, whoever it is from.
      if (p.s && typeof p.s === 'object' && !Array.isArray(p.s)) return void this.o.relay?.deliver({ ...(p.s as Omit<RtcSignal, 't' | 'to'>), t: 'rtc', to: this.o.me, from });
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
  }

  /** Does `job` once those before it for that player are done. */
  private inTurn(queue: Map<string, Promise<void>>, peer: string, job: () => Promise<void>): void {
    const done = (queue.get(peer) ?? Promise.resolve()).then(job).catch(() => {}).then(() => {
      if (queue.get(peer) === done) queue.delete(peer);
    });
    queue.set(peer, done);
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
    // A neighbour on the game's mesh is not a player of the room: its "room messages" are dropped
    // (after 3 s, in case it is a newcomer the room's presence has not listed yet).
    if (!this.isMember(from)) {
      if (this.o.pass?.(msg)) return void this.msgFns.forEach((fn) => fn(from, msg));
      let e = this.early.get(from);
      if (!e) {
        this.early.set(from, (e = { at: this.now(), msgs: [] }));
        this.o.stranger?.(from);
      }
      if (e.msgs.length < 32) e.msgs.push(msg);
      return;
    }
    this.learn(from);
    const m = msg as { t?: unknown; id?: unknown } | null;
    if (m?.t === 'm2p.w.ping' && typeof m.id === 'number') return void this.send(from, { t: 'm2p.w.pong', id: m.id }, { reliable: false, urgent: true });
    if (m?.t === 'm2p.w.pong' && typeof m.id === 'number') return void this.pongs.get(m.id)?.();
    this.msgFns.forEach((fn) => fn(from, msg));
  }

  private fromLink(from: string, raw: unknown): void {
    // Any message is a sign of life; the probe's own stop here.
    if (this.probe.receive(from, raw)) return;
    const m = raw as { t?: unknown; to?: unknown; from?: unknown; open?: unknown } | null;
    if (m?.t === 'm2p.w.links') {
      const ids = (v: unknown) => new Set(Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string').slice(0, 64) : []);
      const x = raw as { open?: unknown; free?: unknown; rtt?: unknown; pc?: unknown; busy?: unknown; nat?: unknown; v?: unknown; co?: unknown };
      if (Array.isArray(x.open)) this.haves.set(from, ids(x.open));
      const rtt = new Map<string, number>();
      if (x.rtt && typeof x.rtt === 'object')
        for (const [p, ms] of Object.entries(x.rtt as Record<string, unknown>).slice(0, 64))
          if (typeof ms === 'number' && ms >= 0 && ms < 10_000) rtt.set(p, ms);
      const co = Array.isArray(x.co) && x.co.length === 4 ? { x: x.co[0] as number, y: x.co[1] as number, h: x.co[2] as number } : undefined;
      const err = Array.isArray(x.co) ? (x.co[3] as number) : undefined;
      // (An edge hub's links are asked about, not listed.)
      const listed = Array.isArray(x.open) || !this.o.isEdge?.(from), was = this.nbr.get(from);
      this.nbr.set(from, {
        free: listed ? ids(x.free) : (was?.free ?? new Set()),
        rtt: listed ? rtt : (was?.rtt ?? new Map()),
        pc: x.pc === 1,
        busy: x.busy === 1,
        proven: x.v === 1,
        ...(x.nat === 'e' || x.nat === 'h' || x.nat === 'u' ? { nat: x.nat } : {}),
        ...(co && validCoord(co) && typeof err === 'number' && err > 0 && err <= 1.5 ? { co, err } : {}),
      });
      return this.update();
    }
    if (m?.t === KEY) return this.certIn(from, raw);
    if (m?.t === HAVE) return this.edgeSays(from, raw);
    if (m?.t === ASK) return this.whichHere(from, raw);
    if (m?.t === 'm2p.w') {
      const env = raw as WeaveEnvelope;
      if (typeof m.to === 'string' && m.to !== this.o.me) return this.carry(from, m.to, env);
      if (typeof m.from === 'string') {
        if (env.g === 1 && this.keys.has(m.from)) this.cameVia.set(m.from, { c: from, at: this.now() });
        return this.unseal(m.from, env); // a bridge brought it: only its author's key opens it
      }
      return this.unseal(from, env); // sent again directly, once the link opened
    }
    this.deliver(from, raw);
  }

  /** As a bridge in the room: passes a sealed message on, within the budget for that pair. */
  private carry(from: string, to: string, env: WeaveEnvelope): void {
    // A signal to open a link goes on even through a player that carries nothing else (unless it says no).
    const signal = env.g === 1 && this.o.carrySignals !== false;
    if ((this.o.bridge === false && !signal) || !this.o.links.isOpen(to)) return;
    // Its size is what the budget counts: a nonce is 16 characters, and both are text.
    if (typeof env.n !== 'string' || env.n.length > 64 || typeof env.c !== 'string') return;
    const pair = from < to ? `${from}|${to}` : `${to}|${from}`;
    const size = env.c.length + 64;
    const budget = this.o.bridgeBytesPerSecond ?? 64_000;
    const used = (this.carried.get(pair) ?? 0) + size;
    const total = (this.carried.get('*') ?? 0) + size;
    // Over the pair's budget, or over what this one carries in all (one player cannot make it carry
    // towards everyone in the room at once): dropped this second.
    if (used > budget || total > this.budget()) return;
    this.carried.set(pair, used);
    this.carried.set('*', total);
    if (!signal) this.carriedAt.set(pair, this.now()); // signals do not make it busy
    this.o.links.send(to, { t: 'm2p.w', from, n: env.n, c: env.c, ...(env.r ? { r: 1 } : {}), ...(signal ? { g: 1 } : {}) }, { reliable: !!env.r });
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
      this.keyed(from);
      this.flushSignals(from);
      // A new page of that player needs ours again; and a key that comes again means ours was lost
      // (keys are only sent again while unanswered): answered at most every 5 s, so two never echo.
      if (changed || !this.keySent.has(from) || this.now() - (this.keyAt.get(from) ?? -Infinity) >= 5000) void this.sendKey(from);
      return this.update();
    }
    if (d?.k === 'lane' && Array.isArray(d.b)) {
      for (const env of d.b.slice(0, 64)) this.unseal(from, env as WeaveEnvelope);
      return;
    }
    // A player of the room introduces carriers (its own neighbours): link to them, and they carry
    // the pair. At most two each time, every 5 s per player, while this player has few such links.
    if (d?.k === 'via' && Array.isArray(d.b) && this.known.has(from) && this.now() - (this.suggested.get(from) ?? -Infinity) >= 5000) {
      this.suggested.set(from, this.now());
      const extra = this.o.links.open.filter((p) => !this.known.has(p)).length;
      for (const c of d.b.filter((x): x is string => typeof x === 'string' && /^[\w.:-]{1,128}$/.test(x)).slice(0, 2)) {
        if (c === this.o.me || c === from || this.o.links.isOpen(c) || extra >= 12) continue;
        this.o.links.connect(c);
      }
    }
  }

  private flushLane(): void {
    // Confirmations of what came through someone else, one message per player.
    for (const [peer, ids] of this.acks) {
      if (ids.length) this.ship(peer, JSON.stringify({ a: ids.slice(-256) }), false, { reliable: false, urgent: true });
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
    this.load = this.carried.get('*') ?? 0;
    this.carried.clear();
    // A key that got no answer (the signal was lost, or the player was not in the room's list yet)
    // goes again every 5 s: without keys, no bridge and no hub lane between these two.
    for (const peer of this.known.keys()) {
      if (!this.keys.has(peer) && this.now() - (this.keyAt.get(peer) ?? -Infinity) >= 5000) void this.sendKey(peer, true);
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
        if (!p.unsealed) this.ship(peer, p.text, true);
      }
      // Tell the receiver not to wait for what was given up, or what came after it would wait for good.
      if (gaveUp) this.ship(peer, JSON.stringify({ b: q.size ? q.keys().next().value! : (this.seqOut.get(peer) ?? 1) }), false, { reliable: false, urgent: true });
    }
    for (const [p, e] of this.early) if (t - e.at > 3000) this.early.delete(p);
    // What no longer counts is forgotten (an open world meets players without end).
    for (const [p, v] of this.cameVia) if (t - v.at >= 30_000) this.cameVia.delete(p);
    for (const [m, ms] of [[this.hubSignalled, 10_000], [this.meshFailed, 60_000], [this.suggested, 5000]] as const) for (const [p, at] of m) if (t - at >= ms) m.delete(p);
    this.tellHaves(++this.ticks % 15 === 0);
    if (this.ticks % 3 === 0) void this.checkPaths();
    this.introduce();
    this.update();
  }

  /**
   * A player of the room with no live way, or only one through TURN, for `meetAfterMs` is introduced
   * to carriers: up to two of this player's links that are computers, reach this player without
   * TURN, are not busy and do not reach that player yet, proven carriers first (they reach hard
   * networks), then the nearest to both on the Netmap. It links to them (through the hub's mesh room)
   * and they carry the pair. Asked again every 15 s while it is still needed.
   */
  private introduce(): void {
    const edgeReady = !!this.o.isEdge && this.o.links.open.some((p) => this.o.isEdge!(p));
    for (const peer of this.known.keys()) {
      const route = this.route(peer);
      const needs = route === 'connecting' || route === 'hub' || route === 'none' || (route === 'direct' && this.paths.get(peer)?.path === 'turn');
      if (!needs) {
        this.stuck.delete(peer);
        continue;
      }
      const since = this.stuck.get(peer) ?? this.now();
      this.stuck.set(peer, since);
      if (!this.keys.has(peer) || this.now() - since < (edgeReady ? EDGE_MEET_MS : (this.o.meetAfterMs ?? 6000)) || this.now() - (this.asked.get(peer) ?? -Infinity) < 15_000) continue;
      const via = this.carriersFor(peer);
      if (!via.length) continue;
      this.asked.set(peer, this.now());
      this.o.signaler.send({ t: 'rtc', to: peer, ch: LANE, data: JSON.stringify({ k: 'via', b: via }) });
    }
  }

  /** The best two carriers to introduce `peer` to (see `introduce`). */
  private carriersFor(peer: string): string[] {
    const target = this.o.placeOf?.(peer) ?? this.nbr.get(peer)?.co;
    const score = (c: string) => {
      const n = this.nbr.get(c)!;
      const toMe = this.paths.get(c)?.rtt ?? (n.co && this.o.netmap ? estimate(this.o.netmap.coord, n.co) : 100);
      const toPeer = n.co && target ? estimate(n.co, target) : 100;
      return (n.proven ? 0 : 1000) + toMe + toPeer; // (an edge hub is proven: everybody reaches it)
    };
    return this.o.links.open
      .filter((c) => {
        const n = this.nbr.get(c);
        return c !== peer && !!n && n.pc && !n.busy && !n.free.has(peer) && this.paths.get(c)?.path !== 'turn';
      })
      .sort((a, b) => score(a) - score(b) || (a < b ? -1 : 1))
      .slice(0, 2);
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
