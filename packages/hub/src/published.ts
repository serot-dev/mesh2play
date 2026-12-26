// Mesh2Play — developed by Serot.Dev — MIT License
import { verifyPublications, type HubClient } from './client';
import { goesOn, isFor, textIn, type Reader } from './publications';
import type { Grant, Publication, Publications, PublicationType } from './types';

/** A publication as this player sees it: its texts in the player's language. Show them as text, never as HTML. */
export interface Shown {
  readonly id: string;
  readonly version: number;
  readonly type: PublicationType;
  readonly title: string;
  readonly body: string;
  readonly content: Readonly<Record<string, unknown>>;
  readonly from: number;
  readonly until?: number;
  readonly gift?: Grant;
}

export interface PublishedOptions {
  hub: Pick<HubClient, 'publications' | 'claimGift' | 'claimedGifts'>;
  /** The hub's public key (`HubClient.hubKey`): what it did not sign is not taken. */
  hubKey: string;
  /** The hub's time, ms (`HubClock.now`). */
  now: () => number;
  /** This player, to know which are for it. Change it with `reader`. */
  reader?: Reader;
}

/**
 * What the staff publishes, on this screen: news, notices and events for this player, and the
 * game's settings. Each starts and ends at its time by itself. `World` keeps one
 * (`world.published`) and passes the document from player to player; a game without a mesh makes
 * its own and calls `refresh()` when the hub's status says there is something newer (`HubStatusView.published`).
 *
 * @example
 * ```ts
 * const published = new Published({ hub, hubKey: await hub.hubKey(), now: () => clock.now(), reader: { language: navigator.language } });
 * await published.refresh();
 * published.onChange(() => showNews(published.news));
 * setInterval(() => published.tick(), 1000);
 * const rate = published.config('dropRate', 0.05);
 * ```
 */
export class Published {
  private doc: Publications | undefined;
  private who: Reader;
  private readonly fns = new Set<() => void>();
  private claims: Set<string> | undefined;
  /** What goes on now for this player, as last told (`onChange`). */
  private shown = '';
  /** When something starts or ends next, by the document. */
  private turnsAt = Infinity;
  private asking: Promise<boolean> | undefined;
  /** The settings for everybody, for as long as they are the same: read at every tick. */
  private common: { from: number; until: number; of: Readonly<Record<string, unknown>> } | undefined;

  constructor(private readonly o: PublishedOptions) {
    this.who = o.reader ?? {};
  }

  /** The document it goes by, to pass it on; undefined until the first. */
  get document(): Publications | undefined {
    return this.doc;
  }

  /** What is known of this player (its language, its tags…): which publications are for it. */
  get reader(): Reader {
    return this.who;
  }
  set reader(who: Reader) {
    this.who = who;
    this.common = undefined;
    this.changed();
  }

  /** Asks the hub for the newest document. Whether it was newer. Two at once are one. */
  refresh(): Promise<boolean> {
    return (this.asking ??= this.o.hub.publications(this.doc).then((d) => this.take(d)).finally(() => (this.asking = undefined)));
  }

  /** A document from the hub or from another player: kept if the hub signed it and it is newer. */
  take(doc: unknown): boolean {
    const at = (doc as Partial<Publications> | null)?.at;
    if (typeof at !== 'number' || at <= (this.doc?.at ?? 0) || at > this.o.now() + 300_000 || !verifyPublications(this.o.hubKey, doc)) return false;
    this.doc = doc;
    this.common = undefined;
    this.late = spread();
    this.changed();
    return true;
  }

  /** The news going on, the newest first. */
  get news(): readonly Shown[] {
    return this.going('news');
  }
  /** What everybody should see now (a line at the top of the screen), the newest first. */
  get notices(): readonly Shown[] {
    return this.going('notice');
  }
  /** The events going on. */
  get events(): readonly Shown[] {
    return this.going('event');
  }
  /** The events that start within the hour, the first to start first. */
  get coming(): readonly Shown[] {
    const now = this.o.now();
    return this.mine().filter((p) => p.type === 'event' && p.from > now).map((p) => this.show(p));
  }

