// Mesh2Play — developed by Serot.Dev — MIT License
import type { Codec } from './codec';
import { encodeBytes, jsonCodec } from './codec';
import { FrameReader, frame } from './framing';
import {
  BaseConnection, Listeners,
  type ClientChannel, type ClientStatus, type Connection, type SendOptions, type ServerTransport, type TransportKind,
} from './transport';

/*
 * WebTransport = HTTP/3 over QUIC (UDP). One session carries:
 *  - a bidirectional stream for RELIABLE messages (length-prefixed frames), and
 *  - datagrams for UNRELIABLE messages (no head-of-line blocking).
 *
 * Control messages use the reserved key `$`:
 *   client → server  { $: 'auth', ticket }   (first frame on the stream)
 *   server → client  { $: 'ready' }
 */

/** Stream pair (browser `WebTransportBidirectionalStream`). */
export interface WtStreamPair {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}

/** The minimum we need from a WebTransport session (browser API or a server library). */
export interface WtSessionLike {
  ready: Promise<unknown>;
  closed: Promise<unknown>;
  datagrams: {
    readable: ReadableStream<Uint8Array>;
    writable?: WritableStream<Uint8Array>;
    createWritable?: () => WritableStream<Uint8Array>;
    maxDatagramSize?: number;
  };
  incomingBidirectionalStreams: ReadableStream<WtStreamPair>;
  createBidirectionalStream(): Promise<WtStreamPair>;
  close(info?: { closeCode?: number; reason?: string }): void;
}

const datagramWriter = (s: WtSessionLike) => (s.datagrams.createWritable?.() ?? s.datagrams.writable!).getWriter();

/** Safe datagram payload size (fits a typical 1200-byte QUIC packet). */
const DEFAULT_MAX_DATAGRAM = 1100;

async function readFrames(readable: ReadableStream<Uint8Array>, max: number, onFrame: (b: Uint8Array) => void) {
  const reader = readable.getReader();
  const frames = new FrameReader(max);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    for (const f of frames.push(value)) onFrame(f);
  }
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

/** Options for `WebTransportServerTransport`. */
export interface WebTransportServerOptions<Meta> {
  /** Stream of incoming sessions, e.g. `http3Server.sessionStream('/game')` from `@fails-components/webtransport`. */
  sessions: ReadableStream<WtSessionLike>;
  codec?: Codec;
  /** Validates the ticket sent as the first frame (see `TicketIssuer`). Return session data or `null`. */
  authenticate: (ticket: unknown) => Promise<Meta | null> | Meta | null;
  /** Time allowed to authenticate (default 5000 ms). */
  authTimeoutMs?: number;
  /** Max reliable frame size in bytes (default 16 KiB). */
  maxMessageBytes?: number;
  /** Max datagram payload size we send (default 1100). Bigger unreliable messages go reliable. */
  maxDatagramBytes?: number;
}

class WtConnection<Meta> extends BaseConnection<Meta> {
  readonly kind: TransportKind = 'webtransport';
  constructor(
    meta: Meta,
    private session: WtSessionLike,
    private stream: WritableStreamDefaultWriter<Uint8Array>,
    private dgram: WritableStreamDefaultWriter<Uint8Array>,
    private codec: Codec,
    private maxDgram: number,
  ) {
    super(meta);
  }
  protected rawSend(msg: unknown, reliable: boolean): void {
    const bytes = encodeBytes(this.codec, msg);
    if (!reliable && bytes.length <= this.maxDgram) this.dgram.write(bytes).catch(() => {});
    else this.stream.write(frame(bytes)).catch(() => this.handleClose('write_failed'));
  }
  protected rawClose(reason: string): void {
    try {
      this.session.close({ closeCode: 4000, reason: reason.slice(0, 120) });
    } catch {
      /* already closed */
    }
  }
}

/**
 * Server transport for WebTransport sessions. Works with any library that
 * exposes standard session objects (in Node: `@fails-components/webtransport`).
 *
 * @example
 * ```ts
 * import { Http3Server } from '@fails-components/webtransport';
 * const h3 = new Http3Server({ port: 4433, host: '0.0.0.0', secret, cert, privKey });
 * h3.startServer();
 * const transport = new WebTransportServerTransport({
 *   sessions: h3.sessionStream('/game'),
 *   codec: msgpackCodec(),
 *   authenticate: async (ticket) => tickets.redeem(ticket).then((id) => id && { accountId: id }),
 * });
 * ```
 */
export class WebTransportServerTransport<Meta> implements ServerTransport<Meta> {
  private fns: ((c: Connection<Meta>) => void)[] = [];
  private conns = new Set<WtConnection<Meta>>();
  private codec: Codec;
  private stopped = false;
  private reader: ReadableStreamDefaultReader<WtSessionLike>;

