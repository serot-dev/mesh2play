// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Witnesses: a shared thing that gives something of value watched from outside its committee, by a
 * player the hub drew among those online. It gets each of the leader's ticks, runs it by the game's
 * rules and, once it knows the thing's state is true, signs what it gives. A committee of friends
 * can agree on a lie; it cannot choose who watches it.
 *
 * Its state is true to a witness if every tick since it was new (`fresh`) ran here, or if the
 * witness before it, drawn by the hub too, says it had the same state at a tick both ran.
 */
import { HubError, WITNESS_RULES, verifyDraw, type WitnessDraw } from '@mesh2play/hub';
import { hashValue, signReceipt, signValue, verifyValue, type Receipt } from '@mesh2play/proof';
import type { Committee, Gift } from '@mesh2play/verified';

/** Tag of what a witness and a committee tell each other. */
export const WITNESS = 'm2p.wit';
/** A witness says it is there, and its word on the state, this often; not heard for `GONE_MS`, it is not. */
const HELLO_MS = 5000;
const WORD_MS = 2000;
const GONE_MS = 15_000;
/** A player drawn has this long to be linked with and say it watches; none does, or there was nobody to draw: again after a while. A hub that takes no witnesses is asked seldom. */
const ANSWER_MS = 8000;
/** It is called again this often until it does. */
const CALL_MS = 1000;
const AGAIN_MS = 30_000;
const NONE_MS = 600_000;
/** What a thing gave waits this long for the signature of a witness that knows its state. */
const SIGN_MS = 3000;

type Msg = Record<string, unknown>;
type AnyCommittee = Committee<unknown, unknown>;

/** The name under which the hub keeps what a thing gives: `scope` itself, or its hash if it is long. */
export function thingName(scope: string): string {
  return WITNESS_RULES.thing.test(scope) ? scope : `#${hashValue(scope).slice(0, 40)}`;
}

