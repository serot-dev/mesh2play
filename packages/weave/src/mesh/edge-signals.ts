// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Signalling through an edge hub: over the link this player has with it, the edge hub asks the hub for
 * all of its players at once. Without a link, straight to the hub, as in a game with no edge hubs.
 */
import type { HubClient, HubStatusView } from '@mesh2play/hub';
import { verifyValue } from '@mesh2play/proof';
import type { SignalHub } from './hub-signaler';

type Ask =
  /**
   * `since`: the last signal this player got from the hub itself in that room (its id). `anew`: the hub
   * may not have it there through this edge hub (another link, or it asked the hub itself meanwhile).
   */
  | { op: 'announce'; room: string; info: string; since: number; anew: boolean }
  | { op: 'leave'; room: string }
  | { op: 'send'; room: string; to: string; data: string }
  /** One room or two. `after`: the edge hub's own count (its last answer's `cursor`). */
  | { op: 'poll'; rooms: { room: string; since: number; after: number; anew: boolean }[]; info: string; wait: number }
  | { op: 'status' };

/** What a player asks its edge hub (`EdgeLink.ask`), always with its pass from the hub and its tab. */
export type EdgeAsk = { pass: string; tab: string } & Ask;

/** An edge hub's answer to a `poll`. `hub`: a signal's id in the hub, if it came from there. */
export interface EdgePolled {
  messages: { hub?: number; room: string; from: string; data: string }[];
  cursor: number;
  /** Both rooms were polled. */
  both: boolean;
  mail: number;
  st: number;
}

/** Options for `EdgeSignals`. */
export interface EdgeSignalsOptions {
  /** The hub itself: for the pass, and for everything while there is no edge hub. */
  hub: HubClient;
  /** This player's key, how it signs with it, and how a signature is checked. */
  me: string;
  sign: (value: unknown) => string;
  verify?: (key: string, value: unknown, signature: string) => boolean;
  /** Whether a signal its sender did not sign is dropped (default true): not while it is unknown if the game has edge hubs. */
  signedOnly?: boolean;
  /** Its pass, if the hub has just given it (`iceServers`). */
  pass?: string;
  /** The open link with its edge hub, if there is one now: the same object while it is the same link (what was polled is counted by link). */
  link: () => { ask(what: EdgeAsk, timeoutMs?: number): Promise<unknown> } | undefined;
}

/** A pass is good for 15 minutes: another is asked for before. */
const PASS_MS = 10 * 60_000;
/** An edge hub that cannot answer (its hub is down for it, or it is too busy) is left alone this long. */
const REST_MS = 10_000;
/** When its edge hub goes, a player gives the next one this long (and up to as much again, not all at once) before it polls the hub itself. */
const NEXT_MS = 2500;
/** How many of the hub's signals are remembered, so that none is taken twice (the hub keeps 200 for each room). */
const GOT = 1000;
/** The player's own trouble, or the hub's answer: the same whoever asks. */
const ANSWERS = new Set(['banned', 'maintenance', 'device_limit', 'tab_limit', 'room_full', 'not_found', 'forbidden', 'bad_request', 'rate_limited']);

/** What a poll brought, whoever answered it. */
interface Heard {
  messages: EdgePolled['messages'];
  longPoll: boolean;
  both: boolean;
  st?: number;
  mail?: number;
}

const signed = (room: string, to: string, data: string) => ({ t: 'm2p.signal', room, to, data });

/**
 * The hub as `HubSignaler` needs it, through this player's edge hub while it has one.
 *
 * Every signal is signed by whoever sends it, and one that is not is dropped: an edge hub that somebody
 * broke into cannot change a signal to put itself between two players.
 */
export class EdgeSignals implements SignalHub {
  private pass: string | undefined;
  private passAt: number;
  private asking: Promise<string> | undefined;
  private restUntil = 0;
  /** The link last asked through, the rooms this player is in through it, and how far it has polled in each. */
  private polled: { link: unknown; at: Map<string, number> } | undefined;
  /** By room: the last of the hub's own signals this player got, whichever way it came. */
  private readonly heard = new Map<string, number>();
  /** The hub's own signals it got lately: one can come through an edge hub and from the hub itself. */
  private readonly got = new Set<number>();
  /** Signals are numbered again here: the hub and each edge hub count their own way. */
  private seq = 0;
  private wake: (() => void) | undefined;

  constructor(private readonly o: EdgeSignalsOptions) {
    this.pass = o.pass;
    this.passAt = Date.now();
  }

  async announce(room: string, peer: string, info = ''): ReturnType<HubClient['announce']> {
    const at = this.inThrough(this.o.link());
    let direct = false;
    const r = await this.through({ op: 'announce', room, info, since: this.since(room), anew: !at?.has(room) }, () => {
      direct = true;
      this.polled?.at.delete(room);
      return this.o.hub.announce(room, peer, info || undefined);
    });
    if (!direct && !at?.has(room)) at?.set(room, 0);
    return r as Awaited<ReturnType<HubClient['announce']>>;
  }

  async leave(room: string, peer: string): Promise<Record<string, never>> {
    const through = this.polled?.at.delete(room);
    const r = (await this.through({ op: 'leave', room }, () => this.o.hub.leave(room, peer))) as { left?: boolean };
    // (In that room by itself, not through this edge hub: only the hub can take it out.)
    return r.left === undefined || (r.left && through) ? {} : this.o.hub.leave(room, peer);
  }

