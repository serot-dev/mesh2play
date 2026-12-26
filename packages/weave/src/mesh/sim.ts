// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A network of players simulated in one process, the same way every time for the same seed: links
 * that open after a while, messages that take time, fast ones that get lost, and the faults a real
 * game meets (a player that crashes, one that vanishes without a word, a network split in two, a
 * slow player, a burst of loss, a player that lies). A test runs its players on it, injects faults
 * at set times, and gets the same result on every run: a fault found once can be found again.
 */
import { Rng } from '@mesh2play/core';

/** How the simulated network behaves (all times in milliseconds). */
export interface SimOptions {
  /** Same seed, same run. */
  seed?: number;
  /** One way: `base` plus up to `jitter` (default 30 + 20). */
  latency?: { base?: number; jitter?: number };
  /** Share of fast (unreliable) messages lost (default 0.02). */
  loss?: number;
  /** A link opens this long after it is asked for (default 300). */
  openMs?: number;
  /** A player that vanished is noticed by those linked with it after this long (default 5000, as WebRTC). */
  detectMs?: number;
}

/** A message as the other player gets it: a copy, after a trip through JSON as on the real links (−0 comes as 0, `undefined` is gone). */
const asSent = (msg: unknown): unknown => (msg === undefined ? undefined : JSON.parse(JSON.stringify(msg)));

/** A player's links on the simulated network: what `Areas`, `Topic`, `Weave`'s layers above and games use. */
export interface SimLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean }): boolean;
  connect(peer: string): void;
  release(peer: string): void;
  hold(peer: string): void;
  unhold(peer: string): void;
  onMessage(fn: (from: string, msg: unknown) => void): () => void;
  onStatus(fn: (peer: string, status: 'open' | 'closed') => void): () => void;
  /** Players it has an open link with. */
  readonly peers: string[];
}

type Event = { at: number; n: number; run: () => void };
type Node = {
  id: string;
  asks: Set<string>;
  held: Set<string>;
  open: Set<string>;
  msg: Set<(from: string, msg: unknown) => void>;
  status: Set<(peer: string, s: 'open' | 'closed') => void>;
  /** Gone: `crash` (its links closed at once) or `vanish` (nothing heard from it any more). */
  down?: 'crash' | 'vanish';
  slow: number;
  tamper?: (to: string, msg: unknown) => unknown;
};

/**
 * The simulated network.
 *
 * @example
 * ```ts
 * const sim = new SimNet({ seed: 7 });
 * const a = sim.add('a'), b = sim.add('b');
 * a.connect('b');
 * sim.at(2000, () => sim.vanish('b'));        // b's network goes, without a word
 * sim.run(10_000, () => { tickEverything(); }); // every 10 ms
 * ```
 */
export class SimNet {
  /** The simulated time, in milliseconds from the start. */
  t = 0;
  readonly rng: Rng;
  /** Messages sent, and the fast ones lost. */
  sent = 0;
  lost = 0;
  private n = 0;
  private queue: Event[] = [];
  private readonly nodes = new Map<string, Node>();
  /** Links asked for, by pair (`a|b`), with when they open. */
  private readonly opening = new Map<string, number>();
  /** Pairs that cannot reach each other now (a split). */
  private cut: ((a: string, b: string) => boolean) | undefined;
  private extraLoss = 0;
  /** The last delivery time per pair and way: what is reliable arrives in order. */
  private readonly lastAt = new Map<string, number>();

  constructor(private readonly o: SimOptions = {}) {
    this.rng = new Rng(o.seed ?? 1);
  }

