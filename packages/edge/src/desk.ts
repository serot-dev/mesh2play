// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What the players of an edge hub would ask the hub to link with each other, answered here over the
 * link each one has (`EdgeSignals`). The hub is asked for all of them in one request, a few times a
 * second at most: it stays the one that knows who is in a room, so a room can be spread over several
 * edge hubs, and players with none, with nothing more between them.
 */
import { randomBytes } from 'node:crypto';
import { EDGE_RULES, type EdgeRelay, type EdgeRelayAnswer, type HubStatusView } from '@mesh2play/hub';
import type { EdgeAsk, EdgePolled } from '@mesh2play/weave';

/** Between two requests with something to say, and between two that wait for signals (the hub allows 360 in a minute). */
const PUSH_MS = 300, LISTEN_MS = 500;
/** On a hub that cannot hold a request: how often it is asked while signals come through it, for how long after one, and otherwise. */
const HOT_MS = 500, HOT_FOR_MS = 15_000, COLD_MS = 2000;
/** The hub keeps a player in a room for 60 s: told again after this long, while it goes on asking. */
const AGAIN_MS = 35_000, SWEEP_MS = 5000;
/** Who is in a room, as the hub said it: good for this long. */
const VIEW_MS = 1000;
/** A player whose link closed may come back in this long before it is taken out of its rooms. */
const GONE_MS = 10_000;
/** The signals waiting for a player: at most, and for how long (as in the hub). */
const BOX = 200, BOX_MS = 120_000;
/**
 * Rooms of one player at once; signals waiting for the hub, and how many bytes of them, as written in
 * the request, go in one: with the most of everything else (330 KB) it stays under the hub's 512 KB.
 */
const ROOMS = 8, SENDS = 2000, SEND_BYTES = 180 * 1024;
/** What one player may ask in 5 s (its polls apart, which cost nothing). */
const ASKS = 300;

const ROOM = /^[\w.:-]{1,64}$/, PEER = /^[0-9a-f]{64}$/, PASS = /^[\w.-]{1,1024}$/, TAB = /^[\w-]{1,64}$/, INFO = /^[\w=;.,-]{0,120}$/;

/** What a player is told when something cannot be done, with the hub's codes. */
const trouble = (code: string, status: number) => Object.assign(new Error(code), { code, status });
type Trouble = ReturnType<typeof trouble>;
const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;

interface Player {
  pass: string;
  tab: string;
  readonly rooms: Map<string, Seat>;
  asks: number;
  /** Its polls that wait. */
  readonly waiting: Set<() => void>;
  leaving?: ReturnType<typeof setTimeout>;
}

/** A player in a room. */
interface Seat {
  readonly key: string;
  readonly room: string;
  readonly player: Player;
  info: string;
  /** The last of the hub's signals the player has: those after it are asked for as it comes in. */
  since: number;
  /** The hub was away: signals may be waiting there. */
  missed: boolean;
  /** When the hub last had it in the room (0: it does not), and when the player last asked something of it. */
  at: number;
  asked: number;
  mail: number;
  readonly box: { id: number; hub?: number; from: string; data: string; at: number }[];
  /** The hub's signals it got already, by id: one can come twice. */
  readonly got: Set<number>;
  entering?: Job<void>;
  trouble?: Trouble;
}

/** Something the hub is to be told, and whoever waits for it. */
class Job<T> {
  readonly done: Promise<T>;
  resolve!: (v: T) => void;
  reject!: (e: Trouble) => void;
  constructor() {
    this.done = new Promise<T>((resolve, reject) => Object.assign(this, { resolve, reject }));
    this.done.catch(() => {}); // (Nobody may be waiting.)
  }
}

type View = EdgeRelayAnswer['rooms'][number];

export interface DeskOptions {
  relay: (ask: EdgeRelay) => Promise<EdgeRelayAnswer>;
  status: () => Promise<HubStatusView>;
  /** Into the hub again, when it no longer knows this edge hub's session. */
  signIn: () => Promise<unknown>;
}

