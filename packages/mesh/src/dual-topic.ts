// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * One thing followed through two trees at once. Each player passes things on in one of them only
 * and is a leaf in the other, so a player that goes, stalls or lies sits on one way of each player
 * at most: what the root publishes still arrives by the other way at once (nobody freezes while a
 * tree mends), and every player's total still reaches the root. If one tree loses so many of its
 * relays that it has no room left, its leaves take others too until it has. Twice the messages
 * down; the rest costs about the same (each total is signed and checked once).
 */
import { Topic, reduceValues, type TopicCensus, type TopicOptions, type TopicRoots, type TopicValue } from './topic';

/** Options for `DualTopic`: those of `Topic`, and each tree's own roots when they differ. */
export interface DualTopicOptions extends TopicOptions {
  /**
   * Each tree's root, when the two may differ (a committee's leader is the root of one, its
   * substitute of the other: see `World.shared` with `crowd`). Not with `ordered`.
   */
  treeRoots?: readonly [TopicRoots, TopicRoots];
}

/** Ordered: one missing in both trees for this long is skipped (one tree alone may be mending). */
const HOLD_MS = 2000;
/**
 * One tree behind the other for this long (plus a little per step from the root, so those above
 * mend it first): its parent there lags or holds things back, and is left for another.
 */
const LAG_MS = 600;
const LAG_STEP_MS = 250;

/**
 * Like `Topic`, through two trees (`${name}/0` and `${name}/1`). Every player of the thing makes
 * one with the same name and root; messages, links and ticks as for `Topic`. With `treeRoots`,
 * each tree has its own root: each publishes in its own, and the game takes the newest of the two.
 *
 * @example
 * ```ts
 * const boss = new DualTopic<BossState>({ me, name: 'boss:1', root: ownerId, links, sign, verify });
 * boss.onData((state) => draw(state)); // the first of the two copies, checked
 * boss.add(25);
 * ```
 */
export class DualTopic<D = unknown, V extends TopicValue = number> {
  private readonly trees: readonly [Topic<D, V>, Topic<D, V>];
  /** The tree this player passes things on in. */
  readonly home: 0 | 1;
  private readonly now: () => number;
  // ---- down: the root's run, the last taken (ordered: the next to take, those that came early, since when one is missing)
  private run = -1;
  private lastN = -1;
  /** With roots that differ: the last taken of each tree, and the root it came from. */
  private readonly lastOf: [number, number] = [-1, -1];
  private readonly rootSeen: [string, string] = ['', ''];
  /** The first tree's root when the numbering last started again. */
  private rootAt0 = '';
  private next = -1;
  private readonly early = new Map<number, D>();
  private missingAt = -Infinity;
  private readonly behind: [number, number] = [-Infinity, -Infinity];
  private last: D | undefined;
  private readonly dataFns = new Set<(data: D, n: number, root: string) => void>();
  private readonly gapFns = new Set<(from: number, to: number) => void>();
  // ---- up
  private readonly totals = new Map<string, number>();
  /** The signature of each total counted (when it came with one). */
  private readonly proofs = new Map<string, { v: number; s: string }>();
  private sum = 0;
  private readonly totalFns = new Set<(total: number, added: ReadonlyMap<string, number>) => void>();
  private readonly values: [V | undefined, V | undefined] = [undefined, undefined];
  private readonly valueFns = new Set<(value: V) => void>();
  // ---- messages to the root: this player's number, and at the root those heard (by either tree)
  private tellSeq = 0;
  private readonly told = new Set<string>();
  private readonly tellFns = new Set<(by: string, data: unknown, id: string, signature?: string) => void>();

