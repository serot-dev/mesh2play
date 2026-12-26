// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `mesh2play`, the one entry point. A game declares its rules and what
 * each thing is; `joinWorld` does the rest. The pieces underneath (`@mesh2play/weave`,
 * `@mesh2play/verified`, `@mesh2play/proof`, the hub) stay usable on their own.
 */
import type { NetReport, PlayerId } from '@mesh2play/weave';
import type { AnyKind, Position, SharedSpec, StepContext, ThingId } from '@mesh2play/verified';
import type { ActionId, ActionState } from '@mesh2play/proof';
import type { RoomSummary, Seat, Visibility } from '@mesh2play/hub';

export { own, turns, doc, presence, secret } from '@mesh2play/verified';
export type { Importance, Position, StepContext, SharedSpec } from '@mesh2play/verified';
export type { PlayerId, NetReport } from '@mesh2play/weave';

export interface JoinOptions {
  /** The anchor hub's address. Without one (no-hub mode), `invite` is required and nothing is kept. */
  hub?: string;
  invite?: string;
  /** The rules version: players with another one do not share things. */
  game: { id: string; version: string };
  /** What each thing is, by name. */
  /** Shared kinds are declared here too, so a player far from one can witness what it gives. */
  things: Readonly<Record<string, AnyKind | { readonly kind: 'shared'; readonly spec: SharedSpec<unknown, unknown> }>>;
  /** Play as a guest (nothing earned is kept) or with the signed-in account. */
  identity?: 'account' | 'guest';
  /** Enter a room at once: quick play, a code or link, or a new room. */
  room?: { quick: { type: string; mode?: string } } | { join: string; as?: 'player' | 'spectator' } | { create: RoomOptions };
  /** How far this player sees in the open world, in the units of `position`: a player out of any room is in it. */
  sight?: number;
  /** In a crowd, the most players it sees at once (default 16 on computers, 10 on phones). */
  crowd?: number;
  /** With `visibleTo` in a kind: the grid to which places are told (default a tenth of `sight`). */
  grain?: number;
  /** Edge hubs (optional): the signalling goes to them, each room to one; `live` relays live play on Node edges. */
  edges?: readonly string[] | { readonly urls: readonly string[]; readonly live?: boolean };
  /** Spawn this player's own things on entering a room (false: only in the matches the game starts). */
  spawn?: boolean;
  /** Replays every action locally and warns when the game is not deterministic. */
  dev?: boolean;
}

/** One thing as this screen draws it. */
export interface ThingView<S> {
  readonly id: ThingId;
  readonly kind: string;
  /** Its owner, or its committee's speaker. */
  readonly owner?: PlayerId;
  readonly state: S;
  /** Moved by an Echo because its player dropped. */
  readonly echo: boolean;
}

/** An action with consequences: seen at once, kept once confirmed. */
export interface ActionRef {
  readonly id: ActionId;
  readonly name: string;
  readonly by: PlayerId;
  readonly state: ActionState;
  /** Resolves when the action is confirmed, ruled a conflict or undone. */
  readonly settled: Promise<ActionState>;
}

export interface TurnsHandle<S, M> {
  /** The table as this screen shows it, its own moves on their way included. */
  readonly state: S;
  readonly turn: readonly PlayerId[] | 'anyone';
  readonly mine: boolean;
  /** Milliseconds left of this turn, if it has a limit. */
  readonly left: number | undefined;
  may(move: M): boolean;
  play(move: M): ActionRef;
  onMove(fn: (move: { readonly n: number; readonly by: PlayerId | null; readonly move: M | null }) => void): () => void;
  onState(fn: (state: S) => void): () => void;
}

export interface DocHandle {
  /** The plugged CRDT, or the built-in text, list, map, counter or set. */
  readonly value: unknown;
  readonly role: 'owner' | 'editor' | 'reader';
  share(player: PlayerId, role: 'editor' | 'reader'): Promise<void>;
}