export class Desk {
  private readonly run = randomBytes(16).toString('hex');
  private readonly players = new Map<string, Player>();
  private readonly views = new Map<string, { at: number; view: View }>();
  private readonly enters = new Set<Seat>();
  private leaves: { peer: string; room: string }[] = [];
  private sends: { job: Job<{ id: number }>; item: NonNullable<EdgeRelay['send']>[number]; bytes: number }[] = [];
  private readonly reads = new Map<string, Job<View>>();
  private readonly sweeper: ReturnType<typeof setInterval>;
  /** Signals are numbered here, whichever way they came. */
  private seq = 0;
  /** Up to which of the hub's this edge hub has them all. */
  private after = 0;
  private st = -1;
  private known: { rev: number; status: Promise<HubStatusView> } | undefined;
  private pushing = false;
  private pushed = 0;
  private listening = false;
  private hotUntil = 0;
  /** Requests in a row the hub did not answer. */
  private failed = 0;
  private entry: Promise<unknown> | undefined;
  private closed = false;

  constructor(private readonly o: DeskOptions) {
    this.sweeper = setInterval(() => this.sweep(), SWEEP_MS);
  }

  /** Answers what a player asks (`EdgeDoorOptions.answer`). */
  answer(key: string, what: unknown): Promise<unknown> {
    const ask = checked(what), player = this.players.get(key);
    if (!ask) return Promise.reject(trouble('bad_request', 400));
    if (!player || this.closed) return Promise.reject(trouble('unavailable', 503));
    Object.assign(player, { pass: ask.pass, tab: ask.tab });
    if (ask.op !== 'poll' && ++player.asks > ASKS) return Promise.reject(trouble('rate_limited', 429));
    switch (ask.op) {
      case 'announce': return this.announce(key, player, ask);
      case 'leave': return Promise.resolve(this.leave(key, player, ask.room));
      case 'send': return this.send(key, player, ask);
      case 'poll': return this.poll(key, player, ask);
      case 'status': return this.status();
    }
  }

  /** A player linked with this edge hub (again). */
  came(key: string): void {
    const p = this.players.get(key);
    clearTimeout(p?.leaving);
    if (!p) this.players.set(key, { pass: '', tab: '', rooms: new Map(), asks: 0, waiting: new Set() });
  }

  /** Its link closed. (If it is elsewhere by then, the hub knows, and does not take it out.) */
  gone(key: string): void {
    const p = this.players.get(key);
    if (!p) return;
    clearTimeout(p.leaving);
    p.leaving = setTimeout(() => {
      this.players.delete(key);
      for (const room of p.rooms.keys()) this.leave(key, p, room);
    }, GONE_MS);
  }

  close(): void {
    this.closed = true;
    clearInterval(this.sweeper);
    for (const p of this.players.values()) {
      clearTimeout(p.leaving);
      for (const wake of [...p.waiting]) wake();
    }
    this.fail([...this.enters], this.sends.splice(0), [...this.reads.values()], trouble('unavailable', 503));
  }

  // ---------- What players ask ----------

  private async announce(key: string, p: Player, { room, info, since, anew }: Extract<EdgeAsk, { op: 'announce' }>) {
    const seat = this.seat(key, p, room, since, anew);
    const news = info !== '' && info !== seat.info;
    if (news) seat.info = info;
    if (!seat.at) this.views.delete(room);
    // (Both asked at once: the hub lets it in, then says who is there.)
    const view = this.whoIsIn(room);
    if (!seat.at) await this.enter(seat);
    else if (news) void this.enter(seat);
    const { peers, notes, n } = await view, others = peers.map((_, i) => i).filter((i) => peers[i] !== key).slice(0, 50);
    return { peers: others.map((i) => peers[i]!), notes: others.map((i) => notes[i]!), n };
  }

  private leave(key: string, p: Player, room: string): { left: boolean } {
    const seat = p.rooms.get(room);
    if (!seat) return { left: false };
    p.rooms.delete(room);
    this.enters.delete(seat);
    seat.entering?.reject(trouble('not_found', 404));
    if (this.leaves.length < SENDS) this.leaves.push({ peer: key, room }); // (else the hub lets it go by itself)
    this.views.delete(room);
    this.push();
    return { left: true };
  }