  /** A player joins the network: its links. */
  add(id: string): SimLinks {
    const node: Node = { id, asks: new Set(), held: new Set(), open: new Set(), msg: new Set(), status: new Set(), slow: 0 };
    this.nodes.set(id, node);
    const both = (p: string) => !!this.nodes.get(p)?.open.has(node.id);
    return {
      send: (peer, msg, opts) => this.send(node, peer, msg, opts?.reliable !== false),
      connect: (peer) => this.ask(node, peer, node.asks),
      release: (peer) => this.drop(node, peer, node.asks),
      hold: (peer) => this.ask(node, peer, node.held),
      unhold: (peer) => this.drop(node, peer, node.held),
      onMessage: (fn) => (node.msg.add(fn), () => node.msg.delete(fn)),
      onStatus: (fn) => (node.status.add(fn), () => node.status.delete(fn)),
      get peers() {
        return [...node.open].filter(both).sort();
      },
    };
  }

  /** Runs `fn` at simulated time `at`. */
  at(at: number, fn: () => void): void {
    this.push(Math.max(at, this.t), fn);
  }

  /** Advances `ms`, `step` at a time (default 10), calling `each` after every step's deliveries. */
  run(ms: number, each?: (t: number) => void, step = 10): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t = Math.min(end, this.t + step);
      for (;;) {
        const e = this.queue[0];
        if (!e || e.at > this.t) break;
        this.pop();
        e.run();
      }
      each?.(this.t);
    }
  }

  // ---- faults

  /** The player's game closes: its links close at once, everyone linked hears it. */
  crash(id: string): void {
    const node = this.nodes.get(id);
    if (!node || node.down) return;
    node.down = 'crash';
    for (const p of [...node.open]) this.close(node, p, 0);
  }

  /** The player's network goes without a word: nothing more from or to it; the others notice after `detectMs`. */
  vanish(id: string): void {
    const node = this.nodes.get(id);
    if (!node || node.down) return;
    node.down = 'vanish';
    for (const p of [...node.open]) this.close(node, p, this.o.detectMs ?? 5000);
  }

  /**
   * The network splits: players of `a` cannot reach those of `b` (and back) until `heal`. Links
   * between them close after `detectMs`, unless it healed before (their messages came again).
   */
  split(a: readonly string[], b: readonly string[]): void {
    const A = new Set(a), B = new Set(b);
    const cut = (this.cut = (x, y) => (A.has(x) && B.has(y)) || (B.has(x) && A.has(y)));
    for (const x of A) {
      const node = this.nodes.get(x);
      for (const p of [...(node?.open ?? [])]) if (B.has(p)) this.close(node!, p, this.o.detectMs ?? 5000, () => this.cut === cut);
    }
  }

  /** The split is over: links can open again. */
  heal(): void {
    this.cut = undefined;
  }

  /** The player's messages take `ms` more each way. */
  slow(id: string, ms: number): void {
    const node = this.nodes.get(id);
    if (node) node.slow = Math.max(0, ms);
  }

  /** Lose this share of fast messages more, for `ms`. */
  lossBurst(share: number, ms: number): void {
    this.extraLoss = share;
    this.at(this.t + ms, () => (this.extraLoss = 0));
  }

  /** The player changes what it sends: `fn` returns the message to send, or undefined to drop it (a liar, a black hole). */
  tamper(id: string, fn: ((to: string, msg: unknown) => unknown) | undefined): void {
    const node = this.nodes.get(id);
    if (node) node.tamper = fn;
  }

  /** Whether a player is still up. */
  isUp(id: string): boolean {
    const n = this.nodes.get(id);
    return !!n && !n.down;
  }

  // ---- inside

  private pair(a: string, b: string): string {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  }

  private reach(a: string, b: string): boolean {
    const A = this.nodes.get(a), B = this.nodes.get(b);
    return !!A && !!B && !A.down && !B.down && !this.cut?.(a, b);
  }

  private ask(node: Node, peer: string, set: Set<string>): void {
    if (peer === node.id || node.down) return;
    set.add(peer);
    const key = this.pair(node.id, peer);
    if (node.open.has(peer) || this.opening.has(key)) return;
    const at = this.t + (this.o.openMs ?? 300);
    this.opening.set(key, at);
    this.push(at, () => {
      this.opening.delete(key);
      const other = this.nodes.get(peer);
      // It opens if both still want it (either side asked) and they can reach each other.
      const wanted = node.asks.has(peer) || node.held.has(peer) || !!other?.asks.has(node.id) || !!other?.held.has(node.id);
      if (!other || !wanted || !this.reach(node.id, peer) || node.open.has(peer)) return;
      node.open.add(peer);
      other.open.add(node.id);
      for (const fn of [...node.status]) fn(peer, 'open');
      for (const fn of [...other.status]) fn(node.id, 'open');
    });
  }

  private drop(node: Node, peer: string, set: Set<string>): void {
    set.delete(peer);
    const other = this.nodes.get(peer);
    // The link closes when neither side wants it any more.
    if (node.asks.has(peer) || node.held.has(peer) || other?.asks.has(node.id) || other?.held.has(node.id)) return;
    if (node.open.has(peer)) this.close(node, peer, 0);
  }

  /**
   * Closes a link: at once (0), or, when one side went without a word or the network split, after
   * `ms`: until then the link still looks open, and what is sent on it is lost, as with WebRTC.
   */
  private close(node: Node, peer: string, ms: number, still: () => boolean = () => true): void {
    const other = this.nodes.get(peer);
    const shut = () => {
      if ((!node.open.has(peer) && !other?.open.has(node.id)) || !still()) return;
      node.open.delete(peer);
      other?.open.delete(node.id);
      for (const [n, p] of [[node, peer], [other, node.id]] as const) if (n && !n.down) n.status.forEach((fn) => fn(p, 'closed'));
    };
    if (ms <= 0) shut();
    else this.push(this.t + ms, shut);
  }

  /** Closes a link at once from a player's side (a layer above saw it is dead). */
  shut(id: string, peer: string): void {
    const node = this.nodes.get(id);
    if (node?.open.has(peer)) this.close(node, peer, 0);
  }

  private send(node: Node, peer: string, msg: unknown, reliable: boolean): boolean {
    if (node.down || !node.open.has(peer) || !this.nodes.get(peer)?.open.has(node.id)) return false;
    let out: unknown = msg;
    if (node.tamper) {
      out = node.tamper(peer, asSent(msg));
      if (out === undefined) return true; // dropped by a liar: the sender thinks it went
    }
    this.sent++;
    if (!reliable && this.rng.float() < (this.o.loss ?? 0.02) + this.extraLoss) {
      this.lost++;
      return true;
    }
    const other = this.nodes.get(peer)!;
    const lat = this.o.latency;
    let at = this.t + (lat?.base ?? 30) + this.rng.float() * (lat?.jitter ?? 20) + node.slow + other.slow;
    const way = `${node.id}>${peer}`;
    if (reliable) at = Math.max(at, this.lastAt.get(way) ?? 0); // in order
    this.lastAt.set(way, Math.max(at, this.lastAt.get(way) ?? 0));
    const copy = asSent(out);
    this.push(at, () => {
      if (!this.reach(node.id, peer) || !other.open.has(node.id)) return; // the link went meanwhile
      for (const fn of [...other.msg]) fn(node.id, copy);
    });
    return true;
  }

  /** A queue by time, then by order of arrival: the same order every run. */
  private push(at: number, run: () => void): void {
    const e = { at, n: this.n++, run };
    const q = this.queue;
    q.push(e);
    let i = q.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (q[p]!.at < e.at || (q[p]!.at === e.at && q[p]!.n < e.n)) break;
      q[i] = q[p]!;
      i = p;
    }
    q[i] = e;
  }

  private pop(): void {
    const q = this.queue;
    const last = q.pop()!;
    if (!q.length) return;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      const less = (x: Event, y: Event) => x.at < y.at || (x.at === y.at && x.n < y.n);
      if (l < q.length && less(q[l]!, m === i ? last : q[m]!)) m = l;
      if (r < q.length && less(q[r]!, m === i ? last : q[m]!)) m = r;
      if (m === i) break;
      q[i] = q[m]!;
      i = m;
    }
    q[i] = last;
  }
}
