// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `joinWorld`: one call for an online game. It signs in (or plays as a guest), syncs with the hub's
 * clock, and gives the game a world: its things declared by kind, rooms with seats, and every player
 * in charge of what it controls, so nobody waits for anybody.
 */
import { HubClock, type HubClient, type Revocation } from '@mesh2play/hub';
import { Mesh2Play, type StoreLike } from '@mesh2play/sdk';
import { VerifiedWorld, type Action, type AnyKind, type Links, type ThingView } from '@mesh2play/verified';
import { RoomsImpl, type LeaveReason, type Room, type RoomHost, type RoomImpl, type RoomOptions, type Rooms } from './rooms';
import { SeatedLinks } from './seats';
import { connectWeb, type Connect, type NatInfo, type RoomLinks, type Route } from './transport';

/** How to enter a room right away. */
export type RoomChoice =
  | { quick: { type: string; mode?: string } }
  | { join: string; as?: 'player' | 'spectator' }
  | { create: RoomOptions };

export interface JoinOptions {
  /** The anchor hub's address, or a session made with `Mesh2Play.create` (signed in or not). */
  hub: string | Mesh2Play;
  /** The rules version: matches only meet players of the same game and version. */
  game: { id: string; version: string };
  /** What each thing is, by name: `own`, `presence`. */
  things: Readonly<Record<string, AnyKind>>;
  /**
   * `guest`: plays as a guest when no session is stored (the default); `account`: needs a session
   * (signed in before, with the same `store`).
   */
  identity?: 'account' | 'guest';
  /** Where the session and device key are kept with a hub address (default `localStorage` in a browser). */
  store?: StoreLike;
  /** Enter a room at once. */
  room?: RoomChoice;
  /** Ticks per second (default 60). */
  hz?: number;
  /** Run the world on a timer (default true). With false, call `frame()` from the game's loop. */
  run?: boolean;
  /** How the players of a room reach each other (default: WebRTC with Weave and the hub's STUN). */
  connect?: Connect;
  /** Carry for other players and keep more neighbours on the game's mesh (default: on computers). */
  bridge?: boolean;
  /** Milliseconds without news before a player's things move as Echoes, and before it is gone. */
  silence?: number;
  dropAfter?: number;
  /**
   * Spawn this player's own things when it enters a room (default true). A game whose things exist
   * only in its matches (a race) says false and calls `match` when one starts.
   */
  spawn?: boolean;
  /** The clock (tests): the hub's time in ms. Default: the hub's clock, synced at once. */
  now?: () => number;
}

/** A presence kind: set this player's value, read the others'. */
export interface PresenceHandle<T> {
  set(value: T): void;
  readonly others: ReadonlyMap<string, T>;
}

/** One link as the `?net` readout shows it. */
export interface LinkReport {
  readonly peer: string;
  readonly route: Route;
  /** Round trip in ms, when measured. */
  readonly rtt?: number;
  /** Moved by an Echo: no news from it lately. */
  readonly echo: boolean;
}

/** How the world is doing: every link's way and round trip; nothing ever waits. */
export interface NetReport {
  readonly links: readonly LinkReport[];
  readonly waits: 0;
  readonly corrections: number;
  readonly sent: number;
  readonly received: number;
  /** This player's network (`probeNat`): null until known, or with a transport that does not tell. */
  readonly nat: NatInfo | null;
  /** How many neighbours it has on the game's mesh (0 with a transport that has none). */
  readonly neighbours: number;
}

