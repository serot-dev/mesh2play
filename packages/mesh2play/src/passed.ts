// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Something the hub signs that every player of the game should have (who is banned, what the staff
 * published), passed from player to player: each one asks the hub for it now and then, and whoever
 * gets a newer one tells the players it reaches, in its room or not (its neighbours on the game's
 * mesh too), who ask it for it and check the signature. So the first to know tells the whole game
 * in seconds, however many play, and the hub answers few.
 */
import type { GameLinks } from './transport';

/** How often each player asks the hub, about (ms). */
const ASK_MS = 600_000;
/** A player is asked for its copy, and given this one's, this often at most (ms): it may take over 100 KB. The same again, once a minute. */
const GIVE_MS = 10_000;
const AGAIN_MS = 60_000;
/** One player is asked at a time: the next one if it does not answer within this long (ms). */
const ANSWER_MS = 3000;
const TICK_MS = 1000;

/** The tag of what the staff published (`Published`), as players pass it on. */
export const PUBLISHED = 'm2p.pub';

/** "This is what I have" (`at`, `h`), "send me yours" (`q`), and it (`l`). */
interface Heard {
  t?: unknown;
  at?: unknown;
  h?: unknown;
  q?: unknown;
  l?: unknown;
}

export interface PassedOptions {
  /** The tag of its messages. */
  tag: string;
  links: Pick<GameLinks, 'send' | 'peers' | 'neighbours'>;
  /** The hub's time, ms. */
  now: () => number;
  /** What this player has: when it was signed, and what tells its contents from others, whenever they were signed. */
  mine: () => { at: number; h: string; doc: unknown } | undefined;
  /** Something from another player: kept if the hub signed it and it is newer. */
  take: (doc: unknown) => void;
  /** Asks the hub, and keeps what it gives. */
  ask: () => Promise<unknown>;
}

export class Passed {
  private askAt = 0;
  private settledAt = -Infinity;
  private asking = false;
  /** What each player reached was told this one has. */
  private readonly told = new Map<string, string>();
  /** When each player was asked for its copy; and given this one's, and which. */
  private readonly askedOf = new Map<string, number>();
  private readonly gaveTo = new Map<string, { at: number; h: string }>();
  /** Players that say they have a newer one, and which. */
  private readonly ahead = new Map<string, { at: number; h: unknown }>();
  /** The one asked for it now, and until when it is waited for. */
  private from: string | undefined;
  private waitTo = 0;

  constructor(private readonly o: PassedOptions) {}

  /** There is something newer, by the hub: asked for within `ms`, not everybody at once (a neighbour may bring it first). */
  soon(ms: number): void {
    // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
    this.askAt = Math.min(this.askAt, this.o.now() + ms * Math.random());
  }

  /** The hub was asked a moment ago elsewhere: not again for a while. */
  asked(): void {
    // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
    this.askAt = this.o.now() + ASK_MS * Math.random();
  }

  /** Called often: asks the hub when it is time, and tells whoever it reaches now and did not before. */
  tick(): void {
    const now = this.o.now();
    if (Math.abs(now - this.settledAt) >= TICK_MS) {
      this.settledAt = now;
      this.tell();
      if (this.ahead.size) this.askNext();
    }
    if (now < this.askAt || this.asking) return;
    this.asking = true;
    // (The second time, at any moment: players that came together do not ask together, and the first to know comes soon.)
    // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
    const r = Math.random();
    this.askAt = now + ASK_MS * (this.askAt ? 0.75 + r / 2 : r);
    void this.o.ask().then(() => this.tell(), () => {}).finally(() => (this.asking = false));
  }

  /** Says which one this player has to whoever it reaches and was not told: those with an older one ask for it. */
  tell(): void {
    const mine = this.o.mine();
    if (!mine) return;
    const reached = new Set([...this.o.links.peers, ...(this.o.links.neighbours ?? [])]);
    for (const p of this.told.keys()) if (!reached.has(p)) this.forget(p);
    for (const p of reached) if (this.told.get(p) !== mine.h) this.say(p, mine);
  }

  private say(peer: string, mine: { at: number; h: string }): void {
    if (this.o.links.send(peer, { t: this.o.tag, at: mine.at, h: mine.h })) this.told.set(peer, mine.h);
  }

  /** A message with its tag. */
  heard(from: string, msg: unknown): void {
    const m = msg as Heard, mine = this.o.mine();
    if (m.l !== undefined) {
      if (from !== this.from) return; // only what was asked for: each one costs a signature to check
      this.from = undefined;
      this.ahead.delete(from);
      this.o.take(m.l);
      this.tell();
      this.askNext();
    } else if (m.q === 1) {
      const now = this.o.now(), last = this.gaveTo.get(from);
      if (!mine || (last && Math.abs(now - last.at) < (last.h === mine.h ? AGAIN_MS : GIVE_MS))) return;
      this.gaveTo.set(from, { at: now, h: mine.h });
      this.o.links.send(from, { t: this.o.tag, l: mine.doc });
    } else if (typeof m.at === 'number' && m.h !== mine?.h) {
      if (mine && m.at < mine.at) return this.say(from, mine); // it is this one that knows more
      this.ahead.set(from, { at: m.at, h: m.h });
      this.askNext();
    } else if (mine && m.h === mine.h) this.told.set(from, mine.h); // the same: nothing to tell it
  }

  /** Asks one of those that have a newer one, unless one is being waited for. */
  private askNext(): void {
    const now = this.o.now(), mine = this.o.mine();
    if (this.from !== undefined && now < this.waitTo) return;
    for (const [p, x] of this.ahead) {
      if (x.h === mine?.h || x.at <= (mine?.at ?? 0)) this.ahead.delete(p);
      else if (Math.abs(now - (this.askedOf.get(p) ?? -Infinity)) >= GIVE_MS) {
        this.askedOf.set(p, now);
        this.from = p;
        this.waitTo = now + ANSWER_MS;
        return void this.o.links.send(p, { t: this.o.tag, q: 1 });
      }
    }
  }

  /** That player is gone. */
  forget(peer: string): void {
    for (const x of [this.told, this.askedOf, this.gaveTo, this.ahead]) x.delete(peer);
    if (this.from === peer) this.from = undefined;
  }
}
