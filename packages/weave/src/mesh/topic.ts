// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A tree for something many players follow at once: a boss, a match's scoreboard, a document, a
 * gathering. What its root publishes goes down the tree, signed by the root, each player passing it
 * on to a few; what the players send goes up, so the root hears a few messages whatever the crowd.
 * Nobody links with the root but its children.
 *
 * Two things go up:
 * - totals (`add`): each player's running total, which only grows (hits, points, votes cast). Every
 *   player passes on the newest it got of each one, and the root keeps the highest of each: a copy
 *   sent twice, by two ways, late or again after a player moved counts once, so the sum is exact.
 *   Each player signs its own, and the root checks it before counting it.
 * - values (`set`): each player's value now (where it is, a vote it may change), combined on the
 *   way (`reduce`): cheap, and right again a moment after players move, but not exact meanwhile.
 *
 * Down, the newest only (a state), or every message in order (`ordered`: a chat, a document's
 * edits), a missed one fetched again from the parent.
 *
 * The root can change (`roots`: a committee's leader, see `World.shared`): a proof of who it is now
 * goes down the tree, to every player that joins and to a neighbour that asks with an older one;
 * each player checks it before it follows. The tree stays: the new root keeps the players below
 * it, those that were under the old one join the new one, and what was published before stays
 * shown until the new root publishes.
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

/**
 * Who the root is when it can change: kept by whoever owns the tree (the same for both trees of a
 * thing), which checks every proof shown and tells each tree when the root changed (`rerooted`).
 */
export interface TopicRoots {
  /** The root now, its run (it numbers its messages from 1 in it), and the proof to show others. Undefined: not known yet. */
  readonly current: { readonly root: string; readonly run: number; readonly proof: unknown } | undefined;
  /**
   * Proofs another player showed (oldest first): `root` if the root changed (the trees are told),
   * `kept` if taken with the same root, `old` if not newer, `gap` if newer but more are needed to
   * check it, `bad` if false.
   */
  take(proofs: readonly unknown[]): 'root' | 'kept' | 'old' | 'gap' | 'bad';
  /** The proofs after run `run`, for a player that showed it missed some (oldest first, a few at most). */
  since(run: number): readonly unknown[];
  /** At the root: who takes over if it goes (told to its children, which ask them first). */
  heirs?(): readonly string[];
}

/** What a player sets (`Topic.set`): a number, or numbers by key (a count per cell, a vote per option). */
export type TopicValue = number | Readonly<Record<string, number>>;

/** Options for `Topic`. */
export interface TopicOptions {
  /** This player's id. */
  me: string;
  /** The tree's name, the same for every player in it. */
  name: string;
  /** Who publishes (and hears what goes up): the first root, when `roots` may change it ('' if not known yet). */
  root: string;
  /** The root can change: see `TopicRoots`. */
  roots?: TopicRoots;
  /**
   * With `roots` and `near`: every this many ms (default 3000), one neighbour at random is told
   * which root this one follows. One that follows another (two committees that started apart, or
   * one that missed a change) is shown this one's proofs and shows its own back, so `roots` sees
   * it. In its first ten seconds, when players that arrive together may have started several, every
   * second at least. 0: never.
   */
  probeMs?: number;
  links: TopicLinks;
  /** Players this one is linked with now: a member among them is asked for a place first. */
  near?: () => Iterable<string>;
  /**
   * How long a round trip between two players takes, in ms, as far as this player can tell (the
   * Netmap's estimate; undefined if it cannot). With it, a player with no room sends a newcomer to
   * its children nearest the newcomer, and each player, now and then, moves under a parent with
   * room that brings it what the root publishes sooner: by 20 ms and a fifth at least, once a
   * minute at most, taking those below it along.
   */
  distance?: (a: string, b: string) => number | undefined;
  /** How many players it passes things on to (default 8; 0: a leaf, as a phone should be). */
  fanout?: number;
  /** How many it passes things on to while it is the root (default `fanout`; `DualTopic`: the same in both trees). */
  rootFanout?: number;
  /**
   * How many more it takes when the tree has no room left anywhere else (default 0). `DualTopic`
   * gives each player its fanout here in the tree it is a leaf in: a tree whose relays went is
   * carried by the others until it has room again.
   */
  spare?: number;
  /**
   * Signs with this player's key: what the root publishes, and each player's total. The others
   * check with `verify` (the player's id is its key).
   */
  sign?: (value: unknown) => string;
  verify?: (player: string, value: unknown, signature: string) => boolean;
  /** As `verify`, off the page's thread where the browser can (`verifyValueLater`): the root checks with it what comes up, so a crowd's totals never hold a frame. */
  verifyLater?: (player: string, value: unknown, signature: string) => Promise<boolean>;
  /** The name in what is signed (default `name`): the two trees of one thing (`DualTopic`) sign the same. */
  signedAs?: string;
  /**
   * While this returns true, a leaf, whatever its `fanout`: it takes nobody new, and after 3 s lets
   * those below it go, one at a time (`DualTopic`: the root of the other tree, so that one player's
   * going never takes both trees from those below it).
   */
  leafWhen?: () => boolean;
  /** The root's run (default: the time it starts): a new one makes everyone number its messages from 1 again. */
  run?: number;
  /** At the root: a player's total already counted elsewhere (the other tree of the same thing): copies up to it are not checked again. */
  counted?: (player: string) => number;
  /** How the values players `set` combine on the way up: added (default), the largest or the smallest (by key for records). */
  reduce?: 'sum' | 'max' | 'min';
  /**
   * Every message the root publishes reaches every player, in order: one missed is fetched from the
   * parent (the last 256 are kept). Default: only the newest matters (a state), and older ones are skipped.
   */
  ordered?: boolean;
  /** How often what was added goes up (default 250 ms). */
  upMs?: number;
  /**
   * Where this player is, as a key (a map cell): everyone's is counted up the tree, and the root
   * sends the counts down once a second (`census`), so each player sees the whole crowd's shape.
   */
  cell?: () => string | undefined;
  /**
   * At the root: how many players' totals it checks a second at most (one signature each; default:
   * all at once). Those past it wait their turn: counted a little later, never unchecked.
   */
  checks?: number;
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
/**
 * Trees by latency (`distance`): what one more step down the tree costs besides the way (a relay
 * passing it on), how often a player sees whether a nearer place would bring it things sooner
 * (from 10 s after it found its place), how long after a move it stays, and how long it waits
 * after looking in vain (doubling up to five minutes).
 */
const HOP_MS = 5;
const MOVE_MS = 15_000;
const SETTLED_MS = 10_000;
const MOVED_MS = 60_000;
const MOVE_AGAIN_MS = 30_000;
const MOVE_AGAIN_MAX_MS = 300_000;
/** A player whose parent has had no way to the root for this long (a parent that finds no place) looks for one itself. */
const PATHLESS_MS = 10_000;
/** A nearer place looked for: given up if none is offered within this long; and how many searches each player passes on a second. */
const FIND_MS = 5000;
const FIND_RATE = 10;
/** A member asks for a place above itself through a neighbour that is deeper than this: the root instead. */
const DEEP = 4;
/** No word from the parent for this long: it looks for another place. */
const LOST_MS = 1500;
/** A player that is to be a leaf (`leafWhen`) lets those below it go after this long, one every `SHED_EVERY_MS`. */
const LEAF_AFTER_MS = 3000;
const SHED_EVERY_MS = 250;
/** A parent tells its children it is still there when it has nothing else to send. */
const KEEP_MS = 500;
/** A parent left because it lagged or held things back is not asked again for this long. */
const AVOID_MS = 60_000;
/** A child not heard from for this long is dropped. */
const CHILD_MS = 4000;
/** A newcomer waits this long for its neighbours to say whether they are in the tree. */
const QUERY_MS = 300;
/** One it could not even reach to ask (its link never opened: gone, it seems): not asked again for this long. */
const UNREACHED_MS = 5000;
/** A root that can change and has sent nothing for this long: the neighbours are asked whether there is a newer one. */
const QUIET_MS = 3000;
/** A player just in tells its neighbours which root it follows this often, for this long (`probeMs`). */
const PROBE_NEW_MS = 1000;
const NEW_MS = 10_000;
/**
 * A message to the root (`tell`) at most this big (its JSON); those from one player each relay
 * passes on a second (in bursts of twice that); those a player without a place keeps, and for how
 * long; those the root checks a second (beyond, dropped: a flood); those it remembers (each heard once).
 */
const MAX_TELL = 2048;
const TELL_RATE = 20;
const TELL_KEEP = 64;
const TELL_KEEP_MS = 2000;
const TELL_CHECKS = 4000;
const TOLD = 4096;
/** The size of a value's JSON (Infinity if it has none: a cycle, a BigInt). */
const sizeOf = (v: unknown): number => {
  try {
    return JSON.stringify(v)?.length ?? 0;
  } catch {
    return Infinity;
  }
};
/** A tree this deep at most: a path longer than this is refused (something is wrong). */
const MAX_DEPTH = 32;
/** The census goes up and down once a second, and has at most this many cells (and keys in a value). */
const CENSUS_MS = 1000;
const MAX_CELLS = 4096;
/** Totals in one message up at most (the rest go next time). */
const MAX_ENTRIES = 256;
/** Totals waiting to go up (at the root, to be checked) at most. */
const MAX_WAITING = 65_536;
/** Totals passed on lately are sent again to a new parent (the old one may have lost them). */
const SENT_MS = 10_000;
/** A player sends its total again this often while it changed lately (a copy lost on the way is made good). */
const REFRESH_MS = 4000;
const ACTIVE_MS = 30_000;
/** A child that passed on a forged total is checked for this long; one that does again after `GRACE_MS` is let go, for `BAN_MS`. */
const CAREFUL_MS = 60_000;
const GRACE_MS = 2000;
const BAN_MS = 600_000;
/** Ordered: messages kept to give again, and how often a missing one is asked for. */
const KEPT = 256;
const GAP_MS = 500;
const MAX_EARLY = 1024;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const idOf = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);
const seqOf = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null);
const totalOf = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1e15 ? v : null);

