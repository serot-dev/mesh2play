// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A shared thing followed by a crowd (`World.shared` with `crowd`): a committee keeps it, and its
 * state goes down two trees: the committee's leader is the root of one, its substitute of the other,
 * as its mandates show. The leader's state goes down its own tree, and to the substitute, which
 * passes it on, signed by the leader, down the other; while the leader's ticks are late, the
 * substitute sends down its tree what it predicts (marked so, and replaced by the leader's when it
 * comes). If the leader goes, the substitute leads and keeps its tree: the crowd never waits for a
 * tree to mend. What the players add goes up both trees, signed; each root, checked, gives it to the
 * committee, which counts each player's newest total once. Every player checks a mandate before it
 * follows a new root, the trees stay, and each player sends its total again, so no hit is lost or
 * counted twice. `World` uses it; tests run it on `SimNet`.
 */
import { DualTopic, TOPIC_TAG, type TopicLinks } from '@mesh2play/mesh';
import { COMMITTEE_TAG, Committee, type CommitteeOptions, type CommitteeSpec, type Outcome, type Position } from '@mesh2play/verified';
import { MandateRoots } from './mandates';

/** A shared thing's state as its committee sends it to those outside it: its leader's, or, with `b`, one its substitute predicted on top of tick `b`. */
export type SharedDown = { term: number; n: number; s: unknown; c: number; m: string[]; b?: number; z?: number; o?: readonly (readonly [string, string, number, 0 | 1])[]; os?: number };

/** What goes down a tree: a state, or the leader's own signed message passed on by the substitute (`f`). */
type Down = SharedDown | { f: { e: number; n: number; d: SharedDown; s?: string } };

/** Ticks a prediction may run ahead of what it is built on, and how far past the last real tick seen it may claim to be built. */
const AHEAD = 40;
const SLACK = 3;

/**
 * What a player outside a committee shows of its thing: the newest state of its leader, or what its
 * substitute predicted on top of the newest the player has (while the leader's ticks are late). A
 * prediction is taken only from the substitute or the leader, only built on what this player
 * already has (a few ticks further at most), and never once the leader's state has caught up with
 * it: a substitute that lies can show nothing for long.
 */
export class Following {
  real: SharedDown | undefined;
  pred: SharedDown | undefined;
  private realAt = -Infinity;

  constructor(private readonly tickMs: number) {}

  /** What to show now. */
  get shown(): SharedDown | undefined {
    const r = this.real, p = this.pred;
    return p && (!r || (p.term === r.term && p.n > r.n)) ? p : r;
  }

  /** A state from `from`, which leads (`leader`) or is its substitute: whether what to show changed. */
  take(d: SharedDown, from: string, leader: string | null, substitute: string | null, now: number): boolean {
    const r = this.real;
    if (d.b === undefined) {
      // The leader's: newer than the last only.
      if (from !== leader || (r && (d.term < r.term || (d.term === r.term && d.n <= r.n)))) return false;
      this.real = d;
      this.realAt = now;
      if (this.pred && (this.pred.term < d.term || this.pred.n <= d.n)) this.pred = undefined;
      return true;
    }
    // Predicted: by the substitute (or the leader), on top of what this player has or a little past it, a few ticks ahead at most.
    if ((from !== substitute && from !== leader) || d.n <= d.b || d.n - d.b > AHEAD) return false;
    if (r && (d.term !== r.term || d.b < r.n || d.b > r.n + SLACK + (now - this.realAt) / this.tickMs || d.n <= r.n)) return false;
    const p = this.pred;
    if (p && p.term === d.term && (d.b < p.b! || (d.b === p.b && d.n <= p.n))) return false;
    this.pred = d;
    return true;
  }
}

/** What a shared crowd thing needs of the links: sending, holding a link to join under a player, and who is linked now. */
export interface CrowdLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  connect(peer: string): void;
  readonly peers: readonly string[];
}

