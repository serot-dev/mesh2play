// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Links with an edge hub: a player that is always there, on a server with an address of its own. No
 * signalling: a WebSocket, and each side proves its key by signing what the other made up. It gets
 * through where WebRTC does not (networks that block UDP) and opens in two round trips.
 */
import { rateKey } from '@mesh2play/core';
import { verifyValue } from '@mesh2play/proof';
import { jsonCodec, type Codec } from './codec';
import { TokenBucket } from './ratelimit';
import { SendWait } from './send-wait';
import { Listeners, type ClientChannel, type ClientStatus, type SendOptions, type TransportKind } from './transport';
import type { WsServerLike } from './ws-server';

/** What the two sides say before the link opens, and to measure it. */
const DOOR = 'm2p.door';
/** Unreliable messages are dropped while this much waits to be sent: a newer one follows, and late is wrong. */
const WAITING_BYTES = 32 * 1024;
/** Over this much waiting the other side reads too slowly: closed, not kept in memory. */
const STUCK_BYTES = 8 * 1024 * 1024;
/** Questions of one player waiting for an answer, at most. */
const MAX_WAITING = 64;
const NONCE = /^[0-9a-f]{32}$/;
const KEY = /^[\w.:-]{1,128}$/;

const text = new TextDecoder();
const nonce = (): string => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
/** What each side signs: whose door it is, who knocks, and what the other made up. */
const words = (side: 'edge' | 'player', edge: string, player: string, made: string) => ({ k: DOOR, side, edge, player, n: made });

/** A socket as both sides use it. */
interface Raw {
  send(data: Uint8Array | string): void;
  close(code?: number, reason?: string): void;
  readonly bufferedAmount?: number;
}

/** A question to the edge hub (`v`), and its answer (`v` again, or `e` and `s`: what went wrong), by their number. */
interface Question {
  q?: unknown;
  v?: unknown;
  e?: unknown;
  s?: unknown;
}

/** An open socket as a channel: what both sides share. */
class SocketLink implements ClientChannel {
  readonly kind: TransportKind = 'websocket';
  status: ClientStatus = 'connecting';
  private readonly msgs = new Listeners<[unknown]>();
  private readonly statuses = new Listeners<[ClientStatus, string | undefined]>();
  private readonly wait = new SendWait(() => this.raw?.bufferedAmount ?? 0);
  private pinged = 0;
  private rtt: number | undefined;

  constructor(protected readonly codec: Codec, protected raw: Raw | null) {}

  onMessage(fn: (msg: unknown) => void): () => void {
    return this.msgs.add(fn);
  }

  onStatus(fn: (s: ClientStatus, reason?: string) => void): () => void {
    return this.statuses.add(fn);
  }

  send(msg: unknown, opts?: SendOptions): void {
    if (this.status !== 'open' || !this.raw) return;
    const waiting = this.raw.bufferedAmount ?? 0;
    if (waiting > STUCK_BYTES) return this.close('too_slow');
    if (opts?.reliable === false && waiting > WAITING_BYTES) return;
    this.put(msg);
  }

  close(reason = 'closed'): void {
    if (this.status === 'closed') return;
    try {
      this.raw?.close(4000, reason.slice(0, 120));
    } catch {
      /* already closing */
    }
    this.set('closed', reason);
  }

  get late(): number {
    return this.wait.late;
  }

  /** The round trip, measured each time it is asked (Weave asks every 3 s). */
  stats(): { path: 'edge'; rtt?: number } | undefined {
    if (this.status !== 'open') return undefined;
    const t = Date.now();
    if (!this.pinged || t - this.pinged > 10_000) {
      this.pinged = t;
      this.put({ t: DOOR, p: t });
    }
    return { path: 'edge', ...(this.rtt === undefined ? {} : { rtt: Math.round(this.rtt) }) };
  }

  protected put(msg: unknown): void {
    try {
      const data = this.codec.encode(msg);
      this.raw?.send(data);
      this.wait.sent(data.length);
    } catch {
      this.close('error');
    }
  }