/** Two values combined: added, the largest or the smallest (by key for records). */
export function reduceValues<V extends TopicValue>(how: 'sum' | 'max' | 'min', a: V, b: V): V {
  const one = (x: number, y: number) => (how === 'sum' ? x + y : how === 'max' ? Math.max(x, y) : Math.min(x, y));
  if (typeof a === 'number' || typeof b === 'number') return (typeof a === 'number' && typeof b === 'number' ? one(a, b) : a) as V;
  const out: Record<string, number> = { ...a };
  for (const [k, y] of Object.entries(b)) Object.defineProperty(out, k, { value: k in out ? one(out[k]!, y) : y, enumerable: true, writable: true, configurable: true });
  return out as V;
}

/** One player's total as it goes up: the newest that came, with its signature and who passed it on. */
type Entry = { v: number; s?: string; by: string };
/** A message of the root: the root's run (`e`), its number, the data, the root's signature. */
type Msg<D> = { e: number; n: number; d: D; s?: string };

/**
 * One tree. Every player in it makes one (`root` the same for all), passes it every message tagged
 * `TOPIC_TAG` (`receive`), says when a link closes (`gone`) and calls `tick` a few times a second.
 *
 * @example
 * ```ts
 * const boss = new Topic<BossState>({ me, name: 'boss:1', root: ownerId, links, near: () => neighbours });
 * boss.onData((state) => draw(state));       // what the root publishes, checked
 * boss.add(25);                              // a hit: this player's total grows
 * boss.onTotal((all, added) => hurt(added)); // at the root: every player's new hits, each once
 * ```
 */
export class Topic<D = unknown, V extends TopicValue = number> {
  private parentId: string | null = null;
  /** Its ancestors, from the root down to its parent (empty at the root; null while it has no place). */
  private path: string[] | null;
  /** Children: when last heard, their part of the values, how many below them (themselves too), how much room below, how many they take, when last given what they missed. */
  private readonly kids = new Map<string, { heard: number; w?: V; c: number; r: number; sp: number; f: number; m?: Record<string, number>; gave?: number }>();
  private censusAt = -Infinity;
  private censusIn: { cells: Record<string, number>; at: number } | undefined;
  /** The place it asks for: while it has none, or a nearer one while it keeps its own (`move`, with what it must beat). */
  private asking: { id: string; at: number; sent: boolean; tried: Set<string>; move?: number } | null = null;
  /** Trees by latency: how soon what the root publishes comes through its parent (as the parent says), when it found its place, when it looks again, how long it waits after looking in vain. */
  private parentDl: number | undefined;
  private placedAt = -Infinity;
  private moveAt = -Infinity;
  private moveWait = MOVE_AGAIN_MS;
  private pathlessSince = -Infinity;
  /** Looking for a nearer place (sent up to the root, which sends it down to where it would be sooner): since when, and what it must beat. */
  private finding: { at: number; bound: number } | null = null;
  /** Searches (and their offers) this one passes on: `FIND_RATE` a second, in bursts of twice that. */
  private finds = { n: 2 * FIND_RATE, at: -Infinity };
  /** Where to ask first after being let go (a computer took this phone's place: under it). */
  private hint: string | undefined;
  /** Asking its neighbours whether they are in the tree, since then. */
  private queryAt = -Infinity;
  private retryAt = -Infinity;
  private heardParent = -Infinity;
  private sentDown = -Infinity;
  private upAt = -Infinity;
  private readonly have = new Map<string, { d: number; s: number; at: number }>();
  private readonly avoid = new Map<string, number>();
  private readonly now: () => number;
  private readonly rng: Rng;
  private left = false;
  /** The root it follows, and (from the root, when this one is just below it) who takes over if it goes. */
  private rootNow: string;
  private heirsOf: string[] = [];
  private heirsAt = -Infinity;
  private rerootAt = -Infinity;
  private quietAt = -Infinity;
  private probeAt = -Infinity;
  /** When it first told a neighbour which root it follows. */
  private probedFrom: number | undefined;
  private wantAt = -Infinity;
  private leafSince = -Infinity;
  private shedAt = -Infinity;
  /** When the root last sent something taken here (or, at the root, when it last published). */
  private rootAt = -Infinity;
  // ---- messages to the root: this player's own number, each sender's allowance, those waiting for a place, those the root heard
  private tellSeq = 0;
  private readonly tellAllow = new Map<string, { n: number; at: number }>();
  private readonly tellWait: { m: Record<string, unknown>; at: number }[] = [];
  private readonly told = new Map<string, number>();
  private toldChecks = { n: 0, at: -Infinity };
  private readonly tellFns = new Set<(by: string, data: unknown, id: string, signature?: string) => void>();

  // ---- totals
  /** This player's own total, and its last signed copy. */
  private mine = 0;
  private mineSigned: { v: number; s?: string } | undefined;
  private mineAt = -Infinity;
  private refreshAt = -Infinity;
  /** Totals to pass on, by player; and those passed on lately (again to a new parent). */
  private readonly pend = new Map<string, Entry>();
  private readonly sentUp = new Map<string, Entry & { at: number }>();
  /** Children that passed on a forged total: checked until then; when they were told; who is let go. */
  private readonly careful = new Map<string, number>();
  private readonly accused = new Map<string, number>();
  /** Told by its parent that a forged total came through it: until then it checks every total it passes on. */
  private checkingUntil = -Infinity;
  private readonly banned = new Map<string, number>();
  /** At the root: each player's total counted, their sum, what grew since the last call, and those waiting to be checked. */
  private readonly totals = new Map<string, number>();
  /** The signature of each total counted, when it came with one. */
  private readonly proofs = new Map<string, string>();
  private sum = 0;
  private added = new Map<string, number>();
  private readonly queue = new Map<string, Entry>();
  private tokens = 0;
  private tokensAt = -Infinity;
  private readonly totalFns = new Set<(total: number, added: ReadonlyMap<string, number>) => void>();

  // ---- values
  private val: V | undefined;
  private readonly valueFns = new Set<(value: V) => void>();

  // ---- down
  /** The root's run: a new root (or the same one started again) numbers from 1 again. */
  private epoch = -1;
  private published = 0;
  private lastSeq = -1;
  private last: Msg<D> | undefined;
  /** Ordered: those that came before one missing, those kept to give again, the parent's newest. */
  private readonly early = new Map<number, Msg<D>>();
  private readonly kept = new Map<number, Msg<D>>();
  private parentHead = -1;
  private gapAt = -Infinity;
  private readonly dataFns = new Set<(data: D, n: number) => void>();
  private readonly gapFns = new Set<(from: number, to: number) => void>();