export interface World {
  /** This player's key: its id in the mesh. */
  readonly me: string;
  readonly account: string;
  /** Accounts, saves, store and the rest of the hub (`Mesh2Play`). */
  readonly session: Mesh2Play;
  readonly hub: HubClient;
  /** The tick of the current match. */
  readonly tick: number;
  /** The room this player is in, if any. */
  readonly room: Room | null;
  readonly rooms: Rooms;
  /** The hub's time, ms: the same on every screen (to schedule a start). */
  now(): number;
  /** Input for this player's thing of that kind: applied at once, nobody waits. */
  move(input: unknown, kind?: string, name?: string): void;
  /** Where this player heads or whom it chases: its Echo uses it if it drops. */
  guide(value: unknown, kind?: string, name?: string): void;
  /** Does something to a player's thing; its owner applies it (to this player's own: here, next tick). */
  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string;
  /** Runs another thing for everybody (a bot), seen as `me/name`. */
  spawn(kind: string, name: string, state?: unknown): void;
  despawn(kind: string, name: string): void;
  /** The things of `kind` to draw, by id. */
  view<S>(kind: string): ReadonlyMap<string, ThingView<S>>;
  presence<T>(kind: string): PresenceHandle<T>;
  /**
   * Starts a new match in the room: every own thing spawns again (unless `spawn: false`) and tick 0
   * is `start` (the hub's time; default now). Every player calls it with the same `id` and `start`,
   * e.g. when a race begins. The others drop this player from the match before at once.
   */
  match(id: string, options?: { start?: number; config?: Readonly<Record<string, unknown>>; spawn?: boolean }): void;
  /** Runs the ticks that are due (the world's timer does it too). */
  frame(): void;
  /** A message to the room's players (or one of them): lobby state, chat, a vote. */
  send(msg: unknown, to?: string): void;
  /** The players in the room with a valid seat now. */
  readonly players: readonly string[];
  on(event: 'message', fn: (from: string, msg: unknown) => void): () => void;
  on(event: 'join', fn: (player: string) => void): () => void;
  on(event: 'leave', fn: (player: string, why: 'left' | 'kicked') => void): () => void;
  /**
   * Entered a room, or out of it (`why`): left, kicked, closed by staff, or `lapsed` (the signal was
   * gone longer than the room keeps a seat, and the place was taken meanwhile).
   */
  on(event: 'room', fn: (room: Room | null, why?: LeaveReason) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string, name: string) => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  /** The `?net` readout. */
  net(): NetReport;
  /** Leaves the room and stops the world. */
  leave(): Promise<void>;
}

const APP = 'm2p.m';
const SOLO: Links = { broadcast: () => 0, onMessage: () => () => {} };

type Handler = (...a: never[]) => void;
type Event = 'message' | 'join' | 'leave' | 'room' | 'affected' | 'tick';

class WorldImpl implements World, RoomHost {
  room: RoomImpl | null = null;
  readonly rooms: Rooms;
  private links: RoomLinks | null = null;
  private seated: SeatedLinks | null = null;
  private verified!: VerifiedWorld;
  private readonly fns = new Map<Event, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  private matchOffs: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private resync: ReturnType<typeof setInterval> | null = null;
  private stopped = false;
  private unhide: () => void = () => {};

  constructor(
    readonly session: Mesh2Play,
    readonly hub: HubClient,
    readonly me: string,
    readonly account: string,
    private readonly hubKey: string,
    private readonly clock: () => number,
    private readonly o: JoinOptions,
  ) {
    this.rooms = new RoomsImpl(this);
    this.match('solo', { spawn: o.spawn });
  }

  get tick(): number {
    return this.verified.tick;
  }

  get players(): readonly string[] {
    return this.seated ? [...this.seated.players.keys()] : [];
  }

  now(): number {
    return this.clock();
  }

  start(hubClock: HubClock | null): void {
    // Closing or reloading the page leaves the room at once: its place is free and room lists are right.
    const g = globalThis as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
    const hide = () => {
      if (!this.room) return;
      this.verified.leave(); // the others drop this player from the match at once
      void this.hub.leaveRoom(this.room.id).catch(() => {});
    };
    g.addEventListener?.('pagehide', hide);
    this.unhide = () => g.removeEventListener?.('pagehide', hide);
    if (this.o.run !== false) {
      this.timer = setInterval(() => this.frame(), 1000 / (this.o.hz ?? 60));
      (this.timer as { unref?: () => void }).unref?.();
    }
    // The hub's clock drifts from this device's: measured again every 5 minutes.
    if (hubClock) {
      this.resync = setInterval(() => void hubClock.sync().catch(() => {}), 300_000);
      (this.resync as { unref?: () => void }).unref?.();
    }
  }