  protected set(s: ClientStatus, reason?: string): void {
    if (this.status === s) return;
    this.status = s;
    this.statuses.emit(s, reason);
  }

  protected decode(data: unknown): unknown {
    try {
      return this.codec.decode(data as Uint8Array | string);
    } catch {
      return undefined;
    }
  }

  /** A question or an answer (`EdgeLink.ask`): each side takes its own. */
  protected question(_: Question): void {}

  /** A message of the open link: the measure's stop here, and so do questions and answers. */
  protected take(msg: unknown): void {
    const m = msg as Question & { t?: unknown; p?: unknown; a?: unknown } | null | undefined;
    if (m === undefined) return;
    if (m?.t !== DOOR) return this.msgs.emit(msg);
    if (typeof m.p === 'number') this.put({ t: DOOR, a: m.p });
    else if (typeof m.a === 'number' && m.a === this.pinged) {
      const ms = Date.now() - m.a;
      this.rtt = this.rtt === undefined ? ms : this.rtt * 0.6 + ms * 0.4;
      this.pinged = 0;
    } else if (typeof m.q === 'number') this.question(m);
  }
}

/** Options for `EdgeLink`. */
export interface EdgeLinkOptions {
  /** The edge hub's address: `https://` or `wss://` (`http://` and `ws://` for tests). */
  url: string;
  /** Its public key, as the hub lists it: one that cannot sign with it is not the edge hub. */
  edge: string;
  /** This player's key, and how it signs with it. */
  me: string;
  sign: (value: unknown) => string;
  verify?: (key: string, value: unknown, signature: string) => boolean;
  codec?: Codec;
  /** WebSocket constructor (default: the global one, browsers and Node 22+). */
  WebSocketImpl?: typeof WebSocket;
}

/**
 * This player's link with an edge hub (`EdgeDoor`): a channel like any other, for `PeerLinks`
 * (`direct`). It does not reconnect by itself: whoever keeps the links opens another.
 */
export class EdgeLink extends SocketLink {
  constructor(o: EdgeLinkOptions) {
    super(o.codec ?? jsonCodec, null);
    const verify = o.verify ?? verifyValue;
    const Impl = o.WebSocketImpl ?? (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!Impl) throw new Error("EdgeLink: no WebSocket here (Node before 22): pass WebSocketImpl, e.g. `import { WebSocket } from 'ws'`");
    const ws = new Impl(`${o.url.replace(/^http/, 'ws').replace(/\/$/, '')}/link`);
    ws.binaryType = 'arraybuffer';
    this.raw = ws as Raw;
    const mine = nonce();
    ws.onmessage = (e: MessageEvent) => {
      const msg = this.decode(e.data);
      if (this.status === 'open') return this.take(msg);
      const m = msg as { t?: unknown; n?: unknown; s?: unknown } | null | undefined;
      if (m?.t !== DOOR) return this.close('not_an_edge');
      if (typeof m.n === 'string' && NONCE.test(m.n)) return this.put({ t: DOOR, k: o.me, n: mine, s: o.sign(words('player', o.edge, o.me, m.n)) });
      if (typeof m.s !== 'string' || !verify(o.edge, words('edge', o.edge, o.me, mine), m.s)) return this.close('wrong_edge');
      this.set('open');
    };
    ws.onclose = (e: CloseEvent) => this.set('closed', e.reason || 'disconnected');
    ws.onerror = () => {};
    this.onStatus((s) => s === 'closed' && [...this.asked.values()].forEach((a) => a.fail('closed', 0)));
  }

  private readonly asked = new Map<number, { done(v: unknown): void; fail(code: string, status: number): void }>();
  private asks = 0;

