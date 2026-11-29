// Mesh2Play — developed by Serot.Dev — MIT License
import { Rng, seedFrom } from '@mesh2play/core';
import { signValue, verifyValue } from '@mesh2play/trust';

/** Wire messages exchanged between mesh nodes. */
export type MeshWire =
  | { t: 'ping'; n: number }
  | { t: 'pong'; n: number }
  | { t: 'peers'; list: string[] }
  | { t: 'gossip'; id: string; origin: string; topic: string; ttl: number; hops: number; data: unknown; sig?: string }
  | { t: 'route'; to: string; from: string; ttl: number; data: unknown }
  | { t: 'ihave'; ids: string[] }
  | { t: 'iwant'; ids: string[] };

type Gossip = Extract<MeshWire, { t: 'gossip' }>;

const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;
const int = (v: unknown): v is number => Number.isSafeInteger(v);
const ids = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 64 && v.every((x) => str(x, 256));

/** Shape check for messages from the network (they come from untrusted peers). */
export function isMeshWire(m: unknown): m is MeshWire {
  if (!m || typeof m !== 'object') return false;
  const o = m as Record<string, unknown>;
  switch (o.t) {
    case 'ping': case 'pong': return int(o.n);
    case 'peers': return Array.isArray(o.list) && o.list.length <= 256 && o.list.every((x) => str(x, 256));
    case 'gossip': return str(o.id, 512) && str(o.origin, 256) && typeof o.topic === 'string' && o.topic.length <= 128
      && int(o.ttl) && int(o.hops) && o.hops >= 0 && (o.sig === undefined || str(o.sig, 512));
    case 'route': return str(o.to, 256) && str(o.from, 256) && int(o.ttl);
    case 'ihave': case 'iwant': return ids(o.ids);
    default: return false;
  }
}

/**
 * What a mesh node needs from the network: send to a direct neighbour.
 * Implemented by `SimNetwork` (tests/benchmarks) and by adapters over
 * WebRTC data channels in production.
 */
export interface MeshTransport {
  /** Returns false when the neighbour is unreachable. */
  send(to: string, msg: MeshWire): boolean;
  onMessage(fn: (from: string, msg: MeshWire) => void): () => void;
}

/** Options for `MeshNode`. */
export interface MeshNodeOptions {
  id: string;
  transport: MeshTransport;
  /** Clock in ms (virtual time in simulations). */
  now: () => number;
  /** Max neighbours this node keeps (default 8). */
  maxPeers?: number;
  /** Gossip time-to-live in hops (default 12). */
  gossipTtl?: number;
  /** Ping period in ms (default 2000). A neighbour silent for 3 periods is dropped. */
  pingEvery?: number;
  /** Seed for the node's own random choices (deterministic simulations). */
  seed?: string;
  /** Messages accepted per neighbour per second before dropping (default 200): flooding peers are cut off. */
  maxPerSecond?: number;
  /**
   * Signs what this node publishes (its `id` must be the public key).
   * Combine with `requireSigned` on every node so gossip cannot be forged.
   */
  identity?: { secretKey: string; publicKey: string };
  /**
   * Drop gossip whose origin signature is missing or invalid. Without it a
   * neighbour could forge `origin`, or pre-send a message id to suppress the
   * real one (de-duplication). Recommended whenever gossip carries anything
   * that matters (checkpoints, reports, beacon values).
   */
  requireSigned?: boolean;
  /**
   * Invalid messages a neighbour may send before it is disconnected and kept
   * out for `banMs` (default 3). Invalid = bad signature, or rejected by a
   * topic handler (it returned `false`). Like gossipsub's behaviour penalty.
   */
  maxStrikes?: number;
  /** How long a disconnected offender cannot come back (default 10 min). */
  banMs?: number;
  /**
   * Gossip repair window in ms (default 5 ping periods; 0 turns repair off).
   * Every ping period each node tells its neighbours which messages it got in
   * this window (`ihave`) and they ask for the ones they missed (`iwant`), so
   * a message still reaches everyone when packets are lost.
   */
  repairMs?: number;
}

/** Traffic counters of a mesh node. */
export interface MeshStats {
  sent: number;
  received: number;
  gossipDelivered: number;
  gossipDuplicates: number;
  relayed: number;
  /** Messages dropped because a neighbour exceeded its budget or sent something invalid. */
  dropped: number;
  /** Neighbours disconnected for sending invalid messages. */
  banned: number;
  /** Gossip messages recovered through repair (`iwant`). */
  repaired: number;
}

