// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Verified P2P: every player runs what it controls and sees it at once; nobody waits for anybody.
 * Others are predicted exactly between their input changes (dead reckoning with the game's own
 * `step`), corrections are smoothed, and a player who goes silent keeps moving as an Echo.
 */
import { Rng, seedFrom } from '@mesh2play/core';
import type { Action, AffectContext, AnyKind, OwnSpec, PresenceSpec, StepContext, ThingId, TickConfig } from './kinds';
import { curve, difference, ease, offsetBy } from './numeric';

/** What the world needs from the network: any of the library's links (`PeerLinks`, `Weave`). */
export interface Links {
  /**
   * To every player that should get it. `urgent`: it must reach them all at once (a hit's result, a
   * thing appearing). Otherwise a player that looks elsewhere may get only some of the updates of
   * the same `key` (one thing), less often.
   */
  broadcast(msg: unknown, options?: { reliable?: boolean; urgent?: boolean; key?: string }): unknown;
  /** To one player (an action on its thing, an answer). Without it, those go to all and only that one reads them. */
  send?(peer: string, msg: unknown, options?: { reliable?: boolean }): unknown;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
}

export interface VerifiedWorldOptions {
  /** This player. */
  me: string;
  links: Links;
  /** What each thing is, by name. */
  things: Readonly<Record<string, AnyKind>>;
  /** Keeps several worlds on the same links apart (default `'world'`). */
  match?: string;
  /** Ticks per second (default 60). */
  hz?: number;
  /** Milliseconds, monotonic (default `performance.now`). */
  now?: () => number;
  /** The settings every rule gets (`StepContext.config`). */
  config?: TickConfig;
  /** Ticks between full states while nothing changes (default 15). */
  keepalive?: number;
  /** Milliseconds without news before a player's things move as Echoes (default 600). */
  silence?: number;
  /** Ticks an Echo keeps the last input before going to `idle` (or `echo()`) (default 30). */
  hold?: number;
  /** Milliseconds without news before a player is gone (default 10 000). */
  dropAfter?: number;
  /**
   * Signs this player's actions with its device key: another player may then carry them (to a
   * target it cannot reach, an area beyond its links) and nobody can forge them on the way.
   */
  sign?(value: unknown): string;
  /** Checks a carried action's signature against its author's key (its player id). */
  verify?(by: string, value: unknown, signature: string): boolean;
  /** Whether the author of a carried action plays here (default: anyone; a key made up just now signs as well as any). */
  member?(by: string): boolean;
  /** Ticks one frame may run to catch up (default 8; in the background, where frames are rare, all that are due). */
  maxCatchUp?: number;
  /**
   * When tick 0 is, in `now()` time (default: when the world is made). Give every player the same
   * one (from a shared clock, such as the hub's) and their ticks line up: a race starts for all at once.
   */
  start?: number;
  /** Spawn this player's own things at once (default true; false for a spectator, who controls nothing). */
  spawn?: boolean;
}

/** One thing as this screen draws it. */
export interface ThingView<S> {
  /** The owner's id for a player's own thing; `owner/name` for another thing it runs (a bot). */
  readonly id: ThingId;
  readonly kind: string;
  readonly owner: string;
  /** '' for the player's own thing, else the name it was spawned with. */
  readonly name: string;
  /** What to draw. While a correction fades out, any of its numbers may be between two values. */
  readonly state: S;
  /**
   * `state` with no smoothing: where this screen works out that it is now, as its rules left it. For
   * the rules between things (who touches whom, a swap of places). Mine: `state` itself.
   */
  readonly exact: S;
  /** Moved by an Echo: its player has gone silent. */
  readonly echo: boolean;
  /** Its player is not at its screen (`setAway`): the page is in the background, the phone locked. */
  readonly away: boolean;
  /** What it runs with now: what its owner presses, as far as this screen knows. */
  readonly input: unknown;
  /** The owner's tick of `state`. */
  readonly tick: number;
  /**
   * The last state its owner sent, exactly as its owner had it at `lastTick` (a little old): what
   * to decide on when every screen must agree, such as who finished first. Mine: `state` itself.
   */
  readonly last: S;
  readonly lastTick: number;
}

