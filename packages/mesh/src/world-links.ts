// Mesh2Play — developed by Serot.Dev — MIT License
import type { HubClient } from '@mesh2play/hub';
import type { ClientStatus, RtcPeerOptions, SendOptions, Signaler } from '@mesh2play/net';
import { Listeners } from '@mesh2play/net';
import { HubSignaler } from './hub-signaler';
import { PeerLinks } from './links';
import { Weave, type WeaveOptions, type WeaveRoute } from './weave/weave';

/** What `WorldLinks` needs from the hub: signalling (a `HubClient`). */
export type WorldHub = Pick<HubClient, 'announce' | 'poll' | 'signal'> & Partial<Pick<HubClient, 'leave' | 'status'>>;
/** WebRTC options for the links (`iceServers`…). */
export type WorldRtc = Omit<RtcPeerOptions, 'signaler' | 'remote' | 'initiator'>;

/** One signalling room as `WorldLinks` uses it: a signaller that joins, and the links made through it. */
export interface WorldRoom {
  signaler: Signaler & { start(): Promise<string[]>; stop(): void };
  links: Pick<PeerLinks, 'open' | 'send' | 'connect' | 'onMessage' | 'onStatus' | 'close'>;
}

/** Options for `WorldLinks`. */
export interface WorldLinksOptions {
  hub: WorldHub;
  /** This player's id (its device public key). */
  me: string;
  rtc?: WorldRtc;
  /** The signalling room of an area (default: the area's name itself, e.g. `eu-sector-12`). */
  roomOf?: (area: string) => string;
  /**
   * Who to connect to in a room, among those present (default: everyone, as in a small room). In a
   * world of sectors, a player connects to the area's hosts and a host to everyone.
   */
  targets?: (room: string, present: readonly string[]) => Iterable<string>;
  /** Whether this player greets newcomers in a room, polling every 2 s (hosts do; default: no). */
  greeter?: (room: string) => boolean;
  /**
   * A new room is joined after a random wait of up to this long (default 2,000 ms): when hundreds
   * of players arrive at once (a spawn point, a teleport, an event), their handshakes spread out
   * instead of hitting the hub together. The area being joined first, at start, waits none.
   */
  staggerMs?: number;
  /** A room no longer wanted is left this long after (default 10,000 ms), so a player walking along a border does not join and leave over and over. */
  lingerMs?: number;
  /** How often each room's presence is refreshed (default 15,000 ms). */
  refreshMs?: number;
  /** Options for the `Weave` underneath (`bridge`, `hubLane`, `failAfterMs`…). */
  weave?: Omit<WeaveOptions, 'links' | 'signaler' | 'me'>;
  /** Custom rooms (tests, other transports). Default: `HubSignaler` and `PeerLinks` over WebRTC. */
  createRoom?: (room: string, accept: (remote: string) => boolean) => WorldRoom;
  random?: () => number;
  now?: () => number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
}

/** A number in [0, 1) from the platform's random source: each player's own wait, not part of any simulation. */
const cryptoRandom = (): number => globalThis.crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

interface Joined {
  room: WorldRoom;
  present: string[];
  offs: (() => void)[];
}

/**
 * The connections of a player in a world of areas (sectors): it is in the room of its area and in
 * those of the areas it is close to, so a host it is about to move to is **already connected when it
 * crosses**, and switching host costs nothing. Every room shares one **Weave** underneath
 * (one set of keys, one set of carriers), so a player met in another room is not greeted again, and
 * the same surface as `PeerLinks` (`send`, `broadcast`, `onMessage`, `onStatus`, `open`) reaches
 * everyone it is connected to, in whichever room. New rooms are joined after a small random wait,
 * so a crowd arriving at once does not flood the hub, and rooms are left a little after they stop
 * being wanted.
 *
 * @example
 * ```ts
 * const world = new WorldLinks({ hub: edge, me, rtc: { iceServers }, targets: (room, present) => hostsOf(room, present) });
 * // every tick (or when the player moves): its sector and those within the ghost margin
 * world.want([grid.sectorOf(x, y), ...grid.ghostSectors(x, y, margin)].map(String));
 * world.send(hostOf(sector), input, { reliable: false });
 * world.onMessage((from, msg) => {});
 * ```
 */
export class WorldLinks {
  readonly weave: Weave;
  private readonly joined = new Map<string, Joined>();
  /** Rooms waiting to be joined (the stagger), and rooms waiting to be left (the linger). */
  private readonly joining = new Map<string, unknown>();
  private readonly leaving = new Map<string, unknown>();
  private wanted = new Set<string>();
  private readonly msgs = new Listeners<[string, unknown]>();
  private readonly statuses = new Listeners<[string, ClientStatus]>();
  private readonly signals = new Listeners<[unknown]>();
  private readonly linked = new Set<string>();
  /**
   * The room each peer is being linked in, from the moment the handshake starts. Checking only open
   * links let two rooms joined together each start a handshake with the same host.
   */
  private readonly claimed = new Map<string, string>();
  /** When joining a room last failed (full, refused): not tried again for 10 s, however often `want()` is called. */
  private readonly failed = new Map<string, number>();
  private readonly timer: unknown;
  private closed = false;
  private first = true;