  // ---------- the match ----------

  match(id: string, options: { start?: number; config?: Readonly<Record<string, unknown>>; spawn?: boolean } = {}): void {
    for (const off of this.matchOffs) off();
    this.verified?.leave(); // the others drop this player from the match before at once
    const spectator = this.room?.seat.as === 'spectator';
    this.verified = new VerifiedWorld({
      me: this.me,
      links: this.seated ?? SOLO,
      things: this.o.things,
      match: `${this.o.game.id}@${this.o.game.version}/${this.room?.id ?? 'solo'}/${id}`,
      hz: this.o.hz,
      now: this.clock,
      start: options.start,
      config: options.config,
      spawn: !spectator && options.spawn !== false,
      silence: this.o.silence,
      dropAfter: this.o.dropAfter,
    });
    this.matchOffs = [
      this.verified.on('affected', (a, kind, name) => this.emit('affected', a, kind, name)),
      this.verified.on('tick', (t) => this.emit('tick', t)),
    ];
  }

  frame(): void {
    if (!this.stopped) this.verified.frame();
  }

  move(input: unknown, kind?: string, name?: string): void {
    this.verified.move(input, kind, name);
  }

  guide(value: unknown, kind?: string, name?: string): void {
    this.verified.guide(value, kind, name);
  }

  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string {
    return this.verified.affect(player, action, data, kind, thing);
  }

  spawn(kind: string, name: string, state?: unknown): void {
    this.verified.spawn(kind, name, state);
  }

  despawn(kind: string, name: string): void {
    this.verified.despawn(kind, name);
  }

  view<S>(kind: string): ReadonlyMap<string, ThingView<S>> {
    return this.verified.view<S>(kind);
  }

  presence<T>(kind: string): PresenceHandle<T> {
    const verified = () => this.verified;
    return {
      set: (value: T) => verified().presence<T>(kind).set(value),
      get others() {
        return verified().presence<T>(kind).others;
      },
    };
  }

  // ---------- the room ----------

  send(msg: unknown, to?: string): void {
    if (!this.seated) return;
    if (to === undefined) this.seated.broadcast({ t: APP, m: msg });
    else this.seated.send(to, { t: APP, m: msg });
  }

  async entered(room: RoomImpl): Promise<void> {
    if (this.room) {
      const old = this.room;
      old.stop();
      this.leaveMesh();
      await this.hub.leaveRoom(old.id).catch(() => {});
    }
    this.room = room;
    const links = await (this.o.connect ?? connectWeb)({ hub: this.hub, room: room.id, me: this.me, game: this.o.game.id, ...(this.o.bridge !== undefined ? { bridge: this.o.bridge } : {}) });
    const seated = new SeatedLinks({ links, room: room.id, me: this.me, hubKey: this.hubKey, seat: () => room.seat, now: this.clock });
    this.links = links;
    this.seated = seated;
    this.offs.push(
      seated.onMessage((from, msg) => {
        const m = msg as { t?: unknown; m?: unknown };
        if (m && typeof m === 'object' && m.t === APP) this.emit('message', from, m.m);
      }),
      seated.on('join', (p) => this.emit('join', p)),
      seated.on('leave', (p, why) => this.emit('leave', p, why)),
      seated.on('revoked', (p) => this.verified.remove(p)),
      seated.on('kicked', () => room.kickedOut()),
    );
    for (const r of room.raw.revoked) seated.revoke(r, false);
    this.match('room', { spawn: this.o.spawn });
    this.emit('room', room);
  }

