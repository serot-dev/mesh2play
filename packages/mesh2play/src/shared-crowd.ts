// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A shared thing followed by a crowd (`World.shared` with `crowd`): a committee keeps it, and its
 * state goes down two trees whose root is the committee's leader, as its mandates show. What the
 * players add goes up the trees, signed; the root, checked, gives it to the committee, which counts
 * each player's newest total once. When the leader changes, the new one takes the trees over: every
 * player checks its mandate before it follows, the trees stay, and each player sends its total
 * again, so no hit is lost or counted twice. `World` uses it; tests run it on `SimNet`.
 */
import { DualTopic, TOPIC_TAG, type TopicLinks } from '@mesh2play/mesh';
import { COMMITTEE_TAG, Committee, type CommitteeSpec, type Position } from '@mesh2play/verified';
import { MandateRoots } from './mandates';

/** A shared thing's state as its leader sends it down the trees. */
export type SharedDown = { term: number; n: number; s: unknown; c: number; m: string[] };

/** What a shared crowd thing needs of the links: sending, holding a link to join under a player, and who is linked now. */
export interface CrowdLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  connect(peer: string): void;
  readonly peers: readonly string[];
}

/** Options for `SharedCrowd`. */
export interface SharedCrowdOptions<S, A> {
  me: string;
  id: string;
  spec: CommitteeSpec<S, A>;
  links: CrowdLinks;
  /** Players that may keep it (this one too, if it may), with what each can carry. */
  candidates(): Iterable<{ id: string; weight?: number }>;
  size?: number | (() => number);
  /** As for `Committee`: how long the first committee waits for as many candidates as it wants. */
  waitMs?: number;
  tickMs?: number;
  leaseMs?: number;
  near?(): readonly Position[];
  /** As for `Topic`: players each passes things on to, and totals the root checks a second. */
  fanout?: number;
  checks?: number;
  sign?(value: unknown): string;
  verify?(player: string, value: unknown, signature: string): boolean;
  now(): number;
}

/** A newcomer is first shown the committee that keeps the thing, if there is one, for this long. */
const SETTLE_MS = 1000;

export class SharedCrowd<S, A> {
  readonly committee: Committee<S, A>;
  readonly trees: DualTopic<SharedDown, number>;
  readonly roots: MandateRoots;
  /** The state as its leader last sent it down the trees, and when this player last heard it. */
  seen: SharedDown | undefined;
  heard = -Infinity;
  private sentAt = -Infinity;
  private readonly fns = new Set<(d: SharedDown) => void>();

  constructor(private readonly o: SharedCrowdOptions<S, A>) {
    const c = (this.committee = new Committee<S, A>({
      me: o.me, id: o.id, spec: o.spec, links: { send: (p, m, x) => o.links.send(p, m, x) },
      candidates: o.candidates, settleMs: SETTLE_MS, now: o.now,
      ...(o.size !== undefined ? { size: o.size } : {}),
      ...(o.waitMs !== undefined ? { waitMs: o.waitMs } : {}),
      ...(o.tickMs !== undefined ? { tickMs: o.tickMs } : {}),
      ...(o.leaseMs !== undefined ? { leaseMs: o.leaseMs } : {}),
      ...(o.near ? { near: o.near } : {}),
      ...(o.sign ? { sign: o.sign } : {}),
      ...(o.verify ? { verify: o.verify } : {}),
    }));
    // Whoever its mandates say leads is the trees' root.
    const roots = (this.roots = new MandateRoots(o.id, o.verify, () => o.now() - this.heard));
    const links: TopicLinks = { send: (p, m, x) => o.links.send(p, m, x), connect: (p) => o.links.connect(p), release: () => {} };
    const t = (this.trees = new DualTopic<SharedDown, number>({
      me: o.me, name: `m2p.sh:${o.id}`, root: '', roots, links,
      near: () => o.links.peers,
      ...(o.fanout !== undefined ? { fanout: o.fanout } : {}),
      ...(o.checks !== undefined ? { checks: o.checks } : {}),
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
    // decided even if it does not link to what it was shown before (two committees that met).
    c.onMandate(() => {
      const r = roots.take(c.mandates);
      if ((r === 'bad' || r === 'gap') && c.members.includes(o.me)) roots.reset(c.mandates);
    });
    // This player gave way to another committee's leader: those following it are shown that one.
    c.onGiveWay((h) => {
      roots.gaveWay(h);
      roots.take(c.mandates);
    });
    t.onData((d) => this.down(d));
    // At the root: actions that came up the trees, signed by their players, to the committee.
    t.onTell((by, d) => {
      if (c.isLeader && d && typeof d === 'object') c.relay((d as { a?: unknown }).a, by);
    });
    // At the root: each player's total, checked, to the committee (it keeps it and gives the step what each added).
    t.onTotal((_, added) => {
      if (!c.isLeader) return;
      for (const p of added.keys()) c.offer(p, t.totalOf(p));
    });
  }

  /** Each state its leader sends down the trees (to show it here when this player is not in the committee). */
  onDown(fn: (d: SharedDown) => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Adds to this player's total for it: up the trees, counted once by whoever leads. */
  add(amount: number): void {
    this.trees.add(amount);
  }

  /**
   * Does something to it (picks up a chest): to the committee directly when linked with it, and up
   * the trees to the leader otherwise (both: whichever gets there first, run once).
   */
  act(name: string, data: A): string {
    return this.committee.act({ name, data }, (a) => {
      if (!this.committee.members.includes(this.o.me)) this.trees.tell({ a });
    });
  }

  /** The committee's part, a few times a second: it ticks, and its leader sends each new state down the trees once they have it for their root. The trees tick apart (`trees.tick`). */
  tick(): void {
    const c = this.committee;
    c.tick();
    const now = this.o.now();
    if (!c.isLeader || !this.trees.isRoot || now - this.sentAt < (this.o.tickMs ?? 100)) return;
    this.sentAt = now;
    this.trees.publish({ term: c.currentTerm, n: c.at, s: c.state, c: c.confirmed, m: [...c.members] });
  }

  /** A message of its committee or of its trees: true when it was one. */
  receive(from: string, msg: unknown): boolean {
    const m = msg as { t?: unknown; i?: unknown } | null;
    if (m && typeof m === 'object' && m.t === COMMITTEE_TAG) return m.i === this.o.id && this.committee.receive(from, msg);
    if (m && typeof m === 'object' && m.t === TOPIC_TAG) return this.trees.receive(from, msg);
    return false;
  }

  leave(): void {
    this.trees.leave();
  }

  private down(d: SharedDown): void {
    if (!d || typeof d !== 'object' || typeof d.term !== 'number' || typeof d.n !== 'number' || typeof d.c !== 'number' || !Array.isArray(d.m) || d.m.length > 16) return;
    this.heard = this.o.now();
    if (this.seen && (d.term < this.seen.term || (d.term === this.seen.term && d.n <= this.seen.n))) return;
    const members = d.m.filter((x): x is string => typeof x === 'string');
    this.seen = { term: d.term, n: d.n, s: d.s, c: d.c, m: members };
    this.committee.observe(d.term, members);
    for (const fn of [...this.fns]) fn(this.seen);
  }
}
