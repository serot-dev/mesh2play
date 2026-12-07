// Mesh2Play — developed by Serot.Dev — MIT License
import type { HubClient } from '@mesh2play/hub';
import { Listeners, type RtcPeerOptions, type SendOptions } from '@mesh2play/net';
import { HubSignaler } from '../hub-signaler';
import { PeerLinks } from '../links';
import type { WeaveCarrier, WeaveEnvelope } from './weave';

/**
 * Bridges announce themselves as public rooms of this queue (`pub:w1:<start of the bridge's key>`), so
 * the hub needs nothing new: it lists them with how full they are, and its room limits cap them. The
 * `1` is the version of the bridge protocol: a new one gets a new queue. To turn bridges off on a hub,
 * limit these rooms to one player (`roomLimits: { 'pub:w1:': 1 }`): a bridge alone carries nobody.
 */
export const WEAVE_QUEUE = 'w1';
const roomOf = (bridge: string) => `pub:${WEAVE_QUEUE}:${bridge.slice(0, 56)}`;

/** WebRTC options for the links to and from bridges (`iceServers`…), as for `PeerLinks`. */
export type WeaveRtc = Omit<RtcPeerOptions, 'signaler' | 'remote' | 'initiator'>;
/** What bridges need from the hub: signalling and the list of public rooms (a `HubClient`). */
export type WeaveHub = Pick<HubClient, 'announce' | 'poll' | 'signal' | 'publicRooms'> & Partial<Pick<HubClient, 'leave' | 'status'>>;

/** Options for `WeaveBridge`. */
export interface WeaveBridgeOptions {
  hub: WeaveHub;
  /** This player's id (its device public key). */
  me: string;
  rtc?: WeaveRtc;
  /** Most pairs carried at once (default 16): this many pairs of links, and nobody beyond them (their pairs move to another bridge). */
  maxPairs?: number;
  /** Most bytes a second carried for one pair (default 64,000: a race needs about 15,000). */
  bytesPerSecond?: number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
}

/**
 * A player offering to carry other players' messages (a bridge of **Weave Relays**). It waits in a room
 * of its own and passes sealed messages between two players only when **both** asked for each other,
 * within a budget per pair; it never reads them. Run one on computers whose player allows it
 * (`weaveCanBridge()`), next to the game.
 *
 * @example
 * ```ts
 * if (weaveCanBridge() && settings.helpOthersConnect) {
 *   const bridge = new WeaveBridge({ hub: game.hub!, me, rtc: { iceServers } });
 *   await bridge.start();
 * }
 * ```
 */
export class WeaveBridge {
  private signaler: HubSignaler | null = null;
  private links: PeerLinks | null = null;
  /** Who each connected player asked to be bridged with. */
  private readonly wants = new Map<string, Set<string>>();
  private readonly carried = new Map<string, number>();
  private timer: unknown = null;
  /** Totals since `start()`: pairs ever joined and bytes carried. */
  readonly stats = { pairs: 0, bytes: 0 };

  constructor(private readonly o: WeaveBridgeOptions) {}

  get room(): string {
    return roomOf(this.o.me);
  }

  async start(): Promise<void> {
    if (this.signaler) return;
    const max = this.o.maxPairs ?? 16;
    this.signaler = new HubSignaler({ hub: this.o.hub as HubClient, room: this.room, peer: this.o.me, greeter: true, greeterPoll: 2000 });
    this.links = new PeerLinks({ signaler: this.signaler, me: this.o.me, rtc: this.o.rtc ?? {}, maxPeers: max * 2, reserveOutbound: 0 });
    this.links.onMessage((from, m) => this.receive(from, m));
    this.links.onStatus((peer, s) => {
      if (s !== 'closed') return;
      // Whoever was paired with it learns at once that this bridge no longer carries for them (it
      // would go on sending its live messages into nothing), and moves to its standby.
      for (const other of this.wants.get(peer) ?? []) {
        if (this.wants.get(other)?.has(peer)) this.links?.send(other, { t: 'm2p.w.unpaired', with: peer });
      }
      this.wants.delete(peer);
    });
    this.timer = (this.o.setInterval ?? ((fn, ms) => setInterval(fn, ms)))(() => this.carried.clear(), 1000);
    (this.timer as { unref?: () => void })?.unref?.();
    await this.signaler.start(); // players come to us: we connect to nobody
  }

