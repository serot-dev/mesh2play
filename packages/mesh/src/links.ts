// Mesh2Play — developed by Serot.Dev — MIT License
import { RtcPeer, type ClientChannel, type ClientStatus, type RtcPeerOptions, type RtcSignal, type SendOptions, type Signaler } from '@mesh2play/net';

/** Options for `PeerLinks`. */
export interface PeerLinksOptions {
  /** Any signaller: `HubSignaler`, `ManualSignaler`, a WebSocket relay… */
  signaler: Signaler;
  /** This node's id (its public key when using a hub). */
  me: string;
  /** Extra WebRTC options (iceServers, codec, RTCPeerConnectionImpl…). */
  rtc?: Omit<RtcPeerOptions, 'signaler' | 'remote' | 'initiator' | 'first'>;
  /**
   * Custom channel factory (tests, other transports). Default: `RtcPeer`. `first`: a signal that
   * already arrived for the new channel (the other side started over with this offer).
   */
  create?: (remote: string, initiator: boolean, first?: RtcSignal) => ClientChannel;
  /** Maximum simultaneous links (default 16): strangers cannot exhaust your connections. */
  maxPeers?: number;
  /** Decide who may connect to you (e.g. only match players or friends). Default: everyone. */
  accept?: (remote: string) => boolean;
  /**
   * Slots kept for links YOU open (default a quarter of `maxPeers`: 4 of 16). Strangers who knock can take
   * at most `maxPeers - reserveOutbound`, so an attacker with many accounts
   * cannot fill all your links and cut you off from honest players (eclipse).
   */
  reserveOutbound?: number;
  /**
   * A link that is not open after this many ms is closed and its slot freed (default 20,000; 0 =
   * never). Knocks that never went any further used to keep their slot for good: a dozen of them
   * and nobody else could connect to you.
   */
  openTimeoutMs?: number;
  /**
   * After a link to a player fails to open, `connectAll` waits this long before trying again
   * (default 15,000 ms), twice as long after each new failure, up to `retryMaxMs` (default 300,000).
   * A knock from that player, `retryNow()` or a change of network (Wi-Fi to mobile data, back online)
   * tries at once. Pairs that never link used to try every 20 s, each time through the hub.
   */
  retryBaseMs?: number;
  retryMaxMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  now?: () => number;
  /**
   * Messages to the same player in the same turn go together (default true): one packet instead
   * of one each, a fast one up to about 1 KB so it is not split on the way. `false` sends each at
   * once. A peer of 0.4 cannot read them.
   */
  pack?: boolean;
}

/** Several messages to one player sent together (`PeerLinks.pack`). */
const PACK = 'm2p.k';
/** A fast (unreliable) pack stays within one packet: split, losing any part would lose all of it. */
const FAST_PACK_BYTES = 1100;
const isPack = (m: unknown): m is { t: typeof PACK; m: unknown[] } => (m as { t?: unknown } | null)?.t === PACK && Array.isArray((m as { m?: unknown }).m);

/** Which way a direct link goes: see `PeerLinks.path`. */
export type LinkPath = 'local' | 'public' | 'turn';

/** How a direct link is doing: see `PeerLinks.stats`. */
export interface LinkStats {
  path: LinkPath;
  /** Round trip in ms, as WebRTC measures it (undefined until it has). */
  rtt?: number;
  /**
   * Through TURN: how this player reaches the TURN server. `'tcp'` or `'tls'` means every lost
   * packet holds up the ones behind it (choppy games): its network blocks UDP to that server.
   */
  relay?: 'udp' | 'tcp' | 'tls';
}

/** The path of the candidate pair a WebRTC connection is using now, from its stats. */
export function pathOf(stats: RTCStatsReport): LinkPath | undefined {
  return linkStatsOf(stats)?.path;
}

