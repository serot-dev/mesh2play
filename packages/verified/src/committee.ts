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
 *
 * What players add (`add`: hits, points) is kept in the committee's state as each player's running
 * total, signed by that player: a tick takes the newest of each, so a total sent twice, late or to
 * a new leader counts once, and none is lost when the leader changes. Votes are signed, so whoever
 * leads can show it (`mandate`): those outside the committee (the players of a tree) follow no
 * leader that most of the committee before it did not choose.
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
/** Players' totals in one tick at most (the rest go in the next), and players whose totals are kept. */
const MAX_TOTALS = 512;
const MAX_COUNTED = 65_536;
/** This player's own total goes again this often while it changed in the last half minute (a copy lost on the way, a new leader). */
const TOTAL_AGAIN_MS = 2000;
const TOTAL_ACTIVE_MS = 30_000;
/** Mandates kept and shown (a player that missed more changes of leader takes the newest, as a newcomer does). */
const CHAIN = 8;

/**
 * Who leads a committee's term, shown to those outside it: the term, its leader, the committee
 * that elected it and their signed votes; the committee of the term before as its leader last
 * signed it (`p`: whose votes count), and the committee now (`r`). See `checkMandate`.
 */
export interface Mandate {
  readonly i: string;
  readonly term: number;
  readonly l: string;
  readonly m: readonly string[];
  readonly v: readonly (readonly [string, string])[];
  readonly p?: Roster;
  readonly r?: Roster;
}

/** A committee as its leader signed it: the term, the leader, the members, the tick it changed at. */
export interface Roster {
  readonly term: number;
  readonly l: string;
  readonly m: readonly string[];
  readonly n: number;
  readonly s: string;
}

/** What a shared thing's step is given besides the actions: what each player added since the last tick (each once). */
export interface SharedContext extends StepContext {
  readonly added: ReadonlyMap<string, number>;
}

/** What a committee runs: the `shared` kind's rules. */
export interface CommitteeSpec<S, A> {
  spawn(id: ThingId, ctx: StepContext): S;
  /** Depends only on its state, the actions that reached it this tick and the public positions given. */
  step(state: S, actions: readonly Action<A>[], near: readonly Position[], ctx: SharedContext): S;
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
  /** A newcomer waits this long before it may start the first committee (default 0): one that exists may be shown to it first (`observe`). */
  settleMs?: number;
  /** Public positions the step sees (those near the thing): the leader's go with each tick. */
  near?(): readonly Position[];
  /** For the deterministic random of each tick (default 'world'). */
  match?: string;
  config?: Readonly<Record<string, unknown>>;
  /**
   * Signs this player's votes, its committee when it leads, and its total (`add`); `verify` checks
   * the others' (a player's id is its key). Without them nothing is signed (tests, a trusted room).
   */
  sign?(value: unknown): string;
  verify?(player: string, value: unknown, signature: string): boolean;
  now?(): number;
}

type Tick<A> = { n: number; acts: Action<A>[]; near: Position[]; tot: [string, number][]; h: number };
/** One tick run, not yet taken: the state after it, each player's new total, what each added, the totals' hash after it. */
type Ran<S> = { s: S; tot: Map<string, number>; added: Map<string, number>; th: number };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);
const intOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
const totalOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e15 ? v : null);
/** One player's total in the totals' hash (none: 0), so the hash is the same in any order and changes by one entry. */
const part = (id: string, v: number) => (v > 0 ? fnv1a(`${id}|${v}`) : 0);
/** A committee's votes needed: most of it (of two or one: one). */
const neededOf = (k: number) => (k <= 2 ? 1 : Math.floor(k / 2) + 1);
const voteOf = (i: string, term: number, l: string) => ({ t: 'm2p.cm.y', i, term, l });
const rosterOf = (i: string, r: Pick<Roster, 'term' | 'l' | 'm' | 'n'>) => ({ t: 'm2p.cm.m', i, term: r.term, l: r.l, m: r.m, n: r.n });