  constructor(private o: WebTransportServerOptions<Meta>) {
    this.codec = o.codec ?? jsonCodec;
    this.reader = o.sessions.getReader();
    void this.acceptLoop();
  }

  private async acceptLoop() {
    while (!this.stopped) {
      const { value: session, done } = await this.reader.read().catch(() => ({ value: undefined, done: true }));
      if (done || !session) return;
      void this.accept(session).catch(() => {
        try {
          session.close({ closeCode: 4002, reason: 'handshake_failed' });
        } catch {
          /* ignore */
        }
      });
    }
  }

  private async accept(session: WtSessionLike) {
    await session.ready;
    const streams = session.incomingBidirectionalStreams.getReader();
    const timeout = new Promise<null>((r) => setTimeout(() => r(null), this.o.authTimeoutMs ?? 5000));
    const first = await Promise.race([streams.read().then((r) => r.value ?? null), timeout]);
    if (!first) return session.close({ closeCode: 4001, reason: 'unauthorized' });
    const writer = first.writable.getWriter();
    const max = this.o.maxMessageBytes ?? 16 * 1024;

    let conn: WtConnection<Meta> | null = null;
    let authResolve!: (ticket: unknown) => void;
    const authMsg = new Promise<unknown>((r) => (authResolve = r));
    void readFrames(first.readable, max, (bytes) => {
      let msg: unknown;
      try {
        msg = this.codec.decode(bytes);
      } catch {
        msg = undefined;
      }
      if (!conn) {
        const m = msg as { $?: string; ticket?: unknown } | undefined;
        authResolve(m?.$ === 'auth' ? m.ticket : undefined);
      } else conn.handleMessage(msg);
    }).catch(() => conn?.close('protocol_error'));

    const ticket = await Promise.race([authMsg, timeout]);
    const meta = ticket === null || ticket === undefined ? null : await this.o.authenticate(ticket);
    if (!meta) return session.close({ closeCode: 4001, reason: 'unauthorized' });

    conn = new WtConnection(meta, session, writer, datagramWriter(session), this.codec, this.o.maxDatagramBytes ?? DEFAULT_MAX_DATAGRAM);
    this.conns.add(conn);
    const c = conn;
    c.onClose(() => this.conns.delete(c));
    session.closed.then(() => c.handleClose('disconnected'), () => c.handleClose('disconnected'));

    // Unreliable incoming messages.
    void (async () => {
      const dr = session.datagrams.readable.getReader();
      for (;;) {
        const { value, done } = await dr.read();
        if (done) return;
        if (value.length > max) continue;
        try {
          c.handleMessage(this.codec.decode(value));
        } catch {
          c.handleMessage(undefined);
        }
      }
    })().catch(() => {});

    // The game's handlers are attached before the client hears it may talk: its first messages
    // reach them.
    for (const fn of this.fns) fn(c);
    await writer.write(frame(encodeBytes(this.codec, { $: 'ready' })));
  }

  onConnection(fn: (conn: Connection<Meta>) => void): void {
    this.fns.push(fn);
  }

  get size(): number {
    return this.conns.size;
  }