  private async send(key: string, p: Player, { room, to, data }: Extract<EdgeAsk, { op: 'send' }>): Promise<{ id: number }> {
    if (!p.rooms.get(room)?.at) throw trouble('forbidden', 403);
    const seat = this.players.get(to)?.rooms.get(room);
    // Both here: it does not leave this machine.
    if (seat?.at && !this.players.get(to)!.leaving) return { id: this.put(seat, { from: key, data }) };
    if (this.sends.length >= SENDS || this.failed > 1) throw trouble('unavailable', 503);
    const job = new Job<{ id: number }>();
    const item = { pass: p.pass, from: key, to, room, data };
    this.sends.push({ job, item, bytes: Buffer.byteLength(JSON.stringify(item)) });
    this.push();
    return job.done;
  }

  private async poll(key: string, p: Player, { rooms, info, wait }: Extract<EdgeAsk, { op: 'poll' }>): Promise<EdgePolled> {
    const seats = rooms.map(({ room, since, anew }) => this.seat(key, p, room, since, anew));
    for (const [i, seat] of seats.entries()) {
      if (info) seat.info = info;
      while (seat.box.length && seat.box[0]!.id <= rooms[i]!.after) seat.box.shift();
    }
    // (The second room's trouble is told when the player asks for it by itself.)
    const second = seats[1];
    await Promise.all(seats.map((s) => (s.at ? undefined : this.enter(s).catch((e) => s === second ? undefined : Promise.reject(e)))));
    if (second && !second.at) seats.pop();
    const ready = () => this.closed || seats.some((s) => s.box.length || s.trouble);
    if (!ready() && wait > 0) {
      await new Promise<void>((resolve) => {
        const wake = () => {
          if (!ready() && Date.now() < end) return;
          clearTimeout(timer);
          p.waiting.delete(wake);
          resolve();
        };
        const end = Date.now() + Math.min(25, wait) * 1000, timer = setTimeout(() => (p.waiting.delete(wake), resolve()), end - Date.now());
        p.waiting.add(wake);
      });
    }
    for (const s of seats) {
      s.asked = Date.now();
      const e = s.trouble;
      delete s.trouble;
      if (e && s !== second) throw e;
    }
    const messages = seats.flatMap((s) => s.box.map((m) => ({ ...m, room: s.room }))).sort((a, b) => a.id - b.id);
    return {
      messages: messages.map(({ hub, room, from, data }) => ({ room, from, data, ...(hub === undefined ? {} : { hub }) })),
      cursor: this.seq, both: seats.length > 1, mail: Math.max(...seats.map((s) => s.mail)), st: this.st,
    };
  }

  /** The hub's status, asked once for everybody each time it changes. */
  private status(): Promise<HubStatusView> {
    if (this.known?.rev !== this.st) {
      const known = (this.known = { rev: this.st, status: this.o.status() });
      known.status.catch(() => this.known === known && (this.known = undefined));
    }
    return this.known!.status;
  }

  // ---------- What it keeps ----------

  private seat(key: string, player: Player, room: string, since: number, anew: boolean): Seat {
    let s = player.rooms.get(room);
    if (!s) {
      if (player.rooms.size >= ROOMS) throw trouble('rate_limited', 429);
      player.rooms.set(room, (s = { key, room, player, info: '', since, missed: true, at: 0, asked: 0, mail: 0, box: [], got: new Set() }));
    }
    s.asked = Date.now();
    if (anew && s.at) {
      // The hub may have it in by itself, or through another edge hub: its signals come here again, with those since.
      s.since = Math.max(s.since, since);
      s.missed = true;
      void this.enter(s);
    }
    return s;
  }

  /** A signal for a player that is here. */
  private put(s: Seat, m: { hub?: number; from: string; data: string }): number {
    const now = Date.now();
    if (m.hub !== undefined) {
      if (s.got.has(m.hub)) return this.seq;
      s.got.add(m.hub);
      s.since = Math.max(s.since, m.hub);
      if (s.got.size > 2 * BOX) s.got.delete(s.got.values().next().value!);
    }
    while (s.box.length && s.box[0]!.at < now - BOX_MS) s.box.shift();
    // Full: the oldest of whoever has the most in it goes, so that one player cannot push out the others'.
    if (s.box.length >= BOX) {
      const per = new Map<string, number>();
      for (const x of s.box) per.set(x.from, (per.get(x.from) ?? 0) + 1);
      const top = [...per].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
      s.box.splice(s.box.findIndex((x) => x.from === top), 1);
    }
    s.box.push({ id: ++this.seq, at: now, ...m });
    this.wake(s);
    return this.seq;
  }