/** How the world is doing (the `?net` readout). `waits` is always 0: nothing here waits. */
export interface WorldStats {
  readonly players: number;
  readonly echoes: number;
  /** Predictions of others that had to be corrected (an input changed on the way). */
  readonly corrections: number;
  readonly sent: number;
  readonly received: number;
  readonly waits: 0;
  /** Round trip to each player, ms. */
  readonly rtt: ReadonlyMap<string, number>;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the world holds kinds of any state */
type Spec = OwnSpec<any, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

interface Mine {
  kind: string;
  name: string;
  state: unknown;
  input: unknown;
  guide: unknown;
  sentInput: string;
  sentTick: number;
  repeatAt: number;
  force: boolean;
  affects: Action<unknown>[];
  /** Its last states, for `AffectContext.at`. */
  past: Snap[];
}

interface Snap {
  n: number;
  s: unknown;
  i: unknown;
}

interface Remote {
  kind: string;
  name: string;
  base: Snap & { g: unknown };
  cur: unknown;
  curTick: number;
  offset: unknown;
  offsetAt: number;
  snaps: Snap[];
  /** The tick of the state last drawn (`view`): what this player saw of it when acting on it. */
  shown?: number;
}

interface Peer {
  heard: number;
  /** Not at its screen, as it said with its state of tick `n`. */
  away?: { n: number; on: boolean };
  /** (their tick − my tick) at each arrival, with its time: the highest is the least delayed. */
  lags: { at: number; lag: number }[];
  /** (arrival ms − their tick × dt): their spread is the network's jitter. */
  transit: number[];
  rtts: number[];
  /** Their tick minus mine, as drawn: follows the estimate gently so the others never jump in time. */
  lead?: number;
  leadAt: number;
  things: Map<string, Remote>;
  values: Map<string, unknown>;
  /**
   * Things its owner hid from this player (until it shows them) or took out (for a moment), with the
   * last tick sent before: older states that come late are dropped.
   */
  hidden: Map<string, { n: number; until: number }>;
}

type Msg = Record<string, unknown>;
const TAG = 'm2p.v';
const isObj = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
/** A thing's key inside one owner: its kind, and its name ('' for the player's own). */
const keyOf = (kind: string, name: string) => (name ? `${kind}/${name}` : kind);
/** Names of extra things: short, without '/'. */
const NAME = /^[\w.:-]{1,64}$/;
/** States sent every this many ticks by an `interpolate` kind. */
const EVERY = 3;
/** What a player sent before leaving can still arrive for this long; and one that says goodbye may be back after this. */
const STRAY_MS = 1000;
const BYE_MS = 3000;
/** In the background: the ticks one frame runs at most (4 s at 60 a second). Beyond, the device slept. */
const AWAY_TICKS = 240;
/** And the silence of a player in the background that is no news: a page there runs once a second. */
const AWAY_SILENCE = 2000;
/** What a device that slept runs of its things to bring them up to date, at most: ticks, and ms. */
const REPLAY_TICKS = 7200;
const REPLAY_MS = 100;
/** Numbers of an author's actions remembered, and authors remembered. */
const MAX_TAKEN = 256;
const MAX_AUTHORS = 10_000;

/** A thing of this player's as it was at `tick`: the newest kept at or before it (the latest for a later tick). */
function pastOf(m: Mine, tick: number): unknown {
  const past = m.past;
  if (!past.length || tick < past[0]!.n) return undefined;
  for (let j = past.length - 1; j >= 0; j--) if (past[j]!.n <= tick) return past[j]!.s;
  return undefined;
}

/**
 * A world of Verified P2P things. Call `frame()` from the game's loop: it runs the ticks that are
 * due and never waits for anyone. `move()` steers this player's things; `view()` gives what to draw.
 *
 * @example
 * ```ts
 * const world = new VerifiedWorld({ me, links, things: { runner } });
 * world.move(input);
 * world.frame();
 * for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
 * ```
 */
export class VerifiedWorld {
  readonly me: string;
  private readonly o: VerifiedWorldOptions;
  private readonly dt: number;
  private readonly now: () => number;
  private readonly epoch: number;
  private ticks = 0;
  private readonly owned = new Map<string, Mine>();
  private readonly peers = new Map<string, Peer>();
  private readonly values = new Map<string, { v: unknown; sentAt: number; dirty: boolean }>();
  /** By author, the numbers of its actions taken lately; one at `low` or under is refused (taken, or too old to tell). */
  private readonly taken = new Map<string, { low: number; ids: Set<number> }>();
  /** Players who said goodbye or were removed, when, and until when what arrives from them (late, out of order) is ignored. */
  private readonly left = new Map<string, { at: number; until: number }>();
  private seq = 0;
  private pingAt = -Infinity;
  private counts = { corrections: 0, sent: 0, received: 0 };
  private readonly handlers: {
    join: ((p: string) => void)[];
    leave: ((p: string) => void)[];
    affected: ((a: Action<unknown>, kind: string, name: string) => void)[];
    tick: ((tick: number) => void)[];
  } = { join: [], leave: [], affected: [], tick: [] };
  private readonly off: () => void;
  private closed = false;
  private away = false;
  /** Away when its last tick ran, which is what the others know. */
  private wasAway = false;
  /** Running the tick it goes away with: nothing may come after it, so it is sent as what cannot be lost. */
  private leaving = false;
  private framedAt: number;

  constructor(options: VerifiedWorldOptions) {
    this.o = options;
    this.me = options.me;
    this.dt = 1000 / (options.hz ?? 60);
    this.now = options.now ?? (() => performance.now());
    this.epoch = options.start ?? this.now();
    this.framedAt = this.now();
    // Back in a match after a reload, its actions are not taken for those it sent before.
    this.seq = Date.now();
    if (options.spawn !== false) for (const [kind, k] of Object.entries(options.things)) if (k.kind === 'own') this.spawn(kind);
    this.off = options.links.onMessage((from, msg) => this.receive(from, msg));
  }

