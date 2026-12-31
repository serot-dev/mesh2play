// Mesh2Play — developed by Serot.Dev — MIT License
import type { HubClient, HubStatusView } from '@mesh2play/hub';
import type { RtcSignal, Signaler } from '../transport/webrtc';

/** What signalling asks of the hub: a `HubClient`, or an edge hub that asks for the player (`EdgeSignals`). */
export type SignalHub = Pick<HubClient, 'announce' | 'leave' | 'signal' | 'poll' | 'status'>;

/** Options for `HubSignaler`. */
export interface HubSignalerOptions {
  hub: SignalHub;
  /** Signalling room (a region, a sector, a match…). */
  room: string;
  /** This node's registered public key. */
  peer: string;
  /** Poll interval while a handshake is in progress, in ms (default 300: connections open in about a second). */
  fastPoll?: number;
  /**
   * Poll interval when idle, in ms (default 25000). Each poll also keeps this
   * player present in the room (presence lasts 60 s), so keep it under 30 s.
   * This is what an idle player costs the hub: 2.4 requests per minute.
   */
  slowPoll?: number;
  /**
   * Greeters (players that carry for others: computers) poll every
   * `greeterPoll` ms when idle (default 5000), so a newcomer's first
   * connection opens within a few seconds; everyone else can poll slowly,
   * because once a player is in the mesh further introductions travel through
   * it (`SignalRelay`). A function decides by how many are in the room (`size`,
   * from the last `start()`; undefined on hubs that do not say): in a big room a
   * few greeters are enough (see `greets`).
   */
  greeter?: boolean | ((size: number | undefined) => boolean);
  greeterPoll?: number;
  /**
   * Long-poll wait in seconds (default 20). Hubs that support it hold each
   * poll until a signal arrives, so signals are delivered at once and an idle
   * player costs ~3 requests per minute. Older hubs simply answer at once and
   * the interval polling above is used.
   */
  longPoll?: number;
  /**
   * Ask the hub, in each poll, for the newest message waiting for this player (`onMail`), so a
   * `ChatInbox` reads only when there is news. Default false (one small query more per poll on
   * the PHP hub). Turn it on in the signaler of the room the player stays in, not in every one.
   */
  mailHints?: boolean;
  /**
   * The account is already playing on as many devices, or as many tabs of this device, as the
   * hub allows (`device_limit`, `tab_limit`), or the room is full (`room_full`: this player's
   * presence lapsed, a sleeping tab, and others took the places): polling stops. Tell the player;
   * `start()` again to retry. (`start()` itself throws the same `HubError`.)
   */
  onLimit?: (code: 'device_limit' | 'tab_limit' | 'room_full') => void;
  /**
   * Maintenance, a notice for everyone or a new client version: called once when polling starts
   * and again whenever the server's status changes (polls carry its revision, so this costs one
   * request per change). In maintenance the hub refuses this player; polling slows down and goes
   * on, so play resumes by itself when maintenance ends.
   */
  onStatus?: (status: HubStatusView) => void;
  /** Timer functions (injectable for tests). */
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/**
 * WebRTC signalling through the hub's HTTP API, so the hub can be plain PHP
 * on shared hosting (no WebSocket server). Polls fast only while a handshake
 * is in progress and backs off when idle: an idle player costs the hub 2.4
 * requests per minute, a greeter 12. Once players are connected, further
 * introductions travel through the mesh itself (`SignalRelay`).
 */
export class HubSignaler implements Signaler {
  private readonly listeners = new Set<(msg: unknown) => void>();
  private readonly mailFns = new Set<(latest: number) => void>();
  private mail = -1;
  private statusRev = -1;
  private inMaintenance = false;
  private cursor = 0;
  private timer: unknown = null;
  private hotUntil = 0;
  private stopped = false;
  /** Announced in the room (and not taken out since): `stop()` then tells the hub it leaves. */
  private inRoom = false;
  private readonly st: (fn: () => void, ms: number) => unknown;
  private readonly ct: (h: unknown) => void;

