// Mesh2Play — developed by Serot.Dev — MIT License
import { BaseConnection, type Connection, type ServerTransport, type TransportKind } from './transport';

/** Options of the in-memory transport. */
export interface MemoryTransportOptions {
  /** Simulated one-way latency in ms (default 0). */
  latencyMs?: number;
  /** Probability (0..1) of dropping an UNRELIABLE message, to test packet loss. Default 0. */
  unreliableLoss?: number;
  /** Random source for loss simulation (default Math.random). */
  random?: () => number;
}

class MemoryConnection<Meta> extends BaseConnection<Meta> {
  readonly kind: TransportKind = 'memory';
  peer!: MemoryConnection<unknown>;
  constructor(meta: Meta, private o: MemoryTransportOptions) {
    super(meta);
  }
  protected rawSend(msg: unknown, reliable: boolean): void {
    if (!reliable && (this.o.random ?? Math.random)() < (this.o.unreliableLoss ?? 0)) return;
    // Deep copy: simulates the wire (nobody shares objects).
    const copy = structuredClone(msg);
    const deliver = () => this.peer.handleMessage(copy);
    const lat = this.o.latencyMs ?? 0;
    if (lat > 0) setTimeout(deliver, lat);
    else queueMicrotask(deliver);
  }
  protected rawClose(reason: string): void {
    queueMicrotask(() => this.peer.handleClose(reason));
  }
}

/**
 * In-memory transport: client and server in the same process.
 * Perfect for tests, bots and load tests without a network.
 *
 * @example
 * ```ts
 * const server = new MemoryTransport();
 * server.onConnection((conn) => conn.onMessage((m) => conn.send(m)));
 * const client = server.connect({ user: 'bot1' });
 * client.send({ t: 'hello' });
 * ```
 */
export class MemoryTransport<Meta = Record<string, unknown>> implements ServerTransport<Meta> {
  private fns: ((c: Connection<Meta>) => void)[] = [];
  private conns = new Set<Connection<Meta>>();

  constructor(private opts: MemoryTransportOptions = {}) {}

  onConnection(fn: (conn: Connection<Meta>) => void): void {
    this.fns.push(fn);
  }

  /** Creates a client connection. `meta` is what the server sees after authenticating. */
  connect(meta: Meta): Connection<Record<string, unknown>> {
    const serverSide = new MemoryConnection<Meta>(meta, this.opts);
    const clientSide = new MemoryConnection<Record<string, unknown>>({}, this.opts);
    serverSide.peer = clientSide as MemoryConnection<unknown>;
    clientSide.peer = serverSide as MemoryConnection<unknown>;
    this.conns.add(serverSide);
    serverSide.onClose(() => this.conns.delete(serverSide));
    for (const fn of this.fns) fn(serverSide);
    return clientSide;
  }

  /** Number of open connections. */
  get size(): number {
    return this.conns.size;
  }

  async close(): Promise<void> {
    for (const c of [...this.conns]) c.close('server_shutdown');
  }
}