  private wake(s: Seat): void {
    for (const wake of [...s.player.waiting]) wake();
  }

  private sweep(): void {
    const now = Date.now();
    for (const [room, { at }] of this.views) if (at < now - 60_000) this.views.delete(room);
    for (const p of this.players.values()) {
      p.asks = 0;
      for (const [room, s] of p.rooms) {
        // (It stopped asking: the hub lets it go by itself.)
        if (s.asked < now - 60_000) p.rooms.delete(room);
        else if (s.at && s.at < now - AGAIN_MS && !p.leaving) void this.enter(s);
      }
    }
  }

  private enter(s: Seat): Promise<void> {
    if (!s.at && this.failed > 1) return Promise.reject(trouble('unavailable', 503)); // (known already)
    s.entering ??= new Job<void>();
    this.enters.add(s);
    this.push();
    return s.entering.done;
  }

  private whoIsIn(room: string): Promise<View> {
    const had = this.views.get(room);
    if (had && Date.now() - had.at < VIEW_MS) return Promise.resolve(had.view);
    const job = this.reads.get(room) ?? new Job<View>();
    this.reads.set(room, job);
    this.push();
    return job.done;
  }

  // ---------- With the hub ----------

  /** Tells the hub what there is to tell, all together, and again while there is more. */
  private push(): void {
    if (this.pushing || this.closed) return;
    this.pushing = true;
    // (A moment first: what comes at once goes together.)
    const next = () =>
      setTimeout(() => {
        this.pushed = Date.now();
        void this.tell().then((more) => (more && !this.closed ? next() : (this.pushing = false)));
      }, Math.max(20, this.pushed + PUSH_MS * 2 ** Math.min(6, this.failed) - Date.now()));
    next();
  }

  private async tell(): Promise<boolean> {
    if (this.closed) return false;
    const enters = [...this.enters].slice(0, EDGE_RULES.enter), leave = this.leaves.splice(0, EDGE_RULES.enter), reads = [...this.reads].slice(0, EDGE_RULES.rooms);
    let bytes = 0, n = 0;
    while (n < this.sends.length && n < EDGE_RULES.send && (n === 0 || bytes + this.sends[n]!.bytes < SEND_BYTES)) bytes += this.sends[n++]!.bytes;
    const sends = this.sends.splice(0, n), jobs = enters.map((s) => s.entering!);
    for (const s of enters) {
      this.enters.delete(s);
      delete s.entering;
    }
    for (const [room] of reads) this.reads.delete(room);
    if (sends.length) this.hotUntil = Date.now() + HOT_FOR_MS;
    try {
      const r = await this.ask({
        leave, send: sends.map((x) => x.item), rooms: reads.map(([room]) => room),
        enter: enters.map((s) => ({ pass: s.player.pass, peer: s.key, room: s.room, tab: s.player.tab, info: s.info, ...(s.missed ? { after: s.since } : {}) })),
      });
      enters.forEach((s, i) => this.entered(s, jobs[i]!, r.entered[i]!));
      sends.forEach(({ job }, i) => ((x) => ('error' in x ? job.reject(trouble(x.error, x.status)) : job.resolve(x)))(r.sent[i]!));
      reads.forEach(([room, job], i) => (this.views.set(room, { at: Date.now(), view: r.rooms[i]! }), job.resolve(r.rooms[i]!)));
      this.listen();
    } catch {
      // The hub is down, or too busy: those in stay in (told again later), and who is new goes to the hub itself.
      const e = trouble('unavailable', 503);
      enters.forEach((s, i) => (s.at ? jobs[i]!.resolve() : jobs[i]!.reject(e)));
      for (const [room, job] of reads) ((v) => (v ? job.resolve(v.view) : job.reject(e)))(this.views.get(room));
      this.fail([], sends, [], e);
    }
    return this.enters.size + this.leaves.length + this.sends.length + this.reads.size > 0;
  }