  /**
   * Asks the edge hub something (`EdgeDoorOptions.answer`). Rejects with a `code` (and the `status` the
   * edge hub gives): its own, `closed` if the link goes, or `timeout`.
   */
  ask(what: unknown, timeoutMs = 10_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const q = ++this.asks;
      const end = () => {
        clearTimeout(timer);
        this.asked.delete(q);
      };
      const fail = (code: string, status: number) => {
        end();
        reject(Object.assign(new Error(`edge hub: ${code}`), { code, status }));
      };
      const timer = setTimeout(() => fail('timeout', 0), timeoutMs);
      this.asked.set(q, { done: (v) => (end(), resolve(v)), fail });
      if (this.status !== 'open') return fail('closed', 0);
      this.put({ t: DOOR, q, v: what });
    });
  }

  protected override question(m: Question): void {
    const a = this.asked.get(m.q as number);
    if (typeof m.e === 'string') a?.fail(m.e, typeof m.s === 'number' ? m.s : 0);
    else a?.done(m.v);
  }
}

/** Options for `EdgeDoor`. */
export interface EdgeDoorOptions {
  /** The edge hub's key, and how it signs with it. */
  me: string;
  sign: (value: unknown) => string;
  verify?: (key: string, value: unknown, signature: string) => boolean;
  codec?: Codec;
  /**
   * Answers what a player asks (`EdgeLink.ask`). What it throws goes back with its `code` and `status`,
   * if it has them. At most 64 questions of one player wait at once.
   */
  answer?: (player: string, what: unknown) => Promise<unknown>;
  /** A player that may not come in (banned). */
  refuse?: (player: string) => boolean;
  /** Most links at once (default 2,000): past them, `full`, and the player tries another edge hub. */
  maxLinks?: number;
  /** Most links from one address (default 64: a school or an office share one). An IPv6 /64, what one home gets, counts as one. */
  maxPerAddress?: number;
  /**
   * What one player may send in a second: messages (default 300) and bytes (default 512 KB), with
   * bursts of a few times that. What comes past it is dropped (`Weave` sends again what must
   * arrive); ten seconds in a row past it, closed.
   */
  messagesPerSecond?: number;
  bytesPerSecond?: number;
  /** Behind a proxy (nginx, a cloud's load balancer): take the player's address from `X-Forwarded-For`. */
  trustProxy?: boolean;
  /** How long a player has to prove its key, in ms (default 10,000). */
  helloMs?: number;
}

/** The edge hub's side of one link. */
class DoorLink extends SocketLink {
  private readonly messages: TokenBucket;
  private readonly bytes: TokenBucket;
  /** Seconds in a row over what a player may send. */
  private over = 0;
  private lastOver = 0;
  constructor(codec: Codec, raw: Raw, messages: number, bytes: number) {
    super(codec, raw);
    this.messages = new TokenBucket(messages * 2, messages);
    this.bytes = new TokenBucket(bytes * 4, bytes);
  }
  /** Whether a message of this size may come in now. */
  may(size: number): boolean {
    if (this.messages.take(1) && this.bytes.take(size)) return true;
    const s = Math.floor(Date.now() / 1000);
    if (s !== this.lastOver) {
      this.over = s === this.lastOver + 1 ? this.over + 1 : 1;
      this.lastOver = s;
      if (this.over >= 10) this.close('too_much');
    }
    return false;
  }
  /** Who it is, and how its questions are answered (once it is in). */
  answers: ((what: unknown) => Promise<unknown>) | undefined;
  private waiting = 0;
  protected override question({ q, v }: Question): void {
    const no = (e: { code?: unknown; status?: unknown }) => this.put({ t: DOOR, q, e: typeof e.code === 'string' ? e.code : 'internal', s: typeof e.status === 'number' ? e.status : 500 });
    if (!this.answers) return no({ code: 'not_found', status: 404 });
    if (this.waiting >= MAX_WAITING) return no({ code: 'rate_limited', status: 429 });
    this.waiting++;
    void this.answers(v)
      .then((a) => this.status === 'open' && this.put({ t: DOOR, q, v: a }), (e: unknown) => this.status === 'open' && no((e ?? {}) as object))
      .finally(() => this.waiting--);
  }
  /** (The door's, not the user's.) */
  hello(msg: unknown): void {
    this.put(msg);
  }
  opened(): void {
    this.set('open');
  }
  gone(reason: string): void {
    this.set('closed', reason);
  }
  got(data: unknown): unknown {
    return this.decode(data);
  }
  arrived(msg: unknown): void {
    this.take(msg);
  }
}

