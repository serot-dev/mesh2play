// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * `joinWorld`: one call for an online game. It signs in (or plays as a guest), syncs with the hub's
 * clock and puts the player in the game's world: linked with the game's players from the start,
 * in a room with seats when it enters one, and otherwise in the open world with the players near
 * it. Every player is in charge of what it controls, so nobody waits for anybody.
 */
import { HubClock, type HubClient, type Revocation } from '@mesh2play/hub';
import { Areas, canCarry } from '@mesh2play/mesh';
import { Mesh2Play, type StoreLike } from '@mesh2play/sdk';
import { signValue, verifyValue } from '@mesh2play/trust';
import { VerifiedWorld, type Action, type AnyKind, type Links, type OwnSpec, type ThingView } from '@mesh2play/verified';
import { RoomsImpl, type LeaveReason, type Room, type RoomHost, type RoomImpl, type RoomOptions, type Rooms } from './rooms';
import { SeatedLinks } from './seats';
import { connectWeb, type Connect, type GameLinks, type NatInfo, type Route } from './transport';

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
  /**
   * How far this player sees in the open world, in the units of its things' `position`. With it,
   * and an `own` kind with `position`, a player out of any room is in the game's open world: it
   * links with the players near it and sees their things. `World.sight` changes it (a scope).
   */
  sight?: number;
  /** In a crowd, the most players it sees at once: the nearest, and whom it focuses or deals with (default 16 on computers, 10 on phones). */
  crowd?: number;
  /** Ticks per second (default 60). */
  hz?: number;
  /** Run the world on a timer (default true). With false, call `frame()` from the game's loop. */
  run?: boolean;
  /** How the game's players reach each other (default: WebRTC with Weave and the hub's STUN). */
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
  /** How many players it sees in the open world (0 elsewhere). */
  readonly nearby: number;
  /** How many more it sees in the crowd, through its neighbours (`World.crowd`). */
  readonly crowd: number;
}

/** A player in sight beyond those seen closely, as the neighbours see it (`World.crowd`). */
export interface CrowdView {
  readonly id: string;
  /** Where it is now: the last place told, moved on by its speed (for a second at most). */
  readonly place: { readonly x: number; readonly y: number };
  /** What the game shows of it from afar (`far` in its kind), if the kind says. */
  readonly look: unknown;
  /** Milliseconds since a neighbour told of it. */
  readonly age: number;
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
  /** Where it plays: in a room, in the open world (`world`), or `alone`. */
  readonly scene: 'room' | 'world' | 'alone';
  /** The hub's time, ms: the same on every screen (to schedule a start). */
  now(): number;
  /** Input for this player's thing of that kind: applied at once, nobody waits. */
  move(input: unknown, kind?: string, name?: string): void;
  /** Where this player heads or whom it chases: its Echo uses it if it drops. */
  guide(value: unknown, kind?: string, name?: string): void;
  /**
   * Does something to a player's thing; its owner applies it (to this player's own: here, next
   * tick). It carries the thing's tick as this screen showed it (`Action.seen`): a shot is checked
   * against where the target was when the shooter saw it.
   */
  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string;
  /**
   * Does something to every thing within `radius` of `center` (an explosion, an aura): each owner
   * applies it to its things that were inside at this tick, this player's own ones too. In the
   * open world it is carried one step past this player's links, signed so nobody can forge it.
   */
  affectArea(center: { readonly x: number; readonly y: number }, radius: number, action: string, data: unknown, kind?: string): string;
  /**
   * The players in sight beyond those seen closely (`players`): in a crowd, the rest, as the
   * neighbours see them about twice a second. Draw them lighter; to act on one, act or `focus`:
   * it comes near within half a second.
   */
  crowd(): ReadonlyMap<string, CrowdView>;
  /** How far this player sees in the open world, from now on (a scope, a tower). */
  sight(distance: number): void;
  /** Players to get at full rate besides the nearest (whom it aims at, its team). The rest come less often. */
  focus(players: readonly string[]): void;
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
  /** A message to the room's players, or to the players that see this one in the open world (or to one player): chat, a vote. */
  send(msg: unknown, to?: string): void;
  /** The players in the room with a valid seat now, or those this one sees in the open world. */
  readonly players: readonly string[];
  on(event: 'message', fn: (from: string, msg: unknown) => void): () => void;
  /** A player is here: seated in the room, or come into sight in the open world. */
  on(event: 'join', fn: (player: string) => void): () => void;
  /** A player is no longer here: it left, was kicked, or went out of sight in the open world (`far`). */
  on(event: 'leave', fn: (player: string, why: 'left' | 'kicked' | 'far') => void): () => void;
  /**
   * Entered a room, or out of it (`why`): left, kicked, closed by staff, or `lapsed` (the signal was
   * gone longer than the room keeps a seat, and the place was taken meanwhile).
   */
  on(event: 'room', fn: (room: Room | null, why?: LeaveReason) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string, name: string) => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  /** The `?net` readout. */
  net(): NetReport;
  /** Leaves the room or the open world, and stops. */
  leave(): Promise<void>;
}

