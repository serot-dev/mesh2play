// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Players the staff banned are out of every scene at once: their messages are not read, nothing is
 * sent to them, and they are nobody's neighbour, member or leader. Who they are is a list signed
 * by the hub (`GET /v1/bans`) that players pass on to each other (`Passed`), so whoever is banned
 * is known everywhere in seconds; a ban lifted goes round the same way.
 */
import { banMark, verifyBans, type BanList } from '@mesh2play/hub';
import { hashValue } from '@mesh2play/proof';
import { Passed } from './passed';
import type { GameLinks } from './transport';

/** The tag of the ban list's messages (`Passed`). */
export const BANS = 'm2p.bans';
/** A list from another player signed later than this ahead of the clock is not taken (ms). */
const AHEAD_MS = 300_000;

export interface LawfulLinksOptions {
  links: GameLinks;
  me: string;
  hubKey: string;
  /** Asks the hub (`HubClient.bans`). */
  ask: (have?: BanList) => Promise<BanList>;
  /** The hub's time, ms. */
  now: () => number;
  /** This player is banned until then (0: until lifted); null: not any more. */
  onMe?: (until: number | null) => void;
}

/** A game's links without the players the hub's staff banned. */
export class LawfulLinks {
  private list: BanList | undefined;
  /** What tells one list from another, whenever it was signed. */
  private sum = '';
  /** Mark → until when (0: until lifted). */
  private byMark = new Map<string, number>();
  private readonly marks = new Map<string, string>();
  /** Banned players this one has a link with, as it was when they were. */
  private readonly out = new Set<string>();
  private readonly status = new Set<(peer: string, status: 'connecting' | 'open' | 'closed') => void>();
  private readonly fns = new Set<(from: string, msg: unknown) => void>();
  private readonly offs: (() => void)[];
  private readonly passed: Passed;
  private settledAt = 0;
  private closed = false;
  private mine: number | null = null;
  /** The links as the game uses them. */
  readonly links: GameLinks;

  constructor(private readonly o: LawfulLinksOptions) {
    const l = o.links, ok = (p: string) => !this.has(p);
    // (To the banned too: whoever is hears of it.)
    this.passed = new Passed({
      tag: BANS, links: l, now: o.now,
      mine: () => this.list && { at: this.list.at, h: this.sum, doc: this.list },
      take: (x) => this.take(x),
      ask: () => o.ask(this.list).then((x) => this.take(x)),
    });
    this.offs = [
      l.onMessage((from, msg) => {
        const m = msg as { t?: unknown } | null;
        if (m && typeof m === 'object' && m.t === BANS) return this.passed.heard(from, m);
        if (this.has(from)) return;
        for (const fn of [...this.fns]) fn(from, msg);
      }),
      l.onStatus((peer, st) => {
        if (st === 'closed') this.passed.forget(peer);
        if (this.has(peer)) {
          if (st === 'open') this.out.add(peer);
          else if (st === 'closed') this.out.delete(peer);
          return;
        }
        for (const fn of [...this.status]) fn(peer, st);
      }),
    ];
    l.lawful?.((p) => this.has(p));
    const on = <T>(set: Set<T>) => (fn: T) => (set.add(fn), () => void set.delete(fn));
    this.links = {
      send: (p, m, x) => ok(p) && l.send(p, m, x),
      broadcast: (m, x) => (this.out.size ? l.peers.filter(ok).reduce((n, p) => n + Number(l.send(p, m, x)), 0) : l.broadcast(m, x)),
      onMessage: on(this.fns),
      onStatus: on(this.status),
      get peers() {
        return l.peers.filter(ok);
      },
      route: (p) => (ok(p) ? l.route(p) : 'none'),
      enter: (s) => l.enter(s),
      get contacts() {
        return l.contacts.filter(ok);
      },
      connect: (p) => void (ok(p) && l.connect(p)),
      release: (p) => l.release(p),
      ...(l.hold ? { hold: (p: string) => void (ok(p) && l.hold!(p)) } : {}),
      ...(l.unhold ? { unhold: (p: string) => l.unhold!(p) } : {}),
      get nat() {
        return l.nat;
      },
      get neighbours() {
        return l.neighbours?.filter(ok);
      },
      get anchor() {
        return l.anchor;
      },
      ...(l.placeOf ? { placeOf: (p: string) => (ok(p) ? l.placeOf!(p) : undefined) } : {}),
      ...(l.rttOf ? { rttOf: (p: string) => l.rttOf!(p) } : {}),
      ...(l.sameNetwork ? { sameNetwork: (p: string) => l.sameNetwork!(p) } : {}),
      ...(l.carries ? { carries: (p: string) => l.carries!(p) } : {}),
      ...(l.draw ? { draw: (t: string) => l.draw!(t) } : {}),
      ...(l.onHub ? { onHub: (fn) => l.onHub!(fn) } : {}),
      close: () => {
        this.closed = true;
        for (const off of this.offs) off();
        l.close();
      },
    };
  }

  /** The hub has a newer list, made at `at`: asked for within `ms`, unless a neighbour brings it first. */
  newer(at: number, ms: number): void {
    if (at > (this.list?.at ?? 0)) this.passed.soon(ms);
  }

  /** Whether a player is banned now. */
  has(key: string): boolean {
    return this.byMark.size > 0 && this.untilOf(key) !== undefined;
  }

  private untilOf(key: string): number | undefined {
    let mark = this.marks.get(key);
    if (mark === undefined) {
      if (this.marks.size > 4096) this.marks.clear();
      this.marks.set(key, (mark = banMark(key)));
    }
    const until = this.byMark.get(mark);
    return until === undefined || (until !== 0 && until <= this.o.now()) ? undefined : until;
  }

  /** Called often: asks the hub when it is time, tells the others, and lets back whoever's ban is over. */
  tick(): void {
    const now = this.o.now();
    if (Math.abs(now - this.settledAt) >= 1000) {
      this.settledAt = now;
      if (this.byMark.size) this.settle();
    }
    this.passed.tick();
  }

  /** A list from the hub or from another player: kept if the hub signed it and it is newer. */
  private take(l: unknown): void {
    if (this.closed) return;
    const at = (l as Partial<BanList> | null)?.at;
    if (typeof at !== 'number' || at <= (this.list?.at ?? 0) || at > this.o.now() + AHEAD_MS || !verifyBans(this.o.hubKey, l)) return;
    const sum = hashValue(l.bans).slice(0, 16), same = sum === this.sum;
    this.list = l;
    this.sum = sum;
    if (same) return;
    this.byMark = new Map(l.bans);
    this.settle();
    this.passed.tell();
  }

  /** Whoever is banned now has gone, and whoever is not any more is back. */
  private settle(): void {
    const l = this.o.links;
    for (const p of l.peers) {
      if (this.out.has(p) || !this.has(p)) continue;
      this.out.add(p);
      for (const fn of [...this.status]) fn(p, 'closed');
    }
    for (const p of [...this.out]) {
      if (this.has(p)) continue;
      this.out.delete(p);
      if (l.peers.includes(p)) for (const fn of [...this.status]) fn(p, 'open');
    }
    const until = this.untilOf(this.o.me) ?? null;
    if (until !== this.mine) this.o.onMe?.((this.mine = until));
  }
}