/** The receipt of a gift of the thing kept under `thing`; undefined if it is not one the hub would take from its players. */
export function giftReceipt(thing: string, g: Gift): Receipt | undefined {
  if (typeof g.id !== 'string' || !g.id || typeof g.player !== 'string' || !g.player) return undefined;
  // Loot, or a note in the player's ledger (a quest step); never what takes or moves a player's things.
  const kind = g.kind ?? 'grant';
  if (typeof kind !== 'string' || !kind || kind.length > 32 || TAKES.has(kind)) return undefined;
  try {
    const data = JSON.parse(JSON.stringify(kind === 'grant' ? { ...(g.add ? { add: g.add } : {}), ...(g.items ? { items: g.items } : {}) } : (g.data ?? {}))) as Record<string, unknown>;
    // (`sector` -1: a gift, which the hub keeps once by its `checkpoint`, whatever tick gave it and whoever it went to.)
    return { kind, player: g.player, data, sector: -1, tick: 0, checkpoint: `${thing}|${g.id.length <= 63 ? g.id : `#${hashValue(g.id).slice(0, 40)}`}`, value: 0 };
  } catch {
    return undefined;
  }
}
/** Receipts a committee never signs: they take, move or change what a player has (that player signs those). */
const TAKES = new Set(['consume', 'modify', 'transact']);

/** The witnesses of a thing, as a member of its committee knows them. */
export class Watched {
  private readonly on = new Map<string, { draw: WitnessDraw; at: number; sure: boolean }>();
  private readonly signed = new Map<string, { node: string; sig: string }>();
  private readonly checked = new Set<string>();
  private draw: WitnessDraw | undefined;
  private askAt = 0;
  private asking = false;
  private next = 0;
  private nextAt = 0;

  constructor(private readonly o: {
    /** Its id among this version's things, the game's id for it, the place it is in (`game/place/match`) and its name on the hub. */
    wire: string;
    id: string;
    place: string;
    thing: string;
    me: string;
    hubKey: string;
    now: () => number;
    send: (to: string, msg: Msg) => boolean;
    ask: (thing: string) => Promise<WitnessDraw>;
  }) {}

  /** Those that watch it now: the leader's ticks go to them too. */
  get witnesses(): Iterable<string> {
    return this.on.keys();
  }
  has(p: string): boolean {
    return this.on.has(p);
  }

  /** Its link closed: it watches no more. */
  gone(p: string): void {
    this.on.delete(p);
  }

  /** At each member, now and then; its leader finds it a witness. */
  tick(leads: boolean, members: readonly string[]): void {
    const now = this.o.now();
    for (const [p, x] of this.on) if (now - x.at > GONE_MS || now > x.draw.until || members.includes(p)) this.on.delete(p);
    if (!leads) return;
    // One is enough. In the second half of its draw the next is called, which hears from it that the state is true.
    if ([...this.on.values()].some((x) => now < x.draw.at + WITNESS_RULES.everyMs) || this.on.size > 1) return;
    if (this.asking || now < this.askAt) return void this.call(now, members);
    if (this.draw && now < this.draw.at + WITNESS_RULES.everyMs) return void this.call(now, members);
    this.asking = true;
    void this.o.ask(this.o.thing).then(
      (d) => {
        const good = verifyDraw(this.o.hubKey, d, this.o.thing, this.o.now());
        this.draw = good && d.by.length ? d : undefined;
        this.askAt = this.o.now() + (this.draw ? 0 : AGAIN_MS);
        this.next = this.nextAt = 0;
        this.calling = undefined;
      },
      (e: unknown) => void (this.askAt = this.o.now() + (e instanceof HubError && e.status === 404 ? NONE_MS : AGAIN_MS)),
    ).finally(() => (this.asking = false));
  }

  /** The players drawn, one after another until one watches: linked with (`calling`), then asked. */
  private call(now: number, members: readonly string[]): void {
    const d = this.draw;
    if (!d) return;
    if (this.calling !== undefined && now < this.callTill && !this.on.has(this.calling)) {
      // (Again each second until it answers: it may be watching another committee of the same thing, which is giving way to this one.)
      if (now - this.toldAt >= CALL_MS && this.o.send(this.calling, { t: WITNESS, k: 'a', i: this.o.wire, id: this.o.id, p: this.o.place, d, m: [...members] })) this.toldAt = now;
      return;
    }
    this.calling = undefined;
    if (now < this.nextAt) return;
    const by = d.by.filter((p) => !members.includes(p) && !this.on.has(p));
    if (this.next >= by.length) {
      this.next = 0;
      this.nextAt = now + AGAIN_MS;
      return;
    }
    this.calling = by[this.next++]!;
    this.callTill = now + ANSWER_MS;
    this.toldAt = -Infinity;
  }

  /** The player drawn it is calling now, if any (it must be linked with it). */
  calling: string | undefined;
  private callTill = 0;
  private toldAt = -Infinity;

  /** From a player drawn: it watches (`h`) or no more (`x`), its word on the state (`w`) or its signature of a gift (`s`). True if it is a witness. */
  receive(from: string, m: Msg): boolean {
    const now = this.o.now();
    if (m.k === 'h') {
      const d = m.d as WitnessDraw, known = this.on.get(from);
      const seen = typeof d?.sig === 'string' && this.checked.has(`${d.sig}|${from}`);
      if (!seen) {
        if (!verifyDraw(this.o.hubKey, d, this.o.thing, now) || !d.by.includes(from)) return false;
        if (this.checked.size > 64) this.checked.clear();
        this.checked.add(`${d.sig}|${from}`);
      }
      if (!known && this.on.size >= 4) return false;
      this.on.set(from, { draw: seen && known ? known.draw : d, at: now, sure: m.ok === 1 });
      return true;
    }
    const x = this.on.get(from);
    if (!x) return false;
    if (m.k === 'x') return this.on.delete(from);
    if (m.k === 'w') {
      // Passed on to the one that comes after it: the word is signed.
      for (const p of this.on.keys()) if (p !== from) this.o.send(p, { t: WITNESS, k: 'v', i: this.o.wire, by: from, d: x.draw, n: m.n, h: m.h, s: m.s });
    } else if (m.k === 's' && typeof m.r === 'string' && typeof m.s === 'string' && m.s.length <= 256) {
      if (this.signed.size > 256) this.signed.delete(this.signed.keys().next().value!);
      this.signed.set(m.r, { node: from, sig: m.s });
    }
    return true;
  }

  /** The signature a receipt goes to the hub with (`ReceiptSubmission.witness`), if a witness gave one. */
  of(id: string, receipt: Receipt): { draw: WitnessDraw; node: string; sig: string } | undefined {
    const s = this.signed.get(id), x = s && this.on.get(s.node);
    return s && x && verifyValue(s.node, receipt, s.sig) ? { draw: x.draw, ...s } : undefined;
  }

  /** Whether a receipt made at `at` should still wait for a witness's signature. */
  waits(id: string, receipt: Receipt, at: number): boolean {
    if (this.signed.has(id) || this.o.now() - at > SIGN_MS) return false;
    return [...this.on].some(([p, x]) => x.sure && p !== receipt.player);
  }
}

/** What `Watches` needs of the world it runs in. */
export interface WatchesOptions {
  me: string;
  /** This device's secret key: it signs its words and the gifts it saw. */
  secret: string;
  hubKey: string;
  now: () => number;
  send: (to: string, msg: Msg) => void;
  /** Things it watches at once, at most. */
  most: number;
  /** Whether this player may watch now (a computer, an account that is no guest, the game's `witness`). */
  may: () => boolean;
  /**
   * The thing `id`, kept in `place` under `wire`, as its rules run here, only following
   * (`Committee` with `audit`), its name on the hub and whether a state is as new; undefined if
   * this game has no such thing, or not there.
   */
  open: (id: string, place: string, wire: string, members: () => readonly string[]) => { c: AnyCommittee; thing: string; fresh: (state: unknown) => boolean } | undefined;
}

interface Watch {
  c: AnyCommittee;
  thing: string;
  draw: WitnessDraw;
  members: string[];
  /** Every tick since the state was new ran here, or a witness before this one says it is true: from which `sawFrom` it holds. */
  sure: boolean;
  from: number;
  helloAt: number;
  /** The leader it last said so to, and whether it said it can sign; and the leader whose tick it last ran. */
  helloTo?: string | null;
  said?: boolean;
  by?: string | null;
  wordAt: number;
  /** When its committee was last heard, and how many of its ticks came out otherwise by then. */
  heardAt: number;
  wrong: number;
}

/** The things this player watches for others. */
export class Watches {
  private readonly on = new Map<string, Watch>();
  constructor(private readonly o: WatchesOptions) {}

  get size(): number {
    return this.on.size;
  }
  /** Those it talks to: kept linked. */
  *peers(): Iterable<string> {
    for (const w of this.on.values()) for (const p of this.told(w)) yield p;
  }
  private told(w: Watch): string[] {
    const m = w.c.members.length ? w.c.members : w.members;
    return [...new Set([...(w.c.leader ? [w.c.leader] : []), ...m])].filter((p) => p !== this.o.me).slice(0, 9);
  }

  /** The hub drew this player for a thing, says its leader. */
  asked(from: string, m: Msg): void {
    const { i: wire, id, p: place, d } = m, now = this.o.now();
    if (typeof wire !== 'string' || typeof id !== 'string' || typeof place !== 'string' || !Array.isArray(m.m) || !m.m.includes(from) || m.m.length > 16 || wire.length > 256 || place.length > 256) return;
    // (Another committee's of the same thing, and the one it watches says nothing more: that one gave way to it.)
    const had = this.on.get(wire);
    if (had && had.c.leader !== from && now - had.heardAt > CALL_MS) this.on.delete(wire);
    if (this.on.has(wire) || this.on.size >= this.o.most || !this.o.may()) return;
    const members = m.m.filter((x): x is string => typeof x === 'string'), draw = d as WitnessDraw;
    if (members.includes(this.o.me)) return;
    let w: Watch | undefined;
    const x = this.o.open(id, place, wire, () => w?.members ?? members);
    // (Of the very thing it is asked to watch: else what a chest gives could be signed as another's.)
    if (!x || !verifyDraw(this.o.hubKey, draw, x.thing, now) || !draw.by.includes(this.o.me)) return;
    const watch: Watch = (w = { c: x.c, thing: x.thing, draw, members, sure: false, from: 0, helloAt: -Infinity, wordAt: now, heardAt: now, wrong: 0 });
    this.on.set(wire, watch);
    let ran = -1;
    x.c.onState((state, n) => {
      if (n === ran) return;
      ran = n;
      // A state taken whole is its leader's word: from here on, it must be new again (or the witness before must say it is true).
      if (x.c.sawFrom !== watch.from) {
        watch.from = x.c.sawFrom;
        watch.sure = false;
      }
      watch.by = x.c.leader;
      if (!watch.sure && x.c.leader && x.fresh(state)) watch.sure = true;
    });
    x.c.onGift((g) => {
      const receipt = giftReceipt(x.thing, g);
      if (!watch.sure || !receipt || receipt.player === this.o.me) return;
      const s = signReceipt(this.o.secret, this.o.me, receipt).sig, r = hashValue(receipt);
      for (const p of this.told(watch)) this.o.send(p, { t: WITNESS, k: 's', i: wire, r, s });
    });
    this.hello(wire, watch, now);
  }

  /** Whether it can sign what this leader's ticks give: it knows the state is true, and it is this leader's (not what it had from another that gave way to this one). */
  private vouches(w: Watch): boolean {
    return w.sure && w.c.leader !== null && w.by === w.c.leader;
  }

  private hello(wire: string, w: Watch, now: number): void {
    w.helloAt = now;
    w.helloTo = w.c.leader;
    w.said = this.vouches(w);
    for (const p of this.told(w)) this.o.send(p, { t: WITNESS, k: 'h', i: wire, d: w.draw, ok: w.said ? 1 : 0 });
  }

  /** A message of the committee (`c`), or the word of another witness (`v`). */
  receive(from: string, m: Msg): void {
    const w = typeof m.i === 'string' ? this.on.get(m.i) : undefined;
    if (!w) return;
    if (m.k === 'c') {
      w.heardAt = this.o.now();
      return void w.c.receive(from, m.m);
    }
    if (m.k !== 'v' || w.sure || typeof m.n !== 'number' || typeof m.by !== 'string' || m.by === this.o.me || typeof m.s !== 'string') return;
    // It had this state at a tick that ran here too: what it knows of it holds here.
    if (m.n < w.c.sawFrom || w.c.hashAt(m.n) !== m.h) return;
    const d = m.d as WitnessDraw;
    if (verifyDraw(this.o.hubKey, d, w.thing, this.o.now()) && d.by.includes(m.by) && verifyValue(m.by, this.word(w, m.n, m.h), m.s)) w.sure = true;
  }

  private word(w: Watch, n: number, h: unknown): unknown {
    return { t: 'm2p.witness.word', thing: w.thing, n, h };
  }

  /** Called every frame. */
  tick(): void {
    const now = this.o.now();
    for (const [wire, w] of this.on) {
      if (now > w.draw.until || now - w.heardAt > GONE_MS) {
        this.on.delete(wire);
        continue;
      }
      w.c.tick();
      // A tick that came out otherwise, or something its leader could not show: nothing more is known to be true.
      if (w.c.mismatches > w.wrong) {
        w.wrong = w.c.mismatches;
        w.sure = false;
      }
      // (At once to a new leader, which sends its ticks to those that say they watch, and when what it can say changes.)
      if (now - w.helloAt >= HELLO_MS || (w.c.leader && w.c.leader !== w.helloTo) || this.vouches(w) !== w.said) this.hello(wire, w, now);
      const l = w.c.leader, n = w.c.at, h = w.c.hashAt(n);
      if (w.sure && l && h !== undefined && now - w.wordAt >= WORD_MS && now > w.draw.at + WITNESS_RULES.everyMs) {
        // (Only once the next one may be coming.)
        w.wordAt = now;
        this.o.send(l, { t: WITNESS, k: 'w', i: wire, n, h, s: signValue(this.o.secret, this.word(w, n, h)) });
      }
    }
  }

  /** This player leaves: another is called at once. */
  close(): void {
    for (const [wire, w] of this.on) for (const p of this.told(w)) this.o.send(p, { t: WITNESS, k: 'x', i: wire });
    this.on.clear();
  }
}