  constructor(private readonly o: DualTopicOptions) {
    this.now = o.now ?? (() => Date.now());
    let h = 7;
    for (const ch of o.me) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.home = (h & 1) as 0 | 1;
    // Both trees sign the same things: signed once.
    let memo: [string, string] | undefined;
    const sign = o.sign && ((v: unknown) => {
      const key = JSON.stringify(v);
      if (memo?.[0] !== key) memo = [key, o.sign!(v)];
      return memo[1];
    });
    const run = o.run ?? Math.max(0, Math.floor(this.now()));
    const make = (i: 0 | 1) => {
      const { cell, treeRoots, ...rest } = o;
      return new Topic<D, V>({
        ...rest,
        ...(treeRoots ? { roots: treeRoots[i] } : {}),
        name: `${o.name}/${i}`,
        signedAs: o.name,
        run,
        ...(sign ? { sign } : {}),
        // A leaf in the other tree (the root, whoever it is, passes on in both); counted (a cell, a value) in its own only.
        fanout: i === this.home ? (o.fanout ?? 8) : 0,
        rootFanout: o.rootFanout ?? o.fanout ?? 8,
        // Where it is a leaf, it still takes others when that tree has no room left (its relays went).
        spare: i === this.home ? 0 : (o.fanout ?? 8),
        ...(cell && i === this.home ? { cell } : {}),
        // Its neighbours are told which root it follows from one tree only.
        ...(i === this.home ? {} : { probeMs: 0 }),
        // The root of the other tree (another root here) passes nothing on in this one.
        leafWhen: () => {
          const other = this.trees?.[(1 - i) as 0 | 1];
          return !!other && other.isRoot && other.root !== this.trees[i].root;
        },
        counted: (p) => Math.max(this.totals.get(p) ?? 0, o.counted?.(p) ?? 0),
      });
    };
    this.trees = [make(0), make(1)];
    this.trees.forEach((t, i) => {
      t.onTell((by, d, id, s) => {
        const key = `${by}|${id}`;
        if (this.told.has(key)) return;
        this.told.add(key);
        if (this.told.size > 4096) this.told.delete(this.told.values().next().value!);
        for (const fn of [...this.tellFns]) fn(by, d, id, s);
      });
      t.onData((d, n) => this.taken(t, d, n));
      t.onGap(() => this.flush());
      t.onTotal((_, added) => this.counted(added));
      t.onValue((v) => {
        this.values[i] = v;
        const [a, b] = this.values;
        const all = a === undefined ? b! : b === undefined ? a : reduceValues(o.reduce ?? 'sum', a, b);
        for (const fn of [...this.valueFns]) fn(all);
      });
    });
  }

  /** Whether this player is the root of either tree. */
  get isRoot(): boolean {
    return this.trees[0].isRoot || this.trees[1].isRoot;
  }

  /** The root it follows now (of the first tree; with `treeRoots`, see `rootOf`). */
  get root(): string {
    return this.trees[0].root;
  }

  /** The root of one tree. */
  rootOf(tree: 0 | 1): string {
    return this.trees[tree].root;
  }

  /** The last message of one tree's root taken here, as it signed it (see `Topic.message`). */
  messageOf(tree: 0 | 1): Topic<D, V>['message'] {
    return this.trees[tree].message;
  }

  /**
   * Sends something to the root (an action), signed, up both trees (one whose relay went still gets
   * there); the root hears it once (`onTell`). False when it is too big (2 KB of JSON).
   */
  tell(data: unknown, id = `${++this.tellSeq}:${Math.floor(this.now())}`, signature?: string): boolean {
    const a = this.trees[0].tell(data, id, signature);
    return this.trees[1].tell(data, id, signature) && a;
  }

  /** At the root: each message a player sent it (`tell`), once, whichever tree it came up, with its signature. */
  onTell(fn: (by: string, data: unknown, id: string, signature?: string) => void): () => void {
    this.tellFns.add(fn);
    return () => this.tellFns.delete(fn);
  }

