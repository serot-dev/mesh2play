// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Something players do in turns, or one move at a time (chess, cards, a quiz, a vote, a round of
 * talks): a shared thing whose moves run one by one, each checked with the rules on what the one
 * before left. A player sees its own move at once; what the rules refuse, or another did first, is
 * taken back.
 */
import { Rng, hashState, plain, seedFrom } from '@mesh2play/core';
import type { Outcome, SharedContext, StepContext } from '@mesh2play/verified';
import type { SharedKind, WorldShared, WorldSharedOptions } from './world';

/** Moves a table keeps with it, so a player that missed a few messages still hears each one. */
const KEEP_MOVES = 16;
/** A move made in time and still on its way when the time is up counts: this much more is waited for it. */
const GRACE_MS = 500;

/** Who may move now: these players, anyone, or nobody (`null` or an empty list: it is over). */
export type Turn = string | readonly string[] | 'anyone' | null;

/** What a move's rule may use: the same on every screen. */
export interface TurnContext extends Omit<StepContext, 'owner'> {
  /** How long this turn has taken, in ms: for a chess clock, or points for answering soon. */
  readonly spent: number;
}

/** The rules of something played in turns: see `turns`. The rest is as for any shared thing (`WorldSharedOptions`). */
export interface TurnsOptions<S, M> extends Pick<WorldSharedOptions<S, M>, 'importance' | 'size' | 'tickMs' | 'gives' | 'fresh' | 'sleep' | 'fair' | 'keep' | 'crowd'> {
  /** The table before the first move. It starts the same for everybody, so players sit down with a move. */
  start(ctx: StepContext): S;
  /** Whose turn it is, from the table: a player's id, several (they all choose at once), `'anyone'`, or `null` when it is over. Default: anyone's, always. */
  turn?(state: S): Turn;
  /**
   * Whether `by` may make this move now (whose turn it is is checked already). A cheat can send
   * anything as a move: check its shape here too. One it fails with (it throws) is refused.
   */
  valid?(state: S, move: M, by: string): boolean;
  /** The table after a move the rules took. It gives a new state: the one it gets is frozen. */
  apply(state: S, move: M, by: string, ctx: TurnContext): S;
  /**
   * How long a turn lasts (from the table, if it depends: a chess clock), and what happens when it
   * is over (`who` had it): the turn passes, a card is played for them, they lose. Each move starts
   * a new turn; with several to choose at once, it starts when a player gets the turn that had it not.
   */
  time?: { readonly ms: number | ((state: S) => number | undefined); out(state: S, who: readonly string[], ctx: TurnContext): S };
}

/** A move that was made: by whom (`null`: the time was up), and which one of the table it is, from 1. */
export interface Move<M> {
  readonly id: string;
  readonly n: number;
  readonly by: string | null;
  readonly move: M | null;
}

/** Something played in turns: see `World.turns`. */
export interface WorldTurns<S, M> {
  /** The table as this screen shows it, this player's moves on their way included. */
  readonly state: S;
  /** Moves made. */
  readonly moves: number;
  /** Who may move now (`'anyone'`; nobody: it is over). */
  readonly turn: readonly string[] | 'anyone';
  /** Whether this player may move now. */
  readonly mine: boolean;
  /** Milliseconds left of this turn (undefined: it has no limit). */
  readonly left: number | undefined;
  /** Whether the rules take this move from this player now: to light up what it can play. */
  may(move: M): boolean;
  /**
   * Makes a move. It shows here at once; `outcome` says how it went: `confirmed`, `conflict` (the
   * rules refuse it, or another moved first) or `undone` (it never got there). Not shown any more
   * then, unless confirmed. One the rules refuse here already is not sent.
   */
  play(move: M): { readonly id: string; readonly outcome: Promise<Outcome> };
  /** Each move once, this player's as it makes it: to animate it, or write it down. (Of one that was away, the last 16.) */
  onMove(fn: (move: Move<M>) => void): () => void;
  /** Each time the table changes. */
  onState(fn: (state: S) => void): () => void;
  /** The shared thing underneath: its leader, its members, whether it is `provisional`. */
  readonly thing: WorldShared<unknown, unknown>;
  close(): void;
}

