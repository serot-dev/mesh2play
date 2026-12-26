// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What each thing of a game is. The developer declares it; the library chooses how it is
 * synchronised and checked. This release has `own` (what a player controls) and `presence` (what
 * only matters now); `shared`, `turns`, `doc` and `secret` follow.
 */

/** A thing's id: its owner's id for `own` things. */
export type ThingId = string;

/** Where something is, for interest and visibility. The open world's areas use `x` and `y` (a 3D game passes its ground's two axes). */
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
  /** The player that owns the thing (its own screen runs it; the others predict it). */
  readonly owner: string;
  /** Deterministic random for this thing and tick: the same numbers on every device. */
  random(): number;
  /** The game's settings at this tick, the same on every screen: what the match was given, and what the staff published for everybody (`World.published`). */
  readonly config: Readonly<Record<string, unknown>>;
}

/** The settings each tick runs with: always the same, or those at that tick's time (`at`, on the shared clock: the same on every device). */
export type TickConfig = Readonly<Record<string, unknown>> | ((at: number) => Readonly<Record<string, unknown>>);

/** Something another player did to a thing; its owner applies it (`OwnSpec.affect`). */
export interface Action<A> {
  readonly id: string;
  readonly by: string;
  readonly name: string;
  readonly data: A;
  readonly tick: number;
  /** When it was made: ms on the shared clock (the actor's word for it). */
  readonly at?: number;
  /**
   * An attempt (`Committee.attempt`, `WorldShared.attempt`): it runs within a few seconds of when it
   * was made or never, and its actor hears how it went (kept, refused by the step, or never run).
   */
  readonly attempt?: true;
  /**
   * The thing's tick as the actor's screen showed it when acting (another player's thing): to check
   * a shot against where the thing was then, with `AffectContext.at`.
   */
  readonly seen?: number;
}

/** A player that might see a thing, as its owner knows it (`OwnSpec.visibleTo`). */
export interface Viewer {
  /** Where it is, rounded (none when the game has no places). */
  readonly place?: Position;
  /**
   * How far from `place` it may be: half a cell's diagonal. It tells its new cell within a tenth of
   * a second of entering it, so allow for what it walks in about 0.2 s too.
   */
  readonly spread: number;
  /** What it sees with (`OwnSpec.eyes` of its own thing). */
  readonly eyes: unknown;
}

/** What `affect` may use: the rule context, and the thing a moment ago. */
export interface AffectContext<S> extends StepContext {
  /**
   * The thing as it was at `tick` (its owner keeps the last `rewind` ms): where it was when the
   * shooter saw it. A tick newer than the last kept gives the latest; one older than that, undefined.
   */
  at(tick: number): S | undefined;
}

/** `own`: what one player controls (a character, a car). Every player has one of each `own` kind. */
export interface OwnSpec<S, I> {
  /** The thing when its player arrives. */
  spawn(owner: ThingId, ctx: StepContext): S;
  /** One tick. Pure and deterministic: the other screens run it to predict this player exactly. */
  step(state: S, input: I, ctx: StepContext): S;
  /** The input for "nothing pressed": an Echo ends on it, and a player who leaves its screen has it at once. */
  idle: I;
  /** A smarter Echo (optional): the next input from the last one and the player's guide. */
  echo?(state: S, last: I, guide: unknown, ctx: StepContext): I;
  /**
   * What another player did to it (a hit, a spell), applied by its owner and then sent to all. A
   * shot is fair to both when checked against where the thing was when the shooter saw it:
   * `ctx.at(action.seen)`.
   */
  affect?(state: S, action: Action<unknown>, ctx: AffectContext<S>): S;
  /** Milliseconds of its own past its owner keeps for `AffectContext.at` (default 250). */
  rewind?: number;
  /** Where it is: with it (and a `sight`), a player out of any room is in the game's open world. */
  position?(state: S): Position;
  /**
   * What players far away in a crowd see of it: a few bytes (a team, a look, health), told by the
   * neighbours about twice a second (`World.crowd`).
   */
  far?(state: S): unknown;
  /**
   * What it sees with, for the others' `visibleTo`: a scope, night vision, a team, a seat at the
   * table. Small, and never its exact place: it is told to the players near it.
   */
  eyes?(state: S): unknown;
  /**
   * Who may see it (against wallhacks, fog of war, stealth, hidden cards): `true`; `false`,
   * nothing of it is sent to that player (and it is gone from that screen at once); or `'far'`,
   * only its `far` view and a rough place. Its owner decides, for every player that might see it.
   * `viewer.place` is rounded: the viewer is within `viewer.spread` of it, give or take what it
   * walks in 0.2 s (no place when the game has none).
   */
  visibleTo?(state: S, viewer: Viewer): boolean | 'far';
  /** Checks a state from the network (recommended: anything else is ignored). */
  isState?(value: unknown): value is S;
  /** Checks an input from the network (recommended: anything else is ignored). */
  isInput?(value: unknown): value is I;
  /**
   * How the others are drawn. `predict` (default): where they are now, exactly, between input
   * changes, with corrections smoothed. `interpolate`: slightly in the past, along a smooth curve
   * through their recent states, the delay adapting to the network's jitter.
   */
  display?: 'predict' | 'interpolate';
  /** Milliseconds a correction is smoothed over (default 120; 0 draws it at once). */
  smooth?: number;
  /** Whether a correction is a jump to draw at once (a respawn) instead of smoothing it. */
  snap?(from: S, to: S): boolean;
}