  constructor(private readonly o: HubSignalerOptions) {
    this.st = o.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.ct = o.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  private info = '';
  private readonly seen = new Map<string, string>();
  private roomSize: number | undefined;

  /** How many are in the room (this player too), from the last `start()`; undefined on hubs that do not say. */
  get size(): number | undefined {
    return this.roomSize;
  }

  /** Whether this player greets now (polls every `greeterPoll` when idle). */
  get greeting(): boolean {
    const g = this.o.greeter;
    return typeof g === 'function' ? g(this.roomSize) : !!g;
  }

  /**
   * The public part of each player's note, from the last `start()` (`publicNote`: device, network,
   * place on the Netmap), on hubs that give it; empty on older hubs.
   */
  get notes(): ReadonlyMap<string, string> {
    return this.seen;
  }

  /**
   * A short note on this player's device and connections (`describeConnections`), sent with the
   * presence from now on: the hub shows it to staff only (`GET /v1/admin/online`). Ignored if it
   * is not in that format (letters, digits and `=;.,-`, up to 120 characters).
   */
  setInfo(info: string): void {
    if (/^[\w=;.,-]{0,120}$/.test(info)) this.info = info;
  }

  /** A poll loop is running (one per signaller, however often `start` is called). */
  private polling = false;
  /** The id of the last message delivered: none is ever delivered twice. */
  private delivered = 0;

  /**
   * Announces presence and starts polling. Returns peers already in the room. Calling it again (to
   * refresh presence and ask who is in the room) announces again but never starts a second poll
   * loop: two loops read the same messages and delivered each one twice, so a WebRTC handshake
   * got its offer and answer again and broke.
   */
  async start(): Promise<string[]> {
    this.stopped = false;
    const { peers, notes, n } = await (this.info ? this.o.hub.announce(this.o.room, this.o.peer, this.info) : this.o.hub.announce(this.o.room, this.o.peer));
    if (this.stopped) {
      // `stop()` came while this was on its way: it leaves now that it is in.
      void (this.o.hub as Partial<SignalHub>).leave?.(this.o.room, this.o.peer).catch(() => {});
      return peers;
    }
    this.inRoom = true;
    this.roomSize = typeof n === 'number' && Number.isFinite(n) && n >= 1 ? n : undefined;
    this.seen.clear();
    if (Array.isArray(notes)) peers.forEach((p, i) => typeof notes[i] === 'string' && this.seen.set(p, notes[i]));
    if (!this.polling) {
      this.polling = true;
      this.schedule(0);
    }
    return peers;
  }

  /**
   * Stops polling and takes this player out of the room at once (best effort), so its place is free
   * and the room's player count is right straight away.
   */
  stop(): void {
    this.stopped = true;
    this.polling = false;
    this.waiting = false;
    this.carry(null);
    this.carrier?.carry(null);
    if (this.timer !== null) this.ct(this.timer);
    // (A stand-in hub in a test may have no `leave`.)
    const hub = this.o.hub as Partial<SignalHub>;
    if (this.inRoom && typeof hub.leave === 'function') void hub.leave(this.o.room, this.o.peer).catch(() => {});
    this.inRoom = false;
  }

  send(msg: RtcSignal): void {
    this.heat();
    void this.o.hub.signal(this.o.room, this.o.peer, msg.to, JSON.stringify({ ...msg, from: this.o.peer })).catch(() => {});
  }

  onMessage(fn: (msg: unknown) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Called when the hub has a newer message for this player (to it, its guild or its party):
   * the polls the player makes anyway carry the hint, so `ChatInbox` fetches only when needed.
   */
  onMail(fn: (latest: number) => void): () => void {
    this.mailFns.add(fn);
    return () => this.mailFns.delete(fn);
  }

  /** Whether the hub answered as a long-poll last time. */
  private held = false;
  /** Another room's signaller this one polls for too (`carry`). */
  private carried: HubSignaler | null = null;
  /** The signaller that polls for this one (`carry`), and whether its last poll did. */
  private carrier: HubSignaler | null = null;
  private covered = false;

  /**
   * Polls for `other` too: another room of this player on the same hub (a `joinWorld` player's mesh
   * and its scene), in this one's polls, so the hub gets one request instead of two (`also`). While
   * those polls cover it and it is idle, `other` does not poll by itself; it does while a handshake
   * of its own is on, and whenever the hub did not take both rooms (a hub from before 0.5, or a room
   * the player is not in yet). `null` stops; so does `stop()` on either.
   */
  carry(other: HubSignaler | null): void {
    if (this.carried === other) return;
    if (this.carried) {
      this.carried.carrier = null;
      this.carried.covered = false;
    }
    this.carried = null;
    if (!other || other === this || other.o.hub !== this.o.hub) return;
    other.carrier?.carry(null);
    this.carried = other;
    other.carrier = this;
  }

  /** Polls once now (also used by tests). `wait` = seconds the hub may hold it. */
  async pollNow(wait = 0): Promise<number> {
    const c = this.carried && !this.carried.stopped && this.carried.inRoom ? this.carried : null;
    const r = await this.o.hub.poll(this.o.room, this.o.peer, this.cursor, wait, { mail: this.o.mailHints, ...(this.info ? { info: this.info } : {}), ...(c ? { also: c.o.room } : {}) });
    // The hub polled both rooms: the other is covered until a poll says otherwise.
    const both = c !== null && r.also === true;
    if (this.carried) this.carried.covered = both;
    this.held = wait > 0 && r.longPoll === true;
    this.inMaintenance = false;
    if (typeof r.st === 'number' && r.st !== this.statusRev) void this.refreshStatus(r.st);
    if (typeof r.mail === 'number' && r.mail > this.mail) {
      this.mail = r.mail;
      for (const fn of this.mailFns) fn(r.mail);
    }
    // Never backwards (an older answer arriving late), and never a message twice (polls that
    // overlap read the same ones).
    this.cursor = Math.max(this.cursor, r.cursor);
    let mine = 0;
    for (const m of r.messages) {
      if (both && m.room === c.o.room) c.deliver(m);
      else if (!both || m.room === undefined || m.room === this.o.room) {
        this.deliver(m);
        mine++;
      }
    }
    return mine;
  }

  /** One message from the hub, to the listeners (never one twice). */
  private deliver(m: { id: number; from: string; data: string }): void {
    if (typeof m.id === 'number') {
      if (m.id <= this.delivered) return;
      this.delivered = m.id;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(m.data);
    } catch {
      return;
    }
    // The hub guarantees `from`; never trust the sender's claim.
    if (parsed && typeof parsed === 'object') (parsed as RtcSignal).from = m.from;
    this.heat();
    for (const fn of this.listeners) fn(parsed);
  }

  private async refreshStatus(rev?: number): Promise<void> {
    if (!this.o.onStatus) return;
    try {
      const s = await this.o.hub.status();
      if (rev !== undefined && s.rev < rev) return;
      if (s.rev === this.statusRev && rev !== undefined) return;
      this.statusRev = s.rev;
      try {
        this.o.onStatus(s);
      } catch {
        /* the game's handler failed: not the signaller's business, and never an unhandled rejection */
      }
    } catch {
      /* the next poll tries again */
    }
  }

  /** Polls failed in a row (reset by a good one). */
  private failures = 0;

  /** A poll is waiting for its timer (not running): `heat()` may bring it forward. */
  private waiting = false;
  /** When the waiting poll is due (ms since epoch). */
  private dueAt = 0;

  /**
   * Polls fast for the next 15 s, starting now: a player who has just sent a signal expects an
   * answer. A slow poll already waiting (25 s when idle) is brought forward; it used to sleep on,
   * so the answer to an offer arrived only when it woke, after the link had given up (20 s).
   */
  private heat(): void {
    this.hotUntil = Date.now() + 15_000;
    const fast = this.o.fastPoll ?? 300;
    if (this.waiting && !this.stopped && this.dueAt - Date.now() > fast) {
      this.ct(this.timer);
      this.schedule(fast);
    }
  }

  private schedule(ms: number): void {
    if (this.stopped) {
      this.polling = false;
      return;
    }
    this.waiting = true;
    this.dueAt = Date.now() + ms;
    this.timer = this.st(async () => {
      this.waiting = false;
      // Covered by another room's polls and idle: nothing to ask the hub (a send brings it back).
      if (this.carrier && this.covered && Date.now() >= this.hotUntil) return this.schedule(this.o.slowPoll ?? 25_000);
      try {
        await this.pollNow(this.o.longPoll ?? 20);
        this.failures = 0;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'device_limit' || code === 'tab_limit' || code === 'room_full') {
          this.stopped = true; // retrying would only be refused again
          // The loop ends here: `start()` must be able to begin a new one. It stayed marked as
          // running, so the retry announced but never polled again (no signal ever arrived).
          this.polling = false;
          this.inRoom = code !== 'room_full' && this.inRoom; // out of the room: nothing to leave
          this.o.onLimit?.(code);
          return;
        }
        if (code === 'maintenance') {
          if (!this.inMaintenance) {
            this.inMaintenance = true;
            await this.refreshStatus();
            this.statusRev = -2; // the first good poll after it reports the status again
          }
          return this.schedule(this.o.slowPoll ?? 25_000);
        }
        // Hub down, rate-limited or unreachable: back off (1, 2, 4… s, up to the idle pace) with
        // jitter, so thousands of players neither hammer it nor all come back in the same second.
        this.failures++;
        const slow = this.o.slowPoll ?? 25_000;
        // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
        return this.schedule(Math.min(slow, 1000 * 2 ** (this.failures - 1)) * (0.5 + Math.random() / 2));
      }
      if (this.held) return this.schedule(0); // the hub waited for us: ask again right away
      // Idle, at the pace of the faster of this room and the one it carries.
      const idle = (s: HubSignaler) => (s.greeting ? (s.o.greeterPoll ?? 5000) : (s.o.slowPoll ?? 25_000));
      const c = this.carried && !this.carried.stopped ? this.carried : null;
      this.schedule(Date.now() < this.hotUntil ? (this.o.fastPoll ?? 300) : Math.min(idle(this), c ? idle(c) : Infinity));
    }, ms);
  }
}

/** Greeters wanted in a room at once, about: enough for newcomers' first links to open in seconds. */
const GREETERS = 16;
/** A room this small: everyone in it greets. */
const SMALL_ROOM = 24;

/**
 * Whether `me` greets in a room of `size` players (`HubSignaler`'s `greeter`): everyone in a small
 * room (or when the hub does not say); in a bigger one about 16 of its computers, the same ones for
 * an hour (then others take their turn), never a phone. Each greeter costs the hub a poll every few
 * seconds on hubs without long-poll: 2000 players all greeting were about 1,000 requests a second.
 */
export function greets(me: string, room: string, size: number | undefined, computer: boolean, now = Date.now()): boolean {
  if (size === undefined || size <= SMALL_ROOM) return true;
  if (!computer) return false;
  let h = 2166136261;
  for (const ch of `${me}|${room}|${Math.floor(now / 3_600_000)}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  // Mixed (a change in the hour changes every bit): another set of greeters each hour.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  // Computers are often half of a big room or fewer: twice the share, so about 16 greet.
  return h / 2 ** 32 < Math.min(1, (2 * GREETERS) / size);
}