interface PeerInfo {
  rtt: number;
  /** Ping we are waiting for: its number and when we sent it. Only that pong counts. */
  ping?: { n: number; at: number };
  lastSeen: number;
  /** Neighbours of this neighbour (2-hop view used for introductions and relays). */
  peers: Set<string>;
}

/**
 * One node of the player mesh. Transport-agnostic and fully deterministic
 * when driven by a virtual clock:
 *
 * - **RTT**: smoothed ping/pong per neighbour (feeds `latencyWeight`).
 * - **Gossip**: epidemic broadcast with de-duplication and TTL — presence,
 *   checkpoints, beacon values, reports… reach N nodes in O(log N) hops.
 * - **Routing/relay**: messages for a node that is not a neighbour go through
 *   a neighbour that knows it (2-hop view). Used to relay traffic when two
 *   players cannot connect directly, and to carry WebRTC signalling between
 *   players without touching the hub ("introductions").
 */
export class MeshNode {
  readonly id: string;
  readonly stats: MeshStats = { sent: 0, received: 0, gossipDelivered: 0, gossipDuplicates: 0, relayed: 0, dropped: 0, banned: 0, repaired: 0 };
  /** Recent gossip kept to answer `iwant` (insertion order = arrival order). */
  private readonly recent = new Map<string, { msg: Gossip; at: number }>();
  private readonly wanted = new Set<string>();
  private readonly peers = new Map<string, PeerInfo>();
  private readonly strikes = new Map<string, { n: number; at: number }>();
  private readonly bans = new Map<string, number>();
  private readonly seen = new Map<string, number>();
  private readonly topics = new Map<string, Set<(data: unknown, meta: { origin: string; hops: number }) => unknown>>();
  private readonly direct = new Set<(from: string, data: unknown) => void>();
  private readonly rng: Rng;
  private readonly maxPeers: number;
  private readonly ttl: number;
  private readonly pingEvery: number;
  private nextPing = 0;
  private lastTick = -1;
  private pingN = 0;
  private msgN = 0;
  private readonly off: () => void;

  constructor(private readonly o: MeshNodeOptions) {
    this.id = o.id;
    this.maxPeers = o.maxPeers ?? 8;
    this.ttl = o.gossipTtl ?? 12;
    this.pingEvery = o.pingEvery ?? 2000;
    this.rng = new Rng(seedFrom('mesh-node', o.seed ?? o.id));
    this.off = o.transport.onMessage((from, msg) => this.receive(from, msg));
  }

  /** Current neighbours (ids). */
  neighbours(): string[] {
    return [...this.peers.keys()].sort();
  }

  /** Smoothed RTT to a neighbour in ms (Infinity if unknown). */
  rtt(peer: string): number {
    return this.peers.get(peer)?.rtt ?? Infinity;
  }

  /** Whether more neighbours are welcome. */
  get wantsPeers(): boolean {
    return this.peers.size < this.maxPeers;
  }

  /** Adds a direct neighbour (after the transport connected to it). */
  addPeer(peer: string): boolean {
    if (peer === this.id || this.peers.has(peer) || !this.wantsPeers || (this.bans.get(peer) ?? -Infinity) > this.o.now()) return false;
    this.peers.set(peer, { rtt: Infinity, lastSeen: this.o.now(), peers: new Set() });
    this.advertise();
    return true;
  }

  removePeer(peer: string): void {
    if (this.peers.delete(peer)) this.advertise();
  }

