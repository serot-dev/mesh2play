// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Whether the players this one is linked with are still there, found the way SWIM does: any message
 * from a player is a sign of life; a link silent for a second gets a ping; with no answer, two
 * players linked with both are asked to ping it too. No answer at all: the player is gone. An
 * answer only through them: the player is there, but this link is broken (reach it through them).
 * A player whose network went is found within about two seconds (WebRTC takes several), and one bad
 * path alone never takes a player down. A link that is talking costs nothing.
 */

/** The links the probe watches: any transport. */
export interface ProbeLinks {
  send(peer: string, msg: unknown, options?: { reliable?: boolean; urgent?: boolean }): boolean;
  /** Players with an open link now. */
  readonly peers: readonly string[];
}

/** Options for `Probe` (times in milliseconds). */
export interface ProbeOptions {
  me: string;
  links: ProbeLinks;
  /** Players linked with `peer` as well, that can ping it for this one (default: none, direct pings only). */
  through?: (peer: string) => readonly string[];
  /** Silent this long: pinged (default 1000). */
  quietMs?: number;
  /** No answer this long: pinged again and the others asked (default 400). */
  ackMs?: number;
  /** No answer this long after asking the others: down (default 800). */
  downMs?: number;
  now?: () => number;
}

/** The probe's messages. */
export const PROBE_TAG = 'm2p.p';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Watches this player's links. Pass every message from a player to `heard` (any sign of life), the
 * probe's own messages to `receive`, and call `tick` a few times a second.
 *
 * @example
 * ```ts
 * const probe = new Probe({ me, links, through: (p) => common(p) });
 * links.onMessage((from, msg) => probe.receive(from, msg) || game(from, msg));
 * probe.onDown((peer, alive) => (alive ? useACarrier(peer) : links.drop(peer)));
 * ```
 */
export class Probe {
  private readonly heardAt = new Map<string, number>();
  private readonly probing = new Map<string, { stage: 'ping' | 'ask'; at: number; pingAt: number; tries: number; need: number; viaOthers: boolean }>();
  /** Per link: pings sent and answered lately (decaying): how often a ping gets through. */
  private readonly odds = new Map<string, { sent: number; back: number }>();
  /** Pings this player asked for on another's behalf: target → who asked, and their numbers. */
  private readonly asked = new Map<string, { by: string; n: number; at: number }[]>();
  private readonly downFns = new Set<(peer: string, alive: boolean) => void>();
  /** Pings sent (number → to whom, when) and each link's round trip, so a slow link gets more time. */
  private readonly sent = new Map<number, { peer: string; at: number }>();
  private readonly rtt = new Map<string, number>();
  /** Said down, while the link is still there: not said again until it talks or the link goes. */
  private readonly saidDown = new Set<string>();
  private readonly now: () => number;
  private n = 0;

  constructor(private readonly o: ProbeOptions) {
    this.now = o.now ?? (() => Date.now());
  }

  /** A message came from `peer`: it is there. */
  heard(peer: string): void {
    this.heardAt.set(peer, this.now());
    this.probing.delete(peer);
    this.saidDown.delete(peer);
  }

  /** `peer` is down: `alive` when others still reach it (only this link is broken). */
  onDown(fn: (peer: string, alive: boolean) => void): () => void {
    this.downFns.add(fn);
    return () => this.downFns.delete(fn);
  }

  /** The link to `peer` closed: nothing more to watch. */
  forget(peer: string): void {
    this.saidDown.delete(peer);
    this.heardAt.delete(peer);
    this.probing.delete(peer);
    this.asked.delete(peer);
    this.rtt.delete(peer);
    this.odds.delete(peer);
  }