  async close(): Promise<void> {
    this.stopped = true;
    for (const c of [...this.conns]) c.close('server_shutdown');
    await this.reader.cancel().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

/** Constructor shape of the browser `WebTransport` class. */
export type WebTransportCtor = new (url: string, options?: Record<string, unknown>) => WtSessionLike;

/** Options for `WebTransportClient`. */
export interface WebTransportClientOptions {
  codec?: Codec;
  /** Returns a fresh connection ticket (fetched over HTTPS with your session cookie). */
  ticket: () => Promise<string>;
  /** For self-signed certificates in development (SHA-256 of the certificate). */
  serverCertificateHashes?: { algorithm: 'sha-256'; value: BufferSource }[];
  /** Implementation (default: global `WebTransport`). */
  WebTransportImpl?: WebTransportCtor;
  /**
   * Reconnect automatically (default `true`). `'after-open'`: not while the first connection is
   * being tried (a caller with a fallback, as `connectBest`, moves on), but once it has been open.
   */
  reconnect?: boolean | 'after-open';
  maxBackoffMs?: number;
  /** Max datagram payload (default 1100). Bigger unreliable messages go reliable. */
  maxDatagramBytes?: number;
}

/**
 * WebTransport client (HTTP/3 over UDP): reliable stream + unreliable datagrams.
 * Same API as {@link WebSocketClient}; use `connectBest` to fall back automatically.
 *
 * @example
 * ```ts
 * const net = new WebTransportClient('https://game.example.com:4433/game', {
 *   codec: msgpackCodec(),
 *   ticket: () => fetch('/api/ticket', { method: 'POST' }).then((r) => r.json()).then((j) => j.ticket),
 * });
 * net.send({ t: 'pos', x, y }, { reliable: false }); // datagram
 * net.send({ t: 'buy', item: 'potion' });            // reliable stream
 * ```
 */
export class WebTransportClient implements ClientChannel {
  readonly kind: TransportKind = 'webtransport';
  status: ClientStatus = 'connecting';
  private codec: Codec;
  private session: WtSessionLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private dgram: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private msgs = new Listeners<[unknown]>();
  private statuses = new Listeners<[ClientStatus, string | undefined]>();
  private queue: { msg: unknown; reliable: boolean }[] = [];
  private attempts = 0;
  private stopped = false;
  private opened = false;

  constructor(private url: string, private o: WebTransportClientOptions) {
    this.codec = o.codec ?? jsonCodec;
    void this.connect();
  }

  private setStatus(s: ClientStatus, reason?: string) {
    if (this.status === s && s !== 'closed') return;
    this.status = s;
    this.statuses.emit(s, reason);
  }

  private async connect() {
    this.setStatus('connecting');
    let made: WtSessionLike | undefined;
    try {
      const Impl = this.o.WebTransportImpl ?? (globalThis as unknown as { WebTransport: WebTransportCtor }).WebTransport;
      if (!Impl) throw new Error('WebTransport not available');
      const opts = this.o.serverCertificateHashes ? { serverCertificateHashes: this.o.serverCertificateHashes } : {};
      const session = (this.session = made = new Impl(this.url, opts));
      // A handshake that fails rejects `closed` too, before anything waits on it: unhandled, it
      // stopped a Node process (a bot, a server).
      session.closed.catch(() => {});
      await session.ready;
      const stream = await session.createBidirectionalStream();
      this.writer = stream.writable.getWriter();
      this.dgram = datagramWriter(session);
      await this.writer.write(frame(encodeBytes(this.codec, { $: 'auth', ticket: await this.o.ticket() })));
      const ready = new Promise<void>((resolve, reject) => {
        void readFrames(stream.readable, 1 << 20, (bytes) => {
          let msg: unknown;
          try {
            msg = this.codec.decode(bytes);
          } catch {
            return;
          }
          if ((msg as { $?: string })?.$ === 'ready') return resolve();
          this.msgs.emit(msg);
        }).then(() => reject(new Error('stream ended')), reject);
      });
      void (async () => {
        const dr = session.datagrams.readable.getReader();
        for (;;) {
          const { value, done } = await dr.read();
          if (done) return;
          try {
            this.msgs.emit(this.codec.decode(value));
          } catch {
            /* drop corrupt datagram */
          }
        }
      })().catch(() => {});
      await ready;
      if (this.stopped) {
        // close() was called while this session was being set up: do not come back to life.
        try {
          session.close({ closeCode: 1000, reason: 'closed' });
        } catch {
          /* already closed */
        }
        return;
      }
      this.attempts = 0;
      this.opened = true;
      this.setStatus('open');
      for (const q of this.queue.splice(0)) this.send(q.msg, { reliable: q.reliable });
      const info = (await session.closed.catch((e: unknown) => e)) as { reason?: string } | undefined;
      this.onClosed(info?.reason ?? 'closed');
    } catch (e) {
      // One that opened and could not sign in (no ticket) is not left open behind the next try.
      try {
        made?.close({ closeCode: 1000, reason: 'failed' });
      } catch {
        /* already closed */
      }
      this.onClosed(e instanceof Error ? e.message : 'failed');
    }
  }

  private onClosed(reason: string) {
    this.writer = this.dgram = null;
    this.setStatus('closed', reason);
    const retry = this.o.reconnect === 'after-open' ? this.opened : this.o.reconnect !== false;
    if (!this.stopped && retry && reason !== 'unauthorized') {
      const wait = Math.min(this.o.maxBackoffMs ?? 10_000, 500 * 2 ** this.attempts++);
      setTimeout(() => {
        if (!this.stopped) void this.connect(); // close() during the wait used to reconnect anyway
      }, wait * (0.5 + Math.random() / 2));
    }
  }

  send(msg: unknown, opts?: SendOptions): void {
    const reliable = opts?.reliable !== false;
    if (this.status !== 'open' || !this.writer) {
      if (reliable && this.queue.length < 100) this.queue.push({ msg, reliable }); // unreliable data is not worth queueing
      return;
    }
    const bytes = encodeBytes(this.codec, msg);
    if (!reliable && this.dgram && bytes.length <= (this.o.maxDatagramBytes ?? DEFAULT_MAX_DATAGRAM)) {
      this.dgram.write(bytes).catch(() => {});
    } else {
      this.writer.write(frame(bytes)).catch(() => {});
    }
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    return this.msgs.add(fn);
  }

  onStatus(fn: (s: ClientStatus, reason?: string) => void): () => void {
    return this.statuses.add(fn);
  }

  close(): void {
    this.stopped = true;
    try {
      this.session?.close();
    } catch {
      /* ignore */
    }
  }
}
