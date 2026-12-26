// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Players the staff banned are out of every scene at once: their messages are not read, nothing is
 * sent to them, and they are nobody's neighbour, member or leader. Who they are is a list signed
 * by the hub (`GET /v1/bans`): each player asks for it now and then, and whoever gets a newer one
 * tells its neighbours, who ask it for it and check the signature. So the first to know tells the
 * whole game in seconds, however many play, and the hub answers few. A ban lifted goes round the
 * same way.
 */
import { banMark, verifyBans, type BanList } from '@mesh2play/hub';
import { hashValue } from '@mesh2play/trust';
import type { GameLinks } from './transport';

const TAG = 'm2p.bans';
/** How often each player asks the hub for the list, about (ms). */
const ASK_MS = 600_000;
/** A player is asked for its list, and given this one's, this often at most (ms): it may take 40 KB. The same list again, once a minute. */
const GIVE_MS = 10_000;
const AGAIN_MS = 60_000;
/** One player is asked at a time: the next one if it does not answer within this long (ms). */
const ANSWER_MS = 3000;
/** A list from another player signed later than this ahead of the clock is not taken (ms). */
const AHEAD_MS = 300_000;

/** "This is the list I have" (`at`, `h`), "send me yours" (`q`), and the list (`l`). */
interface Heard {
  t?: unknown;
  at?: unknown;
  h?: unknown;
  q?: unknown;
  l?: unknown;
}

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
  /** When each player was asked for its list; and given this one's, and which. */
  private readonly askedOf = new Map<string, number>();
  private readonly gaveTo = new Map<string, { at: number; h: string }>();
  private askAt = 0;
  private settledAt = 0;
  private asking = false;
  private closed = false;
  /** Players that say they have a newer list, and which. */
  private readonly ahead = new Map<string, { at: number; h: unknown }>();
  /** The one asked for it now, and until when it is waited for. */
  private from: string | undefined;
  private waitTo = 0;
  private mine: number | null = null;
  /** The links as the game uses them. */
  readonly links: GameLinks;

  constructor(private readonly o: LawfulLinksOptions) {
    const l = o.links, ok = (p: string) => !this.has(p);
    this.offs = [
      l.onMessage((from, msg) => {
        const m = msg as Heard | null;
        if (m && typeof m === 'object' && m.t === TAG) return this.heard(from, m); // (whoever is banned hears of it)
        if (this.has(from)) return;
        for (const fn of [...this.fns]) fn(from, msg);
      }),
      l.onStatus((peer, st) => {
        if (st === 'closed') this.forget(peer);
        if (st === 'open' && this.list) this.tell(peer);
        if (this.has(peer)) {
          if (st === 'open') this.out.add(peer);
          else if (st === 'closed') this.out.delete(peer);
          return;
        }
        for (const fn of [...this.status]) fn(peer, st);
      }),
    ];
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
      ...(l.placeOf ? { placeOf: (p: string) => (ok(p) ? l.placeOf!(p) : undefined) } : {}),
      ...(l.rttOf ? { rttOf: (p: string) => l.rttOf!(p) } : {}),
      ...(l.sameNetwork ? { sameNetwork: (p: string) => l.sameNetwork!(p) } : {}),
      ...(l.draw ? { draw: (t: string) => l.draw!(t) } : {}),
      close: () => {
        this.closed = true;
        for (const off of this.offs) off();
        l.close();
      },
    };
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

  /** Called often: asks the hub when it is time, and lets back whoever's ban is over. */
  tick(): void {
    const now = this.o.now();
    if (Math.abs(now - this.settledAt) >= 1000) {
      this.settledAt = now;
      if (this.byMark.size) this.settle();
      if (this.ahead.size) this.askNext();
    }
    if (now < this.askAt || this.asking) return;
    this.asking = true;
    // (The second time, at any moment: players that came together do not ask together, and the first to know comes soon.)
    // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
    const r = Math.random();
    this.askAt = now + ASK_MS * (this.askAt ? 0.75 + r / 2 : r);
    void this.o.ask(this.list).then((l) => this.take(l), () => {}).finally(() => (this.asking = false));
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
    for (const p of this.o.links.peers) if (this.ahead.get(p)?.h !== sum) this.tell(p);
  }

  /** Says which list this player has: whoever has an older one asks for it. */
  private tell(peer: string): void {
    this.o.links.send(peer, { t: TAG, at: this.list!.at, h: this.sum });
  }

  private heard(from: string, m: Heard): void {
    if (m.l !== undefined) {
      if (from !== this.from) return; // only what was asked for: each one costs a signature to check
      this.from = undefined;
      this.ahead.delete(from);
      this.take(m.l);
      this.askNext();
    } else if (m.q === 1) {
      const now = this.o.now(), last = this.gaveTo.get(from);
      if (!this.list || (last && Math.abs(now - last.at) < (last.h === this.sum ? AGAIN_MS : GIVE_MS))) return;
      this.gaveTo.set(from, { at: now, h: this.sum });
      this.o.links.send(from, { t: TAG, l: this.list });
    } else if (typeof m.at === 'number' && m.h !== this.sum) {
      if (this.list && m.at < this.list.at) return this.tell(from); // it is this one that knows more
      this.ahead.set(from, { at: m.at, h: m.h });
      this.askNext();
    }
  }

  /** Asks one of those that have a newer list, unless one is being waited for. */
  private askNext(): void {
    const now = this.o.now();
    if (this.from !== undefined && now < this.waitTo) return;
    for (const [p, x] of this.ahead) {
      if (x.h === this.sum || x.at <= (this.list?.at ?? 0)) this.ahead.delete(p);
      else if (Math.abs(now - (this.askedOf.get(p) ?? -Infinity)) >= GIVE_MS) {
        this.askedOf.set(p, now);
        this.from = p;
        this.waitTo = now + ANSWER_MS;
        return void this.o.links.send(p, { t: TAG, q: 1 });
      }
    }
  }

  private forget(peer: string): void {
    for (const x of [this.askedOf, this.gaveTo, this.ahead]) x.delete(peer);
    if (this.from === peer) this.from = undefined;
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