  /**
   * Subscribes to a gossip topic. Returns an unsubscribe function.
   * Validate what you receive: return exactly `false` for an invalid message and it is
   * not forwarded, and the neighbour that sent it gets a strike.
   */
  subscribe(topic: string, fn: (data: unknown, meta: { origin: string; hops: number }) => unknown): () => void {
    let set = this.topics.get(topic);
    if (!set) this.topics.set(topic, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  /** Records misbehaviour by a neighbour; too many strikes disconnect and ban it. */
  penalize(peer: string): void {
    // Strikes fade after 10 minutes: an honest neighbour that now and then relays a bad message
    // from someone else used to collect them for ever and be banned in the end.
    const t = this.o.now();
    const prev = this.strikes.get(peer);
    const n = prev && t - prev.at < 600_000 ? prev.n + 1 : 1;
    this.strikes.set(peer, { n, at: t });
    if (this.strikes.size > 4096) for (const [k, s] of this.strikes) if (t - s.at >= 600_000) this.strikes.delete(k);
    if (n < (this.o.maxStrikes ?? 3)) return;
    this.strikes.delete(peer);
    this.bans.set(peer, this.o.now() + (this.o.banMs ?? 600_000));
    if (this.bans.size > 4096) for (const [k, until] of this.bans) if (until <= this.o.now()) this.bans.delete(k);
    this.stats.banned++;
    this.removePeer(peer);
  }

  /** Receives point-to-point messages sent with `sendTo`. */
  onDirect(fn: (from: string, data: unknown) => void): () => void {
    this.direct.add(fn);
    return () => this.direct.delete(fn);
  }

  /** Broadcasts to the whole mesh. Returns the message id. */
  publish(topic: string, data: unknown): string {
    const id = `${this.id}:${++this.msgN}`;
    this.remember(id);
    const sig = this.o.identity ? signValue(this.o.identity.secretKey, { id, origin: this.id, topic, data }) : undefined;
    const msg: Gossip = { t: 'gossip', id, origin: this.id, topic, ttl: this.ttl, hops: 0, data, ...(sig ? { sig } : {}) };
    this.keep(msg);
    this.flood(msg, undefined);
    return id;
  }

  /**
   * Sends to any node: directly if it is a neighbour, otherwise relayed through
   * a neighbour that knows it. Returns false when no route is known.
   */
  sendTo(to: string, data: unknown): boolean {
    return this.forward({ t: 'route', to, from: this.id, ttl: 4, data });
  }

  /** Nodes two hops away (candidates for introductions). */
  twoHop(): string[] {
    const out = new Set<string>();
    for (const p of this.peers.values()) for (const q of p.peers) if (q !== this.id && !this.peers.has(q)) out.add(q);
    return [...out].sort();
  }

  /** Call periodically: pings neighbours and drops dead ones. */
  tick(): void {
    const t = this.o.now();
    // If this node itself was paused (tab in background, phone asleep), its
    // neighbours were not silent — we were. Give them a fresh grace period.
    if (this.lastTick >= 0 && t - this.lastTick > this.pingEvery * 2) for (const p of this.peers.values()) p.lastSeen = t;
    this.lastTick = t;
    if (t < this.nextPing) return;
    this.nextPing = t + this.pingEvery;
    for (const [id, p] of this.peers) {
      if (t - p.lastSeen > this.pingEvery * 3) {
        this.removePeer(id);
        continue;
      }
      p.ping = { n: ++this.pingN, at: t };
      this.out(id, { t: 'ping', n: p.ping.n });
    }
    this.advertiseRecent(t);
  }

  private get repairMs(): number {
    return this.o.repairMs ?? this.pingEvery * 5;
  }

  private keep(msg: Gossip): void {
    if (this.repairMs <= 0) return;
    this.recent.set(msg.id, { msg, at: this.o.now() });
    if (this.recent.size > 512) this.recent.delete(this.recent.keys().next().value!);
  }

  /** Tells neighbours which recent messages this node has; they ask for what they missed. */
  private advertiseRecent(t: number): void {
    this.wanted.clear();
    if (this.repairMs <= 0) return;
    for (const [id, r] of this.recent) {
      if (t - r.at <= this.repairMs) break;
      this.recent.delete(id);
    }
    if (!this.recent.size) return;
    const list = [...this.recent.keys()].slice(-64);
    for (const p of this.peers.keys()) this.out(p, { t: 'ihave', ids: list });
  }

  dispose(): void {
    this.off();
  }

  // ------------------------------------------------------------------ internals

  private out(to: string, msg: MeshWire): boolean {
    this.stats.sent++;
    return this.o.transport.send(to, msg);
  }

  private advertise(): void {
    const list = this.neighbours();
    for (const p of list) this.out(p, { t: 'peers', list });
  }

  private remember(id: string): boolean {
    if (this.seen.has(id)) return false;
    this.seen.set(id, this.o.now());
    if (this.seen.size > 4096) {
      // Drop the oldest half (Map keeps insertion order).
      let n = 2048;
      for (const k of this.seen.keys()) {
        if (n-- <= 0) break;
        this.seen.delete(k);
      }
    }
    return true;
  }

  private flood(msg: Extract<MeshWire, { t: 'gossip' }>, except: string | undefined): void {
    if (msg.ttl <= 0) return;
    for (const p of this.peers.keys()) if (p !== except && p !== msg.origin) this.out(p, msg);
  }

  private forward(msg: Extract<MeshWire, { t: 'route' }>): boolean {
    if (this.peers.has(msg.to)) return this.out(msg.to, msg);
    if (msg.ttl <= 0) return false;
    // Relay through the lowest-RTT neighbour that sees the target.
    let best: string | undefined, bestRtt = Infinity;
    for (const [id, p] of this.peers) {
      if (p.peers.has(msg.to) && (best === undefined || p.rtt < bestRtt)) {
        best = id;
        bestRtt = p.rtt;
      }
    }
    if (best === undefined) return false;
    return this.out(best, { ...msg, ttl: msg.ttl - 1 });
  }

  private readonly budget = new Map<string, { n: number; at: number }>();

  private receive(from: string, msg: MeshWire): void {
    const t = this.o.now();
    if ((this.bans.get(from) ?? -Infinity) > t) return;
    const b = this.budget.get(from) ?? { n: 0, at: t };
    if (t - b.at >= 1000) {
      b.n = 0;
      b.at = t;
    }
    if (++b.n > (this.o.maxPerSecond ?? 200)) {
      this.stats.dropped++;
      if (b.n === (this.o.maxPerSecond ?? 200) * 5) this.removePeer(from); // persistent flooder: disconnect
      this.budget.set(from, b);
      return;
    }
    this.budget.set(from, b);
    if (this.budget.size > 1024) this.budget.clear();
    if (!isMeshWire(msg)) {
      this.stats.dropped++;
      this.penalize(from);
      return;
    }
    this.stats.received++;
    const p = this.peers.get(from);
    if (p) p.lastSeen = this.o.now();
    switch (msg.t) {
      case 'ping':
        this.out(from, { t: 'pong', n: msg.n });
        return;
      case 'pong': {
        // RTT is timed with our own clock against the ping we actually sent:
        // a peer cannot answer early or forge a timestamp to look closer.
        if (!p?.ping || p.ping.n !== msg.n) return;
        const sample = this.o.now() - p.ping.at;
        p.ping = undefined;
        p.rtt = p.rtt === Infinity ? sample : Math.round(p.rtt * 0.8 + sample * 0.2);
        return;
      }
      case 'peers':
        if (p) p.peers = new Set(msg.list.slice(0, 64));
        return;
      case 'gossip': {
        if (this.o.requireSigned) {
          // Verify BEFORE de-duplication, so a forged copy cannot suppress the real message.
          const ok = typeof msg.sig === 'string' && msg.id.startsWith(`${msg.origin}:`)
            && verifyValue(msg.origin, { id: msg.id, origin: msg.origin, topic: msg.topic, data: msg.data }, msg.sig);
          if (!ok) {
            this.stats.dropped++;
            this.penalize(from);
            return;
          }
        }
        if (!this.remember(msg.id)) {
          this.stats.gossipDuplicates++;
          return;
        }
        this.stats.gossipDelivered++;
        if (this.wanted.delete(msg.id)) this.stats.repaired++;
        const meta = { origin: msg.origin, hops: msg.hops + 1 };
        let valid = true;
        for (const fn of this.topics.get(msg.topic) ?? []) if (fn(msg.data, meta) === false) valid = false;
        if (!valid) {
          this.penalize(from);
          return;
        }
        const next = { ...msg, ttl: msg.ttl - 1, hops: msg.hops + 1 };
        this.keep(next);
        this.flood(next, from);
        return;
      }
      case 'ihave': {
        if (!p) return;
        const missing = msg.ids.filter((id) => !this.seen.has(id) && !this.wanted.has(id));
        if (!missing.length) return;
        for (const id of missing) this.wanted.add(id);
        this.out(from, { t: 'iwant', ids: missing });
        return;
      }
      case 'iwant':
        if (!p) return;
        for (const id of msg.ids) {
          const r = this.recent.get(id);
          if (r) this.out(from, r.msg);
        }
        return;
      case 'route':
        if (msg.to === this.id) {
          for (const fn of this.direct) fn(msg.from, msg.data);
          return;
        }
        this.stats.relayed++;
        this.forward(msg);
        return;
    }
  }

  /** Random neighbour (used by callers for sampling). */
  randomNeighbour(): string | undefined {
    const n = this.neighbours();
    return n.length ? n[this.rng.int(0, n.length - 1)] : undefined;
  }
}