const APP = 'm2p.m';
const SOLO: Links = { broadcast: () => 0, onMessage: () => () => {} };
/** The open world's tick 0 is the hub clock's 0: the same tick for every player, whenever it came. */
const WORLD_EPOCH = 0;
/** A player that looks elsewhere gets one update of each thing every 200 ms at most. */
const LOW_MS = 200;
/** A room with more seats than this plays by areas, when the game has places and a sight (a battle royale). */
const BIG_ROOM = 16;
/** The crowd's messages: what a player sees, told to those that see it; actions carried for others. */
const CROWD = 'm2p.c';
/** Twice a second, to the 12 nearest players that see it, the 24 it sees nearest to each of them. */
const CROWD_MS = 500;
const CROWD_TO = 12;
const CROWD_MOST = 24;
/** A player told of is kept 1.5 s, and moved on by its speed for 1 s at most. */
const CROWD_KEEP = 1500;
const ZERO = { x: 0, y: 0 };
const r2 = (n: number) => Math.round(n * 100) / 100;
type Msg = Record<string, unknown>;
const isMsg = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

type Handler = (...a: never[]) => void;
type Event = 'message' | 'join' | 'leave' | 'room' | 'affected' | 'tick';

class WorldImpl implements World, RoomHost {
  room: RoomImpl | null = null;
  readonly rooms: Rooms;
  scene: 'room' | 'world' | 'alone' = 'alone';
  private seated: SeatedLinks | null = null;
  private verified!: VerifiedWorld;
  /** The open world's areas, when the game has one (an `own` kind with `position`, and a sight). */
  private readonly areas: Areas;
  private readonly placeKind: string | undefined;
  private range: number;
  private areaAt = -Infinity;
  /** When each watcher that looks elsewhere last got an update of each thing. */
  private readonly lowAt = new Map<string, number>();
  private readonly worldFns = new Set<(from: string, msg: unknown) => void>();
  /** The room this player is in plays by areas (a big room). */
  private big = false;
  /** Players announced as here (`join`) in the open world or a big room: in sight, and seated in a room. */
  private readonly announced = new Set<string>();
  /** This player's place, as last given to the areas. */
  private here: { x: number; y: number } | null = null;
  private crowdAt = -Infinity;
  /** The crowd told by the neighbours: who, where, how fast, its look, when and by whom. */
  private readonly crowdSeen = new Map<string, { p: { x: number; y: number }; v: { x: number; y: number }; look: unknown; at: number; via: string }>();
  /** Short ids, per player told (this player's) and per player telling (theirs): a key is 64 characters. */
  private readonly tellIds = new Map<string, { ids: Map<string, number>; next: number; since: number; at: number }>();
  private readonly heardIds = new Map<string, Map<number, string>>();
  /** Area actions already carried on, and actions carried for each player this second. */
  private readonly relayed = new Set<string>();
  private readonly carried = new Map<string, { at: number; n: number }>();
  /** A big room's links for the match: to the seated players that see this one, the rest less often. */
  private readonly bigLinks: Links = {
    broadcast: (msg, o) => this.toWatchers(msg, o),
    send: (peer, msg, o) => this.seated?.send(peer, msg, o) || this.carry(peer, msg),
    onMessage: (fn) => this.seated?.onMessage(fn) ?? (() => {}),
  };
  /** The open world's links for the match: to whoever sees this player, the rest less often. */
  private readonly openLinks: Links = {
    broadcast: (msg, o) => this.toWatchers(msg, o),
    send: (peer, msg, o) => this.links.send(peer, msg, o) || this.carry(peer, msg),
    onMessage: (fn) => {
      this.worldFns.add(fn);
      return () => this.worldFns.delete(fn);
    },
  };
  private readonly fns = new Map<Event, Set<Handler>>();
  private readonly offs: (() => void)[] = [];
  private matchOffs: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private resync: ReturnType<typeof setInterval> | null = null;
  /** Counts moves between scenes: a move that finishes after a newer one started gives way. */
  private moves = 0;
  private stopped = false;
  private unhide: () => void = () => {};