/** Options for `SharedCrowd`: its committee's (`gives`, `lead`, `fair`, `sameNetwork`, `onLie` as for `Committee`), and its trees'. */
export interface SharedCrowdOptions<S, A> extends Pick<CommitteeOptions<S, A>, 'gives' | 'lead' | 'fair' | 'sameNetwork' | 'onLie'> {
  me: string;
  id: string;
  spec: CommitteeSpec<S, A>;
  links: CrowdLinks;
  /** Players that may keep it (this one too, if it may), with what each can carry. */
  candidates(): Iterable<{ id: string; weight?: number; far?: boolean }>;
  /** Who may keep it (the game's `keep`): another committee met through the crowd is followed only if its leader may. */
  may?(player: string): boolean;
  size?: number | (() => number);
  /** How many its importance asks for whoever is here: with fewer, it is provisional. */
  ideal?: number | (() => number);
  /** As for `Committee`: how long the first committee waits for as many candidates as it wants. */
  waitMs?: number;
  tickMs?: number;
  leaseMs?: number;
  near?(): readonly Position[];
  /** As for `Committee`: what a member shows (default `'always'`, the tick due by the clock). */
  predict?: 'always' | 'late';
  /** As for `Committee`: how far a member is from the players near the thing (the nearest leads). */
  latency?(member: string): number | undefined;
  /** As for `Topic`: players each passes things on to, and totals the root checks a second. */
  fanout?: number;
  checks?: number;
  /** As for `Topic`: this player's map cell, counted up the trees (the whole crowd's shape). */
  cell?(): string | undefined;
  /** As for `Topic`: the round trip between two players (ms), to place each where things reach it soonest. */
  distance?(a: string, b: string): number | undefined;
  sign?(value: unknown): string;
  verify?(player: string, value: unknown, signature: string): boolean;
  now(): number;
}

/** What the leader publishes while its ticks change nothing goes down the trees this often. */
const QUIET_SEND_MS = 1000;
/** A newcomer is first shown the committee that keeps the thing, if there is one, for this long. */
const SETTLE_MS = 1000;

export class SharedCrowd<S, A> {
  readonly committee: Committee<S, A>;
  readonly trees: DualTopic<Down, number>;
  readonly roots: MandateRoots;
  /** What this player shows of it when it is not in its committee (see `Following`), and when it last heard it. */
  readonly following: Following;
  heard = -Infinity;
  private sentAt = -Infinity;
  private predAt = -Infinity;
  private predN = -1;
  /** The tick it last published (as leader), and the term it leads and since when. */
  private sentN = -1;
  private ledTerm = -1;
  private ledAt = -Infinity;
  private readonly fns = new Set<(d: SharedDown) => void>();
  private readonly name: string;

  constructor(private readonly o: SharedCrowdOptions<S, A>) {
    const tickMs = o.tickMs ?? 100;
    this.following = new Following(tickMs);
    this.name = `m2p.sh:${o.id}`;
    const c = (this.committee = new Committee<S, A>({
      me: o.me, id: o.id, spec: o.spec, links: { send: (p, m, x) => o.links.send(p, m, x) },
      candidates: o.candidates, settleMs: SETTLE_MS, now: o.now,
      ...(o.may ? { may: o.may } : {}),
      ...(o.size !== undefined ? { size: o.size } : {}),
      ...(o.ideal !== undefined ? { ideal: o.ideal } : {}),
      ...(o.waitMs !== undefined ? { waitMs: o.waitMs } : {}),
      ...(o.tickMs !== undefined ? { tickMs: o.tickMs } : {}),
      ...(o.leaseMs !== undefined ? { leaseMs: o.leaseMs } : {}),
      ...(o.near ? { near: o.near } : {}),
      ...(o.predict ? { predict: o.predict } : {}),
      ...(o.latency ? { latency: o.latency } : {}),
      // What it gives, who leads it, the order and the networks, and what a leader that lies leads to: as for any committee.
      ...(o.gives ? { gives: o.gives } : {}),
      ...(o.lead ? { lead: o.lead } : {}),
      ...(o.fair ? { fair: o.fair } : {}),
      ...(o.sameNetwork ? { sameNetwork: o.sameNetwork } : {}),
      ...(o.onLie ? { onLie: o.onLie } : {}),
      // Totals that came up the trees are signed as the trees sign them: their signatures show a member they are real.
      totalsAs: this.name,
      ...(o.sign ? { sign: o.sign } : {}),
      ...(o.verify ? { verify: o.verify } : {}),
    }));
    // Whoever its mandates say leads is the root of one tree, its substitute of the other.
    const roots = (this.roots = new MandateRoots(o.id, o.verify, () => o.now() - this.heard, o.now));
    const links: TopicLinks = { send: (p, m, x) => o.links.send(p, m, x), connect: (p) => o.links.connect(p), release: () => {} };
    const t = (this.trees = new DualTopic<Down, number>({
      me: o.me, name: this.name, root: '', roots, treeRoots: [roots.tree(0), roots.tree(1)], links,
      near: () => o.links.peers,
      ...(o.fanout !== undefined ? { fanout: o.fanout } : {}),
      ...(o.checks !== undefined ? { checks: o.checks } : {}),
      ...(o.cell ? { cell: () => o.cell!() } : {}),
      ...(o.distance ? { distance: (a: string, b: string) => o.distance!(a, b) } : {}),
      ...(o.sign ? { sign: o.sign } : {}),
      ...(o.verify ? { verify: o.verify } : {}),
      // At the root: what the committee already counted is not checked again.
      counted: (p) => c.countedOf(p),
      now: o.now,
    }));
    roots.onRoot(() => {
      t.rerooted();
      // A newcomer learns from the trees who keeps it (and starts no committee of its own).
      const m = roots.current?.proof;
      if (m) c.observe(m.term, m.r?.m ?? m.m);
    });
    // Its own committee's mandates, checked like any other; a member follows what its committee
    // decided even if it does not link to what it was shown before (two committees that met, or a
    // leader that gave way and took the other's chain).
    c.onMandate(() => {
      const r = roots.take(c.mandates);
      const head = c.mandate, cur = roots.current;
      if (r !== 'root' && r !== 'kept' && head && c.members.includes(o.me) && (cur?.root !== head.l || cur.run !== head.term)) roots.reset(c.mandates);
      // Leading now: what its tree counted goes to the committee (a substitute that took over counted the players of its tree).
      if (c.isLeader) for (const [p, v] of t.totalsAll) c.offer(p, v, t.proofOf(p));
    });
    // This player gave way to another committee's leader: those following it are shown that one.
    c.onGiveWay((h) => {
      roots.gaveWay(h);
      roots.take(c.mandates);
    });
    // Another committee for it, seen by this player (a neighbour follows it): its leader judges,
    // told up the trees (a member, the root of the other tree, passes it to its leader).
    roots.onRival((m) => {
      if (c.members.includes(o.me)) this.meet(m);
      else this.trees.tell({ r: { ...m, p: undefined } });
    });
    t.onData((d, _, root) => this.down(d, root));
    // At a root (the leader, or the substitute: it passes them on): actions that came up the trees,
    // signed by their players, to the committee; another committee met in the crowd, to its leader.
    t.onTell((by, d) => {
      if (!c.members.includes(o.me) || !d || typeof d !== 'object') return;
      const x = d as { a?: unknown; r?: unknown };
      if (x.a !== undefined) c.relay(x.a, by);
      if (x.r !== undefined) this.meet(x.r);
    });
    // At a root: each player's total, checked, to the committee (the leader counts it; the
    // substitute keeps it for what it predicts, and for when it leads).
    t.onTotal((_, added) => {
      if (!c.members.includes(o.me)) return;
      for (const p of added.keys()) c.offer(p, t.totalOf(p), t.proofOf(p));
    });
  }