  /** The root changed (`roots`): both trees follow it. */
  rerooted(): void {
    const was = this.isRoot;
    for (const t of this.trees) t.rerooted();
    // The new root's messages in order from its run (which may be lower than the old one's), or
    // from another root of the same run: each root numbers its own.
    if (this.trees[0].run !== this.run || this.trees[0].root !== this.rootAt0) {
      this.run = this.trees[0].run;
      this.rootAt0 = this.trees[0].root;
      this.lastN = -1;
      this.lastOf[0] = this.lastOf[1] = -1;
      this.next = -1;
      this.early.clear();
    }
    if (this.isRoot && !was) {
      this.totals.clear();
      this.sum = 0;
    }
  }

  /** In the tree it passes things on in: its parent, children and steps from the root. */
  get parent(): string | null {
    return this.trees[this.home].parent;
  }
  get children(): string[] {
    return this.trees[this.home].children;
  }
  get depth(): number {
    return Math.min(this.trees[0].depth, this.trees[1].depth);
  }
  /** The players it needs a link with now, in either tree. */
  get peers(): string[] {
    return [...new Set([...this.trees[0].peers, ...this.trees[1].peers])];
  }

  /** Players in its part of its own tree (at the root: everyone). */
  get size(): number {
    return this.trees[this.home].size;
  }

  /** The two trees (to look inside: tests, tools). */
  get both(): readonly [Topic<D, V>, Topic<D, V>] {
    return this.trees;
  }

  /** At the root: to everyone, down the tree(s) this player is the root of. */
  publish(data: D): number {
    const n = this.trees[0].publish(data);
    const m = this.trees[1].publish(data);
    return n >= 0 ? n : m;
  }

  add(amount: number): void {
    for (const t of this.trees) t.add(amount);
  }

  get total(): number {
    return this.trees[0].total;
  }

  set(value: V): void {
    this.trees[this.home].set(value);
  }

  /** Each thing a root published, the first copy (in order, if ordered), with the root it came from. */
  onData(fn: (data: D, n: number, root: string) => void): () => void {
    this.dataFns.add(fn);
    return () => this.dataFns.delete(fn);
  }

  onGap(fn: (from: number, to: number) => void): () => void {
    this.gapFns.add(fn);
    return () => this.gapFns.delete(fn);
  }

  onTotal(fn: (total: number, added: ReadonlyMap<string, number>) => void): () => void {
    this.totalFns.add(fn);
    return () => this.totalFns.delete(fn);
  }

  totalOf(player: string): number {
    return this.totals.get(player) ?? 0;
  }

  /** At the root: every player's total counted (checked), by either tree. */
  get totalsAll(): ReadonlyMap<string, number> {
    return this.totals;
  }

  /**
   * At the root: the highest total counted for a player with its signature (see `Topic.proofOf`),
   * kept here when a tree starts over (a new root): what shows someone else that total is real.
   */
  proofOf(player: string): { v: number; s: string } | undefined {
    return [this.trees[0].proofOf(player), this.trees[1].proofOf(player), this.proofs.get(player)].filter((x): x is { v: number; s: string } => !!x).sort((x, y) => y.v - x.v)[0];
  }

  onValue(fn: (value: V) => void): () => void {
    this.valueFns.add(fn);
    return () => this.valueFns.delete(fn);
  }

  get latest(): D | undefined {
    return this.last;
  }

  /** Both trees' counts (each player is counted in its own tree only). */
  get census(): TopicCensus | undefined {
    const [a, b] = [this.trees[0].census, this.trees[1].census];
    if (!a || !b) return a ?? b;
    const cells: Record<string, number> = { ...a.cells };
    for (const [k, n] of Object.entries(b.cells)) cells[k] = (cells[k] ?? 0) + n;
    return { cells, age: Math.max(a.age, b.age) };
  }

  receive(from: string, raw: unknown): boolean {
    const a = this.trees[0].receive(from, raw);
    return this.trees[1].receive(from, raw) || a;
  }

  gone(peer: string): void {
    for (const t of this.trees) t.gone(peer);
  }