  stop(): void {
    if (this.timer !== null) (this.o.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>)))(this.timer);
    this.timer = null;
    this.links?.close();
    this.signaler?.stop();
    this.links = null;
    this.signaler = null;
    this.wants.clear();
  }

  /** Pairs being carried now. */
  get pairs(): number {
    let n = 0;
    for (const [a, set] of this.wants) for (const b of set) if (a < b && this.wants.get(b)?.has(a)) n++;
    return n;
  }

  private receive(from: string, raw: unknown): void {
    const links = this.links!;
    const m = raw as { t?: unknown; with?: unknown; to?: unknown } | null;
    if (m?.t === 'm2p.w.pair' && typeof m.with === 'string') {
      const set = this.wants.get(from) ?? new Set<string>();
      if (set.size >= 8 && !set.has(m.with)) return; // one player cannot reserve the whole bridge
      const fresh = !set.has(m.with);
      set.add(m.with);
      this.wants.set(from, set);
      if (this.wants.get(m.with)?.has(from)) {
        if (fresh) this.stats.pairs++;
        links.send(from, { t: 'm2p.w.paired', with: m.with });
        links.send(m.with, { t: 'm2p.w.paired', with: from });
      }
      return;
    }
    if (m?.t === 'm2p.w' && typeof m.to === 'string') {
      const to = m.to;
      if (!this.wants.get(from)?.has(to) || !this.wants.get(to)?.has(from) || !links.open.includes(to)) return;
      const env = raw as WeaveEnvelope;
      const pair = from < to ? `${from}|${to}` : `${to}|${from}`;
      const size = (env.c?.length ?? 0) + 64;
      const used = (this.carried.get(pair) ?? 0) + size;
      if (used > (this.o.bytesPerSecond ?? 64_000)) return;
      this.carried.set(pair, used);
      this.stats.bytes += size;
      links.send(to, { t: 'm2p.w', from, n: env.n, c: env.c, ...(env.r ? { r: 1 } : {}) }, { reliable: !!env.r });
    }
  }
}

/** Whether this device should offer to be a bridge: a computer, not a phone or a tablet. */
export function weaveCanBridge(): boolean {
  const nav = (globalThis as { navigator?: { userAgent?: string; userAgentData?: { mobile?: boolean } } }).navigator;
  if (!nav) return true; // Node, a server: yes
  if (nav.userAgentData?.mobile !== undefined) return !nav.userAgentData.mobile;
  return !/Mobi|Android|iPhone|iPad|iPod/i.test(nav.userAgent ?? '');
}

/** Options for `WeaveNetwork`. */
export interface WeaveNetworkOptions {
  hub: WeaveHub;
  me: string;
  rtc?: WeaveRtc;
  /** How many players a bridge's room holds (default 33: the bridge and 16 pairs). Fuller ones are skipped. */
  bridgeRoomSize?: number;
}

/** One bridge this player is connected to, and the players it is used for. */
interface Session {
  signaler: HubSignaler;
  links: PeerLinks;
  /** The bridge's full key, once seen in its room. */
  key: string | null;
  peers: Set<string>;
  paired: Set<string>;
}

/**
 * This player's side of the network bridges of **Weave Relays**: it finds bridges through the hub,
 * connects to them, and asks each to carry its messages to a given player. `Weave` decides when (a
 * pair that found no way in its room) and with which bridges; pass a `WeaveNetwork` as its `network`.
 */
export class WeaveNetwork implements WeaveCarrier {
  private readonly sessions = new Map<string, Session>();
  /** The bridges chosen for each player, in order of preference. */
  private readonly plans = new Map<string, string[]>();
  private readonly msgs = new Listeners<[string, WeaveEnvelope]>();
  private readonly changes = new Listeners<[]>();

  constructor(private readonly o: WeaveNetworkOptions) {}

  has(peer: string): boolean {
    return this.carriers(peer).length > 0;
  }

  using(peer: string): string[] {
    return (this.plans.get(peer) ?? []).filter((b) => this.carriers(peer).includes(this.sessions.get(b)!));
  }

  /**
   * Sends through the bridge carrying for `peer`. A reliable message also goes through the standby:
   * a bridge that has just gone is only noticed a moment later, and what was sent through it
   * meanwhile was lost. The receiver keeps one copy (`SealKeys` refuses a repeat).
   */
  send(peer: string, envelope: WeaveEnvelope, opts?: SendOptions): boolean {
    const carriers = this.carriers(peer);
    const out = { ...envelope, to: peer };
    if (opts?.reliable === false) return !!carriers[0]?.links.send(carriers[0].key!, out, opts);
    let sent = false;
    for (const s of carriers.slice(0, 2)) sent = s.links.send(s.key!, out, opts) || sent;
    return sent;
  }