export interface PresenceHandle<T> {
  set(value: T): void;
  readonly others: ReadonlyMap<PlayerId, T>;
}

export interface SecretHandle<T> {
  /** Publishes only a commitment; nobody can read it or change it afterwards. */
  commit(value: T): Promise<void>;
  reveal(): Promise<void>;
  readonly revealed: ReadonlyMap<PlayerId, T>;
}

export interface RoomOptions {
  type: string;
  visibility?: Visibility;
  max?: number;
  spectators?: number;
  settings?: Readonly<Record<string, unknown>>;
  invite?: readonly PlayerId[];
}

export interface Room {
  readonly id: string;
  readonly code: string;
  readonly type: string;
  readonly visibility: Visibility;
  /** The owner's key ('' while it is not in a kept room) and account. */
  readonly owner: PlayerId;
  readonly ownerAccount: string;
  readonly players: readonly PlayerId[];
  readonly spectators: readonly PlayerId[];
  readonly members: readonly { account: string; player: PlayerId; as: 'player' | 'spectator'; since: number; away: boolean }[];
  readonly settings: Readonly<Record<string, unknown>>;
  readonly locked: boolean;
  readonly max: number;
  /** This player's seat, signed by the hub. */
  readonly seat: Seat;
  /** An invite link: signed, with an expiry and a number of uses. */
  link(options?: { uses?: number; expiresIn?: number }): Promise<string>;
  kick(player: PlayerId, options?: { ban?: boolean }): Promise<void>;
  lock(locked?: boolean): Promise<void>;
  transfer(player: PlayerId): Promise<void>;
  update(settings: Readonly<Record<string, unknown>>): Promise<void>;
  invite(accounts: readonly string[]): Promise<void>;
  leave(): Promise<void>;
  on(event: 'change', fn: (room: Room) => void): () => void;
}

/** A full room's waiting list. */
export interface Waiting {
  readonly room: string;
  readonly position: number;
  readonly ready: Promise<Room>;
  cancel(): void;
  on(event: 'change', fn: (position: number) => void): () => void;
}

export interface MatchOptions {
  type: string;
  size: number;
  /** Default: the type. */
  queue?: string;
  skill?: number;
  party?: boolean;
}

export interface Matching {
  readonly waiting: number;
  readonly ready: Promise<Room>;
  cancel(): void;
  on(event: 'change', fn: (waiting: number) => void): () => void;
}

export interface Rooms {
  create(options: RoomOptions): Promise<Room>;
  /** A code or a link; when it is full, a place on the waiting list. */
  join(codeOrLink: string, as?: 'player' | 'spectator'): Promise<Room | Waiting>;
  quick(options: { type: string; mode?: string }): Promise<Room>;
  /** Players close in skill, from the hub's queue: a room for them alone. */
  match(options: MatchOptions): Promise<Matching>;
  list(options: { type: string; filter?: Readonly<Record<string, string | number | boolean>> }): Promise<readonly RoomSummary[]>;
}

/** A publication as this player sees it, its texts in its language. */
export interface Shown {
  readonly id: string;
  readonly version: number;
  readonly type: 'news' | 'event' | 'config' | 'notice';
  readonly title: string;
  readonly body: string;
  readonly content: Readonly<Record<string, unknown>>;
  readonly from: number;
  readonly until?: number;
  readonly gift?: Readonly<Record<string, unknown>>;
}

/** What the staff publishes, for this player; each starts and ends at its time by itself. */
export interface Published {
  readonly news: readonly Shown[];
  readonly notices: readonly Shown[];
  readonly events: readonly Shown[];
  /** Events that start within the hour. */
  readonly coming: readonly Shown[];
  /** A setting on this screen; a thing's rules read `ctx.config`. */
  config<T>(key: string, fallback: T): T;
  claim(id: string): Promise<boolean>;
  onChange(fn: () => void): () => void;
}