  /**
   * A setting of the game, or `fallback` if nothing published sets it (or sets something of
   * another type). An event going on goes before the settings, and the last to start before the
   * others. In a shared thing's step use `ctx.config` instead: the same on every screen at the same tick.
   */
  config<T>(key: string, fallback: T): T {
    const v = settings(this.mine(), this.o.now())[key];
    return v !== undefined && (fallback === null || fallback === undefined || (typeof v === typeof fallback && Array.isArray(v) === Array.isArray(fallback) && v !== null)) ? (v as T) : fallback;
  }

  /** The settings going on at a time that are for everybody (or for this world): the same for every player. */
  configAt(at: number): Readonly<Record<string, unknown>> {
    const c = this.common;
    if (c && c.from <= at && at < c.until) return c.of;
    const list = (this.doc?.list ?? []).filter((p) => Object.keys(p.audience ?? {}).every((k) => k === 'worlds') && isFor(p, this.who));
    const edges = list.flatMap((p) => [p.from, p.until ?? Infinity]);
    const of = Object.freeze(settings(list, at));
    this.common = { from: Math.max(-Infinity, ...edges.filter((t) => t <= at)), until: Math.min(Infinity, ...edges.filter((t) => t > at)), of };
    return of;
  }

  /** Claims the gift of a publication. Once per account: `false` if it had it already. */
  async claim(id: string): Promise<boolean> {
    const { given } = await this.o.hub.claimGift(id);
    (this.claims ??= new Set()).add(id);
    return given;
  }
  /** Whether this account claimed it already. */
  async claimed(id: string): Promise<boolean> {
    this.claims ??= new Set((await this.o.hub.claimedGifts()).ids);
    return this.claims.has(id);
  }

  /** Called when what goes on for this player changes. */
  onChange(fn: () => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** Called often (once a second is enough): starts and ends what is due, and asks the hub when something new comes into the document. */
  tick(): void {
    const now = this.o.now();
    if (now >= this.turnsAt) this.changed();
    if (this.doc?.next !== undefined && now >= this.doc.next + this.late) {
      this.late += 60_000; // (once a minute if the hub does not answer)
      void this.refresh().catch(() => {});
    }
  }
  private late = spread();

  private mine(): Publication[] {
    return (this.doc?.list ?? []).filter((p) => isFor(p, this.who));
  }
  private going(type: PublicationType): Shown[] {
    const now = this.o.now();
    return this.mine().filter((p) => p.type === type && goesOn(p, now)).map((p) => this.show(p)).reverse();
  }
  private show({ audience, title, body, content, ...p }: Publication): Shown {
    void audience;
    return { ...p, title: textIn(title, this.who.language), body: textIn(body, this.who.language), content: content ?? {} };
  }

  private changed(): void {
    const now = this.o.now(), list = this.mine();
    this.turnsAt = Math.min(Infinity, ...list.flatMap((p) => [p.from, p.until ?? Infinity]).filter((t) => t > now));
    const shown = list.filter((p) => goesOn(p, now) || p.from > now).map((p) => `${p.id} ${p.version} ${p.from > now} ${this.who.language ?? ''}`).join('|');
    if (shown === this.shown) return;
    this.shown = shown;
    for (const fn of [...this.fns]) fn();
  }
}

/** Not everybody asks at the same moment: up to ten minutes after what waited comes into the document (an hour before it starts). */
// eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
const spread = (): number => Math.random() * 600_000;

/** The settings going on at a time: an event's before the others', the last to start before the ones before it. */
function settings(list: readonly Publication[], at: number): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // (The list is in the order they start.)
  for (const type of ['config', 'event'] as const) for (const p of list) if (p.type === type && goesOn(p, at)) Object.assign(out, p.content);
  return out;
}