  constructor(private readonly o: TopicOptions) {
    this.now = o.now ?? (() => Date.now());
    // Newcomers are spread at random over the room below: each player draws differently.
    let h = 7;
    for (const ch of `${o.me}|${o.name}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    this.rng = new Rng(h);
    const cur = o.roots?.current;
    this.rootNow = cur ? cur.root : o.root;
    this.path = this.rootNow === o.me ? [] : null;
    if (cur) this.epoch = cur.run;
    else if (this.isRoot) this.epoch = Math.max(0, Math.floor(o.run ?? this.now()));
  }

  /** The root it follows now. */
  get root(): string {
    return this.rootNow;
  }

  /**
   * Sends something to the root (an action on what the tree is about), signed, up the tree; the
   * root hears it once (`onTell`). A relay passes on 20 a second from each player, and a player
   * without a place keeps 64 for two seconds. False when it is too big (2 KB of JSON). `signature`:
   * this player's, made already, of `{ t: signedAs + '/o', by, i: id, d: data }`.
   */
  tell(data: unknown, id?: string, signature?: string): boolean {
    if (sizeOf(data) > MAX_TELL || (id !== undefined && (typeof id !== 'string' || id.length > 64))) return false;
    const i = id ?? `${++this.tellSeq}:${Math.floor(this.now())}`;
    const s = signature ?? this.o.sign?.({ t: `${this.signedAs}/o`, by: this.o.me, i, d: data });
    this.tellUp({ k: 'o', by: this.o.me, i, d: data, ...(s !== undefined ? { s } : {}) });
    return true;
  }

  /** At the root: each message a player sent it (`tell`), once, with who sent it, its id and its signature. */
  onTell(fn: (by: string, data: unknown, id: string, signature?: string) => void): () => void {
    this.tellFns.add(fn);
    return () => this.tellFns.delete(fn);
  }

  /**
   * The root changed (`roots.current`): followed. The new root leaves its place and keeps those
   * below it; one that was the root looks for a place; those just below the old root join the new
   * one; every player passes the proof on to its children, and takes only what the new root sends
   * from then on.
   */
  rerooted(): void {
    const cur = this.o.roots?.current;
    if (!cur || this.left || (cur.root === this.rootNow && cur.run === this.epoch)) return;
    const old = this.rootNow;
    this.rootNow = cur.root;
    this.rerootAt = this.now();
    // Its messages are numbered afresh in its run (lower too, after two committees met: the root is another).
    {
      this.epoch = cur.run;
      this.lastSeq = -1;
      this.published = 0;
      this.early.clear();
      this.kept.clear();
      this.parentHead = -1;
    }
    this.heirsOf = [];
    // An ask to the old root, or one not even sent yet: given up (it asks again from here).
    if (this.asking && (this.asking.id === old || !this.asking.sent)) {
      if (this.asking.id !== cur.root) this.o.links.release(this.asking.id);
      this.asking = null;
      this.retryAt = -Infinity;
    }
    if (this.isRoot) {
      // What it counted the last time it was the root is not the count now (`counted` is); its
      // own total is (what it added went up to the old root, which may never have counted it).
      this.totals.clear();
      this.sum = 0;
      this.added = new Map();
      if (this.mine > 0) this.credit(this.o.me, this.mine);
      if (this.parentId) {
        this.send(this.parentId, { k: 'l' });
        this.o.links.release(this.parentId);
        this.parentId = null;
      }
      this.asking = null;
      this.path = [];
    } else if (old === this.o.me) {
      this.path = null;
      this.retryAt = -Infinity;
      this.queryAt = -Infinity;
    } else if (old !== cur.root && (this.parentId === old || (this.path && !this.path.includes(cur.root)))) {
      // Under the old root: a new place, under the new one first. (The same root in a new run, a
      // substitute that now leads its tree: everyone stays where they are.)
      if (this.parentId === old) {
        this.send(old, { k: 'l' });
        this.hint = cur.root;
        this.lost();
      } else this.path = null;
    } else if (this.path) this.path = this.path.slice(this.path.indexOf(cur.root));
    // Its own total goes again (the new root counts only what its committee has not; a root that
    // won after a split may never have had it).
    if (this.mineSigned && !this.isRoot) this.pend.set(this.o.me, { ...this.mineSigned, by: this.o.me });
    for (const id of this.kids.keys()) this.send(id, { k: 'c', c: [cur.proof] });
    this.keepAlive();
  }

  /** The root's run as this player knows it, and the number of the last message taken (or skipped): -1 before any. */
  get run(): number {
    return this.epoch;
  }
  get seq(): number {
    return this.lastSeq;
  }

  /** Whether this player is the root. */
  get isRoot(): boolean {
    return this.rootNow === this.o.me;
  }

  /** Whom it gets things from (null: the root, or still looking for a place). */
  get parent(): string | null {
    return this.parentId;
  }

  get children(): string[] {
    return [...this.kids.keys()].sort();
  }

  /** The players it needs a link with now: its parent, the one it asks for a place, its children. */
  get peers(): string[] {
    const out = [...this.kids.keys()];
    if (this.parentId) out.push(this.parentId);
    if (this.asking && !out.includes(this.asking.id)) out.push(this.asking.id);
    return out;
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
    let n = Math.max(0, this.fanout() - this.kids.size);
    for (const k of this.kids.values()) n += k.r;
    return n;
  }

  /** Spare room in its part of the tree (`spare`): used when there is no room left. */
  private get spareRoom(): number {
    if (!this.path) return 0;
    let n = Math.max(0, this.fanout() + this.spare() - Math.max(this.kids.size, this.fanout()));
    for (const k of this.kids.values()) n += k.sp;
    return n;
  }

  /** The root: sends `data` to everyone in the tree, signed. Returns its number. */
  publish(data: D): number {
    if (!this.isRoot || this.left) return -1;
    const n = ++this.published;
    this.rootAt = this.now();
    const s = this.o.sign?.({ t: this.signedAs, e: this.epoch, n, d: data });
    const m: Msg<D> = { e: this.epoch, n, d: data, ...(s !== undefined ? { s } : {}) };
    this.last = m;
    this.lastSeq = n;
    if (this.o.ordered) this.keep(m);
    this.down(m);
    for (const fn of [...this.dataFns]) fn(data, n);
    return n;
  }

  /**
   * Adds to this player's total (a hit, a point): it only grows. The root hears it once, signed,
   * whatever happens on the way.
   */
  add(amount: number): void {
    if (this.left || !(Number.isFinite(amount) && amount > 0)) return;
    this.mine += amount;
    this.mineAt = this.now();
    if (this.isRoot) this.credit(this.o.me, this.mine);
  }

  /** This player's own total so far. */
  get total(): number {
    return this.mine;
  }

  /** Sets this player's value (where it is, its vote): its part of what the root sees combined (`reduce`). */
  set(value: V): void {
    if (this.left) return;
    const v = this.valueOf(value);
    if (v !== undefined) this.val = v;
  }

  /** What the root published, once checked: the newest only, or every one in order (`ordered`). */
  onData(fn: (data: D, n: number) => void): () => void {
    this.dataFns.add(fn);
    return () => this.dataFns.delete(fn);
  }

  /** `ordered`: messages too old to be given again (the parent no longer had them): `from` to `to` were skipped. */
  onGap(fn: (from: number, to: number) => void): () => void {
    this.gapFns.add(fn);
    return () => this.gapFns.delete(fn);
  }

  /**
   * At the root, every `upMs` that something came: the sum of every player's total, and what each
   * one's grew by since the last call (checked; each hit once).
   */
  onTotal(fn: (total: number, added: ReadonlyMap<string, number>) => void): () => void {
    this.totalFns.add(fn);
    return () => this.totalFns.delete(fn);
  }

  /** At the root: a player's total as counted (0 if none came). */
  totalOf(player: string): number {
    return this.totals.get(player) ?? 0;
  }

  /**
   * At the root: the total counted for a player with that player's signature (`{ t: signedAs, a:
   * total }`), when one came signed: what shows someone else the total is real.
   */
  proofOf(player: string): { v: number; s: string } | undefined {
    // Its own: signed now.
    if (player === this.o.me && this.mine > 0 && this.o.sign) return { v: this.mine, s: this.o.sign({ t: this.signedAs, a: this.mine }) };
    const s = this.proofs.get(player);
    return s === undefined ? undefined : { v: this.totals.get(player) ?? 0, s };
  }

  /** At the root, every `upMs`: everyone's values combined (its own too). */
  onValue(fn: (value: V) => void): () => void {
    this.valueFns.add(fn);
    return () => this.valueFns.delete(fn);
  }

  /** The last thing the root published, if any. */
  get latest(): D | undefined {
    return this.last?.d;
  }

  /**
   * The last message of the root taken here, as it signed it (its run, number, data and signature):
   * another player can pass it on, and whoever gets it can check it was the root's.
   */
  get message(): { readonly e: number; readonly n: number; readonly d: D; readonly s?: string } | undefined {
    return this.last;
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
        // A neighbour looks for a place: how deep this one is, and how much room it has (and who the root is now, if it knows an older one).
        this.showRoot(from, raw.e, raw.r);
        if (this.path) this.send(from, { k: 'h', d: this.path.length, s: this.fanout() - this.kids.size });
        return true;
      case 'c': {
        // A proof of who the root is now (from the parent, a neighbour, one asked for a place): checked by whoever keeps the roots.
        const roots = this.o.roots;
        if (!roots || !Array.isArray(raw.c) || !raw.c.length || raw.c.length > 16) return true;
        if (roots.take(raw.c) === 'gap') this.send(from, { k: 'w', e: this.epoch });
        return true;
      }
      case 'p': {
        // A neighbour's root, now and then: another (or another run), and it is shown this one's
        // proofs, and (once) told which root this one follows, so it shows its own.
        const roots = this.o.roots;
        const cur = roots?.current;
        if (!roots || !cur || (raw.r === cur.root && raw.e === cur.run)) return true;
        this.send(from, { k: 'c', c: roots.since(-Infinity).slice(-16) });
        if (raw.b !== 1) this.send(from, { k: 'p', e: this.epoch, r: this.rootNow, b: 1 });
        return true;
      }
      case 'w': {
        // A player missed some roots: those after the run it knows (or, in the same run, the proof of another root now).
        const e = typeof raw.e === 'number' ? raw.e : -1;
        const list = this.o.roots?.since(e) ?? [];
        if (list.length) this.send(from, { k: 'c', c: list.slice(-16) });
        else this.showRoot(from, e, raw.r);
        return true;
      }
      case 'h':
        if (typeof raw.d === 'number' && typeof raw.s === 'number') this.have.set(from, { d: raw.d, s: raw.s, at: now });
        return true;
      case 'j':
        this.showRoot(from, raw.e, raw.r);
        this.join(from, now, typeof raw.f === 'number' && raw.f >= 0 && raw.f <= 64 ? raw.f : 0, typeof raw.b === 'number' && Number.isFinite(raw.b) ? raw.b : undefined);
        return true;
      case 'a': {
        // Given a place: this is the parent now (with the proof of who the root is, when it can change).
        if (this.o.roots && Array.isArray(raw.c) && raw.c.length && raw.c.length <= 16) this.o.roots.take(raw.c);
        const p = this.pathOf(raw.p);
        if (!this.asking || this.asking.id !== from || !p || p.includes(this.o.me) || (p.length ? p[0] : from) !== this.rootNow) return true;
        const old = this.parentId;
        this.parentId = from;
        this.path = [...p, from];
        this.parentDl = this.dlOf(raw.dl);
        if (this.asking.move !== undefined) {
          this.moveAt = now + MOVED_MS;
          this.moveWait = MOVE_AGAIN_MS;
        }
        this.placedAt = now;
        this.asking = null;
        this.heardParent = now;
        this.parentHead = seqOf(raw.e) === this.epoch ? (seqOf(raw.h) ?? -1) : -1;
        if (old && old !== from) {
          this.send(old, { k: 'l' });
          this.o.links.release(old);
        }
        // What it passed on lately goes again: the old parent may not have passed it on.
        for (const [id, e] of this.sentUp) if (!this.pend.has(id)) this.pend.set(id, { v: e.v, by: e.by, ...(e.s ? { s: e.s } : {}) });
        if (this.mineSigned) this.pend.set(this.o.me, { ...this.mineSigned, by: this.o.me });
        this.keepAlive();
        return true;
      }
      case 'r': {
        // No room there: the next one to ask, or a moment's wait.
        if (!this.asking || this.asking.id !== from) return true;
        const tried = this.asking.tried;
        const to = Array.isArray(raw.to) ? raw.to.map(idOf).filter((x): x is string => !!x && x !== this.o.me && !tried.has(x) && !this.avoid.has(x)) : [];
        if (from !== this.rootNow && from !== this.parentId) this.o.links.release(from);
        // The nearer place it was offered is taken now: it stays.
        if (this.asking.move !== undefined) {
          this.moveFailed(now);
          return true;
        }
        // One it is linked with already first: a new link takes a while to open.
        const linked = new Set(this.o.near?.() ?? []);
        to.sort((a, b) => Number(linked.has(b)) - Number(linked.has(a)));
        if (to.length) this.ask(to[0]!, tried);
        else if (this.rootNow && !tried.has(this.rootNow)) this.ask(this.rootNow, tried);
        else {
          this.asking = null;
          this.retryAt = now + 500;
        }
        return true;
      }
      case 'd': {
        // From the parent: passed on at once, then checked.
        const e = seqOf(raw.e), q = seqOf(raw.q);
        if (from !== this.parentId || e === null || q === null) return true;
        this.heardParent = now;
        this.fromRoot({ e, n: q, d: raw.d as D, ...(typeof raw.s === 'string' ? { s: raw.s } : {}) });
        return true;
      }
      case 'g': {
        // Ordered: a child missed some; what is kept from there on, in order (and where the kept ones start).
        const e = seqOf(raw.e), q = seqOf(raw.q);
        const kid = this.kids.get(from);
        if (!this.o.ordered || !kid || e !== this.epoch || q === null) return true;
        // Up to `KEPT` messages for a small one: as often as an honest child asks, no more.
        if (now - (kid.gave ?? -Infinity) < GAP_MS / 2) return true;
        kid.gave = now;
        const oldest = this.kept.size ? Math.min(...this.kept.keys()) : Infinity;
        // Older than all it keeps, and taken here long ago: gone for good, skipped to what it has.
        if (q < oldest && q <= this.lastSeq) this.send(from, { k: 'z', e, q, to: Math.min(oldest, this.lastSeq + 1) });
        for (const n of [...this.kept.keys()].filter((x) => x >= q).sort((a, b) => a - b)) this.send(from, this.dOf(this.kept.get(n)!));
        return true;
      }
      case 'z': {
        // Ordered: the parent no longer has those: skipped (the game is told).
        const e = seqOf(raw.e), to = seqOf(raw.to);
        if (from !== this.parentId || e !== this.epoch || to === null || to <= this.lastSeq + 1) return true;
        const skip = this.lastSeq + 1;
        this.lastSeq = to - 1;
        for (const fn of [...this.gapFns]) fn(skip, to - 1);
        this.drain();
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
        // Its parent's way to the root goes through this one: a loop (two that moved at once), left at once.
        if (p?.includes(this.o.me)) {
          this.send(from, { k: 'l' });
          this.lost();
          return true;
        }
        const was = this.path?.join();
        this.path = p && (p.length ? p[0] : from) === this.rootNow ? [...p, from] : null;
        this.parentDl = this.dlOf(raw.dl);
        // Just below the root: who takes over if it goes.
        if (p && !p.length && Array.isArray(raw.hs)) this.heirsOf = raw.hs.map(idOf).filter((x): x is string => !!x && x !== this.o.me).slice(0, 16);
        const e = seqOf(raw.e), h = seqOf(raw.h);
        if (e === this.epoch && h !== null) this.parentHead = h;
        if (this.path?.join() !== was) this.keepAlive();
        return true;
      }
      case 'u': {
        // From a child: totals passed on, its size, where there is room below it, its part of the values and the census.
        const k = this.kids.get(from);
        if (!k) {
          this.send(from, { k: 'l' });
          return true;
        }
        k.heard = now;
        if (typeof raw.c === 'number' && Number.isSafeInteger(raw.c) && raw.c >= 1 && raw.c < 1e7) k.c = raw.c;
        k.r = typeof raw.r === 'number' && Number.isSafeInteger(raw.r) && raw.r >= 0 && raw.r < 1e7 ? raw.r : 0;
        k.sp = typeof raw.sp === 'number' && Number.isSafeInteger(raw.sp) && raw.sp >= 0 && raw.sp < 1e7 ? raw.sp : 0;
        if (isObj(raw.m)) k.m = this.cellsOf(raw.m);
        if ('w' in raw) {
          const w = this.valueOf(raw.w);
          if (w === undefined) delete k.w;
          else k.w = w;
        }
        if (Array.isArray(raw.e) && raw.e.length <= MAX_ENTRIES) this.entries(from, raw.e, now);
        return true;
      }
      case 'x': {
        // The root found a forged total among those this player passed on: dropped, and the child it
        // came from is told and checked from now on (an honest one does the same below it).
        const id = idOf(raw.m);
        if (from !== this.parentId || !id) return true;
        const e = this.pend.get(id) ?? this.sentUp.get(id);
        this.pend.delete(id);
        this.sentUp.delete(id);
        // From now on it passes on only totals it checked itself (the forger may come back below it by another way).
        this.checkingUntil = now + CAREFUL_MS;
        for (const [k, x] of [...this.pend]) if (x.by !== this.o.me && !this.signed(k, x)) this.pend.delete(k);
        if (e && e.by !== this.o.me && this.kids.has(e.by)) this.accuse(e.by, id, now);
        return true;
      }
      case 'o': {
        // A message to the root, from a child: passed up (each sender's allowance), or heard here.
        const by = idOf(raw.by);
        if (!this.kids.has(from) || !by || typeof raw.i !== 'string' || raw.i.length > 64 || (raw.s !== undefined && typeof raw.s !== 'string')) return true;
        if (sizeOf(raw.d) > MAX_TELL) return true;
        let a = this.tellAllow.get(by);
        if (!a) {
          if (this.tellAllow.size >= 4096) this.tellAllow.delete(this.tellAllow.keys().next().value!);
          this.tellAllow.set(by, (a = { n: 2 * TELL_RATE, at: now }));
        }
        a.n = Math.min(2 * TELL_RATE, a.n + ((now - a.at) / 1000) * TELL_RATE);
        a.at = now;
        if (a.n < 1) return true;
        a.n--;
        this.tellUp({ k: 'o', by, i: raw.i, d: raw.d, ...(raw.s !== undefined ? { s: raw.s } : {}) });
        return true;
      }
      case 'f': {
        // Trees by latency: a search for a nearer place. Up from a child to the root (each player
        // adds the child it came from: the way back); then down from the root, each time to the
        // child through which things would reach it soonest, until one with room where they would
        // reach it sooner than now: that one offers it a place, by the tree too (nobody links with
        // anyone on another's word).
        const m = idOf(raw.m), b = typeof raw.b === 'number' && Number.isFinite(raw.b) ? raw.b : null, h = seqOf(raw.h) ?? 0, v = this.pathOf(raw.v);
        if (!m || b === null || !v || h > MAX_DEPTH || !this.o.distance || !this.path) return true;
        const up = raw.u === 1;
        if (up ? !this.kids.has(from) : from !== this.parentId) return true;
        if (!this.findToken(now)) return true;
        const parent = raw.p === undefined ? undefined : idOf(raw.p) ?? undefined;
        const way = up ? [...v, from] : v;
        if (way.length >= MAX_DEPTH) return true;
        if (up && !this.isRoot) {
          if (this.parentId) this.send(this.parentId, { k: 'f', m, b, u: 1, h: h + 1, v: way, ...(parent !== undefined ? { p: parent } : {}) });
          return true;
        }
        this.findDown(m, b, parent, h, way);
        return true;
      }
      case 'n': {
        // A place offered (`x`, things reaching it `dl` after the root) on its way to the one that
        // looked for it: up to the root, then down the way the search came (`v`, from the one
        // looking to the root's child), each time to a child of the one passing it on.
        const x = idOf(raw.x), dl = this.dlOf(raw.dl), v = this.pathOf(raw.v);
        if (!x || dl === undefined || !v || !v.length || !this.path) return true;
        if (raw.u === 1) {
          if (!this.kids.has(from) || !this.findToken(now)) return true;
          if (!this.isRoot) {
            if (this.parentId) this.send(this.parentId, { k: 'n', x, dl, v, u: 1 });
            return true;
          }
          if (this.kids.has(v[v.length - 1]!)) this.send(v[v.length - 1]!, { k: 'n', x, dl, v });
          return true;
        }
        if (from !== this.parentId) return true;
        const i = v.indexOf(this.o.me);
        if (i > 0) {
          if (this.kids.has(v[i - 1]!) && this.findToken(now)) this.send(v[i - 1]!, { k: 'n', x, dl, v });
          return true;
        }
        // For this one: asked for, if it still looks and things would come sooner through it.
        const f = this.finding, d = this.o.distance?.(x, this.o.me);
        if (i !== 0 || !f || this.asking || x === this.parentId || x === this.o.me || d === undefined || dl + HOP_MS + d / 2 >= f.bound) return true;
        this.finding = null;
        this.ask(x, new Set(), f.bound);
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

  /** A message to the root: heard here (at the root), sent to the parent, or kept until this player has one. */
  private tellUp(m: Record<string, unknown>): void {
    const now = this.now();
    if (this.isRoot) return this.toldIn(m, now);
    if (this.parentId && this.send(this.parentId, m)) return;
    this.tellWait.push({ m, at: now });
    if (this.tellWait.length > TELL_KEEP) this.tellWait.shift();
  }

  /** At the root: a message checked (its sender signed it), heard once. */
  private toldIn(m: Record<string, unknown>, now: number): void {
    const by = m.by as string, i = m.i as string, key = `${by}|${i}`;
    if (this.told.has(key)) return;
    if (this.o.verify) {
      if (now - this.toldChecks.at >= 1000) this.toldChecks = { n: 0, at: now };
      if (++this.toldChecks.n > TELL_CHECKS) return;
      if (typeof m.s !== 'string') return;
      const said = { t: `${this.signedAs}/o`, by, i, d: m.d };
      if (this.o.verifyLater) return void this.o.verifyLater(by, said, m.s).then((ok) => void (ok && this.isRoot && !this.left && this.hear(by, i, m)), () => {});
      if (!this.o.verify(by, said, m.s)) return;
    }
    this.hear(by, i, m);
  }

  /** At the root: a message whose signature is good, heard once. */
  private hear(by: string, i: string, m: Record<string, unknown>): void {
    const key = `${by}|${i}`;
    if (this.told.has(key)) return;
    this.told.set(key, this.now());
    if (this.told.size > TOLD) this.told.delete(this.told.keys().next().value!);
    for (const fn of [...this.tellFns]) fn(by, m.d, i, typeof m.s === 'string' ? m.s : undefined);
  }

  /**
   * Tells a player that knows an older root (run `e`) who the root is now; or, in the same run,
   * another root (`r`: the root of a tree can change within a run, as a committee's substitute does).
   */
  private showRoot(to: string, e: unknown, r?: unknown): void {
    const cur = this.o.roots?.current;
    if (cur && (typeof e !== 'number' || e < cur.run || (e === cur.run && typeof r === 'string' && r !== cur.root))) this.send(to, { k: 'c', c: [cur.proof] });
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
    for (const [id, e] of this.sentUp) if (now - e.at > SENT_MS) this.sentUp.delete(id);
    for (const m of [this.careful, this.banned, this.avoid]) for (const [id, until] of m) if (now > until) m.delete(id);
    for (const [id, at] of this.accused) if (now - at > CAREFUL_MS) this.accused.delete(id);
    // A leaf now (`leafWhen`: it became the root of the other tree) lets those below it go, one at
    // a time and only after a while: the other tree, mending just then, carries them meanwhile.
    if (!this.isRoot && this.o.leafWhen?.()) {
      if (!Number.isFinite(this.leafSince)) this.leafSince = now;
      if (this.kids.size && now - this.leafSince >= LEAF_AFTER_MS && now - this.shedAt >= SHED_EVERY_MS) {
        const id = [...this.kids].sort(([, a], [, b]) => a.c - b.c)[0]![0];
        this.send(id, { k: 'l', ...(this.parentId ? { to: this.parentId } : {}) });
        this.kids.delete(id);
        this.o.links.release(id);
        this.shedAt = now;
      }
    } else this.leafSince = -Infinity;
    if (!this.isRoot) {
      if (this.parentId && now - this.heardParent > LOST_MS) this.lost();
      // A parent with no way to the root for long (it finds no place, or a loop): a place of its own.
      if (this.parentId && !this.path) {
        if (!Number.isFinite(this.pathlessSince)) this.pathlessSince = now;
        else if (now - this.pathlessSince > PATHLESS_MS) {
          this.send(this.parentId, { k: 'l' });
          this.lost();
        }
      } else this.pathlessSince = -Infinity;
      // A nearer place asked for, unanswered: it stays.
      const a = this.asking;
      if (a?.move !== undefined) {
        if (!a.sent && (a.sent = this.send(a.id, { k: 'j', f: this.fanout(), e: this.epoch, r: this.rootNow, b: a.move }))) a.at = now;
        if (now - a.at > (a.sent ? 1500 : UNREACHED_MS)) this.moveFailed(now);
      }
      if (this.parentId) this.moveCheck(now);
      if (!this.parentId) this.seek(now);
      // Ordered: missing ones asked for again (the parent has newer ones, or some came out of order).
      if (this.o.ordered && this.parentId && this.lastSeq >= 0 && (this.early.size || this.parentHead > this.lastSeq) && now - this.gapAt >= GAP_MS) {
        this.gapAt = now;
        this.send(this.parentId, { k: 'g', e: this.epoch, q: this.lastSeq + 1 });
      }
    }
    if (this.isRoot) this.check(now);
    // A root that can change, silent here for a while (a root that went quiet, or one that no longer
    // leads and is still taken for the root by those below it): its neighbours are asked whether
    // there is a newer one.
    if (this.o.roots && this.o.near && (this.parentId || this.isRoot) && now - Math.max(this.rootAt, this.rerootAt) > QUIET_MS && now - this.quietAt > 5000) {
      this.quietAt = now;
      for (const id of this.o.near()) this.send(id, { k: 'q', e: this.epoch, r: this.rootNow });
    }
    // Now and then, one neighbour at random is told which root this one follows (see `probeMs`).
    const probe = this.o.probeMs ?? 3000;
    if (this.o.roots && this.o.near && probe > 0 && now >= this.probeAt) {
      const near = [...this.o.near()], tells = near.length > 0 && !!this.o.roots.current;
      if (tells) this.probedFrom ??= now;
      this.probeAt = now + (now - (this.probedFrom ?? now) < NEW_MS ? Math.min(probe, PROBE_NEW_MS) : probe) * (0.75 + 0.5 * this.rng.float());
      if (tells) this.send(near[Math.floor(this.rng.float() * near.length)]!, { k: 'p', e: this.epoch, r: this.rootNow });
    }
    // Messages to the root kept while it had no place: up now (or dropped, once too old).
    if (this.tellWait.length && (this.parentId || this.isRoot)) {
      const wait = this.tellWait.splice(0);
      for (const w of wait) if (now - w.at <= TELL_KEEP_MS) this.tellUp(w.m);
    }
    // A root that can change: each player tells its children its way to the root every second, even
    // while what it passes on leaves no gap for it (one that heard it before it knew the new root
    // would otherwise wait), and the root, who takes over if it goes.
    if (this.o.roots && this.kids.size && now - this.heirsAt >= 1000) {
      this.heirsAt = now;
      this.keepAlive();
    }
    if (now - this.upAt >= (this.o.upMs ?? 250)) {
      this.upAt = now;
      this.up(now);
    }
    if (this.kids.size && now - this.sentDown >= KEEP_MS) this.keepAlive();
  }

  /**
   * Leaves its parent for another place, and does not go back to it for a minute: it lags, or holds
   * back what the root publishes (`DualTopic` sees it when the other tree is ahead).
   */
  move(): void {
    const p = this.parentId;
    if (this.left || !p) return;
    if (p !== this.rootNow) this.avoid.set(p, this.now() + AVOID_MS);
    this.send(p, { k: 'l' });
    this.lost();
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
    if (!this.isRoot && this.o.leafWhen?.()) return 0;
    return Math.max(0, (this.isRoot ? this.o.rootFanout : undefined) ?? this.o.fanout ?? 8);
  }

  private spare(): number {
    return this.isRoot || this.o.leafWhen?.() ? 0 : Math.max(0, this.o.spare ?? 0);
  }

  private get signedAs(): string {
    return this.o.signedAs ?? this.o.name;
  }

  /** At the root: counted already, here or in the other tree. */
  private countedOf(id: string): number {
    return Math.max(this.totals.get(id) ?? 0, this.o.counted?.(id) ?? 0);
  }

  /** A value from a player or the network, or undefined if it is not one (a number, or numbers by key). */
  private valueOf(v: unknown): V | undefined {
    if (typeof v === 'number') return Number.isFinite(v) ? (v as V) : undefined;
    if (!isObj(v)) return undefined;
    const out: Record<string, number> = {};
    let n = 0;
    for (const [k, x] of Object.entries(v)) {
      if (typeof x !== 'number' || !Number.isFinite(x) || k.length > 64 || ++n > MAX_CELLS) continue;
      Object.defineProperty(out, k, { value: x, enumerable: true, writable: true, configurable: true });
    }
    return out as V;
  }

  private reduce(a: V, b: V): V {
    return reduceValues(this.o.reduce ?? 'sum', a, b);
  }

  private cellsOf(v: Record<string, unknown>): Record<string, number> {
    const out: Record<string, number> = {};
    let n = 0;
    for (const [k, c] of Object.entries(v)) {
      if (typeof c !== 'number' || !Number.isSafeInteger(c) || c <= 0 || c > 1e7 || k.length > 64 || ++n > MAX_CELLS) continue;
      Object.defineProperty(out, k, { value: c, enumerable: true, writable: true, configurable: true });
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
  private join(from: string, now: number, f: number, bound?: number): void {
    // Not while this one has no place or looks for a nearer one itself (two moving under each
    // other would make a loop), never an ancestor (a loop with no root), nor one let go for forging.
    if (from === this.rootNow || !this.path || this.path.includes(from) || this.banned.has(from) || this.asking?.move !== undefined) return void this.send(from, { k: 'r', to: [] });
    // One with a place that takes a nearer one it was offered (`bound`: how soon things must reach
    // it): taken only if there is still room and they would reach it sooner here.
    if (bound !== undefined && !this.kids.has(from)) {
      const here = this.delay, d = this.o.distance?.(this.o.me, from);
      if (here === undefined || d === undefined || this.kids.size >= this.fanout() || here + HOP_MS + d / 2 >= bound) return void this.send(from, { k: 'r', to: [] });
      this.kids.set(from, { heard: now, c: 1, r: f, sp: 0, f });
      return this.accept(from);
    }
    if (!this.kids.has(from) && this.kids.size >= this.fanout()) {
      const leaf = [...this.kids].find(([, k]) => k.f < f && k.c === 1)?.[0];
      if (leaf) {
        this.kids.delete(leaf);
        this.send(leaf, { k: 'l', to: from });
      } else {
        const near = this.o.distance?.(this.o.me, from) !== undefined ? this.nearest(from) : [];
        const to = near.length ? near : this.spread('r');
        if (to.length) return void this.send(from, { k: 'r', to });
        // No room left below: a spare place here, else below those that have one (the tree's leaves, when its relays went).
        if (this.kids.size >= this.fanout() + this.spare()) return void this.send(from, { k: 'r', to: this.spread('sp') });
      }
    }
    if (!this.kids.has(from)) this.kids.set(from, { heard: now, c: 1, r: f, sp: 0, f });
    this.accept(from);
  }

  /** A place given (or given again): its way to the root, how soon things come through here, its newest message. */
  private accept(from: string): void {
    const proof = this.o.roots?.current?.proof;
    const dl = this.delay;
    this.send(from, { k: 'a', p: this.path, ...(this.lastSeq >= 0 ? { e: this.epoch, h: this.lastSeq } : {}), ...(proof !== undefined ? { c: [proof] } : {}), ...(dl !== undefined ? { dl } : {}) });
    if (this.isRoot) this.keepAlive();
    if (this.last) this.send(from, this.dOf(this.last));
  }

  /**
   * Trees by latency: up to three children with room below, those through which things would reach
   * `to` soonest first (a few ms at random between those about as good, so newcomers spread out);
   * with `bound`, only those under which it could be sooner than that.
   */
  private nearest(to: string, bound = Infinity): string[] {
    const here = this.delay ?? 0, dist = this.o.distance!;
    const out: [string, number][] = [];
    for (const [id, k] of this.kids) {
      if (k.r <= 0 || id === to) continue;
      const toKid = dist(this.o.me, id), fromKid = dist(id, to);
      if (toKid === undefined || fromKid === undefined) continue;
      const kid = here + HOP_MS + toKid / 2;
      // Under it, or deeper below it (one step more at least).
      if (kid + HOP_MS >= bound) continue;
      out.push([id, kid + HOP_MS + fromKid / 2 + this.rng.float() * 4]);
    }
    return out.sort((a, b) => a[1] - b[1]).slice(0, 3).map(([id]) => id);
  }

  /** Up to three children with room (or spare room) below, chosen at random by how much (so newcomers spread out). */
  private spread(key: 'r' | 'sp'): string[] {
    const open = [...this.kids].filter(([, k]) => k[key] > 0);
    const to: string[] = [];
    while (open.length && to.length < 3) {
      let x = this.rng.float() * open.reduce((n, [, k]) => n + k[key], 0);
      const i = Math.max(0, open.findIndex(([, k]) => (x -= k[key]) < 0));
      to.push(open.splice(i, 1)[0]![0]);
    }
    return to;
  }

  /** With no place: asks its neighbours who is in the tree, then the shallowest with room, else the root. */
  private seek(now: number): void {
    const root = this.rootNow;
    if (this.asking) {
      // Its answer is waited for 1.5 s from when the ask went out (a link that opened late gets its full time).
      if (!this.asking.sent && (this.asking.sent = this.send(this.asking.id, { k: 'j', f: this.fanout(), e: this.epoch, r: this.rootNow }))) this.asking.at = now;
      if (now - this.asking.at <= 1500) return;
      // No answer (the link did not open, or the answer was lost): the next one. One it could not
      // even reach is left alone a while (a root that went, too).
      if (this.asking.id !== root) this.o.links.release(this.asking.id);
      if (!this.asking.sent) this.avoid.set(this.asking.id, now + UNREACHED_MS);
      const tried = this.asking.tried;
      this.asking = null;
      this.retryAt = now;
      this.queryAt = !root || tried.has(root) || this.avoid.has(root) ? (this.o.roots ? now - 1000 : now) : -Infinity;
      if (root && !tried.has(root) && !this.avoid.has(root)) return void this.ask(root, tried);
      return;
    }
    if (now < this.retryAt) return;
    if (this.hint) {
      const h = this.hint;
      this.hint = undefined;
      return void this.ask(h, new Set());
    }
    // Just below a root that went: those that take over, in turn (one of them leads now, or knows who does).
    if (this.heirsOf.length) return void this.ask(this.heirsOf.shift()!, new Set());
    // First, which neighbours are in the tree (they answer at once, and tell of a newer root): again
    // after 5 s, or after 1 s when the root can change (one of them may know the new one).
    if (this.o.near && now - this.queryAt > (this.o.roots ? 1000 : 5000)) {
      this.queryAt = now;
      this.have.clear();
      for (const id of this.o.near()) this.send(id, { k: 'q', e: this.epoch, r: this.rootNow });
      return;
    }
    if (now - this.queryAt < QUERY_MS) return;
    let best: [string, number] | undefined;
    for (const [id, h] of this.have) {
      if (h.d >= DEEP || h.s <= 0 || this.avoid.has(id)) continue;
      if (!best || h.d < best[1]) best = [id, h.d];
    }
    // No root known yet (it can change and nobody showed it), or the root it knows cannot be reached: its neighbours again in a second.
    if (!best && (!root || this.avoid.has(root))) {
      this.retryAt = now + 1000;
      this.queryAt = -Infinity;
      return;
    }
    this.ask(best ? best[0] : root, new Set());
  }

  private ask(id: string, tried: Set<string>, move?: number): void {
    tried.add(id);
    this.asking = { id, at: this.now(), sent: false, tried, ...(move !== undefined ? { move } : {}) };
    this.o.links.connect(id);
    this.asking.sent = this.send(id, { k: 'j', f: this.fanout(), e: this.epoch, r: this.rootNow, ...(move !== undefined ? { b: move } : {}) });
    if (this.asking.sent) this.asking.at = this.now();
  }

  /** How soon (ms) what the root publishes reaches this player as far as it can tell: undefined if it cannot (no `distance`, or no place). */
  private get delay(): number | undefined {
    if (this.isRoot) return 0;
    if (!this.o.distance || !this.parentId || !this.path || this.parentDl === undefined) return undefined;
    const d = this.o.distance(this.parentId, this.o.me);
    return d === undefined ? undefined : this.parentDl + HOP_MS + d / 2;
  }

  private dlOf(v: unknown): number | undefined {
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 60_000 ? v : undefined;
  }

  /**
   * Trees by latency, now and then: a nearer place, looked for from the root down while it keeps
   * its own, when things come here later than they would straight from the root by 20 ms and a
   * fifth at least.
   */
  private moveCheck(now: number): void {
    if (this.finding && now - this.finding.at > FIND_MS) this.moveFailed(now);
    if (!this.o.distance || this.isRoot || !this.parentId || !this.path || this.asking || this.finding || now < this.moveAt || now - this.placedAt < SETTLED_MS) return;
    this.moveAt = now + MOVE_MS * (0.75 + 0.5 * this.rng.float());
    const dl = this.delay, direct = this.o.distance(this.rootNow, this.o.me);
    if (dl === undefined || direct === undefined) return;
    const bound = dl - Math.max(20, dl / 5);
    if (bound <= HOP_MS + direct / 2) return;
    // Through the tree, over the links it has: nobody opens one to the root to ask.
    this.finding = { at: now, bound };
    this.send(this.parentId, { k: 'f', m: this.o.me, b: bound, u: 1, h: 1, v: [], p: this.parentId });
  }

  /** One more search (or offer) passed on, within `FIND_RATE` a second. */
  private findToken(now: number): boolean {
    this.finds.n = Math.min(2 * FIND_RATE, this.finds.n + ((now - this.finds.at) / 1000) * FIND_RATE);
    this.finds.at = now;
    if (this.finds.n < 1) return false;
    this.finds.n--;
    return true;
  }

  /**
   * A search for a nearer place for `m`, on its way down (at the root first): this one offers it a
   * place if it has room and things would reach `m` sooner here than `bound`, back by the tree
   * (`v`: the way the search came up); else the search goes to the child through which they would
   * reach it soonest (never `m` itself, nor below it). `parent`: `m`'s parent now, never offered.
   */
  private findDown(m: string, b: number, parent: string | undefined, h: number, v: string[]): void {
    const here = this.delay, d = this.o.distance!(this.o.me, m);
    if (here === undefined || d === undefined || this.path!.includes(m) || m === this.o.me || !v.length) return;
    if (this.o.me !== parent && this.kids.size < this.fanout() && !this.kids.has(m) && here + HOP_MS + d / 2 < b) {
      const offer = { k: 'n', x: this.o.me, dl: here, v };
      if (this.isRoot) {
        if (this.kids.has(v[v.length - 1]!)) this.send(v[v.length - 1]!, offer);
      } else if (this.parentId) this.send(this.parentId, { ...offer, u: 1 });
      return;
    }
    const next = this.nearest(m, b).find((k) => k !== m);
    if (next) this.send(next, { k: 'f', m, b, h: h + 1, v, ...(parent !== undefined ? { p: parent } : {}) });
  }

  /** No nearer place: it stays, and looks again later (later each time). */
  private moveFailed(now: number): void {
    const a = this.asking;
    if (a && a.move !== undefined) {
      if (a.id !== this.parentId && a.id !== this.rootNow) this.o.links.release(a.id);
      this.asking = null;
    }
    this.finding = null;
    this.moveAt = now + this.moveWait * (0.75 + 0.5 * this.rng.float());
    this.moveWait = Math.min(MOVE_AGAIN_MAX_MS, this.moveWait * 2);
  }

  private lost(): void {
    // Its reserve: the grandparent (it reaches the parent's siblings, or takes this one itself);
    // just below the root, those that take over if it goes.
    const grand = this.path && this.path.length >= 2 ? this.path[this.path.length - 2] : undefined;
    if (this.hint === undefined && grand !== undefined && !this.avoid.has(grand)) this.hint = grand;
    if (this.path?.length === 1) this.heirsOf = this.heirsOf.filter((h) => h !== this.parentId && h !== this.hint);
    else this.heirsOf = [];
    if (this.parentId) this.o.links.release(this.parentId);
    this.parentId = null;
    this.path = this.isRoot ? [] : null;
    this.asking = null;
    this.retryAt = -Infinity;
    this.queryAt = -Infinity;
    this.parentHead = -1;
    this.keepAlive(); // its children: no way to the root through it now
  }

  /** To its children: still here, with its way to the root and its newest message. */
  private keepAlive(): void {
    this.sentDown = this.now();
    const hs = this.isRoot ? this.o.roots?.heirs?.().filter((h) => h !== this.o.me).slice(0, 16) : undefined;
    const dl = this.delay;
    for (const id of this.kids.keys()) this.send(id, { k: 'k', p: this.path, ...(this.lastSeq >= 0 ? { e: this.epoch, h: this.lastSeq } : {}), ...(hs?.length ? { hs } : {}), ...(dl !== undefined ? { dl } : {}) });
  }

  // ---- down

  private dOf(m: Msg<D>): Record<string, unknown> {
    return { k: 'd', e: m.e, q: m.n, d: m.d, ...(m.s ? { s: m.s } : {}) };
  }

  /** Down to the children, as it came (ordered: so none is lost on the way). */
  private down(m: Msg<D>): void {
    this.sentDown = this.now();
    for (const id of this.kids.keys()) this.send(id, this.dOf(m), !!this.o.ordered);
  }

  /** A message of the root, from the parent: passed on, then checked and taken (in order, if ordered). */
  private fromRoot(m: Msg<D>): void {
    if (m.e < this.epoch) return;
    // From a root it does not know yet (the proof is still on its way): asked for, and skipped.
    if (this.o.roots && m.e > this.epoch) {
      if (this.parentId) this.send(this.parentId, { k: 'w', e: this.epoch });
      return;
    }
    if (m.e > this.epoch) {
      // The root started again: its numbers too. Only if it says so itself: one made up on the way
      // would leave this player, and all those below it, deaf to the real one for good.
      if (!this.byRoot(m)) return;
      this.epoch = m.e;
      this.lastSeq = -1;
      this.early.clear();
      this.kept.clear();
      this.parentHead = -1;
    }
    if (m.n <= this.lastSeq || this.early.has(m.n)) return;
    this.down(m);
    if (!this.byRoot(m)) {
      // Not from the root it knows: maybe from another of the same run (it missed the proof). Asked for, a few times a second at most.
      if (this.o.roots && this.parentId && this.now() - this.wantAt >= 300) {
        this.wantAt = this.now();
        this.send(this.parentId, { k: 'w', e: this.epoch, r: this.rootNow });
      }
      return;
    }
    if (!this.o.ordered) {
      this.lastSeq = m.n;
      this.take(m);
      return;
    }
    this.keep(m);
    // A newcomer starts with the first it gets.
    if (this.lastSeq < 0 && !this.early.size) this.lastSeq = m.n - 1;
    this.early.set(m.n, m);
    if (this.early.size > MAX_EARLY) {
      // Too many waiting for one that never comes: skipped, the game is told.
      const first = Math.min(...this.early.keys());
      for (const fn of [...this.gapFns]) fn(this.lastSeq + 1, first - 1);
      this.lastSeq = first - 1;
    }
    this.drain();
  }

  /** Whether the root it follows signed this message. */
  private byRoot(m: Msg<D>): boolean {
    return !this.o.verify || (typeof m.s === 'string' && this.o.verify(this.rootNow, { t: this.signedAs, e: m.e, n: m.n, d: m.d }, m.s));
  }

  /** Ordered: those waiting that are next now, in order. */
  private drain(): void {
    for (let m = this.early.get(this.lastSeq + 1); m; m = this.early.get(this.lastSeq + 1)) {
      this.early.delete(m.n);
      this.lastSeq = m.n;
      this.take(m);
    }
    for (const n of [...this.early.keys()]) if (n <= this.lastSeq) this.early.delete(n);
  }

  private take(m: Msg<D>): void {
    this.last = m;
    this.rootAt = this.now();
    for (const fn of [...this.dataFns]) fn(m.d, m.n);
  }

  /** Ordered: kept to give again to a child that missed it (the newest `KEPT`). */
  private keep(m: Msg<D>): void {
    this.kept.set(m.n, m);
    if (this.kept.size > KEPT) this.kept.delete(Math.min(...this.kept.keys()));
  }

  // ---- up

  /** Totals from a child: at the root, counted once checked; elsewhere passed on (checked first if that child forged before). */
  private entries(from: string, list: unknown[], now: number): void {
    const strict = (this.careful.has(from) || now < this.checkingUntil) && this.o.verify;
    for (const x of list) {
      if (!Array.isArray(x)) continue;
      const id = idOf(x[0]), v = totalOf(x[1]), s = typeof x[2] === 'string' && x[2].length <= 256 ? x[2] : undefined;
      if (!id || v === null || id === this.o.me) continue;
      const e: Entry = { v, by: from, ...(s ? { s } : {}) };
      if (this.isRoot) {
        if (v <= this.countedOf(id)) continue;
        // The newest that came waits its turn to be checked (a forged one does not hide a real one that comes after it).
        this.queue.delete(id);
        this.queue.set(id, e);
        continue;
      }
      if (strict && !this.signed(id, e)) {
        this.forged(from, id, now);
        continue;
      }
      this.pend.set(id, e);
    }
    // A child that makes up players without end only pushes out what waits: nothing grows with it.
    for (const waiting of [this.pend, this.queue]) while (waiting.size > MAX_WAITING) waiting.delete(waiting.keys().next().value!);
    if (this.isRoot) this.check(now);
  }

  private signed(id: string, e: Entry): boolean {
    return !this.o.verify || (typeof e.s === 'string' && this.o.verify(id, { t: this.signedAs, a: e.v }, e.s));
  }

  /** At the root: totals checked (as many as `checks` lets this second), counted when right. */
  private check(now: number): void {
    if (!this.queue.size) return;
    const rate = this.o.checks ?? Infinity;
    this.tokens = Math.min(rate, this.tokens + (Number.isFinite(this.tokensAt) ? ((now - this.tokensAt) * rate) / 1000 : rate));
    this.tokensAt = now;
    for (const [id, e] of this.queue) {
      if (this.tokens < 1) break;
      this.queue.delete(id);
      if (e.v <= this.countedOf(id)) continue;
      this.tokens--;
      if (this.o.verify && this.o.verifyLater && typeof e.s === 'string') {
        void this.o.verifyLater(id, { t: this.signedAs, a: e.v }, e.s).then((ok) => {
          if (this.left || !this.isRoot) return;
          if (ok) this.credit(id, e.v, e.s);
          else this.forged(e.by, id, this.now());
        }, () => {});
      } else if (this.signed(id, e)) this.credit(id, e.v, e.s);
      else this.forged(e.by, id, now);
    }
  }

  private credit(id: string, v: number, s?: string): void {
    const old = this.totals.get(id) ?? 0;
    if (v <= old) return;
    this.totals.set(id, v);
    if (s !== undefined) this.proofs.set(id, s);
    else this.proofs.delete(id);
    this.sum += v - old;
    this.added.set(id, (this.added.get(id) ?? 0) + v - old);
  }

  /**
   * A forged total came from this child: told the first time (it drops it, and checks what comes
   * from below it from then on); if it passes on another one after that, it is the one forging: let go.
   */
  private forged(child: string, id: string, now: number): void {
    if (child === this.o.me) return;
    const at = this.accused.get(child);
    if (at === undefined) return this.accuse(child, id, now);
    if (now - at < GRACE_MS) return;
    this.kids.delete(child);
    this.send(child, { k: 'l' });
    this.o.links.release(child);
    this.banned.set(child, now + BAN_MS);
  }

  private accuse(child: string, id: string, now: number): void {
    this.accused.set(child, now);
    this.careful.set(child, now + CAREFUL_MS);
    this.send(child, { k: 'x', m: id });
  }

  /** Up to the parent (or, at the root, to whoever listens): totals, values, size and room, the census. */
  private up(now: number): void {
    // Its own total, signed once per change; again now and then while it changes (a copy lost on the way is made good).
    if (!this.isRoot && this.mine > 0) {
      const changed = this.mineSigned?.v !== this.mine;
      if (changed || (now - this.refreshAt >= REFRESH_MS && now - this.mineAt <= ACTIVE_MS)) {
        if (changed) {
          const s = this.o.sign?.({ t: this.signedAs, a: this.mine });
          this.mineSigned = { v: this.mine, ...(s !== undefined ? { s } : {}) };
        }
        this.pend.set(this.o.me, { ...this.mineSigned!, by: this.o.me });
        this.refreshAt = now;
      }
    }
    let w: V | undefined = this.val;
    for (const k of this.kids.values()) {
      if (k.w === undefined || now - k.heard > CHILD_MS) continue;
      w = w === undefined ? k.w : this.reduce(w, k.w);
    }
    // The census once a second: up from everyone, and down from the root.
    const census = now - this.censusAt >= CENSUS_MS ? this.count(now) : undefined;
    if (census) this.censusAt = now;
    if (this.isRoot) {
      if (this.added.size) {
        const added = this.added;
        this.added = new Map();
        for (const fn of [...this.totalFns]) fn(this.sum, added);
      }
      if (w !== undefined) for (const fn of [...this.valueFns]) fn(w);
      if (census) {
        this.censusIn = { cells: census, at: now };
        for (const id of this.kids.keys()) this.send(id, { k: 'm', m: census, a: 0 }, false);
      }
      return;
    }
    // Between two parents: the totals wait for the next one.
    if (!this.parentId) return;
    const e: unknown[] = [];
    for (const [id, x] of this.pend) {
      if (e.length >= MAX_ENTRIES) break;
      e.push(x.s ? [id, x.v, x.s] : [id, x.v]);
      this.pend.delete(id);
      this.sentUp.set(id, { ...x, at: now });
    }
    const sp = this.spareRoom;
    this.send(this.parentId, { k: 'u', c: this.size, r: this.room, ...(sp ? { sp } : {}), ...(e.length ? { e } : {}), ...(w !== undefined ? { w } : {}), ...(census ? { m: census } : {}) });
  }
}