  tick(): void {
    for (const t of this.trees) t.tick();
    if (this.o.ordered) this.flush();
    // A tree that stays behind the other: its parent there lags or holds back. Another place.
    const now = this.now();
    this.trees.forEach((t, i) => {
      const other = this.trees[1 - i]!;
      if (t.isRoot || !t.parent || other.root !== t.root || other.run !== t.run || other.seq <= t.seq) return void (this.behind[i] = -Infinity);
      if (!Number.isFinite(this.behind[i])) this.behind[i] = now;
      if (now - this.behind[i]! < LAG_MS + LAG_STEP_MS * t.depth) return;
      this.behind[i] = -Infinity;
      t.move();
    });
  }

  leave(): void {
    for (const t of this.trees) t.leave();
  }

  // ---- inside

  /** A message taken by one tree: the first copy is passed on to the game (in order, if ordered). */
  private taken(t: Topic<D, V>, d: D, n: number): void {
    if (t.run < this.run) return;
    if (t.run > this.run) {
      this.run = t.run;
      this.lastN = -1;
      this.lastOf[0] = this.lastOf[1] = -1;
      this.next = -1;
      this.early.clear();
    }
    if (!this.o.ordered) {
      // Two roots: each tree numbers its own (the game takes the newest of what both send).
      if (this.trees[0].root !== this.trees[1].root) {
        const i = t === this.trees[0] ? 0 : 1;
        if (this.rootSeen[i] !== t.root) {
          this.rootSeen[i] = t.root;
          this.lastOf[i] = -1;
        }
        if (n <= this.lastOf[i]) return;
        this.lastOf[i] = n;
        this.give(d, n, t.root);
        return;
      }
      if (n <= this.lastN) return;
      this.lastN = n;
      this.give(d, n, t.root);
      return;
    }
    if (this.next < 0) this.next = n;
    if (n < this.next) return;
    this.early.set(n, d);
    this.flush();
  }

  /** Ordered: the next ones in order; one both trees went past (or one did, a while ago) is skipped. */
  private flush(): void {
    if (this.next < 0) return;
    const now = this.now();
    for (;;) {
      const d = this.early.get(this.next);
      if (d !== undefined || this.early.has(this.next)) {
        this.early.delete(this.next);
        this.missingAt = -Infinity;
        this.give(d as D, this.next++, this.trees[0].root);
        continue;
      }
      const past = this.trees.filter((t) => t.run === this.run && t.seq >= this.next).length;
      if (!past) return;
      if (past < 2) {
        if (!Number.isFinite(this.missingAt)) this.missingAt = now;
        if (now - this.missingAt < HOLD_MS) return;
      }
      // Gone in both: skipped up to the next one there is (or the furthest either tree got).
      let to = this.next;
      const far = Math.max(this.trees[0].seq, this.trees[1].seq);
      while (!this.early.has(to) && to <= far) to++;
      for (const fn of [...this.gapFns]) fn(this.next, to - 1);
      this.next = to;
      this.missingAt = -Infinity;
    }
  }

  private give(d: D, n: number, root: string): void {
    this.last = d;
    for (const fn of [...this.dataFns]) fn(d, n, root);
  }

  /** At the root: what either tree counted, each player's highest once. */
  private counted(added: ReadonlyMap<string, number>): void {
    const grew = new Map<string, number>();
    for (const id of added.keys()) {
      const v = Math.max(this.trees[0].totalOf(id), this.trees[1].totalOf(id));
      const old = this.totals.get(id) ?? 0;
      if (v <= old) continue;
      this.totals.set(id, v);
      // Its signature, kept with it (a tree that starts over forgets its own).
      const proof = [this.trees[0].proofOf(id), this.trees[1].proofOf(id)].find((x) => x?.v === v);
      if (proof) this.proofs.set(id, proof);
      this.sum += v - old;
      grew.set(id, v - old);
    }
    if (grew.size) for (const fn of [...this.totalFns]) fn(this.sum, grew);
  }
}
