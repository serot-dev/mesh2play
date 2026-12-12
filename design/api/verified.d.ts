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

/** What a rule function may use. Everything here is the same on every device. */
export interface StepContext {
  readonly tick: number;
  /** Seconds per tick. */
  readonly dt: number;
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
}

/** `own`: what a player controls (a character, a car). */
export interface OwnSpec<S, I> {
  spawn(id: ThingId, ctx: StepContext): S;
  step(state: S, input: I, ctx: StepContext): S;
  /** The input for "nothing pressed": an Echo ends on it. */
  idle: I;
  /** A smarter Echo (optional): the next input from the last one and the player's guide. */
  echo?(state: S, last: I, guide: unknown, ctx: StepContext): I;
  /** Where it is, for interest and visibility. */
  position?(state: S): Position;
  /** Who may receive it (default: everyone with it in their interest). Against wallhacks. */
  visibleTo?(state: S, viewer: Position): boolean;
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
export interface PresenceSpec {
  /** Updates per second at most (default 10). */
  rate?: number;
}

/** `secret`: hidden until revealed (cards in hand, fog of war); commit, then reveal. */
export interface SecretSpec {
  revealTo?: 'all' | 'owner';
}

export interface OwnKind<S, I> { readonly kind: 'own'; readonly spec: OwnSpec<S, I> }
export interface SharedKind<S, A> { readonly kind: 'shared'; readonly spec: SharedSpec<S, A> }
export interface TurnsKind<S, M> { readonly kind: 'turns'; readonly spec: TurnsSpec<S, M> }
export interface DocKind { readonly kind: 'doc'; readonly spec: DocSpec }
export interface PresenceKind<T> { readonly kind: 'presence'; readonly spec: PresenceSpec; readonly sample?: T }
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
export declare function presence<T>(spec?: PresenceSpec): PresenceKind<T>;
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
