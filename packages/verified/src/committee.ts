// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A shared thing (a boss, the ball, a door) kept by a small committee instead of one owner. One
 * member leads: it gathers the actions sent to the thing, runs one tick with them and sends the
 * tick (its actions and the hash of the state after it) to the others, who run it too and say
 * whether they got the same. A tick two members agree on is confirmed: kept in two places.
 *
 * The leader holds a lease, renewed by every tick its members answer. If it goes quiet for longer
 * than the lease, the next member takes over with the next term, once most of the committee agree
 * (each grants one term, and only to a member at least as far along as itself), and carries on from
 * its own last tick: what was confirmed is never lost, and no action is applied twice (each one is
 * sent to every member, so the new leader has the ones the old one never ran). A leader that hears
 * from none of its members for a lease stops; one that sees a higher term steps down. Members are
 * chosen by rendezvous hashing over the candidates the game gives (those with the thing near),
 * weighted by what each can carry, so every screen comes to the same list without voting.
 */
import { Rng, fnv1a, hashState } from '@mesh2play/core';
import type { Action, Position, StepContext, ThingId } from './kinds';

/** Messages of the committees. */
export const COMMITTEE_TAG = 'm2p.cm';
/** Ticks run at most in one call (a leader that took over catches up a little at a time). */
const CATCH_UP = 50;
/** Ticks kept: a member that falls behind further gets the whole state. */
const KEEP = 64;
/** Actions waiting at most (the oldest go first). */
const MAX_POOL = 4096;

/** What a committee runs: the `shared` kind's rules. */
export interface CommitteeSpec<S, A> {
  spawn(id: ThingId, ctx: StepContext): S;
  /** Depends only on its state, the actions that reached it this tick and the public positions given. */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: StepContext): S;
}

export interface CommitteeLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
}

/** Options for `Committee`. */
export interface CommitteeOptions<S, A> {
  me: string;
  /** The thing's id, the same everywhere. */
  id: ThingId;
  spec: CommitteeSpec<S, A>;
  links: CommitteeLinks;
  /** Players that may keep it (this one too, if it may), with what each can carry (default 1; a phone less). */
  candidates(): Iterable<{ id: string; weight?: number }>;
  /** Members (default 3; a function: as many as there are candidates for): one leads, the others run each tick too and confirm it. */
  size?: number | (() => number);
  /** Milliseconds per tick (default 100). */
  tickMs?: number;
  /** A leader silent this long has lost its lease (default 1500 ms). */
  leaseMs?: number;
  /** Public positions the step sees (those near the thing): the leader's go with each tick. */
  near?(): readonly Position[];
  /** For the deterministic random of each tick (default 'world'). */
  match?: string;
  config?: Readonly<Record<string, unknown>>;
  now?(): number;
}

type Tick<A> = { n: number; acts: Action<A>[]; near: Position[]; h: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);
const intOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);

/**
 * One player's part in keeping one shared thing: as its leader, as a member that confirms its ticks,
 * or just sending actions to it. Pass it every message tagged `COMMITTEE_TAG` (`receive`), call
 * `tick` a few times a second, `act` to do something to the thing.
 *
 * @example
 * ```ts
 * const boss = new Committee({ me, id: 'boss-1', spec, links, candidates: () => near });
 * boss.act({ name: 'hit', data: { damage: 12 } });
 * boss.onState((state, n, confirmed) => draw(state));
 * ```
 */
export class Committee<S, A> {
  private term = 0;
  private leaderId: string | null = null;
  /** The committee as its leader last said (agreed), in order: the leader first. */
  private list: string[] = [];
  private st: S;
  private n = 0;
  /** When tick 0 was (the first leader's clock, passed on with the state). */
  private t0: number;
  /** Ticks run lately (actions, positions, hash), and the states after them, to give a member that asks. */
  private readonly ran = new Map<number, Tick<A>>();
  private confirmedN = 0;
  /** The last tick another member agreed on (a committee of one confirms its own: not this). */
  private agreedN = 0;
  /** Actions sent to the thing that no tick ran yet, and those already run (not again). */
  private readonly pool = new Map<string, Action<A>>();
  private readonly done = new Map<string, number>();
  private seq = 0;
  // ---- as leader
  private readonly acks = new Map<number, Set<string>>();
  private ackedAt = -Infinity;
  // ---- as member
  private heardAt = -Infinity;
  private readonly voted = new Map<number, string>();
  private election: { term: number; votes: Set<string>; at: number } | null = null;
  private askedAt = -Infinity;
  private readonly fns = new Set<(state: S, n: number, confirmed: boolean) => void>();
  private readonly now: () => number;
  private readonly born: number;