/**
 * Whether a mandate may be followed by one that knew `prev` (none: the first it sees): its votes
 * are signed, come from members of the committee before it (as that leader last signed it, or as
 * the mandate shows that leader signed it), and are most of it; a higher term; or the same term
 * and leader with a newer committee. Without `verify`, signatures are not checked.
 */
export function checkMandate(prev: Mandate | undefined, next: Mandate, verify?: (player: string, value: unknown, signature: string) => boolean): boolean {
  const ok = shapeOf(next);
  if (!ok || (prev && next.i !== prev.i)) return false;
  const signedRoster = (r: Roster | undefined, l: string) => !r || (r.l === l && (!verify || verify(l, rosterOf(next.i, r), r.s)));
  if (!signedRoster(next.r, next.l) || (next.r && next.r.term !== next.term)) return false;
  if (prev && next.term < prev.term) return false;
  if (prev && next.term === prev.term) return next.l === prev.l && (next.r?.n ?? -1) >= (prev.r?.n ?? -1);
  const voters = new Set<string>();
  for (const [id, sig] of next.v) {
    if (voters.has(id) || !next.m.includes(id)) return false;
    if (verify && !verify(id, voteOf(next.i, next.term, next.l), sig)) return false;
    voters.add(id);
  }
  if (!next.m.includes(next.l) || !voters.has(next.l)) return false;
  if (!prev) return voters.size >= neededOf(next.m.length);
  // Whose votes count: the committee before, as its leader last signed it.
  let base = prev.r?.m ?? prev.m;
  if (next.p && next.p.term === prev.term && next.p.l === prev.l && next.p.n >= (prev.r?.n ?? -1) && signedRoster(next.p, prev.l)) base = next.p.m;
  let n = 0;
  for (const id of voters) if (base.includes(id)) n++;
  return n >= neededOf(base.length);
}