  private entered(s: Seat, job: Job<void>, x: EdgeRelayAnswer['entered'][number]): void {
    if ('error' in x) {
      // Its own trouble (banned, the room full…): told to whoever asks, or to its next poll.
      const e = trouble(x.error, x.status);
      if (s.at) s.trouble = e;
      s.at = 0;
      s.missed = true;
      job.reject(e);
      return this.wake(s);
    }
    if (!s.at) this.views.delete(s.room);
    s.at = Date.now();
    if (x.messages) s.missed = false; // (not if it was asked for before they were missed)
    s.mail = x.mail;
    for (const m of x.messages ?? []) this.put(s, { hub: m.id, from: m.from, data: m.data });
    job.resolve();
  }

  /** Waits for signals from the players that are not here, while there is anybody here. */
  private listen(): void {
    if (this.listening) return;
    this.listening = true;
    const again = async (): Promise<void> => {
      while (!this.closed && [...this.players.values()].some((p) => p.rooms.size)) {
        const from = Date.now();
        let holds = false;
        try {
          holds = (await this.ask({ wait: 20 })).longPoll === true;
        } catch {
          /* counted in `failed` */
        }
        const every = this.failed ? HOT_MS * 2 ** Math.min(6, this.failed) : holds ? LISTEN_MS : from < this.hotUntil ? HOT_MS : COLD_MS;
        await new Promise((r) => setTimeout(r, Math.max(0, from + every - Date.now())));
      }
      this.listening = false;
    };
    void again();
  }

  /** One request, and what every answer brings: signals, and the hub's status. */
  private async ask(what: Omit<EdgeRelay, 'run' | 'after'>): Promise<EdgeRelayAnswer> {
    try {
      const r = await this.o.relay({ run: this.run, after: this.after, ...what });
      // (Maintenance, say: whoever it leaves out is told now, not when it is its turn.)
      if (this.failed || (this.st >= 0 && r.st !== this.st)) this.again();
      this.failed = 0;
      this.st = r.st;
      this.after = Math.max(this.after, r.cursor);
      for (const { id, room, to, from, data } of r.messages) {
        const seat = this.players.get(to)?.rooms.get(room);
        if (seat) this.put(seat, { hub: id, from, data });
        this.hotUntil = Date.now() + HOT_FOR_MS;
      }
      return r;
    } catch (e) {
      this.failed++;
      if ((e as { status?: number }).status === 401) this.entry ??= this.o.signIn().catch(() => {}).finally(() => (this.entry = undefined));
      throw e;
    }
  }

  /** The hub answers after not doing so, and may have forgotten who was here, or its status is another: all are told again, with what they missed. */
  private again(): void {
    for (const p of this.players.values()) {
      for (const s of p.rooms.values()) {
        if (!s.at) continue;
        s.missed = true;
        void this.enter(s);
      }
    }
  }

  private fail(seats: Seat[], sends: Desk['sends'], reads: Job<View>[], e: Trouble): void {
    for (const s of seats) s.entering?.reject(e);
    for (const { job } of sends) job.reject(e);
    for (const job of reads) job.reject(e);
  }
}

/** What a player asked, if it is well formed: the hub refuses a whole request for one thing that is not. */
function checked(what: unknown): EdgeAsk | undefined {
  const m = (typeof what === 'object' && what !== null ? what : {}) as Record<string, unknown>;
  const is = (v: unknown, re: RegExp) => typeof v === 'string' && re.test(v);
  if (!is(m.pass, PASS) || !is(m.tab, TAB)) return undefined;
  const rooms = Array.isArray(m.rooms) ? (m.rooms as (Record<string, unknown> | null)[]) : [];
  const ok =
    m.op === 'status' ||
    (m.op === 'announce' && is(m.room, ROOM) && is(m.info, INFO) && count(m.since) && typeof m.anew === 'boolean') ||
    (m.op === 'leave' && is(m.room, ROOM)) ||
    (m.op === 'send' && is(m.room, ROOM) && is(m.to, PEER) && typeof m.data === 'string' && Buffer.byteLength(m.data) <= 16_384 && !/[\0\p{Surrogate}]/u.test(m.data)) ||
    (m.op === 'poll' && (rooms.length === 1 || rooms.length === 2) && rooms.every((r) => r && is(r.room, ROOM) && count(r.since) && count(r.after) && typeof r.anew === 'boolean') && is(m.info, INFO) && typeof m.wait === 'number' && m.wait >= 0);
  return ok ? (m as unknown as EdgeAsk) : undefined;
}