/** A kind of thing played in turns: `turns`. */
export interface TurnsKind<S, M> extends SharedKind {
  /** @internal What `World.turns` gives, over the shared thing. */
  open(thing: WorldShared<unknown, unknown>, me: string, config: () => StepContext['config']): WorldTurns<S, M>;
}

/** What the committee keeps: the game's state, how many moves, when the turn began (its tick, and the moves there were), and the last moves. */
interface Table<S, M> {
  readonly s: S;
  readonly n: number;
  readonly at: number;
  readonly b: number;
  /** Which table it is (another place has its own), and what its random numbers come from, which each move changes. */
  readonly o: number;
  readonly h: number;
  readonly last: readonly (readonly [id: string, by: string | null, move: M | null])[];
}

/** Whose turn it is, as a list. */
function turnOf<S, M>(o: TurnsOptions<S, M>, s: S): readonly string[] | 'anyone' {
  const t = o.turn ? o.turn(s) : 'anyone';
  return t === 'anyone' ? t : typeof t === 'string' ? [t] : (t ?? []);
}

/** Whether the rules take `move` from `by`, made when the table had `n` moves. */
function takes<S, M>(o: TurnsOptions<S, M>, t: Table<S, M>, move: M, by: string, n: unknown): boolean {
  const who = turnOf(o, t.s);
  // A move made for another turn (a second click, an answer to the question before) is not one for this.
  if (who !== 'anyone' && (!who.includes(by) || typeof n !== 'number' || !(n >= t.b && n <= t.n))) return false;
  return !o.valid || o.valid(t.s, move, by) === true;
}

/** The table after a move (or, `by` null, the time being up). */
function after<S, M>(o: TurnsOptions<S, M>, t: Table<S, M>, id: string, move: M | null, by: string | null, ctx: Omit<StepContext, 'owner'>): Table<S, M> {
  const before = turnOf(o, t.s);
  // Its random numbers are those of this move of this table, whatever tick it runs in: a screen that shows it early shows the same.
  let rng: Rng | undefined;
  const c: TurnContext = { tick: ctx.tick, dt: ctx.dt, config: ctx.config, spent: Math.max(0, ctx.tick - t.at) * ctx.dt * 1000, random: () => (rng ??= new Rng(t.h)).float() };
  const s = plain(by === null ? o.time!.out(t.s, before === 'anyone' ? [] : before, c) : o.apply(t.s, move!, by, c));
  const now = turnOf(o, s);
  const begins = by === null || before === 'anyone' || now === 'anyone' || before.length === 1 || now.some((p) => !before.includes(p));
  // (The tick is in the next ones': nobody knows them before this move ran.)
  return { s, n: t.n + 1, at: begins ? ctx.tick : t.at, b: begins ? t.n + 1 : t.b, o: t.o, h: seedFrom(t.h, by ?? '', ctx.tick), last: [...t.last.slice(1 - KEEP_MOVES), [id, by, move]] };
}

/** Which table it is and what was moved on it. */
const markOf = <S, M>(t: Table<S, M>) => `${t.o}|${t.n}|${t.last.map((x) => x[0]).join()}`;

const limit = <S, M>(o: TurnsOptions<S, M>, s: S): number | undefined => (typeof o.time?.ms === 'function' ? o.time.ms(s) : o.time?.ms);