  constructor(
    readonly session: Mesh2Play,
    readonly hub: HubClient,
    readonly me: string,
    readonly account: string,
    private readonly hubKey: string,
    /** This device's secret key: it signs the actions others may carry. */
    private readonly secret: string,
    private readonly clock: () => number,
    private readonly links: GameLinks,
    private readonly o: JoinOptions,
  ) {
    this.rooms = new RoomsImpl(this);
    this.placeKind = Object.keys(o.things).find((k) => {
      const kind = o.things[k]!;
      return kind.kind === 'own' && typeof (kind.spec as OwnSpec<unknown, unknown>).position === 'function';
    });
    this.range = o.sight !== undefined && Number.isFinite(o.sight) && o.sight >= 0 ? o.sight : 0;
    this.areas = new Areas({
      me,
      links: { send: (p, m, x) => links.send(p, m, x), connect: (p) => links.connect(p), release: (p) => links.release(p) },
      contacts: () => links.contacts,
      most: o.crowd ?? (canCarry() ? 16 : 10),
      now: clock,
    });
    this.areas.onSight((p, seen, why) => {
      if (seen) return this.announce(p);
      this.verified.forget(p); // out of sight: gone at once, not drawn as an Echo
      if (this.announced.delete(p)) this.emit('leave', p, why === 'left' ? 'left' : 'far');
    });
    links.onMessage((from, msg) => this.fromNet(from, msg));
    this.match('solo', { spawn: o.spawn });
  }

  get tick(): number {
    return this.verified.tick;
  }

  get players(): readonly string[] {
    if (this.seated && !this.big) return [...this.seated.players.keys()];
    return this.byAreas ? [...this.announced].sort() : [];
  }

  /** In the open world or a big room: each player links with those near it. */
  private get byAreas(): boolean {
    return this.scene === 'world' || this.big;
  }

  /** A player in sight (and, in a room, seated) is here. */
  private announce(p: string): void {
    if (this.announced.has(p) || (this.big && !this.seated?.players.has(p))) return;
    this.announced.add(p);
    this.emit('join', p);
  }

  now(): number {
    return this.clock();
  }

