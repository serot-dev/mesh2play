// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `@mesh2play/verified`, Verified P2P. Every player is in charge of
 * what it controls and sees it at once; nobody waits for anybody. The developer says what each
 * thing is (one of six kinds); the library chooses how it is synchronised and checked.
 */
import type { PlayerId } from '@mesh2play/weave';

export type ThingId = string;

/**
 * How much a shared thing is worth. `ambient` has no owner (every screen computes it alike:
 * `World.ambient`); the others get a committee sized from the accepted risk (see `committeeSize`).
 */
export type Importance = 'ambient' | 'low' | 'normal' | 'high' | 'critical';

export interface Position {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

/** A player that might see a thing, as its owner knows it: rough place, how rough, what it sees with. */
export interface Viewer {
  readonly place?: Position;
  readonly spread: number;
  readonly eyes: unknown;
}

/** What a rule function may use. Everything here is the same on every device. */
export interface StepContext {
  readonly tick: number;
  /** Seconds per tick. */
  readonly dt: number;
  /** The player that owns the thing (its own screen runs it; the others predict it). */
  readonly owner: string;
  /** Deterministic random for this thing and tick. */
  random(): number;
  /** The settings at this tick: what the match was given, and what the staff published for everybody. */
  readonly config: Readonly<Record<string, unknown>>;
}

/** An action with consequences, signed by its author. */
export interface Action<A> {
  readonly id: string;
  readonly by: PlayerId;
  readonly name: string;
  readonly data: A;
  readonly tick: number;
  /** When it was made, ms on the shared clock (the actor's word: its place in a tick, 250 ms back at most). */
  readonly at?: number;
  /** An attempt: runs within 3 s of being made or never, and its actor hears how it went. */
  readonly attempt?: true;
  /** The thing's tick as the actor's screen showed it: a shot is checked against where it was then. */
  readonly seen?: number;
}

/** What `affect` may use: the rule context, and the thing a moment ago. */
export interface AffectContext<S> extends StepContext {
  /** The thing as it was at `tick` (its owner keeps the last `rewind` ms); undefined when older. */
  at(tick: number): S | undefined;
}

/** `own`: what one player controls (a character, a car). Every player has one of each `own` kind. Built in 0.5 phase 2. */
export interface OwnSpec<S, I> {
  spawn(owner: ThingId, ctx: StepContext): S;
  /** Pure and deterministic: the other screens run it to predict this player exactly. */
  step(state: S, input: I, ctx: StepContext): S;
  /** The input for "nothing pressed": an Echo ends on it. */
  idle: I;
  /** A smarter Echo (optional): the next input from the last one and the player's guide. */
  echo?(state: S, last: I, guide: unknown, ctx: StepContext): I;
  /** What another player did to it, applied by its owner and then sent to all. */
  affect?(state: S, action: Action<unknown>, ctx: AffectContext<S>): S;
  /** Milliseconds of its own past its owner keeps for `AffectContext.at` (default 250). */
  rewind?: number;
  /** What players far away in a crowd see of it (a few bytes), told by the neighbours. */
  far?(state: S): unknown;
  /** What it sees with, for the others' `visibleTo` (a scope, a team): small, never its exact place. */
  eyes?(state: S): unknown;
  /** Who may see it: `true`; `false`, nothing sent (gone at once); `'far'`, only `far` at a rough place. */
  visibleTo?(state: S, viewer: Viewer): boolean | 'far';
  isState?(value: unknown): value is S;
  isInput?(value: unknown): value is I;
  /** `predict` (default): exact between input changes, corrections smoothed. `interpolate`: slightly behind, on a curve. */
  display?: 'predict' | 'interpolate';
  /** Milliseconds a correction is smoothed over (default 120). */
  smooth?: number;
  /** Whether a correction is a jump to draw at once (a respawn). */
  snap?(from: S, to: S): boolean;
  /** Who may receive it (default: everyone with it in their interest). Against wallhacks. Phase 3. */
  visibleTo?(state: S, viewer: Position): boolean;
  /** Where it is: with it (and a sight), a player out of any room is in the game's open world. */
  position?(state: S): Position;
}

/** What a shared thing's step is given besides the actions: what each player added since the last tick, each once. */
export interface SharedContext extends StepContext {
  readonly added: ReadonlyMap<PlayerId, number>;
  /** This attempt did nothing (the chest was taken already): its actor hears `conflict`. */
  refuse(action: Action<unknown>): void;
}

/**
 * A shared thing (a boss, the ball, an NPC): run for everybody by a committee of the players near
 * it (`World.shared`). What players add (hits, points) is kept as each one's signed running total,
 * so it counts once whoever leads; with `crowd`, the state goes down two trees rooted at the
 * leader and the totals go up them.
 */
export interface SharedSpec<S, A> {
  /** How much it is worth: the committee's size follows (`committeeSize`). */
  importance?: Importance;
  /** Members, instead of `importance`. */
  size?: number;
  tickMs?: number;
  spawn(id: ThingId, ctx: StepContext): S;
  /** Depends only on its state, the actions that reached it, public positions and what each added. */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: SharedContext): S;
  near?(): readonly Position[];
  /**
   * What a member shows: `'always'` (default) the tick due by the clock, predicted from its actions,
   * never waiting for the leader's; `'late'` the leader's newest, predicted only while its ticks are
   * late. Outside the committee: the newest state, run on by itself (no actions, no positions) while
   * the next is late.
   */
  predict?: 'always' | 'late';
  /** Whether a player may keep it now (near it); one that may not is never in its committee. */
  keep?(player: PlayerId): boolean;
  /** What a tick gives: once confirmed, signed by the committee for the hub, kept once (a `grant`; with `kind` and `data`, a note in the player's ledger, as a quest step). */
  gives?(before: S, after: S, tick: number): readonly { readonly id: string; readonly player: PlayerId; readonly add?: Readonly<Record<string, number>>; readonly items?: readonly { readonly kind: string; readonly attrs?: Readonly<Record<string, unknown>> }[]; readonly kind?: string; readonly data?: Readonly<Record<string, unknown>> }[];
  /** Who should lead it now (the player with the ball): the lead is handed to it, never two at once. */
  lead?(state: S): PlayerId | null | undefined;
  /** Fair order, in ms: an action runs only once that long has passed since it was made, so one made earlier by a farther player goes first. */
  fair?: number;
  /** Followed by a crowd: through two trees rooted at its leader, taken over by a new one shown by its mandate. */
  crowd?: boolean | { readonly fanout?: number; readonly checks?: number; readonly map?: number };
  /**
   * Kept while nobody is near: signed by its committee after each change, kept on the hub (`space`,
   * default `'sleep'`); the next committee that starts from `spawn` wakes from it, each member
   * itself: `wake` gives what time did to it (undefined: no longer valid, as spawned). Kept by
   * another `version`: not woken. A hub that is slow or down stops nobody: the thing goes on as spawned
   * meanwhile, `provisional`, and what players did runs on what it slept with once that is read.
   */
  sleep?: { readonly space?: string; readonly version?: number; wake?(state: S, sleptMs: number): S | undefined };
}

