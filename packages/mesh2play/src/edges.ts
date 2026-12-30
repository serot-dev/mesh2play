// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The edge hub this player keeps a link with, of those the hub lists: the nearest that answers, and
 * the next one when it goes. An edge hub is a player that is always there, on a server: it introduces
 * players to each other and carries for those that cannot link. Without any, everything works as well,
 * only through the players.
 */
import type { EdgeInfo } from '@mesh2play/hub';

/** Edge hubs measured before choosing, at most (a random few of a longer list). */
const MEASURED = 8;
/** Once one answers, the others have this long more. */
const MORE_MS = 400;
/** On the way in, a game waits this long for its first link with an edge hub. */
const FIRST_MS = 600;
/** None answers in this long: tried again later. */
const ANSWER_MS = 4000;
/** One that went, or that was full, is not tried again for this long, unless there is no other. */
const AWAY_MS = 60_000;

/** What it needs of the links. */
interface Links {
  connect(peer: string): unknown;
  drop(peer: string): void;
  isOpen(peer: string): boolean;
  onStatus(fn: (peer: string, status: 'connecting' | 'open' | 'closed') => void): () => void;
}

export interface EdgesOptions {
  list: readonly EdgeInfo[];
  links: Links;
  /** The round trip to an edge hub, in ms (default: two small requests, the second one timed). */
  measure?: (url: string) => Promise<number>;
  now?: () => number;
}

export class Edges {
  private readonly by: ReadonlyMap<string, EdgeInfo>;
  private readonly ms = new Map<string, number>();
  private readonly away = new Map<string, number>();
  private readonly off: () => void;
  private readonly now: () => number;
  private chosen: string | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private choosing = false;
  private closed = false;

  constructor(private readonly o: EdgesOptions) {
    this.by = new Map(o.list.map((a) => [a.key, a]));
    this.now = o.now ?? (() => Date.now());
    this.off = o.links.onStatus((peer, s) => {
      if (peer !== this.chosen) return;
      if (s === 'open') this.tries = 0;
      if (s !== 'closed') return;
      this.away.set(peer, this.now() + AWAY_MS);
      this.ms.delete(peer);
      this.chosen = null;
      this.later();
    });
    const g = globalThis as { addEventListener?: (t: string, f: () => void) => void };
    g.addEventListener?.('online', this.again);
  }

  /** On another network now: which is nearest may have changed, and any may answer again. */
  private readonly again = (): void => {
    this.ms.clear();
    this.away.clear();
    this.tries = 0;
    if (!this.chosen) void this.choose();
  };

  /** What the hub says of an edge hub, by its key. */
  get(key: string): EdgeInfo | undefined {
    return this.by.get(key);
  }

  /** The one this player is linked with now. */
  get current(): EdgeInfo | undefined {
    return this.chosen && this.o.links.isOpen(this.chosen) ? this.by.get(this.chosen) : undefined;
  }

  /** Whether this link is to be kept even if nothing uses it now. */
  keeps(key: string): boolean {
    return key === this.chosen;
  }

  /** Linked with the first one, or it will not be in a moment. */
  first(): Promise<void> {
    if (!this.by.size) return Promise.resolve();
    void this.choose();
    return new Promise((done) => {
      const end = () => {
        clearTimeout(t);
        off();
        done();
      };
      const t = setTimeout(end, FIRST_MS), off = this.o.links.onStatus((peer, s) => s !== 'connecting' && this.by.has(peer) && end());
    });
  }

  /** Finds the nearest, and links with it. */
  async choose(): Promise<void> {
    if (this.closed || this.chosen || this.choosing || !this.by.size) return;
    clearTimeout(this.timer);
    this.choosing = true;
    try {
      const now = this.now(), all = [...this.by.values()], there = all.filter((a) => (this.away.get(a.key) ?? 0) <= now);
      // (None but those that went: any of them that answers.)
      let from = there.length ? there : all;
      if (from.length > 1 && !from.some((a) => this.ms.has(a.key))) {
        // eslint-disable-next-line no-restricted-properties -- network choice, not game logic: must differ between players
        if (from.length > MEASURED) from = from.map((a) => [Math.random(), a] as const).sort((a, b) => a[0] - b[0]).slice(0, MEASURED).map(([, a]) => a);
        await this.measure(from);
        if (this.closed) return;
        if (!from.some((a) => this.ms.has(a.key))) return this.later();
      }
      const best = from.reduce((a, b) => ((this.ms.get(b.key) ?? Infinity) < (this.ms.get(a.key) ?? Infinity) ? b : a));
      this.chosen = best.key;
      this.o.links.connect(best.key);
    } finally {
      this.choosing = false;
    }
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    this.off();
    (globalThis as { removeEventListener?: (t: string, f: () => void) => void }).removeEventListener?.('online', this.again);
    if (this.chosen) this.o.links.drop(this.chosen);
    this.chosen = null;
  }

  /** Tries again, a little later each time (30 s at most), and not everybody at the same moment. */
  private later(): void {
    if (this.closed) return;
    clearTimeout(this.timer);
    // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
    this.timer = setTimeout(() => void this.choose(), Math.min(30_000, 1500 * 2 ** this.tries++) * Math.random());
    (this.timer as { unref?: () => void }).unref?.();
  }

  private measure(list: readonly EdgeInfo[]): Promise<void> {
    const time = this.o.measure ?? ping;
    return new Promise((done) => {
      let left = list.length, more: ReturnType<typeof setTimeout> | undefined;
      const end = setTimeout(done, ANSWER_MS);
      const one = (answered: boolean) => {
        if (--left > 0) return void (answered && (more ??= setTimeout(done, MORE_MS)));
        clearTimeout(end);
        clearTimeout(more);
        done();
      };
      for (const a of list) void time(a.url).then((ms) => (this.ms.set(a.key, ms), one(true)), () => one(false));
    });
  }
}

/** The round trip of a small request: the second one, over the connection the first one opened. */
async function ping(url: string): Promise<number> {
  const at = `${url.replace(/^ws/, 'http').replace(/\/+$/, '')}/ping`;
  const ask = async () => {
    const r = await fetch(at, { cache: 'no-store', signal: AbortSignal.timeout(ANSWER_MS) });
    await r.arrayBuffer();
    if (!r.ok) throw new Error(`edge: ${r.status}`);
  };
  await ask();
  const t = performance.now();
  await ask();
  return performance.now() - t;
}