  constructor(private readonly o: WorldLinksOptions) {
    // The rooms seen as one set of links and one signaller, under one Weave.
    const linked = this.linked;
    const links = {
      get open() {
        return [...linked].sort();
      },
      send: (peer: string, msg: unknown, opts?: SendOptions) => this.sendDirect(peer, msg, opts),
      connectAll: () => {}, // each room connects its own targets
      onMessage: (fn: (from: string, msg: unknown) => void) => this.msgs.add(fn),
      onStatus: (fn: (peer: string, s: ClientStatus) => void) => this.statuses.add(fn),
      close: () => {},
    } as unknown as PeerLinks;
    const signaler: Signaler = {
      send: (m) => {
        const to = (m as { to?: string }).to;
        for (const j of this.joined.values()) if (to && j.present.includes(to)) return j.room.signaler.send(m);
      },
      onMessage: (fn) => this.signals.add(fn),
    };
    this.weave = new Weave({
      ...o.weave,
      links,
      signaler,
      me: o.me,
    });
    this.timer = (o.setInterval ?? ((fn, ms) => setInterval(fn, ms)))(() => this.refresh(), o.refreshMs ?? 15_000);
    (this.timer as { unref?: () => void })?.unref?.();
  }

  /**
   * The areas this player should be connected to now: its own, and those it is close to (for example
   * `grid.ghostSectors(x, y, margin)`). Call it whenever the player moves; it only acts on changes.
   */
  want(areas: Iterable<string>): void {
    if (this.closed) return;
    const roomOf = this.o.roomOf ?? ((a: string) => a);
    const next = new Set([...areas].map(roomOf));
    this.wanted = next;
    for (const room of next) {
      const away = this.leaving.get(room);
      if (away !== undefined) {
        this.clear(away);
        this.leaving.delete(room);
      }
      if (this.joined.has(room) || this.joining.has(room)) continue;
      if (this.now() - (this.failed.get(room) ?? -Infinity) < 10_000) continue;
      // The first area is joined at once; the others after a random wait (a crowd spreads out).
      const wait = this.first ? 0 : Math.floor((this.o.random ?? cryptoRandom)() * (this.o.staggerMs ?? 2000));
      this.joining.set(room, this.later(() => void this.join(room), wait));
    }
    this.first = false;
    for (const room of [...this.joined.keys(), ...this.joining.keys()]) {
      if (next.has(room) || this.leaving.has(room)) continue;
      const pending = this.joining.get(room);
      if (pending !== undefined) {
        this.clear(pending);
        this.joining.delete(room);
        continue;
      }
      this.leaving.set(room, this.later(() => this.leave(room), this.o.lingerMs ?? 10_000));
    }
  }

  /** The rooms joined now. */
  get rooms(): string[] {
    return [...this.joined.keys()].sort();
  }

  /**
   * How many players this one reaches directly. A hint for this player's own use (for example, not to
   * offer itself as a host with none); to choose hosts, use what the others measure (`ping`, `rankHosts`),
   * since a candidate could claim anything about itself.
   */
  get directs(): number {
    return this.linked.size;
  }

  // ---- The PeerLinks surface, through Weave