/**
 * Who leads a committee's term: the committee that elected it with their signed votes, the one
 * before as its leader signed it, the one now. A player follows a new leader only with a mandate
 * signed by most of the committee before it (`checkMandate`).
 */
export interface Mandate {
  readonly i: ThingId;
  readonly term: number;
  readonly l: PlayerId;
  readonly m: readonly PlayerId[];
  readonly v: readonly (readonly [PlayerId, string])[];
  readonly p?: { readonly term: number; readonly l: PlayerId; readonly m: readonly PlayerId[]; readonly n: number; readonly s: string };
  readonly r?: { readonly term: number; readonly l: PlayerId; readonly m: readonly PlayerId[]; readonly n: number; readonly s: string };
}

/** `turns`: moves one by one, live or asynchronous. */
export interface TurnsSpec<S, M> {
  start(ctx: StepContext): S;
  valid?(state: S, move: M, by: PlayerId): boolean;
  /** `ctx.spent`: how long the turn took, in ms. */
  apply(state: S, move: M, by: PlayerId, ctx: StepContext & { readonly spent: number }): S;
  /** Whose turn it is: a player, several at once, anyone, or nobody (`null`: it is over). */
  turn?(state: S): PlayerId | readonly PlayerId[] | 'anyone' | null;
  /** How long a turn lasts, and what happens when it is over. */
  time?: { readonly ms: number | ((state: S) => number | undefined); out(state: S, who: readonly PlayerId[], ctx: StepContext): S };
  /** `async` (0.6): players need not be online together; the hub keeps the game. */
  mode?: 'live' | 'async';
}

export type DocRole = 'owner' | 'editor' | 'reader';

/** A proven CRDT library plugged in (its updates travel through the mesh, its snapshots to the hub). */
export interface DocAdapter {
  apply(update: Uint8Array): void;
  onUpdate(fn: (update: Uint8Array) => void): () => void;
  snapshot(): Uint8Array;
  load(snapshot: Uint8Array): void;
}