/** The committee's step: each move on what the one before left, then the clock. */
function step<S, M>(o: TurnsOptions<S, M>, t: Table<S, M>, actions: Parameters<WorldSharedOptions<Table<S, M>, unknown>['step']>[1], ctx: SharedContext): Table<S, M> {
  for (const a of actions) {
    const d = a.data as { n?: unknown; m?: M } | null;
    let next: Table<S, M> | undefined;
    try {
      if (a.name === 'move' && d && d.m !== undefined && takes(o, t, d.m, a.by, d.n)) next = after(o, t, a.id, d.m, a.by, ctx);
    } catch {
      // The rules cannot take it: refused, and the others' moves of this tick go on.
    }
    if (next) t = next;
    else ctx.refuse(a);
  }
  const ms = limit(o, t.s);
  if (ms === undefined || turnOf(o, t.s).length === 0 || (ctx.tick - t.at) * ctx.dt * 1000 < ms + GRACE_MS) return t;
  return after(o, t, `t${t.n}`, null, null, ctx);
}

/**
 * A kind of thing played in turns, or one move at a time: its rules, declared once in
 * `JoinOptions.things`; `World.turns` opens one by its name.
 *
 * @example
 * ```ts
 * type Table = { seats: string[]; pile: number[]; next: number };
 * type Play = { sit: true } | { card: number };
 * const table = turns<Table, Play>({
 *   start: () => ({ seats: [], pile: [], next: 0 }),
 *   turn: (t) => (t.seats.length < 2 ? 'anyone' : t.pile.length < 10 ? t.seats[t.next]! : null),
 *   valid: (t, m, by) => ('sit' in m ? t.seats.length < 2 && !t.seats.includes(by) : t.seats.length === 2 && Number.isInteger(m.card)),
 *   apply: (t, m, by) => ('sit' in m ? { ...t, seats: [...t.seats, by] } : { ...t, pile: [...t.pile, m.card], next: 1 - t.next }),
 *   time: { ms: 30_000, out: (t) => ({ ...t, next: 1 - t.next }) },
 * });
 * const world = await joinWorld({ hub, game, things: { table } });
 * const game = world.turns<Table, Play>('table');
 * if (game.mine) game.play({ card: 7 });
 * ```
 */
export function turns<S, M>(o: TurnsOptions<S, M>): TurnsKind<S, M> {
  type T = Table<S, M>;
  const { importance, size, tickMs, fair, keep, crowd, gives, fresh, sleep } = o;
  const spec: WorldSharedOptions<T, unknown> = {
    spawn: (_, ctx) => {
      const h = seedFrom(ctx.random());
      return { s: o.start(ctx), n: 0, at: 0, b: 0, o: h, h, last: [] };
    },
    step: (t, actions, _near, ctx) => step(o, t, actions, ctx),
    ...(importance ? { importance } : {}), ...(size ? { size } : {}), ...(tickMs ? { tickMs } : {}), ...(fair ? { fair } : {}), ...(keep ? { keep } : {}), ...(crowd ? { crowd } : {}),
    ...(gives ? { gives: (a: T, b: T, tick: number) => (a === b ? [] : gives(a.s, b.s, tick)) } : {}),
    ...(fresh ? { fresh: (t: T) => fresh(t.s) } : {}),
    // Woken: the turn that was going on starts again.
    ...(sleep ? { sleep: { ...sleep, wake: (t: T, ms: number) => { const s = sleep.wake ? sleep.wake(t.s, ms) : t.s; return s === undefined ? undefined : { ...t, s, at: 0 }; } } } : {}),
  };
  return { kind: 'shared', spec, open: (thing, me, config) => new Turns(o, thing as WorldShared<T, unknown>, me, config) };
}

/** What `World.turns` gives. */
class Turns<S, M> implements WorldTurns<S, M> {
  /** This player's moves on their way, and the table with them (`shown`), worked out from `base`. */
  private readonly sent = new Map<string, { move: M; n: number }>();
  private base: Table<S, M> | undefined;
  private shown!: Table<S, M>;
  private told: Table<S, M>;
  private known: Set<string>;
  private readonly moveFns = new Set<(move: Move<M>) => void>();
  private readonly stateFns = new Set<(state: S) => void>();
  private readonly off: () => void;