  start(hubClock: HubClock | null): void {
    // Closing or reloading the page leaves at once: the room's place is free, the neighbours know.
    const g = globalThis as { addEventListener?: (t: string, f: () => void) => void; removeEventListener?: (t: string, f: () => void) => void };
    const hide = () => {
      if (this.room) {
        this.verified.leave(); // the others drop this player from the match at once
        if (this.big) this.areas.leave();
        void this.hub.leaveRoom(this.room.id).catch(() => {});
      } else this.leaveWorld();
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
    const where = this.room ? this.room.id : this.scene === 'world' ? 'world' : 'solo';
    this.verified = new VerifiedWorld({
      me: this.me,
      links: this.big ? this.bigLinks : (this.seated ?? (this.scene === 'world' ? this.openLinks : SOLO)),
      things: this.o.things,
      match: `${this.o.game.id}@${this.o.game.version}/${where}/${id}`,
      hz: this.o.hz,
      now: this.clock,
      start: options.start,
      config: options.config,
      spawn: !spectator && options.spawn !== false,
      silence: this.o.silence,
      dropAfter: this.o.dropAfter,
      sign: (v) => signValue(this.secret, v),
      verify: (by, v, sig) => {
        try {
          return verifyValue(by, v, sig);
        } catch {
          return false; // not a key
        }
      },
    });
    this.matchOffs = [
      this.verified.on('affected', (a, kind, name) => {
        this.areas.touch(a.by); // whoever hits this player is looked at for a while
        this.emit('affected', a, kind, name);
      }),
      this.verified.on('tick', (t) => this.emit('tick', t)),
    ];
  }

  frame(): void {
    if (this.stopped) return;
    this.verified.frame();
    if (!this.byAreas) return;
    this.placeHere();
    const now = this.clock();
    if (now - this.areaAt < 100) return;
    this.areaAt = now;
    this.areas.tick();
    if (this.lowAt.size > 512) this.lowAt.clear();
    this.tellCrowd(now);
  }

  move(input: unknown, kind?: string, name?: string): void {
    this.verified.move(input, kind, name);
  }

  guide(value: unknown, kind?: string, name?: string): void {
    this.verified.guide(value, kind, name);
  }

  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string {
    if (player !== this.me) this.areas.touch(player); // looked at a while: it comes near
    return this.verified.affect(player, action, data, kind, thing);
  }

  affectArea(center: { readonly x: number; readonly y: number }, radius: number, action: string, data: unknown, kind?: string): string {
    return this.verified.affectArea(center, radius, action, data, kind);
  }

  crowd(): ReadonlyMap<string, CrowdView> {
    const out = new Map<string, CrowdView>();
    if (!this.byAreas) return out;
    const now = this.clock();
    for (const [id, c] of [...this.crowdSeen]) {
      const age = now - c.at;
      if (age > CROWD_KEEP) {
        this.crowdSeen.delete(id);
        continue;
      }
      if (this.announced.has(id)) continue; // seen closely
      const t = Math.min(age, 1000) / 1000;
      const place = { x: c.p.x + c.v.x * t, y: c.p.y + c.v.y * t };
      if (this.here && Math.hypot(place.x - this.here.x, place.y - this.here.y) > this.range * 1.1) continue;
      out.set(id, { id, place, look: c.look, age });
    }
    return out;
  }

  sight(distance: number): void {
    if (!Number.isFinite(distance) || distance < 0) return;
    const before = this.range;
    this.range = distance;
    if (before === 0 && distance > 0 && this.scene === 'alone' && !this.room) void this.roam();
  }

  focus(players: readonly string[]): void {
    this.areas.focus(players);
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

  send(msg: unknown, to?: string): void {
    const body = { t: APP, m: msg };
    if (this.seated && !this.big) {
      if (to === undefined) this.seated.broadcast(body);
      else this.seated.send(to, body);
    } else if (this.byAreas) {
      if (to === undefined) this.toWatchers(body, { reliable: true });
      else this.links.send(to, body);
    }
  }

  // ---------- the open world ----------

  /** Into the open world, if the game has one (things with a place, and a sight). */
  async roam(): Promise<void> {
    if (!this.placeKind || !(this.range > 0) || this.stopped || this.room) return;
    const seq = ++this.moves;
    await this.links.enter('world');
    if (seq !== this.moves || this.stopped) return;
    this.scene = 'world';
    this.match('world', { spawn: this.o.spawn, start: WORLD_EPOCH });
    this.placeHere();
  }

  private placeHere(): void {
    if (!this.placeKind) return;
    const state = this.verified.mine(this.placeKind);
    if (state === undefined) return;
    const p = (this.o.things[this.placeKind]!.spec as OwnSpec<unknown, unknown>).position!(state);
    this.here = { x: p.x, y: p.y };
    this.areas.place(this.here, this.range);
  }

  // ---------- the crowd ----------

  /**
   * Twice a second, to the nearest players that see this one: the players it sees (first hand, from
   * their owners), those within each one's sight, with short ids.
   */
  private tellCrowd(now: number): void {
    if (now - this.crowdAt < CROWD_MS || !this.placeKind || !this.here) return;
    this.crowdAt = now;
    const spec = this.o.things[this.placeKind]!.spec as OwnSpec<unknown, unknown>;
    const seen: { id: string; p: { x: number; y: number }; v: { x: number; y: number }; look: unknown }[] = [];
    for (const v of this.verified.view(this.placeKind).values()) {
      if (v.owner === this.me || v.name !== '' || v.echo || !this.announced.has(v.owner)) continue;
      seen.push({ id: v.owner, p: spec.position!(v.state), v: this.areas.where(v.owner)?.speed ?? ZERO, look: spec.far?.(v.state) });
    }
    const here = this.here;
    const watchers = this.areas
      .audience()
      .map((w) => ({ id: w.id, at: this.areas.where(w.id) }))
      .filter((w): w is { id: string; at: NonNullable<typeof w.at> } => !!w.at && (!this.big || !!this.seated?.players.has(w.id)))
      .sort((a, b) => Math.hypot(a.at.place.x - here.x, a.at.place.y - here.y) - Math.hypot(b.at.place.x - here.x, b.at.place.y - here.y))
      .slice(0, CROWD_TO);
    for (const [id, book] of [...this.tellIds]) if (now - book.at > 30_000) this.tellIds.delete(id);
    if (!seen.length) return;
    for (const w of watchers) {
      const far = (e: { p: { x: number; y: number } }) => Math.hypot(e.p.x - w.at.place.x, e.p.y - w.at.place.y);
      const list = seen.filter((e) => e.id !== w.id && far(e) <= w.at.sight * 1.1).sort((a, b) => far(a) - far(b)).slice(0, CROWD_MOST);
      if (!list.length) continue;
      let book = this.tellIds.get(w.id);
      // Every 10 s the short ids start again: a player that came back has none of them.
      const fresh = !book || now - book.since > 10_000 || book.next > 4000;
      if (fresh) this.tellIds.set(w.id, (book = { ids: new Map(), next: 0, since: now, at: now }));
      book!.at = now;
      const defs: [number, string][] = [];
      const rows = list.map((e) => {
        let i = book!.ids.get(e.id);
        if (i === undefined) {
          book!.ids.set(e.id, (i = book!.next++));
          defs.push([i, e.id]);
        }
        const row: unknown[] = [i, e.p.x, e.p.y, r2(e.v.x), r2(e.v.y)];
        if (e.look !== undefined) row.push(e.look);
        return row;
      });
      this.links.send(w.id, { t: CROWD, k: 'd', ...(fresh ? { z: 1 } : {}), ...(defs.length ? { a: defs } : {}), e: rows }, { reliable: true });
    }
  }

  /** What a neighbour sees (`d`), or an action it asks this player to carry to one it reaches (`f`). */
  private crowdIn(from: string, m: Msg): void {
    if (this.big && !this.seated?.players.has(from)) return;
    const now = this.clock();
    if (m.k === 'd') {
      let book = this.heardIds.get(from);
      if (!book || m.z === 1) this.heardIds.set(from, (book = new Map()));
      if (Array.isArray(m.a)) for (const d of m.a.slice(0, 256)) if (Array.isArray(d) && typeof d[0] === 'number' && typeof d[1] === 'string' && d[1].length <= 256) book.set(d[0], d[1]);
      if (!Array.isArray(m.e)) return;
      for (const row of m.e.slice(0, 64)) {
        if (!Array.isArray(row) || row.length < 5) continue;
        const id = book.get(row[0] as number);
        const [x, y, vx, vy] = row.slice(1, 5);
        if (!id || id === this.me || !finite(x) || !finite(y) || !finite(vx) || !finite(vy)) continue;
        this.crowdSeen.set(id, { p: { x, y }, v: { x: vx, y: vy }, look: row[5], at: now, via: from });
      }
      if (this.crowdSeen.size > 2000) for (const id of [...this.crowdSeen.keys()].slice(0, this.crowdSeen.size - 2000)) this.crowdSeen.delete(id);
      return;
    }
    if (m.k === 'f' && typeof m.to === 'string' && isMsg(m.m) && typeof m.m.s === 'string') {
      // Carried for a neighbour, to a player this one reaches: 30 a second at most for each.
      const c = this.carried.get(from);
      const turn = c && now - c.at < 1000 ? c : { at: now, n: 0 };
      if (++turn.n > 30) return;
      this.carried.set(from, turn);
      if (this.links.route(m.to) === 'direct') this.links.send(m.to, m.m, { reliable: true });
    }
  }

  /** An action to a player this one cannot reach: carried by the neighbour that sees it (it is signed). */
  private carry(peer: string, msg: unknown): boolean {
    const c = this.crowdSeen.get(peer);
    if (!c || !isMsg(msg) || typeof msg.s !== 'string') return false;
    return this.links.send(c.via, { t: CROWD, k: 'f', to: peer, m: msg }, { reliable: true });
  }

  /** An area action from its author, carried once to this player's neighbours inside it. */
  private relayArea(from: string, msg: unknown): void {
    if (!isMsg(msg) || msg.t !== 'm2p.v' || msg.o !== 'A' || msg.h !== undefined || msg.b !== from || typeof msg.s !== 'string' || typeof msg.id !== 'string') return;
    const c = msg.c, r = msg.r;
    if (!Array.isArray(c) || !finite(c[0]) || !finite(c[1]) || !finite(r) || this.relayed.has(msg.id)) return;
    this.relayed.add(msg.id);
    if (this.relayed.size > 1000) this.relayed.delete(this.relayed.values().next().value!);
    for (const n of this.areas.neighbours) {
      if (n === from || (this.big && !this.seated?.players.has(n))) continue;
      const at = this.areas.where(n);
      if (at && Math.hypot(at.place.x - c[0], at.place.y - c[1]) <= r * 1.1) this.links.send(n, { ...msg, h: 1 }, { reliable: true });
    }
  }

  /** Out of the open world: the watchers and the neighbours are told at once. */
  private leaveWorld(): void {
    if (this.scene !== 'world') return;
    this.verified.leave();
    this.leaveAreas();
    this.scene = 'alone';
  }

  private leaveAreas(): void {
    this.areas.leave();
    this.lowAt.clear();
    this.announced.clear();
    this.crowdSeen.clear();
    this.tellIds.clear();
    this.heardIds.clear();
    this.here = null;
  }

  /** To the players that see this one (seated, in a room): at once to those that look at it, the rest every 200 ms per thing. */
  private toWatchers(msg: unknown, o?: { reliable?: boolean; urgent?: boolean; key?: string }): number {
    const reliable = o?.reliable !== false;
    const urgent = reliable || !!o?.urgent;
    const now = this.clock();
    let n = 0;
    for (const w of this.areas.audience()) {
      if (this.big && !this.seated?.players.has(w.id)) continue;
      if (!urgent && !w.full) {
        const k = `${w.id}|${o?.key ?? ''}`;
        if (now - (this.lowAt.get(k) ?? -Infinity) < LOW_MS) continue;
        this.lowAt.set(k, now);
      }
      if (this.links.send(w.id, msg, { reliable })) n++;
    }
    return n;
  }

  private fromNet(from: string, msg: unknown): void {
    if (this.areas.receive(from, msg)) return;
    if (isMsg(msg) && msg.t === CROWD) return void (this.byAreas && this.crowdIn(from, msg));
    if (this.scene !== 'world') return; // in a room, its seats read the links
    this.relayArea(from, msg);
    for (const fn of [...this.worldFns]) fn(from, msg);
    const m = msg as { t?: unknown; m?: unknown } | null;
    if (m && typeof m === 'object' && m.t === APP) this.emit('message', from, m.m);
  }

  // ---------- the room ----------

  async entered(room: RoomImpl): Promise<void> {
    const seq = ++this.moves;
    if (this.room) {
      const old = this.room;
      old.stop();
      if (this.big) {
        this.leaveAreas();
        this.big = false;
      }
      this.dropSeats();
      await this.hub.leaveRoom(old.id).catch(() => {});
    }
    this.leaveWorld();
    this.room = room;
    this.scene = 'room';
    // A big room plays by areas: each player links with those near it, not with all.
    const big = room.max > BIG_ROOM && !!this.placeKind && this.range > 0;
    await this.links.enter({ room: room.id, ...(big ? { areas: true } : {}) });
    if (seq !== this.moves || this.room !== room) return;
    this.big = big;
    const seated = new SeatedLinks({ links: this.links, room: room.id, me: this.me, hubKey: this.hubKey, seat: () => room.seat, now: this.clock });
    this.seated = seated;
    this.offs.push(
      seated.onMessage((from, msg) => {
        const m = msg as { t?: unknown; m?: unknown };
        if (m && typeof m === 'object' && m.t === APP) this.emit('message', from, m.m);
      }),
      // In a big room, a player is here once seated and in sight; it goes out of sight, leaves or is kicked.
      seated.on('join', (p) => (this.big ? this.areas.inSight.includes(p) && this.announce(p) : this.emit('join', p))),
      seated.on('leave', (p, why) => {
        if (!this.big) this.emit('leave', p, why);
        else if (why === 'kicked' && this.announced.delete(p)) this.emit('leave', p, why);
      }),
      seated.onMessage((from, msg) => this.big && this.relayArea(from, msg)),
      seated.on('revoked', (p) => this.verified.remove(p)),
      seated.on('kicked', () => room.kickedOut()),
    );
    for (const r of room.raw.revoked) seated.revoke(r, false);
    this.match('room', { spawn: this.o.spawn });
    if (big) this.placeHere();
    this.emit('room', room);
  }

  left(room: RoomImpl, why: LeaveReason): void {
    if (this.room !== room) return;
    // Leaving on purpose: the others drop this player at once. The room's links stay a moment so the
    // goodbye goes out; then the open world, if the game has one.
    if (why === 'left') this.verified.leave();
    if (this.big) {
      this.leaveAreas(); // the neighbours see this player go at once
      this.big = false;
    }
    const seq = ++this.moves;
    this.dropSeats();
    this.room = null;
    this.scene = 'alone';
    this.match('solo', { spawn: this.o.spawn });
    this.emit('room', null, why);
    const next = () => {
      if (seq !== this.moves || this.stopped) return;
      if (this.placeKind && this.range > 0) void this.roam().catch(() => {});
      else void this.links.enter(null).catch(() => {});
    };
    if (why === 'left') setTimeout(next, 500);
    else next();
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

  private dropSeats(): void {
    for (const off of this.offs.splice(0)) off();
    this.seated?.close();
    this.seated = null;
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
      links: this.links.peers.map((peer) => ({ peer, route: this.links.route(peer), rtt: s.rtt.get(peer), echo: silent.has(peer) })),
      waits: 0,
      corrections: s.corrections,
      sent: s.sent,
      received: s.received,
      nat: this.links.nat ?? null,
      neighbours: this.links.neighbours?.length ?? 0,
      nearby: this.byAreas ? this.announced.size : 0,
      crowd: this.crowd().size,
    };
  }

  async leave(): Promise<void> {
    if (this.room) await this.room.leave();
    this.leaveWorld();
    ++this.moves;
    this.stopped = true;
    this.verified.dispose();
    if (this.timer) clearInterval(this.timer);
    if (this.resync) clearInterval(this.resync);
    this.unhide();
    // The goodbyes go out before the links close.
    const t = setTimeout(() => this.links.close(), 500);
    (t as { unref?: () => void }).unref?.();
  }
}

/**
 * Joins a game's world: signs in (a stored session, or a guest), syncs with the hub's clock, links
 * with the game's players and returns the world: in a room if `room` says so, otherwise in the open
 * world when the game has one (an `own` kind with `position`, and `sight`).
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
  const key = await session.deviceKey();
  const me = key.publicKey;
  let clock: HubClock | null = null;
  let now = o.now;
  if (!now) {
    const c = new HubClock(hub);
    await c.sync();
    clock = c;
    now = () => c.now();
  }
  const hubKey = await hub.hubKey();
  // Linked with the game's players from the start: the game's mesh first, then the scene.
  const net = await (o.connect ?? connectWeb)({ hub, me, game: o.game.id, ...(o.bridge !== undefined ? { bridge: o.bridge } : {}) });
  const world = new WorldImpl(session, hub, me, session.account!.id, hubKey, key.secretKey, now, net, o);
  world.start(clock);
  if (o.room) {
    if ('quick' in o.room) await world.rooms.quick(o.room.quick);
    else if ('create' in o.room) await world.rooms.create(o.room.create);
    else {
      const r = await world.rooms.join(o.room.join, o.room.as);
      if ('ready' in r) await r.ready;
    }
  } else await world.roam();
  return world;
}
