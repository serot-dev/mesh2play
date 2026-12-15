// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A tree for something many players follow at once: a boss, a match's scoreboard, a document, a
 * gathering. What its root publishes goes down the tree, signed by the root, each player passing it
 * on to a few; what the players add goes up, merged on the way, so the root hears a few messages
 * whatever the crowd. Nobody links with the root but its children.
 */
import { Rng } from '@mesh2play/core';

/** The links a tree needs: any transport (`mesh2play` gives its own). */
export interface TopicLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  /** Links with a player (to join under it). */
  connect(peer: string): void;
  /** That link is no longer needed by the tree. */
  release(peer: string): void;
}

/** Options for `Topic`. */
export interface TopicOptions<A> {
  /** This player's id. */
  me: string;
  /** The tree's name, the same for every player in it. */
  name: string;
  /** Who publishes (and hears what is added). */
  root: string;
  links: TopicLinks;
  /** Players this one is linked with now: a member among them is asked for a place first. */
  near?: () => Iterable<string>;
  /** How many players it passes things on to (default 8; 0: a leaf, as a phone should be). */
  fanout?: number;
  /** Signs what the root publishes (the root's device key); the others check it with `verify`. */
  sign?: (value: unknown) => string;
  verify?: (player: string, value: unknown, signature: string) => boolean;
  /** How what is added merges on the way up (default: numbers add up). */
  merge?: (a: A, b: A) => A;
  /**
   * Each player sends up its whole part (its own value and its subtree's, kept per child), not
   * what is new since last time: a count of who is where, not a sum of hits.
   */
  latest?: boolean;
  /** How often what was added goes up (default 250 ms). */
  upMs?: number;
  /**
   * Where this player is, as a key (a map cell): everyone's is counted up the tree, and the root
   * sends the counts down once a second (`census`), so each player sees the whole crowd's shape.
   */
  cell?: () => string | undefined;
  now?: () => number;
}

/** How many players of a tree are in each cell (`TopicOptions.cell`), and how old the count is. */
export interface TopicCensus {
  readonly cells: Readonly<Record<string, number>>;
  /** Milliseconds since the root counted. */
  readonly age: number;
}

/** Messages of the trees. */
export const TOPIC_TAG = 'm2p.t';
/** A member asks for a place above itself through a neighbour that is deeper than this: the root instead. */
const DEEP = 4;
/** No word from the parent for this long: it looks for another place. */
const LOST_MS = 3000;
/** A parent tells its children it is still there when it has nothing else to send. */
const KEEP_MS = 1000;
/** A child not heard from for this long is dropped. */
const CHILD_MS = 4000;
/** A newcomer waits this long for its neighbours to say whether they are in the tree. */
const QUERY_MS = 300;
/** A tree this deep at most: a path longer than this is refused (something is wrong). */
const MAX_DEPTH = 32;
/** The census goes up and down once a second, and has at most this many cells. */
const CENSUS_MS = 1000;
const MAX_CELLS = 4096;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);

/**
 * One tree. Every player in it makes one (`root` the same for all), passes it every message tagged
 * `TOPIC_TAG` (`receive`), says when a link closes (`gone`) and calls `tick` a few times a second.
 *
 * @example
 * ```ts
 * const boss = new Topic<BossState, number>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours });
 * boss.onData((state) => draw(state));     // what the root publishes, checked
 * boss.add(25);                            // a hit: summed on the way up
 * boss.onTotal((damage) => hurt(damage));  // at the root
 * ```
 */
export class Topic<D = unknown, A = number> {
  private parentId: string | null = null;
  /** Its ancestors, from the root down to its parent (empty at the root; null while it has no place). */
  private path: string[] | null;
  /** Children: when last heard, what they sent up, how many below them (themselves too), how much room below, how many they take. */
  private readonly kids = new Map<string, { heard: number; v?: A; c: number; r: number; f: number; m?: Record<string, number> }>();
  private censusAt = -Infinity;
  private censusIn: { cells: Record<string, number>; at: number } | undefined;
  private asking: { id: string; at: number; sent: boolean; tried: Set<string> } | null = null;
  /** Where to ask first after being let go (a computer took this phone's place: under it). */
  private hint: string | undefined;
  /** Asking its neighbours whether they are in the tree, since then. */
  private queryAt = -Infinity;
  private retryAt = -Infinity;
  private heardParent = -Infinity;
  private sentDown = -Infinity;
  private upAt = -Infinity;
  private own: A | undefined;
  private seq = 0;
  private lastSeq = -1;
  private last: { n: number; d: D; s?: string } | undefined;
  private readonly have = new Map<string, { d: number; s: number; at: number }>();
  private readonly dataFns = new Set<(data: D, n: number) => void>();
  private readonly totalFns = new Set<(total: A) => void>();
  private readonly now: () => number;
  private readonly rng: Rng;
  private left = false;