/** `doc`: something several people edit at once; merges by itself, also offline. */
export interface DocSpec {
  schema: 'text' | 'list' | 'map' | 'counter' | 'set' | DocAdapter;
  /** Roles are signed by the hub; every peer refuses changes from those without permission. */
  defaultRole?: DocRole;
}

/** `presence`: what only matters now (cursors, who is typing). Last write wins, not checked. */
export interface PresenceSpec<T> {
  /** Updates per second at most (default 10). */
  rate?: number;
  isValue?(value: unknown): value is T;
}

/** `secret`: hidden until revealed (cards in hand, fog of war); commit, then reveal. */
export interface SecretSpec {
  revealTo?: 'all' | 'owner';
}

export interface OwnKind<S, I> { readonly kind: 'own'; readonly spec: OwnSpec<S, I> }
export interface TurnsKind<S, M> { readonly kind: 'turns'; readonly spec: TurnsSpec<S, M> }
export interface DocKind { readonly kind: 'doc'; readonly spec: DocSpec }
export interface PresenceKind<T> { readonly kind: 'presence'; readonly spec: PresenceSpec<T> }
export interface SecretKind<T> { readonly kind: 'secret'; readonly spec: SecretSpec; readonly sample?: T }

/* eslint-disable @typescript-eslint/no-explicit-any -- a world mixes kinds of any state */
export type AnyKind =
  | OwnKind<any, any>
  | TurnsKind<any, any>
  | DocKind
  | PresenceKind<any>
  | SecretKind<any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export declare function own<S, I>(spec: OwnSpec<S, I>): OwnKind<S, I>;
export declare function turns<S, M>(spec: TurnsSpec<S, M>): TurnsKind<S, M>;
export declare function doc(spec: DocSpec): DocKind;
export declare function presence<T>(spec?: PresenceSpec<T>): PresenceKind<T>;
export declare function secret<T>(spec?: SecretSpec): SecretKind<T>;

/**
 * Committee size: the smallest k with cheaters^k at or under the risk accepted for that
 * importance, at least 2 (so a drop pauses nothing) and at most the candidates available.
 */
export declare function committeeSize(options: { importance: Importance; cheaters: number; candidates: number }): number;

/** What a world needs from the network: any of the library's links. */
export interface Links {
  broadcast(msg: unknown, options?: { reliable?: boolean }): unknown;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
}

/** One thing as this screen draws it. */
export interface ThingView<S> {
  readonly id: ThingId;
  readonly kind: string;
  readonly owner: string;
  /** '' for a player's own thing, else the name it was spawned with (a bot). */
  readonly name: string;
  readonly state: S;
  readonly echo: boolean;
  readonly tick: number;
  /** The last state its owner sent, exact (a little old): what every screen agrees on. */
  readonly last: S;
  readonly lastTick: number;
}

/** The runtime under `joinWorld` (built in phase 2 for `own` and `presence`). */
export declare class VerifiedWorld {
  constructor(options: {
    me: string;
    links: Links;
    things: Readonly<Record<string, AnyKind>>;
    match?: string;
    hz?: number;
    now?: () => number;
    config?: Readonly<Record<string, unknown>>;
    keepalive?: number;
    silence?: number;
    hold?: number;
    dropAfter?: number;
    maxCatchUp?: number;
    /** When tick 0 is, in `now()` time: the same for every player on a shared clock. */
    start?: number;
    /** False for a spectator: this player controls nothing. */
    spawn?: boolean;
  });
  readonly me: string;
  readonly tick: number;
  readonly players: readonly string[];
  move(input: unknown, kind?: string, name?: string): void;
  /** Another thing this player runs for everybody (a bot), seen as `me/name`. */
  spawn(kind: string, name?: string, state?: unknown): void;
  despawn(kind: string, name?: string): void;
  /** Forgets a kicked player: nothing more from it is read in this match. */
  remove(player: string): void;
  guide(value: unknown, kind?: string): void;
  affect(player: string, action: string, data: unknown, kind?: string, thing?: string): string;
  /** To every thing within `radius` of `center` at this tick; each owner checks its own. */
  affectArea(center: Position, radius: number, action: string, data: unknown, kind?: string): string;
  /** Runs the ticks due; never waits. */
  frame(now?: number): { ran: number; alpha: number };
  view<S>(kind: string, now?: number): ReadonlyMap<string, ThingView<S>>;
  presence<T>(kind: string): { set(value: T): void; readonly others: ReadonlyMap<string, T> };
  on(event: 'join' | 'leave', fn: (player: string) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string, name: string) => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  stats(now?: number): { players: number; echoes: number; corrections: number; sent: number; received: number; waits: 0; rtt: ReadonlyMap<string, number> };
  leave(): void;
  dispose(): void;
}
