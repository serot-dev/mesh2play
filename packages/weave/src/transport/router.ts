// Mesh2Play — developed by Serot.Dev — MIT License
import { TokenBucket } from './ratelimit';
import type { Connection } from './transport';

/** Why a message was dropped. */
export type RejectReason = 'malformed' | 'unknown_type' | 'invalid' | 'rate_limited' | 'handler_error';

/** Options for `MessageRouter`. */
export interface RouterOptions<Meta> {
  /** Field holding the message type (default `t`). */
  typeField?: string;
  /** Burst and max rate per connection (default 30 and 20/s). */
  burst?: number;
  perSecond?: number;
  /** Strikes before kicking (default 20). Every rejected message adds one. */
  maxStrikes?: number;
  /** Clock in ms for rate limiting (default `Date.now`). Pass the game clock for faster-than-real-time simulations. */
  now?: () => number;
  /** Called on every rejection (to log or detect cheaters). */
  onReject?: (conn: Connection<Meta>, reason: RejectReason, detail?: unknown) => void;
}

/** What checks a message: a Zod schema fits as it is, and so does anything with the same `safeParse`. */
export interface MessageSchema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false; error: { issues: unknown } };
}

interface Route<Meta> {
  schema: MessageSchema<unknown>;
  handler: (conn: Connection<Meta>, msg: never) => void;
  cost: number;
}

/**
 * Message router with validation and limits.
 *
 * Every client message is treated as hostile: its schema (Zod's, for one) checks
 * it before it reaches your code. Clients sending garbage or spamming accumulate strikes
 * and are kicked automatically.
 *
 * @example
 * ```ts
 * const router = new MessageRouter<{ playerId: number }>();
 * router.on('move', z.object({ t: z.literal('move'), dir: z.number().int().min(-1).max(7) }),
 *   (conn, msg) => game.setInput(conn.meta.playerId, msg.dir));
 * transport.onConnection((conn) => router.attach(conn));
 * ```
 */
export class MessageRouter<Meta = Record<string, unknown>> {
  private routes = new Map<string, Route<Meta>>();
  private readonly o: Required<Omit<RouterOptions<Meta>, 'onReject' | 'now'>> & Pick<RouterOptions<Meta>, 'onReject' | 'now'>;

  constructor(opts: RouterOptions<Meta> = {}) {
    this.o = { typeField: 't', burst: 30, perSecond: 20, maxStrikes: 20, ...opts };
  }

  /**
   * Registers a message type.
   * @param cost tokens it spends (make expensive actions cost more, e.g. global chat).
   */
  on<T>(
    type: string,
    schema: MessageSchema<T>,
    handler: (conn: Connection<Meta>, msg: T) => void,
    cost = 1,
  ): this {
    this.routes.set(type, { schema, handler: handler as Route<Meta>['handler'], cost });
    return this;
  }

  /** Hooks the router to a connection (each connection gets its own rate limit). */
  attach(conn: Connection<Meta>): void {
    const bucket = new TokenBucket(this.o.burst, this.o.perSecond, this.o.now);
    let strikes = 0;
    let since = (this.o.now ?? Date.now)();
    const reject = (reason: RejectReason, detail?: unknown) => {
      this.o.onReject?.(conn, reason, detail);
      // A bug in our own handler is not the player's fault: no strike.
      if (reason === 'handler_error') return;
      // Strikes count within a minute: an honest client open for hours, with a burst now and then,
      // used to collect them for ever and be disconnected in the end.
      const t = (this.o.now ?? Date.now)();
      if (t - since > 60_000) {
        strikes = 0;
        since = t;
      }
      if (++strikes >= this.o.maxStrikes) conn.close('too_many_violations');
    };
    conn.onMessage((raw) => this.dispatch(conn, raw, bucket, reject));
  }

  /** Processes one message (public so it can be used without `attach`, e.g. in tests). */
  dispatch(
    conn: Connection<Meta>,
    raw: unknown,
    bucket?: TokenBucket,
    reject: (r: RejectReason, d?: unknown) => void = (r, d) => this.o.onReject?.(conn, r, d),
  ): boolean {
    if (typeof raw !== 'object' || raw === null) return (reject('malformed'), false);
    const type = (raw as Record<string, unknown>)[this.o.typeField];
    const route = typeof type === 'string' ? this.routes.get(type) : undefined;
    if (!route) return (reject('unknown_type', type), false);
    if (bucket && !bucket.take(route.cost)) return (reject('rate_limited', type), false);
    const parsed = route.schema.safeParse(raw);
    if (!parsed.success) return (reject('invalid', parsed.error.issues), false);
    try {
      route.handler(conn, parsed.data as never);
    } catch (e) {
      reject('handler_error', e);
      return false;
    }
    return true;
  }
}