/** `presence`: what only matters now (cursors, who is typing). Last write wins; not checked. */
export interface PresenceSpec<T> {
  /** Updates sent per second at most (default 10); the latest value always goes. */
  rate?: number;
  /** Checks a value from the network (recommended). */
  isValue?(value: unknown): value is T;
}

export interface OwnKind<S, I> {
  readonly kind: 'own';
  readonly spec: OwnSpec<S, I>;
}

export interface PresenceKind<T> {
  readonly kind: 'presence';
  readonly spec: PresenceSpec<T>;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- a world mixes kinds of any state */
/** Any kind a world can hold. */
export type AnyKind = OwnKind<any, any> | PresenceKind<any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Declares an `own` kind: what one player controls.
 *
 * @example
 * ```ts
 * const runner = own<{ x: number; vx: number }, number>({
 *   idle: 0,
 *   spawn: () => ({ x: 0, vx: 0 }),
 *   step: (r, dir) => ({ vx: dir * 4, x: r.x + r.vx }),
 * });
 * ```
 */
export function own<S, I>(spec: OwnSpec<S, I>): OwnKind<S, I> {
  return { kind: 'own', spec };
}

/** Declares a `presence` kind: what only matters now. */
export function presence<T>(spec: PresenceSpec<T> = {}): PresenceKind<T> {
  return { kind: 'presence', spec };
}

/**
 * How much a shared thing is worth. `ambient` has no owner (every screen computes it alike),
 * `low` has one owner, and the others get a committee sized from the accepted risk.
 */
export type Importance = 'ambient' | 'low' | 'normal' | 'high' | 'critical';

/** The risk each importance accepts that every member of its committee cheats. */
const RISK: Readonly<Record<Importance, number>> = { ambient: 0, low: 0, normal: 1e-2, high: 1e-3, critical: 1e-5 };

/**
 * Committee size for a shared thing: none for `ambient`, one owner for `low`, and otherwise the
 * smallest k with cheaters^k at or under the accepted risk (1 in 100, 1 in 1,000, 1 in 100,000),
 * at least 2 (so a drop pauses nothing) and at most the candidates available.
 *
 * @example
 * ```ts
 * committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
 * ```
 */
export function committeeSize(options: { importance: Importance; cheaters: number; candidates: number }): number {
  const { importance, candidates } = options;
  // Any number of candidates (Infinity: as many as it wants); not a number: none.
  const most = candidates === Infinity ? Infinity : Number.isFinite(candidates) ? Math.max(0, Math.floor(candidates)) : 0;
  if (importance === 'ambient') return 0;
  if (importance === 'low') return Math.min(1, most);
  // Cheaters not a number: the worst is assumed.
  const p = Number.isFinite(options.cheaters) ? Math.min(Math.max(options.cheaters, 1e-9), 0.999) : 0.999;
  const k = Math.ceil(Math.log(RISK[importance]) / Math.log(p) - 1e-9);
  return Math.min(most, Math.max(2, k));
}
