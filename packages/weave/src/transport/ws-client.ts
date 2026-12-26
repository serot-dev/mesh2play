// Mesh2Play — developed by Serot.Dev — MIT License
import type { Codec } from './codec';
import { jsonCodec } from './codec';
import { Listeners, type ClientChannel, type ClientStatus, type SendOptions, type TransportKind } from './transport';

/** Options for `WebSocketClient`. */
export interface WebSocketClientOptions {
  codec?: Codec;
  /** Reconnect automatically with exponential backoff (default `true`). */
  reconnect?: boolean;
  /** Max wait between retries in ms (default 10000). */
  maxBackoffMs?: number;
  /** WebSocket constructor (default: the global one, browsers and Node 22+). */
  WebSocketImpl?: typeof WebSocket;
}

/**
 * Browser WebSocket client with automatic reconnection. Session cookies travel
 * on their own (same site), so no token is ever exposed to JavaScript.
 * Reliable only: `{ reliable: false }` is accepted and delivered reliably.
 *
 * @example
 * ```ts
 * const net = new WebSocketClient(`wss://${location.host}/ws`, { codec: msgpackCodec() });
 * net.onMessage((m) => game.apply(m));
 * net.onStatus((s) => ui.showStatus(s));
 * net.send({ t: 'move', dir: 2 });
 * ```
 */
export class WebSocketClient implements ClientChannel {
  readonly kind: TransportKind = 'websocket';
  status: ClientStatus = 'connecting';
  private ws: WebSocket | null = null;
  private codec: Codec;
  private msgs = new Listeners<[unknown]>();
  private statuses = new Listeners<[ClientStatus, string | undefined]>();
  private attempts = 0;
  private stopped = false;
  private queue: unknown[] = [];

  constructor(private url: string, private o: WebSocketClientOptions = {}) {
    this.codec = o.codec ?? jsonCodec;
    this.open();
  }

  private setStatus(s: ClientStatus, reason?: string) {
    this.status = s;
    this.statuses.emit(s, reason);
  }

  private open() {
    // Node has a global WebSocket only from version 22: on Node 20 pass one (`ws`), with a clear message.
    const Impl = this.o.WebSocketImpl ?? (globalThis as { WebSocket?: typeof WebSocket }).WebSocket;
    if (!Impl) throw new Error("WebSocketClient: no WebSocket here (Node before 22): pass WebSocketImpl, e.g. `import { WebSocket } from 'ws'`");
    const ws = new Impl(this.url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    this.setStatus('connecting');
    ws.onopen = () => {
      this.attempts = 0;
      this.setStatus('open');
      for (const m of this.queue.splice(0)) this.send(m);
    };
    ws.onmessage = (ev) => {
      let msg: unknown;
      try {
        msg = this.codec.decode(ev.data as ArrayBuffer | string);
      } catch {
        return;
      }
      this.msgs.emit(msg);
    };
    ws.onclose = (ev) => {
      this.setStatus('closed', ev.reason);
      // 4001 (unauthorized) and 4003 (origin) are not retried: they would not fix themselves.
      const fatal = ev.code === 4001 || ev.code === 4003;
      if (!this.stopped && !fatal && this.o.reconnect !== false) {
        const wait = Math.min(this.o.maxBackoffMs ?? 10_000, 500 * 2 ** this.attempts++);
        // Checked again when the timer fires: close() during the wait used to reconnect anyway.
        setTimeout(() => {
          if (!this.stopped) this.open();
        }, wait * (0.5 + Math.random() / 2));
      }
    };
  }

  /**
   * Sends a message; a reliable one is queued (up to 100) while not connected. An unreliable one
   * (a position) is not, as in WebTransport: an old one sent after a reconnection is only wrong.
   */
  send(msg: unknown, opts?: SendOptions): void {
    if (this.ws?.readyState === 1) this.ws.send(this.codec.encode(msg) as string);
    else if (opts?.reliable !== false && this.queue.length < 100) this.queue.push(msg);
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    return this.msgs.add(fn);
  }

  onStatus(fn: (s: ClientStatus, reason?: string) => void): () => void {
    return this.statuses.add(fn);
  }

  /** Closes and stops reconnecting. */
  close(): void {
    this.stopped = true;
    this.ws?.close();
  }
}
