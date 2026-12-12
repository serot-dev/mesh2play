// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Verified P2P: every player runs what it controls and sees it at once; nobody waits for anybody.
 * Others are predicted exactly between their input changes (dead reckoning with the game's own
 * `step`), corrections are smoothed, and a player who goes silent keeps moving as an Echo.
 */
import { Rng, seedFrom } from '@mesh2play/core';
import type { Action, AnyKind, OwnSpec, PresenceSpec, StepContext, ThingId } from './kinds';
import { curve, difference, ease, offsetBy } from './numeric';

/** What the world needs from the network: any of the library's links (`PeerLinks`, `Weave`). */
export interface Links {
  broadcast(msg: unknown, options?: { reliable?: boolean }): unknown;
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
  /** Configuration pinned for the match, passed to every rule. */
  config?: Readonly<Record<string, unknown>>;
  /** Ticks between full states while nothing changes (default 15). */
  keepalive?: number;
  /** Milliseconds without news before a player's things move as Echoes (default 600). */
  silence?: number;
  /** Ticks an Echo keeps the last input before going to `idle` (or `echo()`) (default 30). */
  hold?: number;
  /** Milliseconds without news before a player is gone (default 10 000). */
  dropAfter?: number;
  /** Ticks one frame may run to catch up (default 8). */
  maxCatchUp?: number;
}

/** One thing as this screen draws it. */
export interface ThingView<S> {
  readonly id: ThingId;
  readonly kind: string;
  readonly owner: string;
  readonly state: S;
  /** Moved by an Echo: its player has gone silent. */
  readonly echo: boolean;
  /** The owner's tick of `state`. */
  readonly tick: number;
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
  state: unknown;
  input: unknown;
  guide: unknown;
  sentInput: string;
  sentTick: number;
  repeatAt: number;
  force: boolean;
  affects: Action<unknown>[];
}

interface Snap {
  n: number;
  s: unknown;
  i: unknown;
}

interface Remote {
  base: Snap & { g: unknown };
  cur: unknown;
  curTick: number;
  offset: unknown;
  offsetAt: number;
  snaps: Snap[];
}

interface Peer {
  heard: number;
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
}