  /** What this player shows when it is not in the committee: the newest state of its leader, or one its substitute predicted. */
  get seen(): SharedDown | undefined {
    return this.following.shown;
  }

  /** Each change of what to show outside the committee (`seen`). */
  onDown(fn: (d: SharedDown) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Another committee's mandate: given way to by this leader if it is the better one and its leader may keep it (a member passes it to its leader). */
  private meet(m: unknown): void {
    this.committee.met([m]);
  }

  /** Adds to this player's total for it: up the trees, counted once by whoever leads. */
  add(amount: number): void {
    this.trees.add(amount);
  }

  /**
   * Does something to it (picks up a chest): to the committee directly when linked with it, and up
   * the trees otherwise (both: whichever gets there first, run once).
   */
  act(name: string, data: A): string {
    return this.committee.act({ name, data }, (a) => {
      if (!this.committee.members.includes(this.o.me)) this.trees.tell({ a });
    });
  }

  /** As `act`, and how it went (`Committee.attempt`): heard with the newest attempts that go down the trees. */
  attempt(name: string, data: A): { id: string; outcome: Promise<Outcome> } {
    return this.committee.attempt({ name, data }, (a) => {
      if (!this.committee.members.includes(this.o.me)) this.trees.tell({ a });
    });
  }

  /**
   * The committee's part, a few times a second: it ticks, and its leader sends each new state down
   * its tree once the trees have it for their root, and to its substitute, which passes it on down
   * the other. The trees tick apart (`trees.tick`).
   */
  tick(): void {
    const c = this.committee;
    c.tick();
    const now = this.o.now();
    const mine = this.ownTree();
    // The substitute, while the leader's ticks are late: what it predicts, down its tree (each new tick, as soon as they are late).
    if (!c.isLeader && c.substitute === this.o.me && mine !== undefined && c.late && c.predicted && c.viewAt > this.predN && now - this.predAt >= (this.o.tickMs ?? 100) / 2) {
      this.predAt = now;
      this.predN = c.viewAt;
      this.trees.publish({ term: c.currentTerm, n: c.viewAt, s: c.view, c: c.confirmed, m: [...c.members], b: c.at, z: c.origin });
    }
    if (!c.isLeader || mine === undefined || now - this.sentAt < (this.o.tickMs ?? 100)) return;
    // Nothing changed since the last it published (a scoreboard nobody scores on): once a second,
    // but every tick in its first second as leader (the crowd hears the new one at once).
    if (c.currentTerm !== this.ledTerm) {
      this.ledTerm = c.currentTerm;
      this.ledAt = now;
    }
    if (c.changedAt <= this.sentN && now - this.sentAt < QUIET_SEND_MS && now - this.ledAt >= QUIET_SEND_MS) return;
    this.sentAt = now;
    this.sentN = c.at;
    const tr = c.triedAll(64);
    this.trees.publish({ term: c.currentTerm, n: c.at, s: c.state, c: c.confirmed, m: [...c.members], z: c.origin, ...(tr.tried.length ? { o: tr.tried, os: tr.since } : {}) });
    const sub = c.substitute;
    const msg = this.trees.messageOf(mine);
    if (sub && sub !== this.o.me && msg && this.trees.rootOf((1 - mine) as 0 | 1) === sub) this.o.links.send(sub, { t: COMMITTEE_TAG, i: this.o.id, k: 'f', f: msg }, { reliable: false });
  }

  /** A message of its committee or of its trees: true when it was one. */
  receive(from: string, msg: unknown): boolean {
    const m = msg as { t?: unknown; i?: unknown; k?: unknown; f?: unknown } | null;
    if (m && typeof m === 'object' && m.t === COMMITTEE_TAG) {
      if (m.i !== this.o.id) return false;
      if (m.k === 'f') return this.relayed(from, m.f), true;
      return this.committee.receive(from, msg);
    }
    if (m && typeof m === 'object' && m.t === TOPIC_TAG) return this.trees.receive(from, msg);
    return false;
  }

  leave(): void {
    this.trees.leave();
  }

  /** The tree this player is the root of (the other's root is not this one), if any. */
  private ownTree(): 0 | 1 | undefined {
    const a = this.trees.rootOf(0) === this.o.me, b = this.trees.rootOf(1) === this.o.me;
    return a ? 0 : b ? 1 : undefined;
  }

  /** At the substitute: the leader's message, as it signed it, down this one's tree (each player checks the signature). */
  private relayed(from: string, f: unknown): void {
    const c = this.committee;
    if (from !== c.leader || c.substitute !== this.o.me || this.ownTree() === undefined || !f || typeof f !== 'object') return;
    this.trees.publish({ f: f as { e: number; n: number; d: SharedDown; s?: string } });
  }

  private down(raw: Down, root: string): void {
    if (!raw || typeof raw !== 'object') return;
    const lead = this.roots.current;
    if (!lead) return;
    const sub = this.trees.rootOf(0) === lead.root ? this.trees.rootOf(1) : this.trees.rootOf(0);
    let d: SharedDown, from = root;
    if ('f' in raw) {
      // The leader's own message passed on by the substitute: taken as the leader's once its signature is checked (only if it is new here).
      const f = raw.f;
      if (root !== sub || !f || typeof f !== 'object' || typeof f.e !== 'number' || typeof f.n !== 'number' || f.e !== lead.run || !SharedCrowd.shape(f.d) || f.d.b !== undefined) return;
      const r = this.following.real;
      if (r && (f.d.term < r.term || (f.d.term === r.term && f.d.n <= r.n))) return;
      if (this.o.verify && !(typeof f.s === 'string' && this.o.verify(lead.root, { t: this.name, e: f.e, n: f.n, d: f.d }, f.s))) return;
      d = f.d;
      from = lead.root;
    } else {
      if (!SharedCrowd.shape(raw)) return;
      d = raw;
    }
    const now = this.o.now();
    if (!this.following.take(d, from, lead.root, sub === lead.root ? null : sub, now)) return;
    this.heard = now;
    if (d.b === undefined) this.committee.observe(d.term, d.m.filter((x): x is string => typeof x === 'string'));
    // How this player's attempts went, with the leader's state.
    if (d.b === undefined && d.z !== undefined && Array.isArray(d.o)) {
      const mine: [string, number, 0 | 1][] = [];
      for (const x of d.o.slice(0, 64)) if (Array.isArray(x) && x[0] === this.o.me && typeof x[1] === 'string' && Number.isSafeInteger(x[2]) && (x[3] === 0 || x[3] === 1)) mine.push([x[1], x[2], x[3]]);
      this.committee.heard(mine, typeof d.os === 'number' ? d.os : d.n, d.c, d.z);
    }
    const shown = this.following.shown!;
    for (const fn of [...this.fns]) fn(shown);
  }

  private static shape(d: unknown): d is SharedDown {
    const x = d as SharedDown | null;
    return !!x && typeof x === 'object' && typeof x.term === 'number' && typeof x.n === 'number' && typeof x.c === 'number' && Array.isArray(x.m) && x.m.length <= 16 && (x.b === undefined || typeof x.b === 'number') && (x.z === undefined || (typeof x.z === 'number' && Number.isFinite(x.z))) && (x.o === undefined || (Array.isArray(x.o) && x.o.length <= 64)) && (x.os === undefined || typeof x.os === 'number');
  }
}