  constructor(private readonly o: CommitteeOptions<S, A>) {
    this.now = o.now ?? (() => Date.now());
    this.t0 = this.now();
    this.born = this.t0;
    this.st = o.spec.spawn(o.id, this.ctx(0));
    this.list = this.choose();
  }

  /** The state as this player has it, and its tick. */
  get state(): S {
    return this.st;
  }
  get at(): number {
    return this.n;
  }
  /** The last tick two members agreed on. */
  get confirmed(): number {
    return this.confirmedN;
  }
  get leader(): string | null {
    return this.leaderId;
  }
  get currentTerm(): number {
    return this.term;
  }
  get members(): readonly string[] {
    return this.list;
  }
  get isLeader(): boolean {
    return this.leaderId === this.o.me;
  }

  /** Each tick this player runs: the state, its number, and whether two members have agreed on it. */
  onState(fn: (state: S, n: number, confirmed: boolean) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Does something to the thing: sent to every member, run once in the next tick of whoever leads. */
  act(action: { name: string; data: A; seen?: number }): string {
    const id = `${this.o.me.slice(0, 16)}:${++this.seq}:${Math.floor(this.now())}`;
    const a: Action<A> = { id, by: this.o.me, name: action.name, data: action.data, tick: this.n, ...(action.seen !== undefined ? { seen: action.seen } : {}) };
    this.take(a);
    for (const m of this.targets()) if (m !== this.o.me) this.send(m, { k: 'a', a });
    return id;
  }

  /** A message of the committees: true when it was one. */
  receive(from: string, raw: unknown): boolean {
    if (!isObj(raw) || raw.t !== COMMITTEE_TAG) return false;
    if (raw.i !== this.o.id) return true;
    const now = this.now();
    const t = intOf(raw.term);
    switch (raw.k) {
      case 'a':
        if (isObj(raw.a)) {
          const a = this.actionOf(raw.a);
          if (!a) return true;
          // From its actor (not passed on): to the leader too, or to the committee as this one knows it,
          // in case the actor did not know it.
          const key = `${a.by}|${a.id}`;
          if (a.by === from && !this.isLeader && !this.pool.has(key) && !this.done.has(key))
            for (const m of this.leaderId ? [this.leaderId] : this.list) if (m !== this.o.me && m !== from) this.send(m, { k: 'a', a });
          this.take(a);
        }
        return true;
      case 'b': {
        // A tick from a leader.
        const n = intOf(raw.n);
        const list = this.listOf(raw.m);
        if (t === null || n === null || !list || list[0] !== from) return true;
        if (t < this.term) return this.send(from, { k: 'x', term: this.term, l: this.leaderId, m: this.list }), true;
        // Two that started the same term at once (a committee of two, each alone): the lower id leads.
        if (t === this.term && this.isLeader && from > this.o.me) return this.send(from, { k: 'x', term: this.term, l: this.o.me, m: this.list }), true;
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list);
        this.list = list;
        this.heardAt = now;
        const c = intOf(raw.c);
        if (c !== null && c > this.confirmedN && c <= this.n) this.confirm(c);
        if (n <= this.n) return true;
        if (n > this.n + 1) return this.ask(from, now), true;
        const tick = this.tickOf(raw, n);
        if (!tick) return true;
        const next = this.run(this.st, tick);
        if (hashState(next) !== tick.h) return this.ask(from, now, true), true;
        this.advance(next, tick, true);
        this.send(from, { k: 'k', term: t, n, h: tick.h });
        return true;
      }
      case 'k': {
        // A member ran this tick and got the same: confirmed.
        const n = intOf(raw.n);
        if (!this.isLeader || t !== this.term || n === null || !this.list.includes(from)) return true;
        const mine = this.ran.get(n);
        if (!mine || raw.h !== mine.h) return true;
        this.ackedAt = now;
        let set = this.acks.get(n);
        if (!set) this.acks.set(n, (set = new Set()));
        set.add(from);
        if (n > this.confirmedN) this.confirm(n);
        if (n > this.agreedN) this.agreedN = n;
        return true;
      }
      case 'g':
        // A member that fell behind (or got another hash): the whole state.
        if (this.isLeader && this.list.includes(from)) this.send(from, { k: 's', term: this.term, n: this.n, s: this.st, z: this.t0, m: this.list, c: this.confirmedN, d: this.recent() });
        return true;
      case 's': {
        const n = intOf(raw.n), z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : null;
        const list = this.listOf(raw.m);
        if (t === null || n === null || z === null || !list || list[0] !== from || t < this.term) return true;
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list);
        this.list = list;
        this.heardAt = now;
        const run = new Set(Array.isArray(raw.d) ? raw.d.filter((x): x is string => typeof x === 'string') : []);
        this.giveBack((key) => !run.has(key), -1);
        this.st = raw.s as S;
        this.n = n;
        this.t0 = z;
        this.ran.clear();
        for (const key of run) this.forget(key, n);
        this.confirmedN = Math.min(this.confirmedN, n);
        const c = intOf(raw.c);
        this.confirm(Math.min(n, c ?? n));
        this.agreedN = this.confirmedN;
        // What still waits here goes to the leader (it may never have had it).
        for (const a of this.pool.values()) this.send(from, { k: 'a', a });
        for (const fn of [...this.fns]) fn(this.st, this.n, this.n <= this.confirmedN);
        return true;
      }
      case 'v': {
        // A member asks to lead the next term: granted once a term, when this one no longer hears
        // its leader, and only to a member at least as far along.
        const n = intOf(raw.n);
        if (t === null || n === null || t <= this.term) return true;
        // Not one of the committee any more: told who is.
        if (!this.list.includes(from)) return this.send(from, { k: 'x', term: this.term, l: this.leaderId, m: this.list }), true;
        const leaderAlive = this.leaderId !== null && this.leaderId !== this.o.me && now - this.heardAt < this.lease();
        if (leaderAlive || n < this.confirmedN || (this.voted.get(t) ?? from) !== from) return true;
        this.voted.set(t, from);
        this.send(from, { k: 'y', term: t });
        return true;
      }
      case 'y':
        if (this.election && t === this.election.term && this.list.includes(from)) {
          this.election.votes.add(from);
          if (this.election.votes.size >= this.needed()) this.lead(this.election.term, now);
        }
        return true;
      case 'x': {
        // A higher term elsewhere (this leader is stale), or the committee changed without this one.
        const list = this.listOf(raw.m);
        if (t === null || t < this.term || (t === this.term && !list)) return true;
        const l = idOf(raw.l);
        if (t > this.term || this.leaderId === null || (t === this.term && this.isLeader && l !== null && l < this.o.me)) {
          const was = this.isLeader || this.agreedN < this.n;
          this.term = t;
          this.leaderId = l;
          this.heardAt = now;
          this.election = null;
          // It ran ticks no other member agreed on (a leader cut off, or one alone): their actions to the leader.
          if (was && l && l !== this.o.me) {
            this.giveBack(() => true, this.agreedN);
            for (const a of this.pool.values()) this.send(l, { k: 'a', a });
          }
        }
        if (list) this.list = list;
        return true;
      }
    }
    return true;
  }

  /**
   * What a player outside the committee heard of it (with the thing's state, from its leader): where
   * its actions go. A higher term only.
   */
  observe(term: number, members: readonly string[]): void {
    if (term <= this.term || this.list.includes(this.o.me) || !members.length) return;
    this.term = term;
    this.leaderId = members[0] ?? null;
    this.list = [...members].slice(0, 16);
  }

  /** Leads (ticks), confirms, or takes over a silent leader. A few times a second. */
  tick(): void {
    const now = this.now();
    // No leader yet: the committee as this screen works it out (each one comes to the same list).
    if (!this.term && !this.leaderId) this.list = this.choose();
    if (this.isLeader) {
      // Heard from no member for a lease: maybe cut off from them all. It stops (another may lead).
      if (this.list.length > 1 && this.needed() > 1 && now - this.ackedAt > this.lease()) {
        this.leaderId = null;
        this.heardAt = -Infinity;
        return;
      }
      const target = Math.floor((now - this.t0) / this.tickMs());
      for (let i = 0; i < CATCH_UP && this.n < target; i++) this.lead1();
      return;
    }
    const silent = this.leaderId === null || now - this.heardAt >= this.lease();
    if (!silent) return;
    // No leader, or a silent one: the members in order try in turn, each a lease after the one before.
    const order = this.list.filter((m) => m !== this.leaderId);
    const place = order.indexOf(this.o.me);
    if (place < 0) return;
    // The first try goes at once when there never was a leader; after one, a lease after it went quiet.
    const first = !this.term && !this.leaderId;
    // The first committee waits for its members to be linked (two leases at most, then with those there are).
    if (first && this.list.length < this.k() && now - this.born < 2 * this.lease()) return;
    const since = Number.isFinite(this.heardAt) ? now - this.heardAt : now - this.t0;
    if (since < this.lease() * (first ? place : 1 + place)) return;
    if (this.election && now - this.election.at < this.lease()) return;
    // A committee of two: the one left carries on by itself (a drop pauses nothing). Of three or more,
    // most must agree, so two sides of a split never both lead.
    const term = this.term + 1;
    this.election = { term, votes: new Set([this.o.me]), at: now };
    this.voted.set(term, this.o.me);
    if (this.election.votes.size >= this.needed()) return this.lead(term, now);
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'v', term, n: this.n });
  }

  // ---- inside

  /** How many members it has. */
  private k(): number {
    const s = this.o.size;
    return Math.max(1, Math.min(16, Math.floor(typeof s === 'function' ? s() : (s ?? 3))));
  }

  private tickMs(): number {
    return this.o.tickMs ?? 100;
  }
  private lease(): number {
    return this.o.leaseMs ?? 1500;
  }
  /** Votes a term needs: most of the committee (a committee of two: the one left). */
  private needed(): number {
    const k = this.list.length;
    return k <= 2 ? 1 : Math.floor(k / 2) + 1;
  }

  private send(peer: string, body: Record<string, unknown>): boolean {
    return this.o.links.send(peer, { t: COMMITTEE_TAG, i: this.o.id, ...body }, { reliable: true });
  }

  /** The members by rendezvous hashing over the candidates, weighted by what each can carry. */
  private choose(): string[] {
    const k = this.k();
    const scored: [string, number][] = [];
    for (const c of this.o.candidates()) {
      const u = (fnv1a(`${this.o.id}|${c.id}`) + 0.5) / 4294967296;
      scored.push([c.id, -Math.log(u) / Math.max(1e-6, c.weight ?? 1)]);
    }
    scored.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
    return [...new Set(scored.map(([id]) => id))].slice(0, k);
  }

  /** Where an action goes: the committee as agreed, or as this player works it out. */
  private targets(): string[] {
    return this.list.length ? this.list : this.choose();
  }

  private follow(leader: string, term: number, list: string[]): void {
    this.term = term;
    this.leaderId = leader;
    this.election = null;
    if (!list.includes(this.o.me)) this.list = list;
  }

  /** Won a term: leads from its own last tick (every tick it has was agreed with the old leader). */
  private lead(term: number, now: number): void {
    this.term = term;
    this.leaderId = this.o.me;
    this.election = null;
    this.ackedAt = now;
    // The committee again: those still there in order, this one first.
    const fresh = this.choose().filter((m) => m !== this.o.me);
    const keep = this.list.filter((m) => m !== this.o.me && fresh.includes(m));
    this.list = [this.o.me, ...keep, ...fresh.filter((m) => !keep.includes(m))].slice(0, this.k());
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 's', term, n: this.n, s: this.st, z: this.t0, m: this.list, c: this.confirmedN, d: this.recent() });
  }

  /** One tick as leader: the actions waiting, oldest first, run and sent to the members. */
  private lead1(): void {
    const n = this.n + 1;
    const acts = [...this.pool.values()].sort((a, b) => a.tick - b.tick || (a.by < b.by ? -1 : a.by > b.by ? 1 : a.id < b.id ? -1 : 1)).slice(0, 256);
    const near = [...(this.o.near?.() ?? [])];
    const partial = { n, acts, near, h: 0 };
    const next = this.run(this.st, partial);
    const tick = { ...partial, h: hashState(next) };
    this.advance(next, tick, false);
    if (this.list.length <= 1) this.confirm(n);
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'b', term: this.term, n, a: acts, p: near, h: tick.h, m: this.list, c: this.confirmedN });
    // The committee follows who is near: one more round of choosing each second. The other
    // candidates hear who keeps it (where their actions go; they never start one of their own).
    if (n % Math.max(1, Math.round(1000 / this.tickMs())) === 0) {
      for (const c of this.o.candidates()) if (!this.list.includes(c.id)) this.send(c.id, { k: 'x', term: this.term, l: this.o.me, m: this.list });
      const fresh = this.choose().filter((m) => m !== this.o.me);
      const want = [this.o.me, ...fresh].slice(0, this.k());
      const joining = want.filter((m) => !this.list.includes(m));
      if (want.join() !== this.list.join()) {
        this.list = want;
        for (const m of joining) this.send(m, { k: 's', term: this.term, n: this.n, s: this.st, z: this.t0, m: this.list, c: this.confirmedN, d: this.recent() });
      }
    }
  }

  private run(state: S, tick: Pick<Tick<A>, 'n' | 'acts' | 'near'>): S {
    return this.o.spec.step(state, tick.acts, tick.near, this.ctx(tick.n));
  }

  private advance(next: S, tick: Tick<A>, member: boolean): void {
    this.st = next;
    this.n = tick.n;
    this.ran.set(tick.n, tick);
    if (this.ran.size > KEEP) this.ran.delete(Math.min(...this.ran.keys()));
    for (const a of tick.acts) this.forget(`${a.by}|${a.id}`, tick.n);
    for (const [n] of this.acks) if (n < tick.n - KEEP) this.acks.delete(n);
    // A member's tick matched the leader's hash: that tick is in two places.
    if (member) this.confirmedN = this.agreedN = Math.max(this.confirmedN, tick.n);
    for (const fn of [...this.fns]) fn(next, tick.n, tick.n <= this.confirmedN);
  }

  private confirm(n: number): void {
    if (n <= this.confirmedN) return;
    this.confirmedN = n;
  }

  /**
   * Actions of the ticks it ran past `after` that `lost` says the new leader did not run: waiting
   * again (the leader drops any it already ran), so none is lost.
   */
  private giveBack(lost: (key: string) => boolean, after: number): void {
    for (const [tn, tk] of this.ran) {
      if (tn <= after) continue;
      for (const a of tk.acts) {
        const key = `${a.by}|${a.id}`;
        if (!lost(key)) continue;
        this.done.delete(key);
        this.pool.set(key, a);
      }
    }
  }

  /** The actions run in the last `KEEP` ticks (sent with the state: a member does not run them again). */
  private recent(): string[] {
    const out: string[] = [];
    for (const [k, n] of this.done) if (n > this.n - KEEP) out.push(k);
    return out.slice(-16384);
  }

  /** An action was run (by a tick): out of the waiting ones, and never again. */
  private forget(key: string, n: number): void {
    this.pool.delete(key);
    this.done.set(key, n);
    if (this.done.size > 8192) for (const [k] of this.done) {
      this.done.delete(k);
      if (this.done.size <= 4096) break;
    }
  }

  private take(a: Action<A>): void {
    const key = `${a.by}|${a.id}`;
    if (this.done.has(key) || this.pool.has(key)) return;
    this.pool.set(key, a);
    if (this.pool.size > MAX_POOL) this.pool.delete(this.pool.keys().next().value!);
  }

  private ask(leader: string, now: number, diverged = false): void {
    if (now - this.askedAt < 300 && !diverged) return;
    this.askedAt = now;
    this.send(leader, { k: 'g' });
  }

  private actionOf(v: Record<string, unknown>): Action<A> | null {
    const id = idOf(v.id), by = idOf(v.by), name = typeof v.name === 'string' && v.name.length <= 64 ? v.name : null, tick = intOf(v.tick);
    if (!id || !by || name === null || tick === null) return null;
    return { id, by, name, data: v.data as A, tick, ...(intOf(v.seen) !== null ? { seen: v.seen as number } : {}) };
  }

  private tickOf(raw: Record<string, unknown>, n: number): Tick<A> | null {
    if (!Array.isArray(raw.a) || raw.a.length > 256 || !Array.isArray(raw.p) || raw.p.length > 1024 || typeof raw.h !== 'number') return null;
    const acts: Action<A>[] = [];
    for (const x of raw.a) {
      const a = isObj(x) ? this.actionOf(x) : null;
      if (!a) return null;
      acts.push(a);
    }
    const near = raw.p.filter((p): p is Position => isObj(p) && typeof p.x === 'number' && typeof p.y === 'number');
    return { n, acts, near, h: raw.h };
  }

  private listOf(v: unknown): string[] | null {
    if (!Array.isArray(v) || v.length === 0 || v.length > 16) return null;
    const ids = v.map(idOf);
    return ids.every((x): x is string => !!x) ? (ids as string[]) : null;
  }

  private ctx(tick: number): StepContext {
    let rng: Rng | undefined;
    const match = this.o.match ?? 'world';
    return {
      tick,
      dt: this.tickMs() / 1000,
      owner: `shared/${this.o.id}`,
      random: () => (rng ??= new Rng(fnv1a(`${match}|shared/${this.o.id}|${tick}`))).float(),
      config: this.o.config ?? {},
    };
  }
}
