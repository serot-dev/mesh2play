// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What the staff publishes: news, events, settings and notices, in one document signed by the hub
 * that players pass on to each other. Nothing runs on the server when one starts or ends: every
 * screen turns it on at its time, on the shared clock.
 *
 * An event or a setting changes how the game plays, so every screen must turn it on at the same
 * tick: what a document says of the next minute never changes. One published, changed or withdrawn
 * takes effect a minute later at the earliest, and until then the version before it goes on. The
 * PHP hub (`Publications.php`) has the same rules, checked by the conformance suite.
 */
import { sha256 } from '@mesh2play/trust';
import type { Audience, Publication, PublicationType, Texts } from './types';

/** Limits shared with the PHP hub. */
export const PUBLICATION_RULES = {
  id: /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/,
  types: ['news', 'event', 'config', 'notice'],
  /** An event or a setting starts, changes or ends this long after it is published at the earliest. */
  leadMs: 60_000,
  /** In the document this long before it starts, never sooner (nobody reads next month's event in advance). */
  aheadMs: 3_600_000,
  /** And this long after it ended: a screen may still be running a moment ago. */
  behindMs: 600_000,
  /** Characters of a title, and of a body. */
  title: 200,
  body: 4000,
  /** Languages of a text. */
  languages: 40,
  /** Bytes of one publication, and of all that have not ended. */
  bytes: 16_384,
  total: 131_072,
  /** Versions kept, with those that ended (the first to end go first). */
  kept: 200,
} as const;

/** Whether everybody must turn it on at the same tick. */
const steady = (type: PublicationType): boolean => type === 'event' || type === 'config';
/** When it starts, changes or ends at the earliest if it is said now. */
export const soonest = (type: PublicationType, now: number): number => now + (steady(type) ? PUBLICATION_RULES.leadMs : 0);

/** The publications of a hub: every version that goes on, waits, or ended not long ago. */
export class PublicationBook {
  /** In the order they start. */
  list: Publication[] = [];

  /** Adds one, or a new version of it: the one before goes on until this one starts. */
  publish(p: Publication): void {
    this.list = this.list.filter((x) => x.id !== p.id || x.from < p.from).map((x) => (x.id === p.id && (x.until === undefined || x.until > p.from) ? { ...x, until: p.from } : x));
    this.list.push(p);
    this.list.sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : a.id > b.id ? 1 : a.version - b.version));
    while (this.list.length > PUBLICATION_RULES.kept) {
      const first = this.list.reduce((a, b) => ((b.until ?? Infinity) < (a.until ?? Infinity) ? b : a));
      this.list.splice(this.list.indexOf(first), 1);
    }
  }

  /** Ends one as soon as it may; one that has not started by then goes. */
  withdraw(id: string, at: number): boolean {
    const before = this.list;
    this.list = before.filter((x) => x.id !== id || x.from < at).map((x) => (x.id === id && (x.until === undefined || x.until > at) ? { ...x, until: at } : x));
    return before.length !== this.list.length || before.some((x, i) => x !== this.list[i]);
  }

  /** Its newest version. */
  last(id: string): Publication | undefined {
    return this.list.reduce<Publication | undefined>((a, x) => (x.id === id && x.version > (a?.version ?? 0) ? x : a), undefined);
  }

  /** The one of that id going on now. */
  now(id: string, now: number): Publication | undefined {
    return this.list.find((x) => x.id === id && goesOn(x, now));
  }

  /** What the signed document holds now, and when something else will be in it. */
  document(now: number): { list: Publication[]; next?: number } {
    const { aheadMs, behindMs } = PUBLICATION_RULES;
    const near = this.list.filter((x) => (x.until ?? Infinity) > now - behindMs);
    const next = Math.min(...near.map((x) => x.from - aheadMs).filter((t) => t > now));
    return { list: near.filter((x) => x.from - aheadMs <= now), ...(next < Infinity ? { next } : {}) };
  }
}

/** Whether it goes on at `at`. */
export const goesOn = (p: { from: number; until?: number }, at: number): boolean => p.from <= at && (p.until === undefined || p.until > at);

/** What is known of a player to work out which publications are for it. */
export interface Reader {
  account?: string;
  /** Its language (`es-MX`). */
  language?: string;
  device?: 'phone' | 'tablet' | 'computer';
  version?: string;
  roles?: readonly string[];
  world?: string;
  tags?: readonly string[];
}

/** Whether a publication is for that player. */
export function isFor(p: { id: string; audience?: Audience }, who: Reader): boolean {
  const a = p.audience;
  if (!a) return true;
  /** `es` holds `es-MX`, and `1.4` holds `1.4.2`. */
  const under = (list: readonly string[] | undefined, mine: string | undefined, sep: string) =>
    list === undefined || (mine !== undefined && list.some((x) => mine.toLowerCase() === x.toLowerCase() || mine.toLowerCase().startsWith(x.toLowerCase() + sep)));
  const some = (list: readonly string[] | undefined, mine: readonly string[] | undefined) => list === undefined || list.some((x) => mine?.includes(x));
  return under(a.languages, who.language, '-') && under(a.versions, who.version, '.')
    && some(a.devices, who.device && [who.device]) && some(a.worlds, who.world === undefined ? undefined : [who.world])
    && some(a.roles, who.roles) && some(a.tags, who.tags)
    && (a.percent === undefined || (who.account !== undefined && share(p.id, who.account) < a.percent));
}

/** Where an account falls between 0 and 100 for a publication: always the same place. */
export const share = (id: string, account: string): number => (parseInt(sha256(`m2p.share|${id}|${account}`).slice(0, 8), 16) / 2 ** 32) * 100;

/** A text in that language: `es-MX`, else `es`, else English, else the first in order. */
export function textIn(t: Texts | undefined, language = ''): string {
  if (t === undefined || typeof t === 'string') return t ?? '';
  const own = Object.keys(t).sort(), like = (l: string) => own.find((k) => k.toLowerCase() === l.toLowerCase());
  const k = like(language) ?? like(language.split('-')[0]!) ?? like('en') ?? own[0];
  return k === undefined ? '' : t[k]!;
}