export interface World {
  readonly me: PlayerId;
  readonly account: string;
  readonly tick: number;
  /** The room this player is in, if any. */
  readonly room: Room | null;
  /** In a room, in the open world, or alone. */
  readonly scene: 'room' | 'world' | 'alone';
  /** How far this player sees in the open world from now on (a scope). */
  sight(distance: number): void;
  /** Players to get at full rate besides the nearest. */
  focus(players: readonly PlayerId[]): void;
  /** The players in the room with a valid seat now, or in sight in the open world. */
  readonly players: readonly PlayerId[];
  /** The hub's time, ms: the same on every screen. */
  now(): number;
  /** Input for my own thing of that kind: applied at once, nobody waits. */
  move(input: unknown, kind?: string, name?: string): void;
  /** Where this player heads or whom it chases: its Echo uses it if it drops. */
  guide(value: unknown, kind?: string, name?: string): void;
  /** Something done to a player's thing, applied by its owner. */
  affect(player: PlayerId, action: string, data: unknown, kind?: string, thing?: string): string;
  /** To every thing within `radius` of `center`, carried past this player's links, signed. */
  affectArea(center: Position, radius: number, action: string, data: unknown, kind?: string): string;
  /** The players in sight beyond those seen closely, as the neighbours see them. */
  crowd(): ReadonlyMap<PlayerId, { readonly id: PlayerId; readonly place: Position; readonly look: unknown; readonly age: number }>;
  /**
   * Something many follow at once (a boss, a scoreboard, a document), through two trees: what `root`
   * publishes reaches everyone in it, signed (every message in order with `ordered`); each player's
   * total (`add`) is counted once at the root, signed and checked; values (`set`) combine on the
   * way; with `map`, everyone gets the crowd's counts per cell.
   */
  /**
   * A thing run for everybody by a committee of the players here (a boss, the ball, a door): one
   * leads, the others run each tick too and confirm it; its leader going pauses nobody, and no
   * action is lost or run twice. What is kept (loot, a win) goes by `confirmed`. `add` grows this
   * player's total for it, counted once whoever leads; with `crowd`, a crowd follows it through
   * two trees, one rooted at its leader and one at its substitute. Nobody waits for its ticks: a
   * member shows the tick due by the clock, a screen outside the committee runs the newest state on
   * while the next is late (`predicted`, `newest`).
   */
  /**
   * A thing nobody owns and nobody keeps (day and night, the weather, a patrol): every screen works
   * out its state from the hub's time, the same everywhere, with no committee and no message.
   */
  ambient<S>(id: ThingId, options: { at(tick: number, ctx: StepContext): S; tickMs?: number; config?: Readonly<Record<string, unknown>> }): {
    readonly state: S;
    readonly tick: number;
    onState(fn: (state: S, tick: number) => void): () => void;
    close(): void;
  };
  /** Of a kind declared in `things`, only its id (`chest:north-gate`). */
  shared<S, A = unknown>(
    id: ThingId,
    spec?: SharedSpec<S, A>,
  ): {
    readonly state: S;
    readonly tick: number;
    /** `state` is predicted past the leader's newest tick here, and replaced by the leader's when it comes. */
    readonly predicted: boolean;
    /** The leader's newest tick this screen has. */
    readonly newest: number;
    readonly confirmed: number;
    /** Fewer members than its importance asks for: what it gives of value waits. */
    readonly provisional: boolean;
    readonly leader: PlayerId | null;
    readonly members: readonly PlayerId[];
    act(name: string, data: A): string;
    /** As `act`, and how it went once confirmed: kept, refused by the step (`ctx.refuse`), or never run (within 3 s or never). */
    attempt(name: string, data: A): { readonly id: string; readonly outcome: Promise<'confirmed' | 'conflict' | 'undone'> };
    add(amount: number): void;
    readonly depth: number;
    /** With `crowd.map`: the players following it, counted by cells. */
    map(): { readonly cells: readonly { readonly x: number; readonly y: number; readonly players: number }[]; readonly age: number } | undefined;
    onState(fn: (state: S, tick: number, confirmed: boolean) => void): () => void;
    close(): void;
  };
  topic<D = unknown, V extends number | Readonly<Record<string, number>> = number>(
    name: string,
    options: { root: PlayerId; ordered?: boolean; reduce?: 'sum' | 'max' | 'min'; paths?: 1 | 2; upMs?: number; fanout?: number; checks?: number; map?: number },
  ): {
    readonly isRoot: boolean;
    publish(data: D): void;
    add(amount: number): void;
    set(value: V): void;
    onData(fn: (data: D, n: number) => void): () => void;
    onGap(fn: (from: number, to: number) => void): () => void;
    onTotal(fn: (total: number, added: ReadonlyMap<PlayerId, number>) => void): () => void;
    totalOf(player: PlayerId): number;
    onValue(fn: (value: V) => void): () => void;
    readonly latest: D | undefined;
    readonly depth: number;
    readonly size: number;
    map(): { readonly cells: readonly { readonly x: number; readonly y: number; readonly players: number }[]; readonly age: number } | undefined;
    close(): void;
  };
  /** Another thing this player runs for everybody (a bot), seen as `me/name`. */
  spawn(kind: string, name: string, state?: unknown): void;
  despawn(kind: string, name: string): void;
  /** A new match in the room: tick 0 at `start` on the hub's clock, the same on every screen. */
  match(id: string, options?: { start?: number; config?: Readonly<Record<string, unknown>>; spawn?: boolean }): void;
  /** Runs the ticks that are due (the world's timer does it too). */
  frame(): void;
  /** A message to the room's players (or one of them). */
  send(msg: unknown, to?: PlayerId): void;
  /** An action with consequences: provisional until confirmed. */
  act(name: string, data: unknown): ActionRef;
  /** The things this screen has in its interest, to draw. */
  view<S>(kind: string): ReadonlyMap<ThingId, ThingView<S>>;
  turns<S, M>(kind: string): TurnsHandle<S, M>;
  doc(kind: string, id: string): Promise<DocHandle>;
  presence<T>(kind: string): PresenceHandle<T>;
  secret<T>(kind: string): SecretHandle<T>;
  readonly rooms: Rooms;
  readonly published: Published;
  /** The `?net` readout: every link's route and round trip, the budget, the neighbours. */
  net(): NetReport;
  on(event: 'action', fn: (action: ActionRef) => void): () => void;
  on(event: 'message', fn: (from: PlayerId, msg: unknown) => void): () => void;
  on(event: 'join', fn: (player: PlayerId) => void): () => void;
  on(event: 'leave', fn: (player: PlayerId, why: 'left' | 'kicked' | 'far') => void): () => void;
  /** Into a room, or out of it: left, kicked, closed by staff, or lapsed (signal gone longer than the seat is kept, the place taken). */
  on(event: 'room', fn: (room: Room | null, why?: 'left' | 'kicked' | 'closed' | 'lapsed') => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  /** Leaves on purpose: the others drop this player at once. */
  leave(): Promise<void>;
}

export declare function joinWorld(options: JoinOptions): Promise<World>;

/** A match every screen runs whole, from everybody's inputs: with rollback, or waiting for the orders (`maxPrediction: 0`). */
export declare function lockstep<I>(world: World, options: {
  match: string;
  players: readonly PlayerId[];
  /** Tick 0, in the hub's time. */
  start?: number;
  tickMs?: number;
  sim: { snapshot(): unknown; restore(state: unknown): void; step(inputs: Readonly<Record<PlayerId, I>>): void };
  emptyInput: I;
  input(): I;
  inputDelay?: number;
  maxPrediction?: number;
}): { readonly tick: number; readonly alpha: number; leave(): void };