  left(room: RoomImpl, why: LeaveReason): void {
    if (this.room !== room) return;
    // Leaving on purpose: the others drop this player at once. The links stay open a moment so the
    // goodbye goes out before they close.
    if (why === 'left') this.verified.leave();
    this.leaveMesh(why === 'left' ? 500 : 0);
    this.room = null;
    this.match('solo', { spawn: this.o.spawn });
    this.emit('room', null, why);
  }

  revoked(r: Revocation): void {
    this.seated?.revoke(r);
  }

  changed(room: RoomImpl, asked: number): void {
    if (this.room === room) this.seated?.keep(new Set(room.members.map((m) => m.account)), asked);
  }

  renewed(): void {
    this.seated?.renewed();
  }

  private leaveMesh(lingerMs = 0): void {
    for (const off of this.offs.splice(0)) off();
    const { seated, links } = this;
    this.seated = null;
    this.links = null;
    const close = () => {
      seated?.close();
      links?.close();
    };
    if (lingerMs > 0) setTimeout(close, lingerMs);
    else close();
  }

  // ---------- the rest ----------

  on(event: Event, fn: Handler): () => void {
    let set = this.fns.get(event);
    if (!set) this.fns.set(event, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  private emit(event: Event, ...a: unknown[]): void {
    for (const fn of [...(this.fns.get(event) ?? [])]) (fn as (...x: unknown[]) => void)(...a);
  }

  net(): NetReport {
    const s = this.verified.stats();
    const silent = new Set<string>();
    for (const kind of Object.keys(this.o.things)) for (const v of this.verified.view(kind).values()) if (v.echo) silent.add(v.owner);
    return {
      links: (this.links?.peers ?? []).map((peer) => ({ peer, route: this.links!.route(peer), rtt: s.rtt.get(peer), echo: silent.has(peer) })),
      waits: 0,
      corrections: s.corrections,
      sent: s.sent,
      received: s.received,
      nat: this.links?.nat ?? null,
      neighbours: this.links?.neighbours?.length ?? 0,
    };
  }

  async leave(): Promise<void> {
    if (this.room) await this.room.leave();
    this.stopped = true;
    this.verified.dispose();
    if (this.timer) clearInterval(this.timer);
    if (this.resync) clearInterval(this.resync);
    this.unhide();
  }
}

/**
 * Joins a game's world: signs in (a stored session, or a guest), syncs with the hub's clock and
 * returns the world, in a room if `room` says so.
 *
 * @example
 * ```ts
 * const world = await joinWorld({
 *   hub: 'https://my-hub.example',
 *   game: { id: 'race', version: '1.0.0' },
 *   things: { runner },
 *   room: { quick: { type: 'race' } },
 * });
 * world.move({ right: true });
 * for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
 * ```
 */
export async function joinWorld(o: JoinOptions): Promise<World> {
  const session = typeof o.hub === 'string'
    ? await Mesh2Play.create({ hubUrl: o.hub, store: o.store ?? (globalThis as { localStorage?: StoreLike }).localStorage })
    : o.hub;
  const hub = session.hub;
  if (!hub) throw new Error('Mesh2Play: joinWorld needs a hub');
  if (!session.account) {
    if (o.identity === 'account') throw new Error('Mesh2Play: sign in first (identity: account)');
    await session.playAsGuest();
  }
  const me = (await session.deviceKey()).publicKey;
  let clock: HubClock | null = null;
  let now = o.now;
  if (!now) {
    const c = new HubClock(hub);
    await c.sync();
    clock = c;
    now = () => c.now();
  }
  const world = new WorldImpl(session, hub, me, session.account!.id, await hub.hubKey(), now, o);
  world.start(clock);
  if (o.room) {
    if ('quick' in o.room) await world.rooms.quick(o.room.quick);
    else if ('create' in o.room) await world.rooms.create(o.room.create);
    else {
      const r = await world.rooms.join(o.room.join, o.room.as);
      if ('ready' in r) await r.ready;
    }
  }
  return world;
}
