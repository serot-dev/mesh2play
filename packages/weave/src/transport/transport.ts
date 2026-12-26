// Mesh2Play — developed by Serot.Dev — MIT License
/** Per-message delivery options. */
export interface SendOptions {
  /**
   * `true` (default): delivered, in order (TCP-like).
   * `false`: may be dropped or reordered but never waits for lost packets
   * (UDP-like). Use it for positions and effects; never for purchases.
   * Transports without an unreliable lane simply deliver it reliably.
   */
  reliable?: boolean;
  /**
   * An unreliable message that a newer one with the same key replaces (`thing:7`: its state). While
   * the link is full, the newest of each key waits for room and the older ones are dropped
   * (`PeerLinks`); one with no key is dropped.
   */
  key?: string;
  /** Goes before what waits while the link is full: a ping, an input that changed. */
  urgent?: boolean;
}

/** Transport kinds. */
export type TransportKind = 'websocket' | 'webtransport' | 'webrtc' | 'memory';

/**
 * Transport abstraction. The game only knows {@link Connection}; underneath it
 * can be WebSocket, WebTransport (HTTP/3, UDP), WebRTC (P2P, UDP) or memory.
 */
export interface Connection<Meta = Record<string, unknown>> {
  /** Unique id of the connection in this process. */
  readonly id: number;
  /** Underlying transport. */
  readonly kind: TransportKind;
  /** Data attached on authentication (account, character…). */
  meta: Meta;
  /** Sends a message (encoded with the transport's codec). */
  send(msg: unknown, opts?: SendOptions): void;
  /** Closes the connection with a readable reason. */
  close(reason?: string): void;
  /** Receives decoded messages. Returns a function that stops it (as `ClientChannel.onMessage`). */
  onMessage(fn: (msg: unknown) => void): () => void;
  /** Called once when closed (by either side). Returns a function that stops it. */
  onClose(fn: (reason: string) => void): () => void;
  /** `true` while open. */
  readonly open: boolean;
}

/** Server that accepts connections. */
export interface ServerTransport<Meta = Record<string, unknown>> {
  onConnection(fn: (conn: Connection<Meta>) => void): void;
  close(): Promise<void>;
}

let nextConnId = 1;
/** Generates connection ids (internal use by transports). */
export const newConnectionId = (): number => nextConnId++;

/**
 * Reusable base: handles listeners and state. Concrete transports only
 * implement `rawSend` and `rawClose`.
 */
export abstract class BaseConnection<Meta = Record<string, unknown>> implements Connection<Meta> {
  readonly id = newConnectionId();
  abstract readonly kind: TransportKind;
  private readonly msgFns = new Listeners<[unknown]>();
  private readonly closeFns = new Listeners<[string]>();
  private _open = true;

  constructor(public meta: Meta) {}

  get open(): boolean {
    return this._open;
  }

  protected abstract rawSend(msg: unknown, reliable: boolean): void;
  protected abstract rawClose(reason: string): void;

  send(msg: unknown, opts?: SendOptions): void {
    if (this._open) this.rawSend(msg, opts?.reliable !== false);
  }

  close(reason = 'closed'): void {
    if (!this._open) return;
    this.rawClose(reason);
    this.handleClose(reason);
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    return this.msgFns.add(fn);
  }

  onClose(fn: (reason: string) => void): () => void {
    return this.closeFns.add(fn);
  }

  /** For transports: delivers a received message. */
  handleMessage(msg: unknown): void {
    if (this._open) this.msgFns.emit(msg);
  }

  /** For transports: reports the close (only once). */
  handleClose(reason: string): void {
    if (!this._open) return;
    this._open = false;
    this.closeFns.emit(reason);
  }
}

/** Connection status seen by a client. */
export type ClientStatus = 'connecting' | 'open' | 'closed';

/**
 * Client side of any transport: the same API whether you got WebTransport,
 * WebSocket or WebRTC (see `connectBest`).
 */
export interface ClientChannel {
  readonly kind: TransportKind;
  readonly status: ClientStatus;
  send(msg: unknown, opts?: SendOptions): void;
  onMessage(fn: (msg: unknown) => void): () => void;
  onStatus(fn: (s: ClientStatus, reason?: string) => void): () => void;
  close(): void;
  /**
   * How long what waits to be sent unreliably has waited, in ms (0: nothing does), if the transport
   * can tell: more than a moment, and this player's upload is full.
   */
  readonly late?: number;
  /** WebRTC: whether both sides were seen at one public address (behind one router). */
  readonly sameNetwork?: boolean;
}

/** Small helper for client implementations: listener lists with unsubscribe. */
export class Listeners<A extends unknown[]> {
  private fns: ((...a: A) => void)[] = [];
  add(fn: (...a: A) => void): () => void {
    this.fns.push(fn);
    return () => {
      this.fns = this.fns.filter((f) => f !== fn);
    };
  }
  emit(...a: A): void {
    for (const fn of this.fns.slice()) fn(...a);
  }
}