  get open(): string[] {
    return this.weave.open;
  }
  get live(): string[] {
    return this.weave.live;
  }
  route(peer: string): WeaveRoute {
    return this.weave.route(peer);
  }
  send(peer: string, msg: unknown, opts?: SendOptions): boolean {
    return this.weave.send(peer, msg, opts);
  }
  broadcast(msg: unknown, opts?: SendOptions): number {
    return this.weave.broadcast(msg, opts);
  }
  onMessage(fn: (from: string, msg: unknown) => void): () => void {
    return this.weave.onMessage(fn);
  }
  onStatus(fn: (peer: string, status: ClientStatus) => void): () => void {
    return this.weave.onStatus(fn);
  }
  onRoute(fn: (peer: string, route: WeaveRoute) => void): () => void {
    return this.weave.onRoute(fn);
  }
  /** The round trip to `peer` by whichever way reaches it: what the players measure to candidate hosts, for `rankHosts`. */
  ping(peer: string, timeoutMs?: number): Promise<number | null> {
    return this.weave.ping(peer, timeoutMs);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    (this.o.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>)))(this.timer);
    for (const h of [...this.joining.values(), ...this.leaving.values()]) this.clear(h);
    for (const room of [...this.joined.keys()]) this.leave(room);
    this.weave.close();
  }

  // ---- Inside

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  private later(fn: () => void, ms: number): unknown {
    return (this.o.setTimeout ?? ((f, t) => setTimeout(f, t)))(fn, ms);
  }

  private clear(h: unknown): void {
    (this.o.clearTimeout ?? ((x) => clearTimeout(x as ReturnType<typeof setTimeout>)))(h);
  }

  private create(room: string): WorldRoom {
    // Never turn down a peer: it chose this room by the same rule as ours (`preferred`), and turning
    // it down while our old link with it was still closing left the two unlinked for half a minute.
    const accept = () => true;
    if (this.o.createRoom) return this.o.createRoom(room, accept);
    const signaler = new HubSignaler({ hub: this.o.hub as HubClient, room, peer: this.o.me, ...(this.o.greeter?.(room) ? { greeter: true, greeterPoll: 2000 } : {}) });
    return { signaler, links: new PeerLinks({ signaler, me: this.o.me, rtc: this.o.rtc ?? {}, accept }) };
  }

  private async join(room: string): Promise<void> {
    this.joining.delete(room);
    if (this.closed || !this.wanted.has(room) || this.joined.has(room)) return;
    const r = this.create(room);
    const j: Joined = { room: r, present: [], offs: [] };
    this.joined.set(room, j);
    j.offs.push(
      r.links.onMessage((from, msg) => this.msgs.emit(from, msg)),
      r.links.onStatus((peer, st) => {
        if (st === 'closed' && this.claimed.get(peer) === room) {
          this.claimed.delete(peer);
          this.relink();
          for (const other of this.joined.keys()) if (other !== room) this.connect(other); // linked elsewhere, if it is there
          return;
        }
        this.relink();
      }),
      r.signaler.onMessage((m) => this.signals.emit(m)),
    );
    try {
      j.present = (await r.signaler.start()).filter((p) => p !== this.o.me);
    } catch {
      this.failed.set(room, this.now());
      return this.leave(room); // full, or the hub refused: tried again after a while
    }
    if (this.joined.get(room) !== j) return;
    this.connect(room);
  }

  private leave(room: string): void {
    this.leaving.delete(room);
    const j = this.joined.get(room);
    if (!j) return;
    this.joined.delete(room);
    for (const [peer, r] of this.claimed) if (r === room) this.claimed.delete(peer);
    for (const off of j.offs) off();
    j.room.links.close();
    j.room.signaler.stop();
    this.relink();
    // Peers that were linked only there and are still present in another room: link them there.
    for (const other of this.joined.keys()) this.connect(other);
  }

  /** Connects this room's targets that are not linked in another room yet, and tells Weave who to reach. */
  private connect(room: string): void {
    const j = this.joined.get(room);
    if (!j) return;
    const targets = [...(this.o.targets?.(room, j.present) ?? j.present)].filter((p) => p !== this.o.me);
    for (const p of targets) {
      if (this.linkedIn(p, room) || this.preferred(p) !== room) continue;
      this.claimed.set(p, room);
      j.room.links.connect(p);
    }
    this.weave.connectAll(this.reachable());
  }

  /** Every peer this player means to reach, in every room. */
  private reachable(): string[] {
    const all = new Set<string>();
    for (const [room, j] of this.joined) for (const p of this.o.targets?.(room, j.present) ?? j.present) if (p !== this.o.me) all.add(p);
    for (const p of this.linked) all.add(p); // and those who connected to us (players of a host)
    return [...all];
  }

  /**
   * The room to link `peer` in: the first, by name, of this player's rooms where it is present. Both
   * sides apply the same rule, so they pick the same room without asking each other.
   */
  private preferred(peer: string): string | undefined {
    return [...this.joined].filter(([, j]) => j.present.includes(peer)).map(([r]) => r).sort()[0];
  }

  /** Whether `peer` has a link, open or being opened, in a room other than `room`. */
  private linkedIn(peer: string, room: string): boolean {
    const c = this.claimed.get(peer);
    if (c !== undefined && c !== room && this.joined.has(c)) return true;
    for (const [r, j] of this.joined) if (r !== room && j.room.links.open.includes(peer)) return true;
    return false;
  }

  /** Recomputes the union of open links and tells Weave of every change. */
  private relink(): void {
    const now = new Set<string>();
    for (const j of this.joined.values()) for (const p of j.room.links.open) now.add(p);
    const was = [...this.linked];
    this.linked.clear();
    for (const p of now) this.linked.add(p);
    for (const p of now) if (!was.includes(p)) this.statuses.emit(p, 'open');
    for (const p of was) if (!now.has(p)) this.statuses.emit(p, 'closed');
  }

  private sendDirect(peer: string, msg: unknown, opts?: SendOptions): boolean {
    for (const j of this.joined.values()) if (j.room.links.open.includes(peer)) return j.room.links.send(peer, msg, opts);
    return false;
  }

  private refresh(): void {
    for (const [room, j] of this.joined) {
      void j.room.signaler.start().then(
        (peers) => {
          if (this.joined.get(room) !== j) return;
          j.present = peers.filter((p) => p !== this.o.me);
          this.connect(room);
        },
        () => {},
      );
    }
  }
}