type Msg = Record<string, unknown>;
const TAG = 'm2p.v';
const isObj = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
/** States sent every this many ticks by an `interpolate` kind. */
const EVERY = 3;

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
  private readonly mine = new Map<string, Mine>();
  private readonly peers = new Map<string, Peer>();
  private readonly values = new Map<string, { v: unknown; sentAt: number; dirty: boolean }>();
  private readonly seen = new Set<string>();
  private seq = 0;
  private pingAt = -Infinity;
  private counts = { corrections: 0, sent: 0, received: 0 };
  private readonly handlers: { join: ((p: string) => void)[]; leave: ((p: string) => void)[]; affected: ((a: Action<unknown>, kind: string) => void)[] } = { join: [], leave: [], affected: [] };
  private readonly off: () => void;
  private closed = false;

  constructor(options: VerifiedWorldOptions) {
    this.o = options;
    this.me = options.me;
    this.dt = 1000 / (options.hz ?? 60);
    this.now = options.now ?? (() => performance.now());
    this.epoch = this.now();
    for (const [name, k] of Object.entries(options.things)) {
      if (k.kind !== 'own') continue;
      const spec = k.spec as Spec;
      this.mine.set(name, {
        state: spec.spawn(this.me, this.ctx(0, `${name}/${this.me}`)),
        input: spec.idle,
        guide: undefined,
        sentInput: '',
        sentTick: -Infinity,
        repeatAt: -1,
        force: true,
        affects: [],
      });
    }
    this.off = options.links.onMessage((from, msg) => this.receive(from, msg));
  }

  /** This player's current tick. */
  get tick(): number {
    return this.ticks;
  }

  /** The input of this player's thing of `kind` (the only `own` kind when there is one), from the next tick. */
  move(input: unknown, kind?: string): void {
    this.own(kind).input = input;
  }

  /** What this player is aiming at (where it heads, whom it chases): Echoes use it if it drops. */
  guide(value: unknown, kind?: string): void {
    this.own(kind).guide = value;
  }

  /** Does something to another player's thing (a hit, a spell); its owner applies it with `affect`. */
  affect(player: string, name: string, data: unknown, kind?: string): string {
    const k = kind ?? this.onlyOwn();
    const id = `${this.me}:${++this.seq}`;
    this.send({ o: 'a', to: player, k, id, a: name, d: data }, true);
    return id;
  }

  /** Runs the ticks due by `now` (a few a frame at most) and brings the others up to date. Never waits. */
  frame(now: number = this.now()): { ran: number; alpha: number } {
    if (this.closed) return { ran: 0, alpha: 0 };
    const due = Math.floor((now - this.epoch) / this.dt);
    const most = this.o.maxCatchUp ?? 8;
    if (due - this.ticks > most * 8) this.ticks = due - most; // the tab slept: no rush to replay it all
    let ran = 0;
    while (this.ticks < due && ran < most) {
      this.runTick();
      ran++;
    }
    for (const [id, p] of this.peers) this.advance(id, p, now);
    this.housekeeping(now);
    return { ran, alpha: Math.min(1, Math.max(0, (now - this.epoch) / this.dt - this.ticks)) };
  }

  /** The things of `kind` to draw, by owner: this player's as they are, the others predicted or interpolated. */
  view<S>(kind: string, now: number = this.now()): ReadonlyMap<string, ThingView<S>> {
    const out = new Map<string, ThingView<S>>();
    const m = this.mine.get(kind);
    if (m) out.set(this.me, { id: this.me, kind, owner: this.me, state: m.state as S, echo: false, tick: this.ticks });
    const spec = this.spec(kind);
    if (!spec) return out;
    for (const [id, p] of this.peers) {
      const r = p.things.get(kind);
      if (!r) continue;
      const silent = now - p.heard > (this.o.silence ?? 600);
      const shown = spec.display === 'interpolate' ? this.between(spec, kind, id, p, r, now) : this.smoothed(spec, r, now);
      out.set(id, { id, kind, owner: id, state: shown.state as S, echo: silent, tick: shown.tick });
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

  /** Listens for players arriving, leaving (or lost), and for actions applied to this player's things. */
  on(event: 'join' | 'leave', fn: (player: string) => void): () => void;
  on(event: 'affected', fn: (action: Action<unknown>, kind: string) => void): () => void;
  on(event: 'join' | 'leave' | 'affected', fn: (...args: never[]) => void): () => void {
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
    this.send({ o: 'bye' }, true);
    this.dispose();
  }

  /** Stops listening, without telling anyone. */
  dispose(): void {
    this.closed = true;
    this.off();
  }

  // ------------------------------------------------------------------ this player's things

  private runTick(): void {
    const t = ++this.ticks;
    for (const [kind, m] of this.mine) {
      const spec = this.spec(kind)!;
      const key = `${kind}/${this.me}`;
      for (const a of m.affects.splice(0)) {
        if (!spec.affect) continue;
        m.state = spec.affect(m.state, { ...a, tick: t }, this.ctx(t, key));
        m.force = true;
        for (const fn of this.handlers.affected) fn({ ...a, tick: t }, kind);
      }
      m.state = spec.step(m.state, m.input, this.ctx(t, key));
      const input = JSON.stringify(m.input);
      const every = spec.display === 'interpolate' ? EVERY : (this.o.keepalive ?? 15);
      const changed = input !== m.sentInput;
      if (changed || m.force || t - m.sentTick >= every || t === m.repeatAt) {
        this.send({ o: 's', k: kind, n: t, s: m.state, i: m.input, ...(m.guide !== undefined ? { g: m.guide } : {}) }, false);
        // A change goes twice (a few ticks apart) so one lost packet costs nothing.
        if (changed || m.force) m.repeatAt = t + 3;
        m.sentInput = input;
        m.sentTick = t;
        m.force = false;
      }
    }
  }

  private own(kind?: string): Mine {
    const m = this.mine.get(kind ?? this.onlyOwn());
    if (!m) throw new Error(`VerifiedWorld: no own kind '${kind}'`);
    return m;
  }

  private onlyOwn(): string {
    if (this.mine.size !== 1) throw new Error('VerifiedWorld: say which own kind');
    return [...this.mine.keys()][0]!;
  }

  // ------------------------------------------------------------------ the others

  private receive(from: string, raw: unknown): void {
    if (this.closed || from === this.me || !isObj(raw) || raw.t !== TAG || raw.w !== (this.o.match ?? 'world')) return;
    if (raw.to !== undefined && raw.to !== this.me) return;
    const now = this.now();
    this.counts.received++;
    if (raw.o === 'bye') return this.drop(from);
    let p = this.peers.get(from);
    if (!p) {
      p = { heard: now, lags: [], transit: [], rtts: [], leadAt: now, things: new Map(), values: new Map() };
      this.peers.set(from, p);
      for (const fn of this.handlers.join) fn(from);
    }
    p.heard = now;
    switch (raw.o) {
      case 'ping':
        return this.send({ o: 'pong', to: from, a: raw.a }, false);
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
      case 'a': {
        const kind = typeof raw.k === 'string' ? raw.k : '';
        const m = this.mine.get(kind);
        if (!m || typeof raw.id !== 'string' || typeof raw.a !== 'string' || this.seen.has(raw.id) || !raw.id.startsWith(`${from}:`)) return;
        this.seen.add(raw.id);
        if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value!);
        m.affects.push({ id: raw.id, by: from, name: raw.a, data: raw.d, tick: this.ticks });
        return;
      }
      case 's':
        return this.state(from, p, raw, now);
    }
  }

  private state(from: string, p: Peer, raw: Msg, now: number): void {
    const kind = typeof raw.k === 'string' ? raw.k : '';
    const spec = this.spec(kind);
    const n = raw.n;
    if (!spec || typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return;
    if (spec.isState && !spec.isState(raw.s)) return;
    if (spec.isInput && !spec.isInput(raw.i)) return;
    const mineNow = (now - this.epoch) / this.dt;
    p.lags = [...p.lags.filter((l) => now - l.at < 3000), { at: now, lag: n - mineNow }];
    p.transit = [...p.transit.slice(-31), now - n * this.dt];
    let r = p.things.get(kind);
    if (r && n <= r.base.n) return; // old or repeated
    const base = { n, s: raw.s, i: raw.i, g: raw.g };
    if (!r) {
      r = { base, cur: raw.s, curTick: n, offset: undefined, offsetAt: 0, snaps: [] };
      p.things.set(kind, r);
      r.snaps = [{ n, s: raw.s, i: raw.i }];
      this.catchUp(from, p, kind, spec, r, now, 240);
      return;
    }
    r.snaps = [...r.snaps.filter((s) => s.n < n).slice(-15), { n, s: raw.s, i: raw.i }];
    // What was drawn, and the new prediction for the same tick: they differ only if an input changed
    // on the way. The difference fades out (`smooth`) instead of jumping.
    const shown = this.smoothed(spec, r, now);
    r.base = base;
    r.cur = raw.s;
    r.curTick = n;
    this.catchUp(from, p, kind, spec, r, now, 240, shown.tick);
    if (spec.display !== 'interpolate' && r.curTick === shown.tick && JSON.stringify(shown.state) !== JSON.stringify(r.cur)) {
      this.counts.corrections++;
      const jump = spec.snap?.(shown.state, r.cur) ?? false;
      r.offset = jump || (spec.smooth ?? 120) <= 0 ? undefined : difference(shown.state, r.cur);
      r.offsetAt = now;
    }
    this.catchUp(from, p, kind, spec, r, now, 240);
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

  private advance(id: string, p: Peer, now: number): void {
    for (const [kind, r] of p.things) {
      const spec = this.spec(kind);
      if (spec) this.catchUp(id, p, kind, spec, r, now, this.o.maxCatchUp ?? 8);
    }
  }

  private catchUp(id: string, p: Peer, kind: string, spec: Spec, r: Remote, now: number, most: number, upTo?: number): void {
    const target = upTo ?? Math.floor(this.theirTick(p, now));
    const silent = now - p.heard > (this.o.silence ?? 600);
    const hold = this.o.hold ?? 30;
    let steps = 0;
    while (r.curTick < target && steps++ < most) {
      const t = r.curTick + 1;
      const ctx = this.ctx(t, `${kind}/${id}`);
      const input = !silent || t - r.base.n <= hold ? r.base.i : spec.echo ? spec.echo(r.cur, r.base.i, r.base.g, ctx) : spec.idle;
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
  private between(spec: Spec, kind: string, id: string, p: Peer, r: Remote, now: number): { state: unknown; tick: number } {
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
    const silent = now - p.heard > (this.o.silence ?? 600);
    for (let t = last.n + 1; t <= Math.floor(d) && t - last.n <= 240; t++) {
      const ctx = this.ctx(t, `${kind}/${id}`);
      const input = !silent || t - last.n <= (this.o.hold ?? 30) ? last.i : spec.idle;
      state = spec.step(state, input, ctx);
    }
    return { state, tick: Math.floor(d) };
  }

  // ------------------------------------------------------------------ the rest

  private housekeeping(now: number): void {
    if (now - this.pingAt >= 2000) {
      this.pingAt = now;
      this.send({ o: 'ping', a: now }, false);
    }
    for (const [kind, v] of this.values) {
      const kd = this.o.things[kind];
      if (kd?.kind !== 'presence') continue;
      const gap = 1000 / ((kd.spec as PresenceSpec<unknown>).rate ?? 10);
      if ((v.dirty && now - v.sentAt >= gap) || now - v.sentAt >= 1000) {
        this.send({ o: 'p', k: kind, v: v.v }, false);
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

  private send(body: Msg, reliable: boolean): void {
    this.counts.sent++;
    this.o.links.broadcast({ t: TAG, w: this.o.match ?? 'world', ...body }, { reliable });
  }

  private spec(kind: string): Spec | undefined {
    const k = this.o.things[kind];
    return k?.kind === 'own' ? (k.spec as Spec) : undefined;
  }

  private ctx(tick: number, key: string): StepContext {
    let rng: Rng | undefined;
    const match = this.o.match ?? 'world';
    return {
      tick,
      dt: this.dt / 1000,
      random: () => (rng ??= new Rng(seedFrom(match, key, tick))).float(),
      config: this.o.config ?? {},
    };
  }
}