/** Path, round trip and TURN transport of the candidate pair a WebRTC connection is using now. */
export function linkStatsOf(stats: RTCStatsReport): LinkStats | undefined {
  type S = { type?: string; id?: string; selectedCandidatePairId?: string; nominated?: boolean; state?: string; localCandidateId?: string; remoteCandidateId?: string; candidateType?: string; currentRoundTripTime?: number; relayProtocol?: string };
  const all: S[] = [];
  stats.forEach((s: S) => all.push(s));
  const byId = new Map(all.map((s) => [s.id, s]));
  const chosen = all.find((s) => s.type === 'transport' && s.selectedCandidatePairId)?.selectedCandidatePairId;
  const pair = (chosen ? byId.get(chosen) : undefined) ?? all.find((s) => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded');
  if (!pair) return undefined;
  const local = byId.get(pair.localCandidateId);
  const kinds = [local?.candidateType, byId.get(pair.remoteCandidateId)?.candidateType];
  const path: LinkPath | undefined = kinds.includes('relay') ? 'turn' : kinds.includes('srflx') || kinds.includes('prflx') ? 'public' : kinds[0] === 'host' ? 'local' : undefined;
  if (!path) return undefined;
  const rtt = typeof pair.currentRoundTripTime === 'number' ? { rtt: Math.round(pair.currentRoundTripTime * 1000) } : {};
  const proto = local?.candidateType === 'relay' ? local.relayProtocol : undefined;
  const relay = proto === 'udp' || proto === 'tcp' || proto === 'tls' ? { relay: proto as LinkStats['relay'] } : {};
  return { path, ...rtt, ...relay };
}

/**
 * All the direct connections of one player in a room, with the fiddly parts
 * solved: exactly one side starts each handshake (the lower id), newcomers
 * are accepted automatically, the higher id "knocks" so the lower one starts,
 * and closed links can reconnect. A pair that fails to link tries again less and less often, and at
 * once when the network changes (see `retryBaseMs`).
 *
 * @example
 * ```ts
 * const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
 * links.connectAll(await signaler.start());
 * links.onMessage((from, msg) => console.log(from, msg));
 * links.broadcast({ t: 'pos', x, y }, { reliable: false });
 * ```
 */
export class PeerLinks {
  private readonly links = new Map<string, ClientChannel>();
  /** Links opened because someone else knocked. */
  private readonly inbound = new Set<string>();
  private readonly msgFns = new Set<(from: string, msg: unknown) => void>();
  private readonly statusFns = new Set<(peer: string, s: ClientStatus, reason?: string) => void>();
  /** Per player whose link failed to open: how many times in a row, and when to try again. */
  private readonly retry = new Map<string, { n: number; at: number }>();
  private readonly off: () => void;
  private readonly offNet: () => void;
  private readonly now: () => number;
  /** Messages waiting for the end of this turn, per player: reliable, and fast with their size. */
  private readonly outq = new Map<string, { r: unknown[]; u: unknown[]; us: number }>();
  private flushDue = false;
  private closed = false;

  constructor(private readonly o: PeerLinksOptions) {
    this.now = o.now ?? (() => Date.now());
    // A new network may let pairs link that could not before: everyone tries again at once.
    const g = globalThis as { addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void; navigator?: { connection?: { addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void } } };
    const again = () => this.retryNow();
    g.addEventListener?.('online', again);
    g.navigator?.connection?.addEventListener?.('change', again);
    this.offNet = () => {
      g.removeEventListener?.('online', again);
      g.navigator?.connection?.removeEventListener?.('change', again);
    };
    // A signal from someone we have no link with = a newcomer (or a knock).
    this.off = o.signaler.onMessage((m) => {
      const from = (m as { t?: string; from?: string } | null)?.from;
      if ((m as { t?: string })?.t !== 'rtc' || typeof from !== 'string' || from === o.me) return;
      if ((m as { ch?: unknown }).ch !== undefined) return; // another connection's signals (e.g. voice): not a knock for a data link
      const cur = this.links.get(from);
      if (cur) return this.startedOver(from, cur, m as RtcSignal);
      if (o.accept && !o.accept(from)) return;
      const max = o.maxPeers ?? 16;
      if (this.links.size >= max || this.inbound.size >= max - Math.min(max, o.reserveOutbound ?? Math.floor(max / 4))) return;
      this.inbound.add(from);
      this.connect(from);
    });
  }

  /**
   * A signal for a link that is open here: if it starts a connection (a knock from the higher id,
   * an offer from the lower one) from another connection of that player than the one this link
   * talks to (`RtcSignal.sid`), the other side gave its link up (a network change, a phone that
   * slept) and started over. Ours goes, and a new one answers. It used to be ignored: this side
   * kept an "open" link nobody read and the other never got through again. A late signal of the
   * same connection (a knock that arrived after the link opened) changes nothing.
   */
  private startedOver(from: string, cur: ClientChannel, m: RtcSignal): void {
    if (cur.status !== 'open') return; // still connecting: the signal is for this link
    const theirs = (cur as { remoteSid?: string | null }).remoteSid;
    if (typeof m.sid !== 'string' || !theirs || m.sid === theirs) return;
    const initiator = this.o.me < from;
    const knock = !m.description && !m.candidate && m.data === undefined && !m.hello;
    const offer = m.description?.type === 'offer';
    if (!(initiator ? knock : offer)) return;
    const inbound = this.inbound.has(from);
    cur.close();
    this.links.delete(from);
    if (inbound) this.inbound.add(from);
    this.connect(from, offer ? m : undefined);
  }

  /** Opens (or reuses) the link with `remote`. */
  connect(remote: string, first?: RtcSignal): ClientChannel {
    const existing = this.links.get(remote);
    if (existing && existing.status !== 'closed') return existing;
    const initiator = this.o.me < remote;
    const ch = this.o.create
      ? this.o.create(remote, initiator, first)
      : new RtcPeer({ ...this.o.rtc, signaler: this.o.signaler, remote, initiator, ...(first ? { first } : {}) });
    this.links.set(remote, ch);
    let opened = false;
    ch.onMessage((msg) => {
      if (!isPack(msg)) return this.msgFns.forEach((fn) => fn(remote, msg));
      for (const m of msg.m.slice(0, 256)) if (!isPack(m)) this.msgFns.forEach((fn) => fn(remote, m));
    });
    ch.onStatus((s, reason) => {
      if (s === 'open') {
        opened = true;
        this.retry.delete(remote);
      }
      if (s === 'closed' && this.links.get(remote) === ch) {
        this.links.delete(remote);
        this.inbound.delete(remote);
        if (!opened) this.failed(remote);
      }
      this.statusFns.forEach((fn) => fn(remote, s, reason));
    });
    const wait = this.o.openTimeoutMs ?? 20_000;
    if (wait > 0) {
      const h = (this.o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms)))(() => {
        if (this.links.get(remote) !== ch || ch.status === 'open') return;
        ch.close();
        if (this.links.get(remote) !== ch) return; // it reported 'closed': counted already
        this.links.delete(remote); // even if this channel does not report 'closed'
        this.inbound.delete(remote);
        this.failed(remote);
      }, wait) as { unref?: () => void } | undefined;
      h?.unref?.(); // never keeps a Node process alive
    }
    // The lower id starts the handshake; the higher one knocks so it knows we exist.
    const sid = (ch as { sid?: string }).sid;
    if (!initiator) this.o.signaler.send({ t: 'rtc', to: remote, ...(sid ? { sid } : {}) });
    return ch;
  }

  /** Opens links to these players, except those whose last try failed a moment ago (see `retryBaseMs`). */
  connectAll(peers: Iterable<string>): void {
    if (this.closed) return;
    const now = this.now();
    for (const p of peers) {
      if (p === this.o.me) continue;
      const wait = this.retry.get(p);
      if (wait && wait.at > now && !this.links.has(p)) continue;
      this.connect(p);
    }
  }

  /** Forgets the waits after failed tries (all, or `peer`'s): the next `connectAll` tries at once. */
  retryNow(peer?: string): void {
    if (peer === undefined) this.retry.clear();
    else this.retry.delete(peer);
  }

  /** Whether there is a link to `peer`, open or opening. */
  has(peer: string): boolean {
    return this.links.has(peer);
  }

  /**
   * Closes the link to `peer` (a neighbour no longer needed): not a failure, so nothing waits before
   * it can be opened again.
   */
  drop(peer: string): void {
    const ch = this.links.get(peer);
    if (!ch) return;
    this.flush(peer); // what was sent before goes first
    this.links.delete(peer); // first: its 'closed' then counts as nothing
    this.inbound.delete(peer);
    ch.close();
  }

  /** When `peer` is tried again after failed tries (undefined: at the next `connectAll`). */
  retryAt(peer: string): number | undefined {
    return this.retry.get(peer)?.at;
  }

  private failed(peer: string): void {
    const n = (this.retry.get(peer)?.n ?? 0) + 1;
    const wait = Math.min(this.o.retryMaxMs ?? 300_000, (this.o.retryBaseMs ?? 15_000) * 2 ** (n - 1));
    // Up to 20 % more, different for each side and each try, so two players who failed together do
    // not keep knocking in step.
    let h = 7;
    for (const c of `${this.o.me}|${peer}|${n}`) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    this.retry.set(peer, { n, at: this.now() + Math.round(wait * (1 + (h % 1000) / 5000)) });
  }

  onMessage(fn: (from: string, msg: unknown) => void): () => void {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }

  /** Calls `fn` when a link changes; `reason`: why the channel says it closed (`RtcPeer`: `disconnected`, `channel_closed`…). */
  onStatus(fn: (peer: string, status: ClientStatus, reason?: string) => void): () => void {
    this.statusFns.add(fn);
    return () => this.statusFns.delete(fn);
  }

  /** Whether the link with `peer` was seen at this player's public address (behind one router: the same home or office network). */
  sameNetwork(peer: string): boolean {
    return this.links.get(peer)?.sameNetwork === true;
  }

  /** Peers with an open link. */
  get open(): string[] {
    return [...this.links].filter(([, c]) => c.status === 'open').map(([p]) => p).sort();
  }

  /**
   * Which way the open link with `peer` really goes: `'local'` (the same network), `'public'`
   * (directly over the internet, addresses found through STUN) or `'turn'` (through a TURN
   * server). Undefined when the link is not open or the channel cannot tell (not WebRTC).
   */
  async path(peer: string): Promise<LinkPath | undefined> {
    return (await this.stats(peer))?.path;
  }

  /**
   * The open link with `peer`: its path, round trip and, through TURN, how this player reaches the
   * TURN server (see `LinkStats`). Undefined like `path`.
   */
  async stats(peer: string): Promise<LinkStats | undefined> {
    const c = this.links.get(peer) as (ClientChannel & { pc?: { getStats(): Promise<RTCStatsReport> } }) | undefined;
    if (c?.status !== 'open' || typeof c.pc?.getStats !== 'function') return undefined;
    try {
      return linkStatsOf(await c.pc.getStats());
    } catch {
      return undefined;
    }
  }

  send(peer: string, msg: unknown, opts?: SendOptions): boolean {
    const c = this.links.get(peer);
    if (c?.status !== 'open') return false;
    if (this.o.pack === false) {
      c.send(msg, opts);
      return true;
    }
    let q = this.outq.get(peer);
    if (!q) this.outq.set(peer, (q = { r: [], u: [], us: 0 }));
    if (opts?.reliable === false) {
      const size = JSON.stringify(msg)?.length ?? 0;
      // A fast pack that would not fit one packet goes now, and a new one starts.
      if (q.u.length && q.us + size > FAST_PACK_BYTES) {
        c.send(q.u.length === 1 ? q.u[0] : { t: PACK, m: q.u }, { reliable: false });
        q.u = [];
        q.us = 0;
      }
      q.u.push(msg);
      q.us += size + 1;
    } else {
      q.r.push(msg);
      if (q.r.length >= 64) this.flush(peer);
    }
    if (!this.flushDue) {
      this.flushDue = true;
      queueMicrotask(() => this.flush());
    }
    return true;
  }

  /** Sends what waits (for one player, or all): one message each way, or a pack. */
  private flush(peer?: string): void {
    if (peer === undefined) this.flushDue = false;
    for (const [p, q] of peer === undefined ? [...this.outq] : this.outq.has(peer) ? [[peer, this.outq.get(peer)!] as const] : []) {
      this.outq.delete(p);
      const c = this.links.get(p);
      if (c?.status !== 'open') continue;
      if (q.r.length) c.send(q.r.length === 1 ? q.r[0] : { t: PACK, m: q.r }, { reliable: true });
      if (q.u.length) c.send(q.u.length === 1 ? q.u[0] : { t: PACK, m: q.u }, { reliable: false });
    }
  }

  broadcast(msg: unknown, opts?: SendOptions): number {
    let n = 0;
    for (const [p] of this.links) if (this.send(p, msg, opts)) n++;
    return n;
  }

  close(): void {
    this.flush(); // a goodbye sent just before goes out
    this.closed = true;
    this.off();
    this.offNet();
    for (const c of this.links.values()) c.close();
    this.links.clear();
    this.inbound.clear();
  }
}