  constructor(private readonly o: TurnsOptions<S, M>, readonly thing: WorldShared<Table<S, M>, unknown>, private readonly me: string, private readonly config: () => StepContext['config']) {
    this.told = this.table;
    this.known = new Set(this.told.last.map((x) => x[0]));
    this.off = thing.onState(() => this.tell());
  }

  private get ctx(): Omit<StepContext, 'owner'> {
    return { tick: this.thing.tick + 1, dt: (this.o.tickMs ?? 100) / 1000, config: this.config(), random: () => 0 };
  }

  /** The table with this player's moves that have not come back yet, those the rules still take. */
  private get table(): Table<S, M> {
    const t = this.thing.state;
    if (this.base === t) return this.shown;
    const same = this.base && markOf(this.base) === markOf(t);
    this.base = t;
    if (same) return this.shown; // told again: the same object, so what is drawn from it is not drawn again
    this.shown = t;
    for (const [id, x] of this.sent) {
      if (t.last.some((y) => y[0] === id)) continue;
      try {
        if (takes(this.o, this.shown, x.move, this.me, x.n)) this.shown = after(this.o, this.shown, id, x.move, this.me, this.ctx);
      } catch {
        // Not one the rules take after what others did meanwhile.
      }
    }
    return this.shown;
  }

  get state(): S {
    return this.table.s;
  }
  get moves(): number {
    return this.table.n;
  }
  get turn(): readonly string[] | 'anyone' {
    return turnOf(this.o, this.table.s);
  }
  get mine(): boolean {
    const who = this.turn;
    return (who === 'anyone' || who.includes(this.me)) && this.left !== 0;
  }
  get left(): number | undefined {
    const t = this.table, ms = limit(this.o, t.s);
    return ms === undefined || !turnOf(this.o, t.s).length ? undefined : Math.min(ms, Math.max(0, Math.round(ms - (this.thing.tick - t.at) * this.ctx.dt * 1000)));
  }

  may(move: M): boolean {
    const t = this.table;
    return this.mine && takes(this.o, t, move, this.me, t.n);
  }

  play(move: M): { id: string; outcome: Promise<Outcome> } {
    if (!this.may(move)) return { id: '', outcome: Promise.resolve('conflict') };
    const { n } = this.table;
    // (Run here first: what is wrong in the game's `apply` is told to whoever wrote it, now.)
    after(this.o, this.table, '', move, this.me, this.ctx);
    const { id, outcome } = this.thing.attempt('move', { n, m: move });
    if (!id) return { id, outcome };
    this.sent.set(id, { move, n });
    this.again();
    return {
      id,
      outcome: outcome.then((how) => {
        this.sent.delete(id);
        this.again();
        return how;
      }),
    };
  }

  /** What it sent changed: worked out again, and told. */
  private again(): void {
    this.base = undefined;
    this.tell();
  }

  private tell(): void {
    const t = this.table, was = this.told;
    if (t === was) return;
    this.told = t;
    const news = t.last.map((x, i) => ({ id: x[0], n: t.n - t.last.length + i + 1, by: x[1], move: x[2] })).filter((x) => !this.known.has(x.id));
    // (Those on their way and not shown now were told already: kept until they are settled.)
    this.known = new Set([...t.last.map((x) => x[0]), ...this.sent.keys()]);
    // Another table (this player went to another place): its moves were made before.
    if (t.o === was.o) for (const x of news) for (const fn of [...this.moveFns]) fn(x);
    if (markOf(t) !== markOf(was) || hashState(t.s) !== hashState(was.s)) for (const fn of [...this.stateFns]) fn(t.s);
  }

  onMove(fn: (move: Move<M>) => void): () => void {
    this.moveFns.add(fn);
    return () => this.moveFns.delete(fn);
  }
  onState(fn: (state: S) => void): () => void {
    this.stateFns.add(fn);
    return () => this.stateFns.delete(fn);
  }
  close(): void {
    this.off();
    this.thing.close();
  }
}