function shapeOf(m: unknown): m is Mandate {
  if (!isObj(m) || !idOf(m.i) || intOf(m.term) === null || !idOf(m.l)) return false;
  const list = (v: unknown) => Array.isArray(v) && v.length > 0 && v.length <= 16 && v.every((x) => !!idOf(x));
  const roster = (r: unknown) => r === undefined || (isObj(r) && intOf(r.term) !== null && !!idOf(r.l) && list(r.m) && intOf(r.n) !== null && typeof r.s === 'string' && r.s.length <= 256);
  return list(m.m) && Array.isArray(m.v) && m.v.length <= 16 && m.v.every((x) => Array.isArray(x) && x.length === 2 && !!idOf(x[0]) && typeof x[1] === 'string' && x[1].length <= 256) && roster(m.p) && roster(m.r);
}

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
  // ---- totals: each player's counted (kept by the committee) and their hash; those offered, not yet counted; this player's own
  private readonly counted = new Map<string, number>();
  private totalsHash = 0;
  private readonly offered = new Map<string, number>();
  private mine = 0;
  private mineSent = 0;
  private mineAt = -Infinity;
  private mineSentAt = -Infinity;
  // ---- who leads: the mandates (newest last), the committee as its leader signed it
  private chain: Mandate[] = [];
  private roster: Roster | undefined;
  private rosterSent = -1;
  private readonly mandateFns = new Set<(m: Mandate) => void>();
  // ---- as leader
  private readonly acks = new Map<number, Set<string>>();
  private ackedAt = -Infinity;
  // ---- as member
  private heardAt = -Infinity;
  /** Since when its leader's ticks are too far behind the clock (`leaderGone`), and since when it has no leader to follow. */
  private behindSince = -Infinity;
  private goneAt = -Infinity;
  private readonly voted = new Map<number, string>();
  private election: { term: number; votes: Map<string, string>; at: number } | null = null;
  private askedAt = -Infinity;
  private readonly fns = new Set<(state: S, n: number, confirmed: boolean) => void>();
  private readonly now: () => number;
  private readonly born: number;

  constructor(private readonly o: CommitteeOptions<S, A>) {
    this.now = o.now ?? (() => Date.now());
    this.t0 = this.now();
    this.born = this.t0;
    this.st = o.spec.spawn(o.id, this.ctx(0, new Map()));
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

  /** A player's total as the committee counted it (0 if none). */
  countedOf(player: string): number {
    return this.counted.get(player) ?? 0;
  }

  /** Who leads, as its committee showed it (its newest mandate), and the ones before it (oldest first, `CHAIN` at most). */
  get mandate(): Mandate | undefined {
    return this.chain[this.chain.length - 1];
  }
  get mandates(): readonly Mandate[] {
    return this.chain;
  }

  /** Each time the mandate this player knows changes (a new leader, or the same with a new committee). */
  onMandate(fn: (m: Mandate) => void): () => void {
    this.mandateFns.add(fn);
    return () => this.mandateFns.delete(fn);
  }

  /**
   * Adds to this player's total (a hit, a point): it only grows, and the committee counts it once,
   * signed, whoever leads (sent to every member; the step sees it in `ctx.added`).
   */
  add(amount: number): void {
    if (!(Number.isFinite(amount) && amount > 0)) return;
    this.mine += amount;
    this.mineAt = this.now();
    this.sendTotal(this.mineAt);
  }

  /** At the leader: a player's total that came another way (up a tree), already checked: counted in the next tick. */
  offer(player: string, total: number): void {
    if (!idOf(player) || totalOf(total) === null || total <= this.countedOf(player)) return;
    if (total > (this.offered.get(player) ?? 0)) this.offered.set(player, total);
    if (this.offered.size > MAX_COUNTED) this.offered.delete(this.offered.keys().next().value!);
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
      case 't': {
        // A player's total, signed: kept to be counted by whoever leads (passed on as an action is).
        const v = totalOf(raw.v);
        if (v === null || v <= this.countedOf(from) || v <= (this.offered.get(from) ?? 0)) return true;
        if (this.o.verify && !(typeof raw.s === 'string' && this.o.verify(from, this.totalSigned(v), raw.s))) return true;
        this.offer(from, v);
        if (!this.isLeader) for (const m of this.leaderId ? [this.leaderId] : this.list) if (m !== this.o.me && m !== from) this.o.links.send(m, { t: COMMITTEE_TAG, i: this.o.id, k: 'u', p: from, v, s: raw.s }, { reliable: true });
        return true;
      }
      case 'u': {
        // A player's total passed on by a member: checked again (the member may lie), then kept.
        const p = idOf(raw.p), v = totalOf(raw.v);
        if (!p || v === null || v <= this.countedOf(p) || v <= (this.offered.get(p) ?? 0)) return true;
        if (this.o.verify && !(typeof raw.s === 'string' && this.o.verify(p, this.totalSigned(v), raw.s))) return true;
        this.offer(p, v);
        return true;
      }
      case 'b': {
        // A tick from a leader.
        const n = intOf(raw.n);
        const list = this.listOf(raw.m);
        if (t === null || n === null || !list || list[0] !== from) return true;
        if (t < this.term) return this.send(from, { k: 'x', term: this.term, l: this.leaderId, m: this.list, ...this.shown() }), true;
        // Two that started the same term at once (a committee of two, each alone): the lower id leads.
        if (t === this.term && this.isLeader && from > this.o.me) return this.send(from, { k: 'x', term: this.term, l: this.o.me, m: this.list, ...this.shown() }), true;
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list);
        this.list = list;
        this.heardAt = now;
        this.rosterIn(raw.r, from, t);
        const c = intOf(raw.c);
        if (c !== null && c > this.confirmedN && c <= this.n) this.confirm(c);
        if (n <= this.n) return true;
        if (n > this.n + 1) return this.ask(from, now), true;
        const tick = this.tickOf(raw, n);
        if (!tick) return true;
        const next = this.run(this.st, tick);
        if (this.hashOf(next) !== tick.h) return this.ask(from, now, true), true;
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
        if (this.isLeader && this.list.includes(from)) this.send(from, this.snapshot(this.term));
        return true;
      case 's': {
        const n = intOf(raw.n), z = typeof raw.z === 'number' && Number.isFinite(raw.z) ? raw.z : null;
        const list = this.listOf(raw.m);
        if (t === null || n === null || z === null || !list || list[0] !== from || t < this.term) return true;
        // Its counted totals, checked with the rest by the hash (a big one came in pieces).
        const counted = this.countedIn(raw.q);
        if (!counted) return true;
        let th = 0;
        for (const [id, v] of counted) th = (th + part(id, v)) >>> 0;
        if (typeof raw.h !== 'number' || this.mix(hashState(raw.s), th) !== raw.h) return true;
        if (t > this.term || this.leaderId !== from) this.follow(from, t, list);
        this.list = list;
        this.heardAt = now;
        this.chainIn(raw.md, from);
        this.rosterIn(raw.r, from, t);
        const run = new Set(Array.isArray(raw.d) ? raw.d.filter((x): x is string => typeof x === 'string') : []);
        this.giveBack((key) => !run.has(key), -1);
        this.st = raw.s as S;
        this.n = n;
        this.t0 = z;
        this.counted.clear();
        for (const [id, v] of counted) this.counted.set(id, v);
        this.totalsHash = th;
        for (const [id, v] of [...this.offered]) if (v <= this.countedOf(id)) this.offered.delete(id);
        this.ran.clear();
        for (const key of run) this.forget(key, n);
        this.confirmedN = Math.min(this.confirmedN, n);
        const c = intOf(raw.c);
        this.confirm(Math.min(n, c ?? n));
        this.agreedN = this.confirmedN;
        // What still waits here goes to the leader (it may never have had it).
        for (const a of this.pool.values()) this.send(from, { k: 'a', a });
        this.mineSentAt = -Infinity;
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
        const leaderAlive = this.leaderId !== null && this.leaderId !== this.o.me && !this.leaderGone(now);
        if (leaderAlive || n < this.confirmedN || (this.voted.get(t) ?? from) !== from) return true;
        this.voted.set(t, from);
        this.send(from, { k: 'y', term: t, ...(this.o.sign ? { s: this.o.sign(voteOf(this.o.id, t, from)) } : {}) });
        return true;
      }
      case 'y': {
        // A vote, signed: it goes in this leader's mandate.
        if (!this.election || t !== this.election.term || !this.list.includes(from)) return true;
        const sig = typeof raw.s === 'string' && raw.s.length <= 256 ? raw.s : '';
        if (this.o.verify && !this.o.verify(from, voteOf(this.o.id, t, this.o.me), sig)) return true;
        this.election.votes.set(from, sig);
        if (this.election.votes.size >= this.needed()) this.lead(this.election.term, now);
        return true;
      }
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
        // From the leader itself: its mandate (a leader that was deposed, a candidate, learn who leads now).
        if (l === from && t === this.term) this.chainIn(raw.md, from);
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
    if (term <= this.term || !members.length || (this.term > 0 && this.list.includes(this.o.me))) return;
    this.term = term;
    this.leaderId = members[0] ?? null;
    this.list = [...members].slice(0, 16);
    // A newcomer shown as a member: it waits a lease for the leader's state before it may stand.
    this.heardAt = this.now();
  }

  /** Leads (ticks), confirms, or takes over a silent leader. A few times a second. */
  tick(): void {
    const now = this.now();
    if (this.mine > this.mineSent || (this.mine > 0 && now - this.mineSentAt >= TOTAL_AGAIN_MS && now - this.mineAt <= TOTAL_ACTIVE_MS)) this.sendTotal(now);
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
    const silent = this.leaderId === null || this.leaderGone(now);
    if (!silent) return void (this.goneAt = -Infinity);
    if (!Number.isFinite(this.goneAt)) this.goneAt = now;
    // No leader, or a silent one: the members in order try in turn, each a lease after the one before.
    const order = this.list.filter((m) => m !== this.leaderId);
    const place = order.indexOf(this.o.me);
    if (place < 0) return;
    // The first try goes at once when there never was a leader; after one, a lease after it went quiet.
    const first = !this.term && !this.leaderId;
    // The first committee waits for one that exists to be shown (`settleMs`), and for its members to be linked (two leases at most, then with those there are).
    if (first && now - this.born < (this.o.settleMs ?? 0)) return;
    if (first && this.list.length < this.k() && now - this.born < 2 * this.lease()) return;
    // Since it went quiet or slow (a talking slow leader is heard all the time).
    const since = first ? now - this.born : now - this.goneAt;
    if (since < this.lease() * place) return;
    if (this.election && now - this.election.at < this.lease()) return;
    // A committee of two: the one left carries on by itself (a drop pauses nothing). Of three or more,
    // most must agree, so two sides of a split never both lead.
    const term = this.term + 1;
    this.election = { term, votes: new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]), at: now };
    this.voted.set(term, this.o.me);
    if (this.election.votes.size >= this.needed()) return this.lead(term, now);
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'v', term, n: this.n });
  }

  // ---- inside

  /**
   * Whether its leader has lost the lease: silent for a lease, or so slow that its ticks have been
   * more than half a lease behind the clock for a whole lease (a slow leader would slow everyone).
   */
  private leaderGone(now: number): boolean {
    if (now - this.heardAt >= this.lease()) return true;
    const behind = (Math.floor((now - this.t0) / this.tickMs()) - this.n) * this.tickMs();
    if (behind <= this.lease() / 2) {
      this.behindSince = -Infinity;
      return false;
    }
    if (!Number.isFinite(this.behindSince)) this.behindSince = now;
    return now - this.behindSince >= this.lease();
  }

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
    return neededOf(this.list.length);
  }

  /** This player's total, signed, to the committee (to itself too: it may lead). */
  private sendTotal(now: number): void {
    if (this.mine <= 0) return;
    this.mineSent = this.mine;
    this.mineSentAt = now;
    this.offer(this.o.me, this.mine);
    const s = this.o.sign?.(this.totalSigned(this.mine));
    for (const m of this.targets()) if (m !== this.o.me) this.send(m, { k: 't', v: this.mine, ...(s !== undefined ? { s } : {}) });
  }

  private totalSigned(v: number): unknown {
    return { t: 'm2p.cm.t', i: this.o.id, a: v };
  }

  /** As leader: its newest mandate, to show with what it tells others ('x'). */
  private shown(): Record<string, unknown> {
    return this.isLeader && this.mandate ? { md: [this.mandate] } : {};
  }

  /** The hash of a state with the totals' hash. */
  private mix(h: number, th: number): number {
    return (h ^ Math.imul(th, 0x9e3779b1)) >>> 0;
  }
  private hashOf(r: Ran<S>): number {
    return this.mix(hashState(r.s), r.th);
  }

  /** The whole state, to a member that joins or fell behind: the game's, the counted totals, the mandates, and their hash. */
  private snapshot(term: number): Record<string, unknown> {
    return { k: 's', term, n: this.n, s: this.st, q: [...this.counted], h: this.mix(hashState(this.st), this.totalsHash), z: this.t0, m: this.list, c: this.confirmedN, d: this.recent(), md: this.chain, ...(this.roster ? { r: this.roster } : {}) };
  }

  private countedIn(v: unknown): Map<string, number> | null {
    if (v === undefined) return new Map();
    if (!Array.isArray(v) || v.length > MAX_COUNTED) return null;
    const out = new Map<string, number>();
    for (const x of v) {
      if (!Array.isArray(x)) return null;
      const id = idOf(x[0]), n = totalOf(x[1]);
      if (!id || n === null) return null;
      out.set(id, n);
    }
    return out;
  }

  /** The mandates its leader sent: kept (the newest it shows), told to the game if new. */
  private chainIn(v: unknown, from: string): void {
    if (!Array.isArray(v) || !v.length || v.length > CHAIN) return;
    const head = v[v.length - 1] as Mandate;
    if (!shapeOf(head) || head.l !== from || head.i !== this.o.id) return;
    if (this.mandate && (head.term < this.mandate.term || (head.term === this.mandate.term && (head.r?.n ?? -1) <= (this.mandate.r?.n ?? -1)))) return;
    this.chain = (v as unknown[]).filter(shapeOf) as Mandate[];
    for (const fn of [...this.mandateFns]) fn(head);
  }

  /** The committee as its leader signed it (with a tick, or the whole state): kept, and in the mandate it shows. */
  private rosterIn(v: unknown, from: string, term: number): void {
    if (!isObj(v)) return;
    const r = v as unknown as Roster;
    if (intOf(r.term) !== term || r.l !== from || !this.listOf(r.m) || intOf(r.n) === null || typeof r.s !== 'string') return;
    if (this.roster && this.roster.term === term && this.roster.n >= r.n) return;
    this.roster = { term, l: from, m: [...r.m], n: r.n, s: r.s };
    const head = this.mandate;
    if (head && head.term === term && head.l === from) {
      this.chain = [...this.chain.slice(0, -1), { ...head, r: this.roster }];
      for (const fn of [...this.mandateFns]) fn(this.mandate!);
    }
  }

  /** As leader: the committee now, signed, in its mandate (sent with the next tick). */
  private signRoster(): void {
    const r = { term: this.term, l: this.o.me, m: [...this.list], n: this.n };
    this.roster = { ...r, s: this.o.sign ? this.o.sign(rosterOf(this.o.id, r)) : '' };
    const head = this.mandate;
    if (head && head.term === this.term && head.l === this.o.me) {
      this.chain = [...this.chain.slice(0, -1), { ...head, r: this.roster }];
      for (const fn of [...this.mandateFns]) fn(this.mandate!);
    }
  }

  private send(peer: string, body: Record<string, unknown>): boolean {
    return this.o.links.send(peer, { ...body, t: COMMITTEE_TAG, i: this.o.id }, { reliable: true });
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
    this.behindSince = -Infinity;
    this.term = term;
    this.leaderId = leader;
    this.election = null;
    if (!list.includes(this.o.me)) this.list = list;
  }

  /** Won a term: leads from its own last tick (every tick it has was agreed with the old leader). */
  private lead(term: number, now: number): void {
    const votes = this.election?.votes ?? new Map([[this.o.me, this.o.sign ? this.o.sign(voteOf(this.o.id, term, this.o.me)) : '']]);
    const electorate = this.list.includes(this.o.me) ? [...this.list] : [this.o.me, ...this.list].slice(0, 16);
    const before = this.roster && this.roster.term < term ? this.roster : undefined;
    this.term = term;
    this.leaderId = this.o.me;
    this.election = null;
    this.ackedAt = now;
    // Its mandate: the votes that made it leader, from the committee before.
    this.chain = [...this.chain, { i: this.o.id, term, l: this.o.me, m: electorate, v: [...votes].map(([id, s]) => [id, s] as const), ...(before ? { p: before } : {}) }].slice(-CHAIN);
    // The committee again: those still there in order, this one first.
    const fresh = this.choose().filter((m) => m !== this.o.me);
    const keep = this.list.filter((m) => m !== this.o.me && fresh.includes(m));
    this.list = [this.o.me, ...keep, ...fresh.filter((m) => !keep.includes(m))].slice(0, this.k());
    this.signRoster();
    this.rosterSent = this.roster!.n;
    for (const m of this.list) if (m !== this.o.me) this.send(m, this.snapshot(term));
  }

  /** One tick as leader: the actions waiting, oldest first, run and sent to the members. */
  private lead1(): void {
    const n = this.n + 1;
    const acts = [...this.pool.values()].sort((a, b) => a.tick - b.tick || (a.by < b.by ? -1 : a.by > b.by ? 1 : a.id < b.id ? -1 : 1)).slice(0, 256);
    const near = [...(this.o.near?.() ?? [])];
    const tot: [string, number][] = [];
    for (const [id, v] of this.offered) {
      if (tot.length >= MAX_TOTALS) break;
      if (v > this.countedOf(id)) tot.push([id, v]);
    }
    const partial = { n, acts, near, tot, h: 0 };
    const next = this.run(this.st, partial);
    const tick = { ...partial, h: this.hashOf(next) };
    this.advance(next, tick, false);
    if (this.list.length <= 1) this.confirm(n);
    const r = this.roster && this.roster.n !== this.rosterSent ? this.roster : undefined;
    if (r) this.rosterSent = r.n;
    for (const m of this.list) if (m !== this.o.me) this.send(m, { k: 'b', term: this.term, n, a: acts, p: near, ...(tot.length ? { q: tot } : {}), h: tick.h, m: this.list, c: this.confirmedN, ...(r ? { r } : {}) });
    // The committee follows who is near: one more round of choosing each second. The other
    // candidates hear who keeps it (where their actions go; they never start one of their own).
    if (n % Math.max(1, Math.round(1000 / this.tickMs())) === 0) {
      for (const c of this.o.candidates()) if (!this.list.includes(c.id)) this.send(c.id, { k: 'x', term: this.term, l: this.o.me, m: this.list, ...this.shown() });
      const fresh = this.choose().filter((m) => m !== this.o.me);
      const want = [this.o.me, ...fresh].slice(0, this.k());
      const joining = want.filter((m) => !this.list.includes(m));
      if (want.join() !== this.list.join()) {
        this.list = want;
        this.signRoster();
        this.rosterSent = this.roster!.n;
        for (const m of joining) this.send(m, this.snapshot(this.term));
      }
    }
  }

  /** Runs one tick on a state (not taken yet): each player's newest total first, then the step with what each added. */
  private run(state: S, tick: Pick<Tick<A>, 'n' | 'acts' | 'near' | 'tot'>): Ran<S> {
    const tot = new Map<string, number>();
    const added = new Map<string, number>();
    let th = this.totalsHash;
    for (const [id, v] of tick.tot) {
      const was = tot.get(id) ?? this.counted.get(id) ?? 0;
      if (v <= was || (!this.counted.has(id) && !tot.has(id) && this.counted.size + tot.size >= MAX_COUNTED)) continue;
      tot.set(id, v);
      added.set(id, (added.get(id) ?? 0) + v - was);
      th = (th - part(id, was) + part(id, v)) >>> 0;
    }
    return { s: this.o.spec.step(state, tick.acts, tick.near, this.ctx(tick.n, added)), tot, added, th };
  }

  private advance(r: Ran<S>, tick: Tick<A>, member: boolean): void {
    const next = r.s;
    this.st = next;
    this.n = tick.n;
    for (const [id, v] of r.tot) {
      this.counted.set(id, v);
      if (v >= (this.offered.get(id) ?? 0)) this.offered.delete(id);
    }
    this.totalsHash = r.th;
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
    const tot: [string, number][] = [];
    if (raw.q !== undefined) {
      if (!Array.isArray(raw.q) || raw.q.length > MAX_TOTALS) return null;
      for (const x of raw.q) {
        const id = Array.isArray(x) ? idOf(x[0]) : null, v = Array.isArray(x) ? totalOf(x[1]) : null;
        if (!id || v === null) return null;
        tot.push([id, v]);
      }
    }
    const acts: Action<A>[] = [];
    for (const x of raw.a) {
      const a = isObj(x) ? this.actionOf(x) : null;
      if (!a) return null;
      acts.push(a);
    }
    const near = raw.p.filter((p): p is Position => isObj(p) && typeof p.x === 'number' && typeof p.y === 'number');
    return { n, acts, near, tot, h: raw.h };
  }

  private listOf(v: unknown): string[] | null {
    if (!Array.isArray(v) || v.length === 0 || v.length > 16) return null;
    const ids = v.map(idOf);
    return ids.every((x): x is string => !!x) ? (ids as string[]) : null;
  }

  private ctx(tick: number, added: ReadonlyMap<string, number>): SharedContext {
    let rng: Rng | undefined;
    const match = this.o.match ?? 'world';
    return {
      tick,
      added,
      dt: this.tickMs() / 1000,
      owner: `shared/${this.o.id}`,
      random: () => (rng ??= new Rng(fnv1a(`${match}|shared/${this.o.id}|${tick}`))).float(),
      config: this.o.config ?? {},
    };
  }
}
