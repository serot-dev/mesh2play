// Mesh2Play — developed by Serot.Dev — MIT License
import type { Codec } from './codec';
import { jsonCodec } from './codec';
import { BaseConnection, type Connection, type ServerTransport, type TransportKind } from './transport';

/**
 * The HTTP upgrade request as `ws` hands it over (a Node `IncomingMessage`), typed by shape so that a
 * browser game importing this package type-checks without `@types/node`.
 */
export interface UpgradeRequest {
  headers: { cookie?: string; origin?: string; authorization?: string; host?: string; [name: string]: string | string[] | undefined };
  url?: string;
  socket?: { remoteAddress?: string };
}

/** The minimum we need from a socket of the `ws` library. */
export interface WsSocketLike {
  send(data: Uint8Array | string): void;
  close(code?: number, reason?: string): void;
  terminate?(): void;
  ping?(): void;
  on(event: 'message', fn: (data: Uint8Array | ArrayBuffer | Uint8Array[], isBinary: boolean) => void): void;
  on(event: 'close', fn: () => void): void;
  on(event: 'pong', fn: () => void): void;
  on(event: 'error', fn: (e: Error) => void): void;
}

/** The minimum we need from a `ws` `WebSocketServer`. */
export interface WsServerLike {
  on(event: 'connection', fn: (socket: WsSocketLike, req: UpgradeRequest) => void): void;
  close(cb?: () => void): void;
}

/** Options for `WsServerTransport`. */
export interface WsTransportOptions<Meta> {
  codec?: Codec;
  /**
   * Authenticates the connection from the HTTP upgrade request (cookie, token…).
   * Return the session data or `null` to reject it.
   */
  authenticate(req: UpgradeRequest): Promise<Meta | null> | Meta | null;
  /** Allowed origins (prevents cross-site WebSocket hijacking). Empty = not checked. */
  allowedOrigins?: string[];
  /** Max incoming message size in bytes (default 4096). */
  maxMessageBytes?: number;
  /** Heartbeat interval to detect dead connections (ms, default 15000). */
  heartbeatMs?: number;
}

class WsConnection<Meta> extends BaseConnection<Meta> {
  readonly kind: TransportKind = 'websocket';
  alive = true;
  constructor(meta: Meta, readonly socket: WsSocketLike, private codec: Codec) {
    super(meta);
  }
  protected rawSend(msg: unknown): void {
    this.socket.send(this.codec.encode(msg));
  }
  protected rawClose(reason: string): void {
    this.socket.close(4000, reason.slice(0, 120));
  }
}

/**
 * Server WebSocket transport on top of the `ws` library.
 *
 * - Authenticates BEFORE accepting messages.
 * - Checks the `Origin` header.
 * - Caps message size and detects dead connections.
 *
 * @example
 * ```ts
 * import { WebSocketServer } from 'ws';
 * const wss = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 4096 });
 * const transport = new WsServerTransport(wss, {
 *   codec: msgpackCodec(),
 *   allowedOrigins: ['https://mygame.com'],
 *   authenticate: async (req) => sessions.fromCookie(req.headers.cookie),
 * });
 * ```
 */
export class WsServerTransport<Meta> implements ServerTransport<Meta> {
  private fns: ((c: Connection<Meta>) => void)[] = [];
  private conns = new Set<WsConnection<Meta>>();
  private timer: ReturnType<typeof setInterval>;
  private codec: Codec;

  constructor(private wss: WsServerLike, private o: WsTransportOptions<Meta>) {
    this.codec = o.codec ?? jsonCodec;
    // The `ws` library buffers a whole message before we see its size, up to its own maxPayload:
    // 100 MiB by default. A server created without `maxPayload` let any client make it hold
    // 100 MiB per message; it now holds at most our limit (ws reads the option per connection).
    const wsOptions = (wss as { options?: { maxPayload?: number } }).options;
    const max = o.maxMessageBytes ?? 4096;
    if (wsOptions && (!wsOptions.maxPayload || wsOptions.maxPayload > max)) wsOptions.maxPayload = max;
    wss.on('connection', (socket, req) => void this.accept(socket, req));
    this.timer = setInterval(() => this.heartbeat(), o.heartbeatMs ?? 15_000);
    this.timer.unref?.();
  }

  private async accept(socket: WsSocketLike, req: UpgradeRequest) {
    const origin = req.headers.origin;
    if (this.o.allowedOrigins?.length && (typeof origin !== 'string' || !this.o.allowedOrigins.includes(origin))) {
      socket.close(4003, 'origin_not_allowed');
      return;
    }
    // Messages arriving while authenticating are dropped.
    let conn: WsConnection<Meta> | null = null;
    const max = this.o.maxMessageBytes ?? 4096;
    socket.on('message', (data) => {
      if (!conn) return;
      const buf = Array.isArray(data) ? concat(data) : data;
      const size = buf instanceof ArrayBuffer ? buf.byteLength : buf.length;
      if (size > max) return conn.close('message_too_large');
      let msg: unknown;
      try {
        msg = this.codec.decode(buf instanceof ArrayBuffer ? buf : new Uint8Array(buf));
      } catch {
        msg = undefined; // the router counts it as malformed
      }
      conn.handleMessage(msg);
    });
    socket.on('pong', () => {
      if (conn) conn.alive = true;
    });
    // A client gone while it was being authenticated must not show up as a player afterwards.
    let gone = false;
    socket.on('close', () => {
      gone = true;
      conn?.handleClose('disconnected');
    });
    socket.on('error', () => {
      gone = true;
      conn?.handleClose('error');
    });

    let meta: Meta | null;
    try {
      meta = await this.o.authenticate(req);
    } catch {
      meta = null;
    }
    if (gone) return;
    if (!meta) {
      socket.close(4001, 'unauthorized');
      return;
    }
    conn = new WsConnection(meta, socket, this.codec);
    this.conns.add(conn);
    conn.onClose(() => this.conns.delete(conn!));
    for (const fn of this.fns) fn(conn);
  }

  private heartbeat() {
    for (const c of this.conns) {
      if (!c.socket.ping) continue; // a socket that cannot be pinged never answers: it was dropped as dead
      if (!c.alive) {
        c.socket.terminate?.();
        c.handleClose('timeout');
        continue;
      }
      c.alive = false;
      c.socket.ping?.();
    }
  }

  onConnection(fn: (conn: Connection<Meta>) => void): void {
    this.fns.push(fn);
  }

  /** Number of open connections. */
  get size(): number {
    return this.conns.size;
  }

  async close(): Promise<void> {
    clearInterval(this.timer);
    for (const c of [...this.conns]) c.close('server_shutdown');
    await new Promise<void>((r) => this.wss.close(() => r()));
  }
}

/** Joins the fragments `ws` delivers as an array (Buffer.concat without needing Node's types). */
function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