  /** A message of the probe: true if it was one. Any message is also a sign of life (`heard`). */
  receive(from: string, raw: unknown): boolean {
    this.heard(from);
    if (!isObj(raw) || raw.t !== PROBE_TAG) return false;
    const n = typeof raw.n === 'number' && Number.isSafeInteger(raw.n) ? raw.n : null;
    if (n === null) return true;
    switch (raw.k) {
      case 'p':
        this.o.links.send(from, { t: PROBE_TAG, k: 'a', n }, { reliable: false, urgent: true });
        return true;
      case 'q': {
        // Another player cannot hear `x`: ping it for that player, if linked with it.
        const x = typeof raw.x === 'string' ? raw.x : null;
        if (!x || x === this.o.me || !this.o.links.peers.includes(x)) return true;
        const list = (this.asked.get(x) ?? []).filter((a) => this.now() - a.at < 3000).slice(-8);
        list.push({ by: from, n, at: this.now() });
        this.asked.set(x, list);
        for (let i = 0; i < 3; i++) this.o.links.send(x, { t: PROBE_TAG, k: 'p', n: ++this.n }, { reliable: false, urgent: true });
        return true;
      }
      case 'r': {
        // Through another player: `x` answered it.
        const x = typeof raw.x === 'string' ? raw.x : null;
        const p = x ? this.probing.get(x) : undefined;
        if (p) p.viaOthers = true;
        return true;
      }
      case 'a': {
        // An answer: its round trip, and to any ping it was asked to send.
        const s = this.sent.get(n);
        if (s && s.peer === from) {
          const ms = this.now() - s.at;
          this.rtt.set(from, (this.rtt.get(from) ?? ms) * 0.7 + ms * 0.3);
          this.sent.delete(n);
          const o = this.odds.get(from);
          if (o) o.back++;
        }
        for (const a of this.asked.get(from) ?? []) this.o.links.send(a.by, { t: PROBE_TAG, k: 'r', n: a.n, x: from }, { reliable: true });
        this.asked.delete(from);
        return true;
      }
    }
    return true;
  }

  /** Pings the silent links, asks others about those that do not answer, and says who is down. */
  tick(): void {
    const now = this.now();
    const peers = this.o.links.peers;
    const quiet = this.o.quietMs ?? 1000;
    for (const peer of peers) {
      if (this.saidDown.has(peer)) continue;
      const heard = this.heardAt.get(peer);
      if (heard === undefined) {
        this.heardAt.set(peer, now); // a new link: from now
        continue;
      }
      if (now - heard < quiet) continue;
      const p = this.probing.get(peer);
      if (!p) {
        // How many it takes is set as it starts, from how the link did before (not from this silence).
        this.probing.set(peer, { stage: 'ping', at: now, pingAt: now, tries: 1, need: this.needed(peer), viaOthers: false });
        this.ping(peer);
        continue;
      }
      // A ping every 200 ms while it lasts: a lost one or two never take a player down.
      if (now - p.pingAt >= 200) {
        p.pingAt = now;
        p.tries++;
        this.ping(peer);
      }
      // A slow link gets more time: twice and four times its round trip, at least.
      const rtt = this.rtt.get(peer) ?? 0;
      if (p.stage === 'ping' && now - p.at >= Math.max(this.o.ackMs ?? 400, 2 * rtt)) {
        p.stage = 'ask';
        p.at = now;
        const helpers = (this.o.through?.(peer) ?? []).filter((h) => h !== peer && h !== this.o.me && peers.includes(h)).slice(0, 2);
        for (const h of helpers) this.o.links.send(h, { t: PROBE_TAG, k: 'q', n: ++this.n, x: peer }, { reliable: true });
      } else if (p.stage === 'ask' && now - p.at >= Math.max(this.o.downMs ?? 800, 4 * rtt) && p.tries >= p.need) {
        this.probing.delete(peer);
        this.saidDown.add(peer);
        for (const fn of [...this.downFns]) fn(peer, p.viaOthers);
      }
    }
    for (const peer of new Set([...this.heardAt.keys(), ...this.saidDown])) if (!peers.includes(peer)) this.forget(peer);
  }

  /**
   * How many unanswered pings it takes to say a link is down: enough that, with this link's loss, a
   * live one would be taken down less than once in ten thousand (4 on a good link, up to 24 on a bad one).
   */
  private needed(peer: string): number {
    const o = this.odds.get(peer);
    const through = o && o.sent >= 5 ? Math.min(0.99, Math.max(0.05, o.back / o.sent)) : 0.9;
    // A ping and its answer both have to get through: the chance a try fails.
    const fails = 1 - through;
    return Math.min(24, Math.max(4, Math.ceil(Math.log(1e-4) / Math.log(fails))));
  }

  private ping(peer: string): void {
    const n = ++this.n;
    const o = this.odds.get(peer) ?? { sent: 0, back: 0 };
    // Recent pings count most: the old ones fade.
    o.sent = o.sent * 0.97 + 1;
    o.back *= 0.97;
    this.odds.set(peer, o);
    if (this.sent.size >= 1024) this.sent.delete(this.sent.keys().next().value!);
    this.sent.set(n, { peer, at: this.now() });
    this.o.links.send(peer, { t: PROBE_TAG, k: 'p', n }, { reliable: false, urgent: true });
  }
}