  /**
   * Starts running a thing of an `own` kind: this player's own (no `name`), or another one it runs
   * for everybody, such as a bot (`name`: letters, digits, `_ . : -`). The others see it as
   * `owner/name`. `state` defaults to the kind's `spawn`.
   */
  spawn(kind: string, name = '', state?: unknown): void {
    const spec = this.spec(kind);
    if (!spec) throw new Error(`VerifiedWorld: '${kind}' is not an own kind`);
    if (name && !NAME.test(name)) throw new Error(`VerifiedWorld: bad name '${name}'`);
    const id = name ? `${this.me}/${name}` : this.me;
    this.owned.set(keyOf(kind, name), {
      kind, name, state: state ?? spec.spawn(id, this.ctx(this.ticks, `${kind}/${id}`, this.me)), input: spec.idle, guide: undefined,
      sentInput: '', sentTick: -Infinity, repeatAt: -1, force: true, affects: [], past: [],
    });
  }

  /** Stops running a thing this player spawned; it disappears from every screen. */
  despawn(kind: string, name = ''): void {
    if (this.owned.delete(keyOf(kind, name))) this.send({ o: 'rm', k: kind, n: this.ticks, ...(name ? { x: name } : {}) }, true, true);
  }

  /** This player's current tick. */
  get tick(): number {
    return this.ticks;
  }

  /** The input of this player's thing of `kind` (the only `own` kind when there is one), from the next tick. */
  move(input: unknown, kind?: string, name = ''): void {
    const m = this.own(kind, name);
    if (name || !this.away) m.input = input;
  }

  /**
   * This player left its screen (the page went to the background, the phone was locked), or is back.
   * Away, its own thing has the `idle` input whatever `move` says, so it does not go on with a button
   * that was held, and the others are told at once (`ThingView.away`). What it runs for everybody
   * (bots) goes on.
   */
  setAway(away: boolean): void {
    if (this.closed || away === this.away) return;
    this.away = away;
    for (const m of this.owned.values()) {
      if (away && !m.name) m.input = this.spec(m.kind)!.idle;
      m.force = true;
    }
    if (!away) return void this.frame();
    this.wasAway = this.leaving = true;
    this.runTick(); // now: the next frame may be a second away, or never come
    this.leaving = false;
  }

  /** What this player is aiming at (where it heads, whom it chases): Echoes use it if it drops. */
  guide(value: unknown, kind?: string, name = ''): void {
    this.own(kind, name).guide = value;
  }

  /**
   * Does something to a player's thing (a hit, a spell): its owner applies it with the kind's
   * `affect` at its next tick, and the result reaches everyone with its state. The action carries
   * the thing's tick as this screen showed it (`Action.seen`), so the owner can check a shot against
   * where the thing was then. To one of this player's own things it applies here, at the next tick.
   * `thing`: the name of an extra thing (a bot).
   */
  affect(player: string, action: string, data: unknown, kind?: string, thing = ''): string {
    const k = kind ?? this.onlyOwn();
    const id = `${this.me}:${++this.seq}`;
    if (player === this.me) {
      this.owned.get(keyOf(k, thing))?.affects.push({ id, by: this.me, name: action, data, tick: this.ticks });
      return id;
    }
    const r = this.peers.get(player)?.things.get(keyOf(k, thing));
    const seen = r?.shown ?? r?.curTick;
    this.sendTo(player, this.signed({ o: 'a', to: player, k, ...(thing ? { x: thing } : {}), id, a: action, d: data, ...(seen !== undefined ? { v: seen } : {}) }), true);
    return id;
  }

  /**
   * Does something to every thing within `radius` of `center` (an explosion, a healing aura): each
   * owner applies it with the kind's `affect` to its things that were inside at this tick (`seen`
   * is this tick, so `ctx.at(action.seen)` is where each thing was), this player's own ones too.
   * `kind`: only things of that kind.
   */
  affectArea(center: { readonly x: number; readonly y: number }, radius: number, action: string, data: unknown, kind?: string): string {
    const id = `${this.me}:${++this.seq}`;
    const body = this.signed({ o: 'A', id, a: action, d: data, c: [center.x, center.y], r: radius, n: this.ticks, ...(kind !== undefined ? { k: kind } : {}) });
    this.area(this.me, body);
    this.send(body, true, true);
    return id;
  }

  /** An action with its author and, when this world signs, its signature (so others may carry it). */
  private signed(body: Msg): Msg {
    if (!this.o.sign) return body;
    const b = { ...body, b: this.me };
    return { ...b, s: this.o.sign({ w: this.o.match ?? 'world', ...b }) };
  }

