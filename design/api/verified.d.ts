// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Design contract for 0.5: `@mesh2play/verified`, Verified P2P. Every player is in charge of
 * what it controls and sees it at once; nobody waits for anybody. The developer says what each
 * thing is (one of six kinds); the library chooses how it is synchronised and checked.
 */
import type { PlayerId } from '@mesh2play/weave';

export type ThingId = string;

/**
 * How much a shared thing is worth. `ambient` has no owner (every screen computes it alike);
 * the others get a committee sized from the accepted risk (see `committeeSize`).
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
  /** Remote configuration, pinned for the whole match. */
  readonly config: Readonly<Record<string, unknown>>;
}

/** An action with consequences, signed by its author. */
export interface Action<A> {
  readonly id: string;
  readonly by: PlayerId;
  readonly name: string;
  readonly data: A;
  readonly tick: number;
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

/** `shared`: what is simulated for everybody (a boss, the ball, an NPC). */
export interface SharedSpec<S, A> {
  importance?: Importance;
  spawn(id: ThingId, ctx: StepContext): S;
  /** Depends only on its state, the actions that reached it and public positions. */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: StepContext): S;
  /** For actions that add up (damage): summed on the way by aggregators. */
  merge?(a: A, b: A): A;
  position?(state: S): Position;
  /** The ball: control passes to whoever touches it. */
  followsContact?: boolean;
}

/** `turns`: actions in order, live or asynchronous. */
export interface TurnsSpec<S, M> {
  start(players: readonly PlayerId[], ctx: StepContext): S;
  valid(state: S, move: M, by: PlayerId): boolean;
  apply(state: S, move: M, by: PlayerId, ctx: StepContext): S;
  /** Whose turn it is; undefined lets anyone play, in clock order. */
  next?(state: S): PlayerId | undefined;
  /** `async`: players need not be online together; the hub keeps the game. */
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
export interface SharedKind<S, A> { readonly kind: 'shared'; readonly spec: SharedSpec<S, A> }
export interface TurnsKind<S, M> { readonly kind: 'turns'; readonly spec: TurnsSpec<S, M> }
export interface DocKind { readonly kind: 'doc'; readonly spec: DocSpec }
export interface PresenceKind<T> { readonly kind: 'presence'; readonly spec: PresenceSpec<T> }
export interface SecretKind<T> { readonly kind: 'secret'; readonly spec: SecretSpec; readonly sample?: T }

/* eslint-disable @typescript-eslint/no-explicit-any -- a world mixes kinds of any state */
export type AnyKind =
  | OwnKind<any, any>
  | SharedKind<any, any>
  | TurnsKind<any, any>
  | DocKind
  | PresenceKind<any>
  | SecretKind<any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export declare function own<S, I>(spec: OwnSpec<S, I>): OwnKind<S, I>;
export declare function shared<S, A>(spec: SharedSpec<S, A>): SharedKind<S, A>;
export declare function turns<S, M>(spec: TurnsSpec<S, M>): TurnsKind<S, M>;
export declare function doc(spec: DocSpec): DocKind;
export declare function presence<T>(spec?: PresenceSpec<T>): PresenceKind<T>;
export declare function secret<T>(spec?: SecretSpec): SecretKind<T>;

/** Lockstep for the whole match: fighting games (rollback) and real-time strategy (orders only). */
export interface MatchOptions {
  lockstep?: boolean | { delay?: number; maxPrediction?: number };
}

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