/**
 * An edge hub's door: takes the players' links from a `ws` server and hands each one over once its
 * player has proved its key. Who does not within `helloMs`, comes past `maxLinks`, or is refused, is
 * let go.
 *
 * @example
 * ```ts
 * import { WebSocketServer } from 'ws';
 * const wss = new WebSocketServer({ server: httpServer, path: '/link', maxPayload: 1 << 20 });
 * const door = new EdgeDoor(wss, { me: keys.publicKey, sign });
 * door.onLink((player, channel) => links.adopt(player, channel));
 * ```
 */
export class EdgeDoor {
  private readonly fns = new Listeners<[string, ClientChannel]>();
  private readonly links = new Set<DoorLink>();
  private readonly perAddress = new Map<string, number>();

  constructor(private readonly server: WsServerLike, o: EdgeDoorOptions) {
    const codec = o.codec ?? jsonCodec;
    const verify = o.verify ?? verifyValue;
    server.on('connection', (socket, req) => {
      const forwarded = o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() : undefined;
      const address = rateKey(forwarded || req.socket?.remoteAddress || '?');
      const link = new DoorLink(codec, socket as unknown as Raw, o.messagesPerSecond ?? 300, o.bytesPerSecond ?? 512 * 1024);
      const n = (this.perAddress.get(address) ?? 0) + 1;
      socket.on('error', () => {});
      if (this.links.size >= (o.maxLinks ?? 2000) || n > (o.maxPerAddress ?? 64)) return void socket.close(4013, 'full');
      this.perAddress.set(address, n);
      this.links.add(link);
      const made = nonce();
      const wait = setTimeout(() => link.status === 'connecting' && link.close('no_hello'), o.helloMs ?? 10_000);
      (wait as { unref?: () => void }).unref?.();
      socket.on('close', () => {
        clearTimeout(wait);
        this.links.delete(link);
        const left = (this.perAddress.get(address) ?? 1) - 1;
        if (left > 0) this.perAddress.set(address, left);
        else this.perAddress.delete(address);
        link.gone('disconnected');
      });
      socket.on('message', (data, binary) => {
        if (link.status === 'closed') return;
        const bytes = Array.isArray(data) ? concat(data) : data instanceof ArrayBuffer ? new Uint8Array(data) : data;
        if (!link.may(bytes.length)) return;
        const msg = link.got(binary ? bytes : text.decode(bytes));
        if (link.status === 'open') return link.arrived(msg);
        const m = msg as { t?: unknown; k?: unknown; n?: unknown; s?: unknown } | null | undefined;
        if (m?.t !== DOOR || typeof m.k !== 'string' || !KEY.test(m.k) || m.k === o.me || typeof m.n !== 'string' || !NONCE.test(m.n) || typeof m.s !== 'string') return link.close('bad_hello');
        if (!verify(m.k, words('player', o.me, m.k, made), m.s)) return link.close('bad_signature');
        if (o.refuse?.(m.k)) return link.close('refused');
        clearTimeout(wait);
        const player = m.k;
        if (o.answer) link.answers = (what) => o.answer!(player, what);
        link.hello({ t: DOOR, s: o.sign(words('edge', o.me, m.k, m.n)) });
        // Handed over first, so nobody misses its first messages.
        this.fns.emit(m.k, link);
        link.opened();
      });
      link.hello({ t: DOOR, n: made });
    });
  }

  /** Calls `fn` with each player that comes in, once its key is proved; the channel opens right after. */
  onLink(fn: (player: string, channel: ClientChannel) => void): () => void {
    return this.fns.add(fn);
  }

  /** How many are in now (those still at the door too). */
  get size(): number {
    return this.links.size;
  }

  /** Lets everyone go (their games open a link with another edge hub) and stops taking more. */
  close(): void {
    for (const l of [...this.links]) l.close('closing');
    this.server.close();
  }
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