  /** Who did an action: its sender, or the author of an action carried by someone else (signature checked). */
  private authorOf(from: string, raw: Msg): string | null {
    if (raw.b === undefined || raw.b === from) return from;
    if (typeof raw.b !== 'string' || typeof raw.s !== 'string' || !this.o.verify || this.gone(raw.b) || this.o.member?.(raw.b) === false) return null;
    const rest: Msg = { ...raw };
    delete rest.t;
    delete rest.s;
    delete rest.h; // the hop a carrier adds
    return this.o.verify(raw.b, rest, raw.s) ? raw.b : null;
  }

  /** An area action reaches this player's things that were inside it at its tick. */
  private area(by: string, raw: Msg): void {
    const c = raw.c, r = raw.r, n = raw.n;
    if (!Array.isArray(c) || c.length !== 2 || !c.every((v) => typeof v === 'number' && Number.isFinite(v))) return;
    if (typeof r !== 'number' || !Number.isFinite(r) || r < 0 || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return;
    const [cx, cy] = c as [number, number];
    for (const m of this.owned.values()) {
      if (raw.k !== undefined && m.kind !== raw.k) continue;
      const spec = this.spec(m.kind);
      if (!spec?.position || !spec.affect) continue;
      const then = n >= this.ticks ? m.state : pastOf(m, n);
      if (then === undefined) continue; // older than its past: too late to tell
      const at = spec.position(then);
      if (Math.hypot(at.x - cx, at.y - cy) > r) continue;
      m.affects.push({ id: raw.id as string, by, name: raw.a as string, data: raw.d, tick: this.ticks, seen: n });
    }
  }

  /** This player's own thing of `kind` as it is now (its own, or the extra one called `name`). */
  mine<S>(kind: string, name = ''): S | undefined {
    return this.owned.get(keyOf(kind, name))?.state as S | undefined;
  }

  /** Forgets a player at once (it was kicked): its things go and nothing more from it is read in this match, unless `readmit` lets it back. */
  remove(player: string): void {
    this.left.set(player, { at: this.now(), until: Infinity });
    this.drop(player);
  }

  /** A player that left or was removed is back (it has a new seat): it is read again, once nothing of before can arrive. */
  readmit(player: string): void {
    const l = this.left.get(player);
    if (l) l.until = Math.min(l.until, l.at + STRAY_MS);
  }

  private gone(player: string): boolean {
    const l = this.left.get(player);
    if (l && this.now() < l.until) return true;
    this.left.delete(player);
    return false;
  }

  /** Stops showing a player for now (out of sight): its things go, and come back with its next state. */
  forget(player: string): void {
    this.drop(player);
  }

  /** Runs the ticks due by `now` (a few a frame at most) and brings the others up to date. Never waits. */
  frame(now: number = this.now()): { ran: number; alpha: number } {
    if (this.closed) return { ran: 0, alpha: 0 };
    const due = Math.floor((now - this.epoch) / this.dt), few = this.o.maxCatchUp ?? 8;
    const most = this.away ? Math.max(few, Math.min(AWAY_TICKS, Math.ceil((now - this.framedAt) / this.dt) + few)) : few;
    this.framedAt = now;
    if (due - this.ticks > (this.away ? AWAY_TICKS : most * 8)) this.wake(due - few);
    this.wasAway = this.away;
    let ran = 0;
    while (this.ticks < due && ran < most) {
      this.runTick();
      ran++;
    }
    for (const [id, p] of this.peers) this.advance(id, p, now, most);
    this.housekeeping(now);
    return { ran, alpha: Math.min(1, Math.max(0, (now - this.epoch) / this.dt - this.ticks)) };
  }

  /** The things of `kind` to draw, by id: this player's as they are, the others predicted or interpolated. */
  view<S>(kind: string, now: number = this.now()): ReadonlyMap<string, ThingView<S>> {
    const out = new Map<string, ThingView<S>>();
    const spec = this.spec(kind);
    if (!spec) return out;
    for (const m of this.owned.values()) {
      if (m.kind !== kind) continue;
      const id = m.name ? `${this.me}/${m.name}` : this.me;
      out.set(id, { id, kind, owner: this.me, name: m.name, state: m.state as S, exact: m.state as S, echo: false, away: this.away, input: m.input, tick: this.ticks, last: m.state as S, lastTick: this.ticks });
    }
    for (const [owner, p] of this.peers) {
      const silent = this.silent(p, now);
      for (const r of p.things.values()) {
        if (r.kind !== kind) continue;
        const shown = spec.display === 'interpolate' ? this.between(spec, owner, p, r, now) : this.smoothed(spec, r, now);
        r.shown = shown.tick;
        const id = r.name ? `${owner}/${r.name}` : owner;
        out.set(id, { id, kind, owner, name: r.name, state: shown.state as S, exact: r.cur as S, echo: silent, away: p.away?.on ?? false, input: r.base.i, tick: shown.tick, last: r.base.s as S, lastTick: r.base.n });
      }
    }
    return out;
  }

  /** A `presence` kind: set this player's value, read the others'. */
  presence<T>(kind: string): { set(value: T): void; readonly others: ReadonlyMap<string, T> } {
    const peers = this.peers;
    return {
      set: (value: T) => this.values.set(kind, { v: value, sentAt: this.values.get(kind)?.sentAt ?? -Infinity, dirty: true }),
      get others() {
        const out = new Map<string, T>();
        for (const [id, p] of peers) if (p.values.has(kind)) out.set(id, p.values.get(kind) as T);
        return out;
      },
    };
  }

  /**
   * Listens for players arriving, leaving (or lost), actions applied to this player's things, and
   * each tick this player runs (after its things moved: the place to look at the others and react).
   */
  on(event: 'join' | 'leave', fn: (player: string) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string, name: string) => void): () => void;
  on(event: 'tick', fn: (tick: number) => void): () => void;
  on(event: 'join' | 'leave' | 'affected' | 'tick', fn: (...args: never[]) => void): () => void {
    const list = this.handlers[event] as unknown[];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  /** The players heard from, this one excluded. */
  get players(): readonly string[] {
    return [...this.peers.keys()];
  }

  stats(now: number = this.now()): WorldStats {
    const silence = this.o.silence ?? 600;
    const rtt = new Map<string, number>();
    for (const [id, p] of this.peers) if (p.rtts.length) rtt.set(id, Math.min(...p.rtts));
    return {
      players: this.peers.size,
      echoes: [...this.peers.values()].filter((p) => now - p.heard > silence).length,
      corrections: this.counts.corrections,
      sent: this.counts.sent,
      received: this.counts.received,
      waits: 0,
      rtt,
    };
  }

  /** Leaves on purpose: the others remove this player at once. */
  leave(): void {
    if (this.closed) return;
    this.send({ o: 'bye' }, true, true);
    this.dispose();
  }

  /** Stops listening, without telling anyone. */
  dispose(): void {
    this.closed = true;
    this.off();
  }

  // ------------------------------------------------------------------ this player's things

  /** How long a player may be quiet before its Echo takes over. */
  private patience(away: boolean): number {
    const ms = this.o.silence ?? 600;
    return away ? Math.max(ms, AWAY_SILENCE) : ms;
  }

  private silent(p: Peer, now: number): boolean {
    return now - p.heard > this.patience(p.away?.on ?? false);
  }

  /** What an Echo presses. */
  private echoes(spec: Spec, state: unknown, last: unknown, guide: unknown, ctx: StepContext): unknown {
    return spec.echo ? spec.echo(state, last, guide, ctx) : spec.idle;
  }

  /**
   * The device slept until tick `to`. The game went on for the others, and what they saw is what
   * happened: this player's own thing had nothing pressed (it braked, it fell, a lift took it up),
   * and what it runs for everybody (a bot) went on as an Echo.
   */
  private wake(to: number): void {
    const from = this.ticks, until = performance.now() + REPLAY_MS, still = from + Math.floor(this.patience(this.wasAway) / this.dt);
    for (const m of this.owned.values()) {
      const spec = this.spec(m.kind)!, key = this.keyOwn(m);
      for (let t = Math.max(from, to - REPLAY_TICKS) + 1; t <= to && (t % 64 !== 0 || performance.now() < until); t++) {
        const ctx = this.ctx(t, key, this.me);
        m.state = spec.step(m.state, !m.name ? spec.idle : t <= still ? m.input : this.echoes(spec, m.state, m.input, m.guide, ctx), ctx);
      }
      m.past = [];
    }
    for (const m of this.owned.values()) m.force = true;
    this.ticks = to;
  }

  /** The key of one of this player's things, the same on every screen (its random numbers come from it). */
  private keyOwn(m: { kind: string; name: string }): string {
    return `${m.kind}/${m.name ? `${this.me}/${m.name}` : this.me}`;
  }

  private runTick(): void {
    const t = ++this.ticks;
    for (const m of this.owned.values()) {
      const spec = this.spec(m.kind)!, key = this.keyOwn(m);
      for (const a of m.affects.splice(0)) {
        if (!spec.affect) continue;
        const ctx: AffectContext<unknown> = { ...this.ctx(t, key, this.me), at: (tick) => pastOf(m, tick) };
        m.state = spec.affect(m.state, { ...a, tick: t }, ctx);
        m.force = true;
        for (const fn of this.handlers.affected) fn({ ...a, tick: t }, m.kind, m.name);
      }
      m.state = spec.step(m.state, m.input, this.ctx(t, key, this.me));
      m.past.push({ n: t, s: m.state, i: m.input });
      const keep = Math.ceil((spec.rewind ?? 250) / this.dt) + 1;
      if (m.past.length > keep) m.past.splice(0, m.past.length - keep);
      const input = JSON.stringify(m.input);
      const every = spec.display === 'interpolate' ? EVERY : (this.o.keepalive ?? 15);
      const changed = input !== m.sentInput;
      if (changed || m.force || t - m.sentTick >= every || t === m.repeatAt) {
        const body = { o: 's', k: m.kind, ...(m.name ? { x: m.name } : {}), n: t, s: m.state, i: m.input, ...(m.guide !== undefined ? { g: m.guide } : {}), ...(this.away ? { z: 1 } : {}) };
        this.send(body, this.leaving, m.force, keyOf(m.kind, m.name));
        // A change goes twice (a few ticks apart) so one lost packet costs nothing.
        if (changed || m.force) m.repeatAt = t + 3;
        m.sentInput = input;
        m.sentTick = t;
        m.force = false;
      }
    }
    for (const fn of this.handlers.tick) fn(t);
  }

  private own(kind: string | undefined, name: string): Mine {
    const k = kind ?? this.onlyOwn();
    const m = this.owned.get(keyOf(k, name));
    if (!m) throw new Error(`VerifiedWorld: no own thing '${keyOf(k, name)}'`);
    return m;
  }

  private onlyOwn(): string {
    const kinds = new Set([...this.owned.values()].map((m) => m.kind));
    if (kinds.size !== 1) throw new Error('VerifiedWorld: say which own kind');
    return [...kinds][0]!;
  }

  // ------------------------------------------------------------------ the others

  private receive(from: string, raw: unknown): void {
    if (this.closed || from === this.me || this.gone(from) || !isObj(raw) || raw.t !== TAG || raw.w !== (this.o.match ?? 'world')) return;
    if (raw.to !== undefined && raw.to !== this.me) return;
    const now = this.now();
    this.counts.received++;
    if (raw.o === 'bye') {
      this.left.set(from, { at: now, until: now + BYE_MS });
      return this.drop(from);
    }
    let p = this.peers.get(from);
    if (!p) {
      p = { heard: now, lags: [], transit: [], rtts: [], leadAt: now, things: new Map(), values: new Map(), hidden: new Map() };
      this.peers.set(from, p);
      for (const fn of this.handlers.join) fn(from);
    }
    p.heard = now;
    switch (raw.o) {
      case 'ping':
        return this.sendTo(from, { o: 'pong', to: from, a: raw.a }, false);
      case 'pong':
        if (typeof raw.a === 'number' && Number.isFinite(raw.a)) p.rtts = [...p.rtts.slice(-4), Math.max(0, now - raw.a)];
        return;
      case 'p': {
        const k = raw.k;
        const kind = typeof k === 'string' ? this.o.things[k] : undefined;
        if (kind?.kind !== 'presence') return;
        const spec = kind.spec as PresenceSpec<unknown>;
        if (spec.isValue && !spec.isValue(raw.v)) return;
        p.values.set(k as string, raw.v);
        return;
      }
      case 'rm':
      case 'h': {
        // Taken out (`rm`), or hidden from this player by its owner (`h`): gone at once, not left as an Echo.
        const name = typeof raw.x === 'string' ? raw.x : '';
        if (typeof raw.k !== 'string') return;
        const key = keyOf(raw.k, name);
        const last = p.things.get(key)?.base.n ?? -1;
        p.things.delete(key);
        // A state sent before, arriving late, does not bring it back.
        for (const [k, h] of p.hidden) if (now > h.until) p.hidden.delete(k);
        if (p.hidden.has(key) || p.hidden.size < 64)
          p.hidden.set(key, { n: Math.max(last, typeof raw.n === 'number' && Number.isSafeInteger(raw.n) ? raw.n : -1), until: raw.o === 'h' ? Infinity : now + STRAY_MS });
        return;
      }
      case 'a': {
        const kind = typeof raw.k === 'string' ? raw.k : '';
        const m = this.owned.get(keyOf(kind, typeof raw.x === 'string' ? raw.x : ''));
        if (!m || typeof raw.id !== 'string' || typeof raw.a !== 'string') return;
        const by = this.authorOf(from, raw);
        if (by === null || !this.first(by, raw.id)) return;
        const seen = typeof raw.v === 'number' && Number.isSafeInteger(raw.v) && raw.v >= 0 ? raw.v : undefined;
        m.affects.push({ id: raw.id, by, name: raw.a, data: raw.d, tick: this.ticks, ...(seen !== undefined ? { seen } : {}) });
        return;
      }
      case 'A': {
        if (typeof raw.id !== 'string' || typeof raw.a !== 'string') return;
        const by = this.authorOf(from, raw);
        if (by === null || !this.first(by, raw.id)) return;
        return this.area(by, raw);
      }
      case 's':
        return this.state(from, p, raw, now);
    }
  }

  /**
   * Whether this action of `by` comes for the first time: carried twice, it is applied once. Each
   * author has its own list, so nobody can push another's old actions out of it to repeat them.
   */
  private first(by: string, id: string): boolean {
    const n = Number(id.slice(by.length + 1));
    if (!Number.isSafeInteger(n) || id !== `${by}:${n}`) return false;
    const t = this.taken.get(by) ?? { low: -1, ids: new Set<number>() };
    if (n <= t.low || t.ids.has(n)) return false;
    t.ids.add(n);
    if (t.ids.size > MAX_TAKEN) t.ids.delete((t.low = Math.min(...t.ids)));
    // (The authors heard least lately go first.)
    this.taken.delete(by);
    this.taken.set(by, t);
    if (this.taken.size > MAX_AUTHORS) this.taken.delete(this.taken.keys().next().value!);
    return true;
  }

  private state(from: string, p: Peer, raw: Msg, now: number): void {
    const kind = typeof raw.k === 'string' ? raw.k : '';
    const name = raw.x === undefined ? '' : typeof raw.x === 'string' && NAME.test(raw.x) ? raw.x : null;
    const spec = this.spec(kind);
    const n = raw.n;
    if (!spec || name === null || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return;
    if (name && !p.things.has(keyOf(kind, name)) && p.things.size >= 64) return; // a player runs a few things, not thousands
    if (spec.isState && !spec.isState(raw.s)) return;
    if (spec.isInput && !spec.isInput(raw.i)) return;
    if (n > (p.away?.n ?? -1)) p.away = { n, on: raw.z === 1 };
    const mineNow = (now - this.epoch) / this.dt;
    p.lags = [...p.lags.filter((l) => now - l.at < 3000), { at: now, lag: n - mineNow }];
    p.transit = [...p.transit.slice(-31), now - n * this.dt];
    const key = keyOf(kind, name);
    const hidden = p.hidden.get(key);
    if (hidden !== undefined) {
      if (n <= hidden.n) return; // sent before it hid, or was taken out
      p.hidden.delete(key);
    }
    let r = p.things.get(key);
    if (r && n <= r.base.n) return; // old or repeated
    const base = { n, s: raw.s, i: raw.i, g: raw.g };
    if (!r) {
      r = { kind, name, base, cur: raw.s, curTick: n, offset: undefined, offsetAt: 0, snaps: [] };
      p.things.set(key, r);
      r.snaps = [{ n, s: raw.s, i: raw.i }];
      this.catchUp(from, p, spec, r, now, 240);
      return;
    }
    r.snaps = [...r.snaps.filter((s) => s.n < n).slice(-15), { n, s: raw.s, i: raw.i }];
    // What was drawn, and the new prediction for the same tick: they differ only if an input changed
    // on the way. The difference fades out (`smooth`) instead of jumping.
    const shown = this.smoothed(spec, r, now);
    r.base = base;
    r.cur = raw.s;
    r.curTick = n;
    this.catchUp(from, p, spec, r, now, 240, shown.tick);
    if (spec.display !== 'interpolate' && r.curTick === shown.tick && JSON.stringify(shown.state) !== JSON.stringify(r.cur)) {
      this.counts.corrections++;
      const jump = spec.snap?.(shown.state, r.cur) ?? false;
      r.offset = jump || (spec.smooth ?? 120) <= 0 ? undefined : difference(shown.state, r.cur);
      r.offsetAt = now;
    }
    this.catchUp(from, p, spec, r, now, 240);
  }

  /**
   * Their tick now, as this screen estimates it: the least delayed arrival of the last 3 s plus
   * half the best round trip. The estimate moves at most 2 ticks a second (it jumps only when it is
   * far off, after a sleep or a reconnection), so the others never jump in time.
   */
  private theirTick(p: Peer, now: number): number {
    const mine = (now - this.epoch) / this.dt;
    if (!p.lags.length) return mine + (p.lead ?? 0);
    const oneWay = p.rtts.length ? Math.min(...p.rtts) / 2 / this.dt : 0;
    const target = Math.max(...p.lags.map((l) => l.lag)) + oneWay;
    if (p.lead === undefined || Math.abs(target - p.lead) > 30) p.lead = target;
    else {
      const most = (Math.max(0, now - p.leadAt) / 1000) * 2;
      p.lead += Math.max(-most, Math.min(most, target - p.lead));
    }
    p.leadAt = now;
    return mine + p.lead;
  }

  private advance(id: string, p: Peer, now: number, most: number): void {
    for (const r of p.things.values()) {
      const spec = this.spec(r.kind);
      if (spec) this.catchUp(id, p, spec, r, now, most);
    }
  }

  private catchUp(owner: string, p: Peer, spec: Spec, r: Remote, now: number, most: number, upTo?: number): void {
    const target = upTo ?? Math.floor(this.theirTick(p, now));
    const silent = this.silent(p, now);
    const hold = this.o.hold ?? 30;
    let steps = 0;
    while (r.curTick < target && steps++ < most) {
      const t = r.curTick + 1;
      const ctx = this.ctx(t, `${r.kind}/${r.name ? `${owner}/${r.name}` : owner}`, owner);
      // (Nobody plays for one that left its screen: it has nothing pressed, however long it is away.)
      const input = !silent || t - r.base.n <= hold || (p.away?.on && !r.name) ? r.base.i : this.echoes(spec, r.cur, r.base.i, r.base.g, ctx);
      r.cur = spec.step(r.cur, input, ctx);
      r.curTick = t;
    }
  }

  /** `predict`: the prediction, with the last correction fading out along an ease. */
  private smoothed(spec: Spec, r: Remote, now: number): { state: unknown; tick: number } {
    if (r.offset === undefined) return { state: r.cur, tick: r.curTick };
    const f = 1 - ease((now - r.offsetAt) / (spec.smooth ?? 120));
    if (f <= 0) {
      r.offset = undefined;
      return { state: r.cur, tick: r.curTick };
    }
    return { state: offsetBy(r.cur, r.offset, f), tick: r.curTick };
  }

  /** `interpolate`: slightly in the past, on a curve through the last states; the delay follows the jitter. */
  private between(spec: Spec, owner: string, p: Peer, r: Remote, now: number): { state: unknown; tick: number } {
    const tr = p.transit;
    const mean = tr.reduce((a, b) => a + b, 0) / Math.max(1, tr.length);
    const sd = Math.sqrt(tr.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, tr.length));
    const delay = EVERY + 1 + Math.ceil((4 * sd) / this.dt);
    const d = this.theirTick(p, now) - delay;
    const s = r.snaps;
    for (let j = s.length - 2; j >= 0; j--) {
      const a = s[j]!, b = s[j + 1]!;
      if (a.n <= d && d <= b.n) {
        const t = (d - a.n) / Math.max(1, b.n - a.n);
        return { state: curve(s[j - 1]?.s ?? a.s, a.s, b.s, s[j + 2]?.s ?? b.s, t), tick: Math.floor(d) };
      }
    }
    // Nothing late enough yet, or the newest is older than the delay: from the newest on.
    const last = s.at(-1);
    if (!last || d <= last.n) return { state: last?.s ?? r.cur, tick: last?.n ?? r.curTick };
    let state = last.s;
    const silent = this.silent(p, now);
    for (let t = last.n + 1; t <= Math.floor(d) && t - last.n <= 240; t++) {
      const ctx = this.ctx(t, `${r.kind}/${r.name ? `${owner}/${r.name}` : owner}`, owner);
      const input = !silent || t - last.n <= (this.o.hold ?? 30) ? last.i : spec.idle;
      state = spec.step(state, input, ctx);
    }
    return { state, tick: Math.floor(d) };
  }

  // ------------------------------------------------------------------ the rest

  private housekeeping(now: number): void {
    if (now - this.pingAt >= 2000) {
      this.pingAt = now;
      this.send({ o: 'ping', a: now }, false, false, 'ping');
    }
    for (const [kind, v] of this.values) {
      const kd = this.o.things[kind];
      if (kd?.kind !== 'presence') continue;
      const gap = 1000 / ((kd.spec as PresenceSpec<unknown>).rate ?? 10);
      if ((v.dirty && now - v.sentAt >= gap) || now - v.sentAt >= 1000) {
        this.send({ o: 'p', k: kind, v: v.v }, false, false, `p:${kind}`);
        v.sentAt = now;
        v.dirty = false;
      }
    }
    const lost = this.o.dropAfter ?? 10_000;
    for (const [id, p] of this.peers) if (now - p.heard > lost) this.drop(id);
  }

  private drop(id: string): void {
    if (!this.peers.delete(id)) return;
    for (const fn of this.handlers.leave) fn(id);
  }

  /** To everyone that should get it; `urgent` (and anything reliable) reaches them all at once. */
  private send(body: Msg, reliable: boolean, urgent = reliable, key?: string): void {
    this.counts.sent++;
    this.o.links.broadcast({ t: TAG, w: this.o.match ?? 'world', ...body }, { reliable, urgent, ...(key !== undefined ? { key } : {}) });
  }

  /** To one player (through all, when the links cannot send to one). */
  private sendTo(peer: string, body: Msg, reliable: boolean): void {
    this.counts.sent++;
    const msg = { t: TAG, w: this.o.match ?? 'world', ...body };
    if (this.o.links.send) this.o.links.send(peer, msg, { reliable });
    else this.o.links.broadcast(msg, { reliable, urgent: true });
  }

  private spec(kind: string): Spec | undefined {
    const k = this.o.things[kind];
    return k?.kind === 'own' ? (k.spec as Spec) : undefined;
  }

  private ctx(tick: number, key: string, owner: string): StepContext {
    let rng: Rng | undefined;
    const match = this.o.match ?? 'world';
    return {
      tick,
      dt: this.dt / 1000,
      owner,
      random: () => (rng ??= new Rng(seedFrom(match, key, tick))).float(),
      config: typeof this.o.config === 'function' ? this.o.config(this.epoch + tick * this.dt) : this.o.config ?? {},
    };
  }
}