  signal(room: string, from: string, to: string, data: string) {
    const sig = this.o.sign(signed(room, to, data));
    const text = JSON.stringify({ ...(JSON.parse(data) as object), sig });
    return this.through({ op: 'send', room, to, data: text }, () => this.o.hub.signal(room, from, to, text)) as ReturnType<HubClient['signal']>;
  }

  status(): Promise<HubStatusView> {
    return this.through({ op: 'status' }, () => this.o.hub.status()) as Promise<HubStatusView>;
  }

  async poll(room: string, peer: string, _after = 0, wait = 0, x: { mail?: boolean; info?: string; also?: string } = {}): ReturnType<HubClient['poll']> {
    // (`_after` is this object's own count, and what it has given is not given again.)
    if (!this.o.link() && this.polled) await this.next();
    const at = this.inThrough(this.o.link()), rooms = x.also === undefined || x.also === room ? [room] : [room, x.also];
    const direct = async (): Promise<Heard> => {
      for (const k of rooms) this.polled?.at.delete(k);
      // (One cursor for both rooms: the lower one.)
      const r = await this.o.hub.poll(room, peer, Math.min(...rooms.map((k) => this.since(k))), wait, x);
      const messages = r.messages.map((m) => ({ ...m, room: m.room ?? room, hub: m.id }));
      return { messages, longPoll: r.longPoll === true, both: r.also === true, st: r.st, mail: r.mail };
    };
    let heard: Heard | undefined;
    const ask = { op: 'poll' as const, rooms: rooms.map((k) => ({ room: k, since: this.since(k), after: at?.get(k) ?? 0, anew: !at?.has(k) })), info: x.info ?? '', wait };
    const r = (await this.through(ask, async () => (heard = await direct()), wait * 1000 + 10_000)) as EdgePolled;
    if (!heard) {
      // (Unless it asked the hub itself while this poll waited.)
      ask.rooms.slice(0, r.both ? 2 : 1).forEach(({ room: k, anew }) => (anew || at?.has(k)) && at?.set(k, r.cursor));
      heard = { messages: r.messages, longPoll: true, both: r.both, st: r.st, mail: r.mail };
    }
    const messages = heard.messages.flatMap((m) => {
      if (m.hub !== undefined) {
        if (this.got.has(m.hub)) return [];
        this.got.add(m.hub);
        if (this.got.size > GOT) this.got.delete(this.got.values().next().value!);
        this.heard.set(m.room, Math.max(this.since(m.room), m.hub));
      }
      const data = this.genuine(m.room, m.from, m.data);
      return data === undefined ? [] : [{ id: ++this.seq, from: m.from, data, room: m.room }];
    });
    return { messages, cursor: this.seq, longPoll: heard.longPoll, st: heard.st, ...(heard.both ? { also: true } : {}), ...(x.mail && heard.mail !== undefined ? { mail: heard.mail } : {}) };
  }

  /** There is a link with an edge hub (again): whoever waits for one goes on. */
  linked(): void {
    this.wake?.();
  }

  private inThrough(link: unknown): Map<string, number> | undefined {
    if (link && this.polled?.link !== link) this.polled = { link, at: new Map() };
    return this.polled?.at;
  }

  private since(room: string): number {
    return this.heard.get(room) ?? 0;
  }

  /** The signal without its signature, if whoever the hub says sent it did sign it. */
  private genuine(room: string, from: string, text: string): string | undefined {
    try {
      const { sig, ...rest } = JSON.parse(text) as { sig?: unknown };
      const data = JSON.stringify(rest);
      if (sig === undefined && this.o.signedOnly === false) return data;
      return typeof sig === 'string' && (this.o.verify ?? verifyValue)(from, signed(room, this.o.me, data), sig) ? data : undefined;
    } catch {
      return undefined;
    }
  }

  private next(): Promise<void> {
    this.polled = undefined;
    return new Promise((done) => {
      // eslint-disable-next-line no-restricted-properties -- network timing, not game logic: must differ between players
      const timer = setTimeout(() => this.wake?.(), NEXT_MS * (1 + Math.random()));
      this.wake = () => {
        clearTimeout(timer);
        this.wake = undefined;
        done();
      };
    });
  }

  private async fresh(): Promise<string> {
    if (this.pass !== undefined && Date.now() - this.passAt < PASS_MS) return this.pass;
    this.asking ??= this.o.hub.iceServers()
      .then(({ pass }) => {
        if (pass === undefined) throw Object.assign(new Error('the hub lists no edge hubs now'), { code: 'no_pass' });
        this.passAt = Date.now();
        return (this.pass = pass);
      })
      .finally(() => (this.asking = undefined));
    return this.asking;
  }

  /** Asked of the edge hub, or of the hub itself (`direct`) when there is none that can answer. */
  private async through(what: Ask, direct: () => Promise<unknown>, timeoutMs?: number): Promise<unknown> {
    const link = this.o.link();
    if (!link || Date.now() < this.restUntil) return direct();
    for (let again = false; ; again = true) {
      try {
        return await link.ask({ ...what, pass: await this.fresh(), tab: this.o.hub.tab }, timeoutMs);
      } catch (e) {
        const { code = '', status } = e as { code?: string; status?: number };
        if (code === 'unauthorized' && !again) {
          this.pass = undefined; // its sessions ended meanwhile (another role, a new password): another pass
          continue;
        }
        if (ANSWERS.has(code) && status) throw e;
        if (code !== 'closed') this.restUntil = Date.now() + REST_MS;
        return direct();
      }
    }
  }
}