  constructor(private readonly o: TopicOptions<A>) {
    this.now = o.now ?? (() => Date.now());
    // Newcomers are spread at random over the room below: each player draws differently.
    let h = 7;
    for (const ch of `${o.me}|${o.name}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.rng = new Rng(h);
    this.path = o.root === o.me ? [] : null;
  }

  /** Whether this player is the root. */
  get isRoot(): boolean {
    return this.o.root === this.o.me;
  }

  /** Whom it gets things from (null: the root, or still looking for a place). */
  get parent(): string | null {
    return this.parentId;
  }

  get children(): string[] {
    return [...this.kids.keys()].sort();
  }

  /** Steps from the root (Infinity while it has no place). */
  get depth(): number {
    return this.path ? this.path.length : Infinity;
  }

  /** Players in its part of the tree, itself included, as its children last said. */
  get size(): number {
    let n = 1;
    for (const k of this.kids.values()) n += k.c;
    return n;
  }

  /** Room in its part of the tree: how many more it and those below it can take. */
  private get room(): number {
    if (!this.path) return 0;
    let n = this.fanout() - this.kids.size;
    for (const k of this.kids.values()) n += k.r;
    return n;
  }

  /** The root: sends `data` to everyone in the tree, signed. Returns its number. */
  publish(data: D): number {
    if (!this.isRoot || this.left) return -1;
    const n = ++this.seq;
    const s = this.o.sign?.({ t: this.o.name, n, d: data });
    this.last = { n, d: data, ...(s !== undefined ? { s } : {}) };
    this.down(this.last);
    for (const fn of [...this.dataFns]) fn(data, n);
    return n;
  }

  /** Adds to what goes up to the root (merged with the others'); with `latest`, sets this player's own part. */
  add(value: A): void {
    if (this.left) return;
    this.own = this.o.latest || this.own === undefined ? value : this.merge(this.own, value);
  }

  /** What the root published, once checked (the newest only). */
  onData(fn: (data: D, n: number) => void): () => void {
    this.dataFns.add(fn);
    return () => this.dataFns.delete(fn);
  }

  /** At the root: what came up, merged, every `upMs` (with `latest`, everyone's part, its own included). */
  onTotal(fn: (total: A) => void): () => void {
    this.totalFns.add(fn);
    return () => this.totalFns.delete(fn);
  }

  /** The last thing the root published, if any. */
  get latest(): D | undefined {
    return this.last?.d;
  }

  /** How many are in each cell, as the root last counted (with `cell`). */
  get census(): TopicCensus | undefined {
    return this.censusIn && { cells: this.censusIn.cells, age: this.now() - this.censusIn.at };
  }

  /** A message of the trees: true when it was one (of this tree or another). */
  receive(from: string, raw: unknown): boolean {
    if (!isObj(raw) || raw.t !== TOPIC_TAG) return false;
    if (raw.n !== this.o.name || this.left) return true;
    const now = this.now();
    switch (raw.k) {
      case 'q':
        // A neighbour looks for a place: how deep this one is, and how much room it has.
        if (this.path) this.send(from, { k: 'h', d: this.path.length, s: this.fanout() - this.kids.size });
        return true;
      case 'h':
        if (typeof raw.d === 'number' && typeof raw.s === 'number') this.have.set(from, { d: raw.d, s: raw.s, at: now });
        return true;
      case 'j':
        this.join(from, now, typeof raw.f === 'number' && raw.f >= 0 && raw.f <= 64 ? raw.f : 0);
        return true;
      case 'a': {
        // Given a place: this is the parent now.
        const p = this.pathOf(raw.p);
        if (!this.asking || this.asking.id !== from || !p || p.includes(this.o.me)) return true;
        const old = this.parentId;
        this.parentId = from;
        this.path = [...p, from];
        this.asking = null;
        this.heardParent = now;
        if (old && old !== from) {
          this.send(old, { k: 'l' });
          this.o.links.release(old);
        }
        this.keep(true);
        return true;
      }
      case 'r': {
        // No room there: the next one to ask, or a moment's wait.
        if (!this.asking || this.asking.id !== from) return true;
        const tried = this.asking.tried;
        const to = Array.isArray(raw.to) ? raw.to.map(idOf).filter((x): x is string => !!x && x !== this.o.me && !tried.has(x)) : [];
        if (from !== this.o.root) this.o.links.release(from);
        if (to.length) this.ask(to[0]!, tried);
        else {
          this.asking = null;
          this.retryAt = now + 500;
        }
        return true;
      }
      case 'd': {
        // From the parent: passed on at once, then checked.
        if (from !== this.parentId || typeof raw.q !== 'number' || !Number.isSafeInteger(raw.q)) return true;
        this.heardParent = now;
        if (raw.q <= this.lastSeq) return true;
        const m = { n: raw.q, d: raw.d as D, ...(typeof raw.s === 'string' ? { s: raw.s } : {}) };
        this.down(m);
        if (this.o.verify && !(typeof raw.s === 'string' && this.o.verify(this.o.root, { t: this.o.name, n: raw.q, d: raw.d }, raw.s))) return true;
        this.lastSeq = raw.q;
        this.last = m;
        for (const fn of [...this.dataFns]) fn(m.d, m.n);
        return true;
      }
      case 'm': {
        // The census, from the root down: passed on, and kept.
        if (from !== this.parentId || !isObj(raw.m)) return true;
        this.heardParent = now;
        const cells = this.cellsOf(raw.m);
        const age = typeof raw.a === 'number' && raw.a >= 0 && raw.a < 60_000 ? raw.a : 0;
        this.censusIn = { cells, at: now - age };
        for (const id of this.kids.keys()) this.send(id, { k: 'm', m: cells, a: age + 20 }, false);
        return true;
      }
      case 'k': {
        // The parent is there, with its way to the root (none: it lost its own place, and so did this one).
        if (from !== this.parentId) return true;
        this.heardParent = now;
        const p = raw.p === null ? null : this.pathOf(raw.p);
        const was = this.path?.join();
        this.path = p && !p.includes(this.o.me) ? [...p, from] : null;
        if (this.path?.join() !== was) this.keep(true);
        return true;
      }
      case 'u': {
        // From a child: what its part added (or all of it), its size, and where there is room below it.
        const k = this.kids.get(from);
        if (!k) {
          this.send(from, { k: 'l' });
          return true;
        }
        k.heard = now;
        if (typeof raw.c === 'number' && Number.isSafeInteger(raw.c) && raw.c >= 1 && raw.c < 1e7) k.c = raw.c;
        k.r = typeof raw.r === 'number' && Number.isSafeInteger(raw.r) && raw.r >= 0 && raw.r < 1e7 ? raw.r : 0;
        if (isObj(raw.m)) k.m = this.cellsOf(raw.m);
        if ('v' in raw) k.v = this.o.latest || k.v === undefined ? (raw.v as A) : this.merge(k.v, raw.v as A);
        return true;
      }
      case 'l':
        // A child goes, or the parent let this player go (to ask under `to` first: it took this one's place).
        if (this.kids.delete(from)) this.o.links.release(from);
        if (from === this.parentId) {
          this.hint = idOf(raw.to) ?? undefined;
          this.lost();
        }
        return true;
    }
    return true;
  }

  /** A player's link closed: its child gone, or the parent lost. */
  gone(peer: string): void {
    this.have.delete(peer);
    if (this.kids.delete(peer)) return;
    if (peer === this.parentId) this.lost();
  }

  /** Joins, sends up what was added, keeps the children, finds a new place if the parent went. A few times a second. */
  tick(): void {
    if (this.left) return;
    const now = this.now();
    for (const [id, k] of [...this.kids])
      if (now - k.heard > CHILD_MS) {
        this.kids.delete(id);
        this.o.links.release(id);
      }
    if (!this.isRoot) {
      if (this.parentId && now - this.heardParent > LOST_MS) this.lost();
      if (!this.parentId) this.seek(now);
    }
    if (now - this.upAt >= (this.o.upMs ?? 250)) {
      this.upAt = now;
      this.up();
    }
    if (this.kids.size && now - this.sentDown >= KEEP_MS) this.keep(false);
  }

  /** Out of the tree: the parent and the children are told (the children find a new place). */
  leave(): void {
    if (this.left) return;
    for (const id of this.kids.keys()) {
      this.send(id, { k: 'l' });
      this.o.links.release(id);
    }
    if (this.parentId) {
      this.send(this.parentId, { k: 'l' });
      this.o.links.release(this.parentId);
    }
    this.kids.clear();
    this.parentId = null;
    this.path = null;
    this.left = true;
  }

  // ---- inside

  private fanout(): number {
    return Math.max(0, this.o.fanout ?? 8);
  }

  private merge(a: A, b: A): A {
    return this.o.merge ? this.o.merge(a, b) : (((a as unknown as number) + (b as unknown as number)) as unknown as A);
  }

  private cellsOf(v: Record<string, unknown>): Record<string, number> {
    const out: Record<string, number> = {};
    let n = 0;
    for (const [k, c] of Object.entries(v)) {
      if (typeof c !== 'number' || !Number.isSafeInteger(c) || c <= 0 || c > 1e7 || k.length > 64 || ++n > MAX_CELLS) continue;
      out[k] = c;
    }
    return out;
  }

  /** Its part of the census: its own cell and its children's last counts. */
  private count(now: number): Record<string, number> | undefined {
    const mine = this.o.cell?.();
    if (mine === undefined && ![...this.kids.values()].some((k) => k.m)) return undefined;
    const out: Record<string, number> = {};
    if (mine !== undefined) out[mine] = 1;
    for (const k of this.kids.values()) {
      if (!k.m || now - k.heard > CHILD_MS) continue;
      for (const [key, n] of Object.entries(k.m)) out[key] = (out[key] ?? 0) + n;
    }
    return out;
  }

  private pathOf(v: unknown): string[] | null {
    if (!Array.isArray(v) || v.length >= MAX_DEPTH) return null;
    const ids = v.map(idOf);
    return ids.every((x): x is string => !!x) ? ids : null;
  }

  private send(peer: string, body: Record<string, unknown>, reliable = true): boolean {
    return this.o.links.send(peer, { t: TOPIC_TAG, n: this.o.name, ...body }, { reliable });
  }

  /**
   * A player asks for a place (`f`: how many it takes itself): taken if there is room; one that
   * takes more (a computer) takes the place of a child that takes fewer (a phone) with nobody below
   * it, which goes under it; else it is sent to children with room below, chosen at random by how
   * much (so newcomers spread out).
   */
  private join(from: string, now: number, f: number): void {
    // Not while this one has no place, and never an ancestor (a loop with no root).
    if (from === this.o.root || !this.path || this.path.includes(from)) return void this.send(from, { k: 'r', to: [] });
    if (!this.kids.has(from) && this.kids.size >= this.fanout()) {
      const leaf = [...this.kids].find(([, k]) => k.f < f && k.c === 1)?.[0];
      if (leaf) {
        this.kids.delete(leaf);
        this.send(leaf, { k: 'l', to: from });
      } else {
        const open = [...this.kids].filter(([, k]) => k.r > 0);
        const to: string[] = [];
        while (open.length && to.length < 3) {
          let x = this.rng.float() * open.reduce((n, [, k]) => n + k.r, 0);
          const i = Math.max(0, open.findIndex(([, k]) => (x -= k.r) < 0));
          to.push(open.splice(i, 1)[0]![0]);
        }
        return void this.send(from, { k: 'r', to });
      }
    }
    if (!this.kids.has(from)) this.kids.set(from, { heard: now, c: 1, r: f, f });
    this.send(from, { k: 'a', p: this.path });
    if (this.last) this.send(from, { k: 'd', q: this.last.n, d: this.last.d, ...(this.last.s ? { s: this.last.s } : {}) });
  }

  /** With no place: asks its neighbours who is in the tree, then the shallowest with room, else the root. */
  private seek(now: number): void {
    if (this.asking) {
      if (!this.asking.sent) this.asking.sent = this.send(this.asking.id, { k: 'j', f: this.fanout() });
      if (now - this.asking.at <= 1500) return;
      // No answer (the link did not open, or the answer was lost): the next one.
      if (this.asking.id !== this.o.root) this.o.links.release(this.asking.id);
      const tried = this.asking.tried;
      this.asking = null;
      this.retryAt = now;
      this.queryAt = tried.has(this.o.root) ? now : -Infinity;
      if (!tried.has(this.o.root)) return void this.ask(this.o.root, tried);
      return;
    }
    if (now < this.retryAt) return;
    if (this.hint) {
      const h = this.hint;
      this.hint = undefined;
      return void this.ask(h, new Set());
    }
    if (this.o.near && now - this.queryAt > 5000) {
      // First, which neighbours are in the tree (they answer at once).
      this.queryAt = now;
      this.have.clear();
      for (const id of this.o.near()) this.send(id, { k: 'q' });
      return;
    }
    if (now - this.queryAt < QUERY_MS) return;
    let best: [string, number] | undefined;
    for (const [id, h] of this.have) {
      if (h.d >= DEEP || h.s <= 0) continue;
      if (!best || h.d < best[1]) best = [id, h.d];
    }
    this.ask(best ? best[0] : this.o.root, new Set());
  }

  private ask(id: string, tried: Set<string>): void {
    tried.add(id);
    this.asking = { id, at: this.now(), sent: false, tried };
    this.o.links.connect(id);
    this.asking.sent = this.send(id, { k: 'j', f: this.fanout() });
  }

  private lost(): void {
    // Its reserve: the grandparent (it reaches the parent's siblings, or takes this one itself).
    const grand = this.path && this.path.length >= 2 ? this.path[this.path.length - 2] : undefined;
    if (this.hint === undefined && grand !== undefined) this.hint = grand;
    if (this.parentId) this.o.links.release(this.parentId);
    this.parentId = null;
    this.path = this.isRoot ? [] : null;
    this.asking = null;
    this.retryAt = -Infinity;
    this.queryAt = -Infinity;
    this.keep(true); // its children: no way to the root through it now
  }

  /** To its children: still here, with its way to the root. */
  private keep(_force: boolean): void {
    this.sentDown = this.now();
    for (const id of this.kids.keys()) this.send(id, { k: 'k', p: this.path });
  }

  /** Down to the children, as it came. */
  private down(m: { n: number; d: D; s?: string }): void {
    this.sentDown = this.now();
    for (const id of this.kids.keys()) this.send(id, { k: 'd', q: m.n, d: m.d, ...(m.s ? { s: m.s } : {}) }, false);
  }

  /** Up to the parent (or, at the root, to whoever listens): its own part merged with its children's. */
  private up(): void {
    const now = this.now();
    let v: A | undefined = this.own;
    for (const k of this.kids.values()) {
      if (k.v === undefined || now - k.heard > CHILD_MS) continue;
      v = v === undefined ? k.v : this.merge(v, k.v);
      if (!this.o.latest) delete k.v; // a sum: counted once
    }
    if (!this.o.latest) this.own = undefined;
    // Between two parents: what was added waits for the next one, not lost.
    if (!this.isRoot && !this.parentId) {
      if (!this.o.latest) this.own = v;
      return;
    }
    // The census once a second: up from everyone, and down from the root.
    const census = now - this.censusAt >= CENSUS_MS ? this.count(now) : undefined;
    if (census) this.censusAt = now;
    if (this.isRoot) {
      if (v !== undefined) for (const fn of [...this.totalFns]) fn(v);
      if (census) {
        this.censusIn = { cells: census, at: now };
        for (const id of this.kids.keys()) this.send(id, { k: 'm', m: census, a: 0 }, false);
      }
      return;
    }
    if (!this.parentId) return;
    this.send(this.parentId, { k: 'u', c: this.size, r: this.room, ...(v !== undefined ? { v } : {}), ...(census ? { m: census } : {}) });
  }
}