  async pick(n: number, avoid: readonly string[] = []): Promise<string[]> {
    const size = this.o.bridgeRoomSize ?? 33;
    const skip = new Set([this.o.me, ...avoid].map(roomOf));
    try {
      const { rooms } = await this.o.hub.publicRooms(WEAVE_QUEUE);
      return rooms
        .filter((r) => !skip.has(r.room) && r.players >= 1 && r.players < size)
        .sort((a, b) => a.players - b.players)
        .slice(0, n)
        .map((r) => r.room.slice(`pub:${WEAVE_QUEUE}:`.length));
    } catch {
      return []; // the hub cannot tell us now: try again later
    }
  }

  use(peer: string, bridges: string[]): void {
    this.plans.set(peer, bridges);
    // Bridges of an older plan for this player are let go (each one polled the hub for good).
    for (const [b, s] of this.sessions) {
      if (bridges.includes(b) || !s.peers.delete(peer)) continue;
      s.paired.delete(peer);
      if (!s.peers.size) this.end(b);
    }
    for (const b of bridges) this.session(b).peers.add(peer);
    for (const b of bridges) this.askPair(b, peer);
  }

  drop(peer: string): void {
    this.plans.delete(peer);
    for (const [b, s] of this.sessions) {
      s.peers.delete(peer);
      s.paired.delete(peer);
      if (!s.peers.size) this.end(b);
    }
  }

  onMessage(fn: (from: string, envelope: WeaveEnvelope) => void): () => void {
    return this.msgs.add(fn);
  }

  onChange(fn: () => void): () => void {
    return this.changes.add(fn);
  }

  close(): void {
    for (const b of [...this.sessions.keys()]) this.end(b);
    this.plans.clear();
  }

  /** The bridges of `peer`'s plan that are open and carry for it, in order of preference. */
  private carriers(peer: string): Session[] {
    const out: Session[] = [];
    for (const b of this.plans.get(peer) ?? []) {
      const s = this.sessions.get(b);
      if (s?.key && s.paired.has(peer) && s.links.open.includes(s.key)) out.push(s);
    }
    return out;
  }

  private session(bridge: string): Session {
    const had = this.sessions.get(bridge);
    if (had) return had;
    // Not a greeter: this player starts the handshake, and sending makes it poll fast; only the bridge waits for newcomers.
    const signaler = new HubSignaler({ hub: this.o.hub as HubClient, room: roomOf(bridge), peer: this.o.me });
    const s: Session = { signaler, key: null, peers: new Set(), paired: new Set(), links: null as unknown as PeerLinks };
    // Only the bridge: the other players in its room are none of our business.
    s.links = new PeerLinks({ signaler, me: this.o.me, rtc: this.o.rtc ?? {}, accept: (r) => r === s.key });
    s.links.onStatus((peer, st) => {
      if (peer !== s.key) return;
      if (st === 'open') for (const p of s.peers) this.askPair(bridge, p);
      // The bridge went: this session is over (it would poll its empty room for good); the standby
      // carries, and Weave asks for new bridges while it has no live way.
      if (st === 'closed') return this.end(bridge);
      this.changes.emit();
    });
    s.links.onMessage((from, raw) => {
      if (from !== s.key) return;
      const m = raw as { t?: unknown; with?: unknown; from?: unknown } | null;
      if (m?.t === 'm2p.w.paired' && typeof m.with === 'string' && s.peers.has(m.with)) {
        s.paired.add(m.with);
        this.changes.emit();
      } else if (m?.t === 'm2p.w.unpaired' && typeof m.with === 'string') {
        s.paired.delete(m.with);
        this.changes.emit();
      } else if (m?.t === 'm2p.w' && typeof m.from === 'string' && s.peers.has(m.from)) {
        this.msgs.emit(m.from, raw as WeaveEnvelope);
      }
    });
    this.sessions.set(bridge, s);
    void signaler.start().then(
      (peers) => {
        s.key = peers.find((p) => p.startsWith(bridge)) ?? null;
        if (s.key) s.links.connect(s.key);
        else this.end(bridge); // the bridge has gone
        this.changes.emit();
      },
      () => this.end(bridge), // full, or gone: Weave asks for others later
    );
    return s;
  }

  private askPair(bridge: string, peer: string): void {
    const s = this.sessions.get(bridge);
    if (s?.key && s.links.open.includes(s.key)) s.links.send(s.key, { t: 'm2p.w.pair', with: peer });
  }

  private end(bridge: string): void {
    const s = this.sessions.get(bridge);
    if (!s) return;
    this.sessions.delete(bridge);
    s.links.close();
    s.signaler.stop();
    this.changes.emit();
  }
}
