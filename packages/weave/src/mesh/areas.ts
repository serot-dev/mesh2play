// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Areas: who is near in an open world, with no rooms, sectors or servers. Each player is a point
 * and the map splits by itself into cells around the players (Voronoi): each one links only with
 * the players whose cells touch its own and those within sight. A neighbour that sees someone come
 * near introduces it, so knowing your cell's neighbours is enough to learn who enters your area
 * (a Voronoi overlay, VON). In a crowd each one sees, and links with, only its nearest few. Each player also tells its neighbours whom it looks at: those send it
 * their states at full rate, the others less often (interest sets, as in Donnybrook).
 */
import { delaunayNeighbours } from './delaunay';

/** The tag of the areas' own messages (a transport lets them through before a player is known). */
export const AREA_TAG = 'm2p.area';

/** A place in the open world (x and y; a 3D game passes the two axes of its ground). */
export interface Place {
  readonly x: number;
  readonly y: number;
}

/** What `Areas` needs from the links: any transport of the library. */
export interface AreaLinks {
  /** False when the player cannot be reached yet. */
  send(peer: string, msg: unknown, options?: { reliable?: boolean; key?: string; urgent?: boolean }): boolean;
  /** Links to a player (an area neighbour). Asked again now and then while it is needed. */
  connect(peer: string): void;
  /** The areas no longer need that player: its link closes unless something else uses it. */
  release(peer: string): void;
}

export interface AreasOptions {
  /** This player. */
  me: string;
  links: AreaLinks;
  /** Players of the open world to ask for a way in, best first (the nearest on the Netmap). */
  contacts: () => readonly string[];
  /** How many of the nearest players it sees it asks for at full rate, besides `focus` (default 6). */
  nearest?: number;
  /**
   * The most players it sees at once (default 16): in a crowd, the nearest, plus those it focuses
   * and dealt with lately. It links with those, whoever sees it, and a few cell neighbours.
   */
  most?: number;
  /** Milliseconds (default `Date.now`). */
  now?: () => number;
  /**
   * Places told to the others are rounded to this grid, with no speed: in a game that hides
   * players (behind walls, in a fog), the areas tell nobody more than roughly where a player is.
   */
  grain?: number;
}

/** Someone the areas know of. */
interface Other {
  /** Where it was at `at`, and how fast it moved then (units a second): where it is now is guessed from both. */
  p: Place;
  v: Place;
  /** How far it sees. */
  s: number;
  /** When its place was learned: from it, or from someone introducing it. */
  at: number;
  /** When it was last heard from directly (-Infinity: only introduced so far). */
  heardAt: number;
  /** It looks at this player: it wants this player's states at full rate. */
  looks: boolean;
  /** It keeps a link with this player: it is told this player's place even if this one would not keep it. */
  keeps: boolean;
  /** It sees this player: it is sent this player's states. */
  sees: boolean;
  /** What it sees with (`place`'s `eyes`): the game's, as it told. */
  eyes?: unknown;
}

/** A player that sees this one: it is sent this player's states (`full`: at full rate). */
export interface Watcher {
  readonly id: string;
  readonly full: boolean;
}

/** Sight is a little longer to stop seeing than to start: no flicker at the edge. */
const MARGIN = 1.1;
/** Players a little beyond sight are linked already: the link is open by the time they come into sight. */
const AHEAD = 1.3;
/** Heard within this long: fresh. */
const FRESH_MS = 5000;
/**
 * Seen, or sent states, only if heard within 2.5 s: a neighbour in sight tells its place every
 * second and answers at once when asked, so a longer silence means its guessed place is not to be trusted.
 */
const SEEN_MS = 2500;
/** Not heard for this long: forgotten. Introduced and never heard: sooner. */
const FORGET_MS = 15_000;
const INTRODUCED_MS = 8000;
/** A neighbour no longer needed keeps its link this long (it may come back at once). */
const KEEP_MS = 2000;
/** The cells are worked out from the nearest 48 players known; with more known, every 250 ms. */
const CELLS_MS = 250;
const CELL_POINTS = 48;
/** At most this many links no longer needed are kept for `KEEP_MS`. */
const SPARE = 6;
/** A cell neighbour beyond sight is linked once it stays one this long. */
const SETTLE_MS = 1000;
/**
 * Its place and speed to each neighbour: when the place the neighbour guesses from the last ones
 * is off by a twentieth of the sight (a quarter, for neighbours beyond twice the sight), at most
 * 10 times a second; every second anyway. Walking straight costs one a second.
 */
const GAP_MS = 100;
const BEAT_MS = 1000;
/** A place is guessed forward from its speed for 2 s at most. */
const GUESS_MS = 2000;
/**
 * Alone: two more contacts are asked for a way in every second until one answers, eight at once at
 * most (the first may be a page that closed or a phone that sleeps, still listed). With neighbours:
 * one a minute, so two groups that formed apart meet.
 */
const JOIN_MS = 1000;
const JOIN_MOST = 8;
const REJOIN_MS = 60_000;
/** A contact asked for a way in keeps its link this long, unless it turns out to be a neighbour. */
const ASK_MS = 10_000;
/** The same player is introduced again after this long (the other may have forgotten it). */
const RETELL_MS = 15_000;
/** Its nearest few are introduced again sooner: they move, and in a crowd they are the ones it needs. */
const RETELL_NEAR_MS = 2000;
/** A neighbour is told of the players near it once a second at most. */
const INTRO_MS = 1000;
/** With this many links or fewer, every neighbour is told this player's place closely. */
const CLOSE_ALL = 16;
const CONNECT_MS = 5000;
const MAX_KNOWN = 200;
const MAX_HOPS = 32;
/** Newcomers welcomed at once: each one is a link opened on another player's word. */
const MAX_WELCOMES = 64;
const MAX_LIST = 16;

type Msg = Record<string, unknown>;
const isObj = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
const dist = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);
const ZERO: Place = { x: 0, y: 0 };
/** Where something is at `now`, from where it was at `at` and its speed. */
const ahead = (p: Place, v: Place, at: number, now: number): Place => {
  const t = Math.min(Math.max(0, now - at), GUESS_MS) / 1000;
  return { x: p.x + v.x * t, y: p.y + v.y * t };
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown, most: number): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= most ? v : null);
function placeOf(v: unknown): Place | null {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const x = num(v[0], 1e12), y = num(v[1], 1e12);
  return x === null || y === null ? null : { x, y };
}
const sightOf = (v: unknown): number | null => {
  const s = num(v, 1e12);
  return s === null || s < 0 ? null : s;
};
const idOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 256 ? v : null);
/** A player as an introduction carries it: id, place, sight, and its speed when it moves. */
type Entry = [string, number, number, number] | [string, number, number, number, number, number];
const entry = (id: string, p: Place, v: Place, s: number): Entry => (v.x || v.y ? [id, p.x, p.y, s, r2(v.x), r2(v.y)] : [id, p.x, p.y, s]);

/**
 * One player's areas in an open world. Call `place` with where it is (every frame is fine),
 * `tick` a few times a second, and pass every message tagged `AREA_TAG` to `receive`. It links
 * with the players near and tells which ones see it (`audience`) and which ones it sees (`inSight`).
 *
 * @example
 * ```ts
 * const areas = new Areas({ me, links, contacts: () => worldPlayers });
 * areas.onSight((peer, seen) => console.log(peer, seen ? 'in sight' : 'out of sight'));
 * // every frame:
 * areas.place({ x: hero.x, y: hero.y }, 300);
 * areas.tick();
 * for (const w of areas.audience()) links.send(w.id, myState);
 * ```
 */
export class Areas {
  private here: Place | null = null;
  private range = 0;
  private eyes: unknown = undefined;
  /** Its own speed (units a second), from its last places. */
  private speed: Place = ZERO;
  private lastPlace: { p: Place; t: number } | null = null;
  private readonly known = new Map<string, Other>();
  /** Players linked for the areas: 0 while needed, else since when it is not. */
  private readonly linked = new Map<string, number>();
  private readonly connectedAt = new Map<string, number>();
  /** Neighbours that have not heard this player lately: its place goes to them at the next tick. */
  private readonly owed = new Set<string>();
  /** Since when each player is a cell neighbour. */
  private readonly cellSince = new Map<string, number>();
  /** Whom this player introduced to whom, and when. */
  private readonly told = new Map<string, Map<string, number>>();
  /**
   * What each neighbour was last sent, and the one before (`prev`): a place goes again while the
   * neighbour might still hold the one before and guess wrong from it, so one lost message costs nothing.
   */
  private readonly sent = new Map<string, { at: number; p: Place; v: Place; s: number; f: boolean; w: boolean; e: boolean; y?: string; prev?: { at: number; p: Place; v: Place } }>();
  private readonly introAt = new Map<string, number>();
  private seen = new Set<string>();
  private chosen = new Set<string>();
  private readonly touched = new Map<string, number>();
  /** Newcomers whose place is in this player's cell, to welcome once a link opens: since when. */
  private readonly welcoming = new Map<string, number>();
  /** Contacts asked for a way in: since when, and whether the ask went out. */
  private readonly asking = new Map<string, { since: number; sent: boolean }>();
  private joinAt = -Infinity;
  private rejoinAt = -Infinity;
  private round = 0;
  private cellsAt = -Infinity;
  /** Each player's cell neighbours (Delaunay), as this player sees them at the last tick. */
  private cells = new Map<string, Set<string>>();
  private readonly fns = new Set<(peer: string, seen: boolean, why?: 'far' | 'left') => void>();
  private readonly now: () => number;

  constructor(private readonly o: AreasOptions) {
    this.now = o.now ?? (() => Date.now());
  }

  /**
   * Where this player is and how far it sees (and, if the game says, what it sees with: told to the
   * neighbours as it is, so small). It is in the open world from the first call.
   */
  place(at: Place, sight: number, eyes?: unknown): void {
    if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !Number.isFinite(sight) || sight < 0) return;
    const now = this.now();
    const here = { x: at.x, y: at.y };
    const last = this.lastPlace;
    const dt = last ? now - last.t : 0;
    if (!last || dt > 1000 || dist(last.p, here) > Math.max(sight, 1)) this.speed = ZERO; // a pause, or a jump
    else if (dt > 0) {
      // Its speed, smoothed over about a fifth of a second.
      const k = Math.min(1, dt / 200);
      this.speed = { x: this.speed.x + k * (((here.x - last.p.x) * 1000) / dt - this.speed.x), y: this.speed.y + k * (((here.y - last.p.y) * 1000) / dt - this.speed.y) };
    }
    if (!last || dt > 0) this.lastPlace = { p: here, t: now };
    this.here = here;
    this.range = sight;
    this.eyes = eyes;
  }

  /** This player's place as told to the others: rounded to the grain, if there is one. */
  private rough(here: Place): Place {
    const g = this.o.grain;
    return g && g > 0 ? { x: Math.round(here.x / g) * g, y: Math.round(here.y / g) * g } : here;
  }

  /** Whether `place` was called (and `leave` not since). */
  get placed(): boolean {
    return this.here !== null;
  }

  /** Out of the open world: the neighbours are told at once and every link is released. */
  leave(): void {
    for (const id of this.linked.keys()) {
      this.o.links.send(id, { t: AREA_TAG, k: 'b' }, { reliable: true });
      this.o.links.release(id);
    }
    for (const c of [...this.asking.keys(), ...this.welcoming.keys()]) this.o.links.release(c);
    this.here = null;
    this.eyes = undefined;
    this.lastPlace = null;
    this.speed = ZERO;
    this.known.clear();
    this.linked.clear();
    this.connectedAt.clear();
    this.cellSince.clear();
    this.told.clear();
    this.sent.clear();
    this.introAt.clear();
    this.owed.clear();
    this.asking.clear();
    this.welcoming.clear();
    this.seen = new Set();
    this.cells = new Map();
    this.cellsAt = -Infinity;
    this.joinAt = this.rejoinAt = -Infinity;
  }

  /** Players this one looks at besides the nearest (whom it aims at, a teammate): sent at full rate. */
  focus(players: Iterable<string>): void {
    this.chosen = new Set(players);
  }

  /** Recent dealings with a player (a hit given or taken): it is looked at for 5 s. */
  touch(peer: string): void {
    this.touched.set(peer, this.now());
  }

  /** The players this one sees now. */
  get inSight(): string[] {
    return [...this.seen].sort();
  }

  /** The players this one is linked with for the areas. */
  get neighbours(): string[] {
    return [...this.linked.keys()].sort();
  }

  /**
   * Where a known player is now (guessed from its last place and speed), how fast it moves (units a
   * second), how far it sees and what it sees with (as it told).
   */
  where(peer: string): { place: Place; speed: Place; sight: number; eyes: unknown } | undefined {
    const o = this.known.get(peer);
    return o && { place: this.at(o, this.now()), speed: o.v, sight: o.s, eyes: o.eyes };
  }

  /**
   * Where a neighbour sees a player now (a crowd's digest, twice a second): kept unless this player
   * heard that one itself in the last second. In a crowd, where each one links with only a few
   * dozen, it is how a player learns in time which ones are nearest, among hundreds.
   */
  hear(peer: string, at: Place, speed: Place = ZERO): void {
    if (!this.here || peer === this.o.me || !placeOf([at.x, at.y]) || !placeOf([speed.x, speed.y])) return;
    const now = this.now();
    const o = this.known.get(peer);
    if (!o) {
      // Taken even with many known: the farthest go at the next tick, and this one is near.
      this.known.set(peer, { p: at, v: speed, s: this.range, at: now, heardAt: -Infinity, looks: false, keeps: false, sees: false });
      return;
    }
    if (now - o.heardAt < 1000) return;
    Object.assign(o, { p: at, v: speed, at: now });
  }

  /** The players that see this one (each says so): they are sent its states, those that look at it at full rate. */
  audience(): Watcher[] {
    const here = this.here;
    if (!here) return [];
    const now = this.now();
    const out: Watcher[] = [];
    for (const [id, o] of this.known) if (o.sees && now - o.heardAt < SEEN_MS) out.push({ id, full: o.looks });
    return out.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  /** A player came into sight (`true`) or went out of it: too far, or gone from the open world (`left`). */
  onSight(fn: (peer: string, seen: boolean, why?: 'far' | 'left') => void): () => void {
    this.fns.add(fn);
    return () => this.fns.delete(fn);
  }

  /** A message of the areas (`AREA_TAG`): true when it was one. */
  receive(from: string, raw: unknown): boolean {
    if (!isObj(raw) || raw.t !== AREA_TAG) return false;
    const here = this.here;
    if (from === this.o.me || !here) return true; // not in the open world: whatever was on its way
    const now = this.now();
    switch (raw.k) {
      case 'p': {
        const p = placeOf(raw.p), s = sightOf(raw.s);
        if (!p || s === null) return true;
        const eyes = raw.y !== undefined && JSON.stringify(raw.y).length <= 512 ? raw.y : undefined;
        this.known.set(from, { p, v: placeOf(raw.v) ?? ZERO, s, at: now, heardAt: now, looks: raw.f === 1, keeps: raw.w === 1, sees: raw.e === 1, ...(eyes !== undefined ? { eyes } : {}) });
        if (raw.n === 1) this.owed.add(from); // it has not heard this player lately: answered at once
        if (now - (this.introAt.get(from) ?? -Infinity) >= INTRO_MS) {
          this.introAt.set(from, now);
          this.introduce(from);
        }
        return true;
      }
      case 'j': {
        // A newcomer looks for its place: passed on to the nearest known player to it, until no one is nearer.
        const p = placeOf(raw.p), s = sightOf(raw.s), n = idOf(raw.n);
        const hops = typeof raw.h === 'number' && raw.h >= 0 ? raw.h : MAX_HOPS;
        if (!p || s === null || !n || n === this.o.me) return true;
        let best = this.o.me, bd = dist(here, p);
        for (const [id, o] of this.known) {
          if (id === n || now - o.heardAt >= FRESH_MS) continue;
          const d = dist(this.at(o, now), p);
          if (d < bd || (d === bd && id < best)) [best, bd] = [id, d];
        }
        if (best !== this.o.me && hops < MAX_HOPS && this.o.links.send(best, { t: AREA_TAG, k: 'j', p: [p.x, p.y], s, n, h: hops + 1 }, { reliable: true })) return true;
        // Its place is in this player's cell: it is welcomed with this player and the others near that place.
        this.learn(n, p, ZERO, s, now);
        if (!this.welcoming.has(n) && this.welcoming.size < MAX_WELCOMES) {
          this.welcoming.set(n, now);
          this.o.links.connect(n);
        }
        return true;
      }
      case 'm': {
        if (!Array.isArray(raw.l)) return true;
        for (const e of raw.l.slice(0, MAX_LIST * 2)) {
          if (!Array.isArray(e) || (e.length !== 4 && e.length !== 6)) continue;
          const id = idOf(e[0]), p = placeOf([e[1], e[2]]), s = sightOf(e[3]);
          const v = e.length === 6 ? placeOf([e[4], e[5]]) : ZERO;
          if (id && p && v && s !== null && id !== this.o.me) this.learn(id, p, v, s, now);
        }
        return true;
      }
      case 'b':
        this.drop(from, 'left');
        return true;
    }
    return true;
  }

  /** Links and unlinks, tells its place, asks for a way in. A few times a second. */
  tick(): void {
    const here = this.here;
    if (!here) return;
    const now = this.now();
    const me = this.o.me;
    for (const [id, o] of [...this.known])
      if (o.heardAt === -Infinity ? now - o.at > INTRODUCED_MS : now - Math.max(o.at, o.heardAt) > FORGET_MS) this.drop(id, 'left');
    if (this.known.size > MAX_KNOWN) {
      const far = [...this.known].sort((a, b) => dist(here, this.at(b[1], now)) - dist(here, this.at(a[1], now)));
      for (const [id] of far.slice(0, this.known.size - MAX_KNOWN)) this.drop(id, 'far');
    }
    // The cells as this player sees them: its own neighbours, and the others' (to introduce them).
    const placeNow = new Map([...this.known].map(([id, o]) => [id, this.at(o, now)]));
    // The cells are worked out from the nearest few dozen only (far ones do not touch them), and in
    // a crowd (a player may know of a few hundred) four times a second.
    if (placeNow.size <= CELL_POINTS || now - this.cellsAt >= CELLS_MS) {
      this.cellsAt = now;
      const ids = [...placeNow.keys()].sort((a, b) => dist(here, placeNow.get(a)!) - dist(here, placeNow.get(b)!) || (a < b ? -1 : 1)).slice(0, CELL_POINTS);
      const near = delaunayNeighbours([here, ...ids.map((id) => placeNow.get(id)!)]);
      const name = (i: number) => (i === 0 ? me : ids[i - 1]!);
      this.cells = new Map(near.map((set, i) => [name(i), new Set([...set].map(name))]));
    }
    // Looked at: chosen, and dealt with lately (then also the nearest it sees, below).
    const most = this.o.most ?? 16;
    const look = new Set(this.chosen);
    for (const [p, at] of [...this.touched]) if (now - at < 5000) look.add(p);
    else this.touched.delete(p);
    const byDistance = (a: [string, number], b: [string, number]) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1);
    // Seen: those within sight; in a crowd only the nearest `most`, and always those it looks at.
    // Those already seen count as a tenth nearer (and sight as a tenth longer): the edge does not flicker.
    const visible: [string, number][] = [];
    for (const [id, o] of this.known) {
      if (now - o.heardAt >= SEEN_MS) continue;
      const d = dist(here, placeNow.get(id)!);
      const was = this.seen.has(id);
      if (d <= this.range * (was ? MARGIN : 1)) visible.push([id, was ? d / MARGIN : d]);
    }
    visible.sort(byDistance);
    const seen = new Set<string>();
    visible.forEach(([id], i) => {
      if (i < most || look.has(id)) seen.add(id);
    });
    for (const [id] of visible.slice(0, this.o.nearest ?? 6)) look.add(id);
    const before = this.seen;
    this.seen = seen;
    for (const id of seen) if (!before.has(id)) this.emit(id, true);
    for (const id of before) if (!seen.has(id) && this.known.has(id)) this.emit(id, false, 'far');
    // Wanted: the nearest a little ahead of sight (as many as it may see, and a few more, so the link
    // is open before they come into sight), those it looks at, and its nearest 8 cell neighbours. A
    // cell neighbour beyond that is wanted once it stays one for a second: cells shift all the time
    // as players move, and a link takes a moment to open. Those that see this player want it themselves (`keeps`).
    const want = new Set<string>();
    const close: [string, number][] = [];
    for (const id of this.known.keys()) {
      const d = dist(here, placeNow.get(id)!);
      // Those already linked count as a tenth nearer: in a moving crowd the set stays the same.
      if (d <= this.range * AHEAD) close.push([id, this.linked.get(id) === 0 ? d / MARGIN : d]);
    }
    close.sort(byDistance).forEach(([id], i) => {
      if (i < most + 4 || look.has(id)) want.add(id);
    });
    const cell = this.cells.get(me) ?? new Set<string>();
    for (const id of [...this.cellSince.keys()]) if (!cell.has(id)) this.cellSince.delete(id);
    const cells: [string, number][] = [];
    for (const id of cell) {
      if (!placeNow.has(id)) continue; // forgotten since the cells were worked out
      if (!this.cellSince.has(id)) this.cellSince.set(id, now);
      if (this.linked.has(id) || now - this.cellSince.get(id)! >= SETTLE_MS) cells.push([id, dist(here, placeNow.get(id)!)]);
    }
    for (const [id] of cells.sort(byDistance).slice(0, 8)) want.add(id);
    // Held: those it wants, and those that want it (their view of the cells may differ): a link
    // stays while either side needs it, and each side says only its own reasons (`w`).
    const hold = new Set(want);
    for (const [id, o] of this.known) if (o.keeps && now - o.heardAt < FRESH_MS) hold.add(id);
    for (const id of hold) {
      if (this.linked.get(id) !== 0) this.linked.set(id, 0);
      if (now - (this.connectedAt.get(id) ?? -Infinity) >= CONNECT_MS) {
        this.connectedAt.set(id, now);
        this.o.links.connect(id);
      }
    }
    for (const [id, since] of [...this.linked]) {
      if (hold.has(id)) continue;
      if (since === 0) this.linked.set(id, now);
      else if (now - since > KEEP_MS) this.unlink(id);
    }
    // In a crowd, links no longer needed go at once beyond a few spare ones, the farthest first.
    const spare = [...this.linked].filter(([, since]) => since !== 0);
    if (spare.length > SPARE) {
      const far = spare.map(([id]) => [id, dist(here, placeNow.get(id) ?? here)] as [string, number]).sort(byDistance);
      for (const [id] of far.slice(SPARE)) this.unlink(id);
    }
    // Its place to every neighbour held: both keep hearing each other.
    const mine = this.rough(here);
    const eyes = this.eyes === undefined ? undefined : JSON.stringify(this.eyes);
    for (const id of this.linked.keys()) {
      const last = this.sent.get(id);
      const f = look.has(id);
      const w = want.has(id);
      const e = seen.has(id);
      const o = this.known.get(id);
      // Not heard from it lately (or never): it is asked to answer at once (twice a second at most),
      // so a few lost messages do not leave it unseen.
      const n = !o || now - o.heardAt >= 1500;
      const ask = n && (!last || now - last.at >= 500);
      // Near: told closely. Rough places (`grain`) go to those that see or nearly see each other only, as they cost more.
      // In a crowd (dozens of links, all within reach), only those that see each other, share a cell
      // edge or are within a third of the sight are told closely; the others learn the rest from the
      // crowd's digests.
      const far = o ? dist(here, placeNow.get(id) ?? o.p) : 0;
      const within = far <= Math.max(this.range, o?.s ?? 0) * (this.o.grain ? 1.25 : 2);
      const near = within && (this.linked.size <= CLOSE_ALL || far <= this.range / 3 || e || (!!o && o.sees && now - o.heardAt < SEEN_MS) || cell.has(id));
      // A rough place goes to those near as soon as it enters another cell.
      const g = this.o.grain;
      const step = g ? (near ? Math.min(Math.max(this.range, 1) / 20, g / 2) : Math.max(this.range, 1) / 2) : Math.max(this.range, 1) / (near ? 20 : 4);
      // Off from where that neighbour guesses this player is (from the last place and speed it got).
      const off = (x: { at: number; p: Place; v: Place }) => dist(mine, ahead(x.p, x.v, x.at, now)) > step;
      const moved = !last || this.owed.has(id) || ask || off(last) || (!!last.prev && off(last.prev)) || last.s !== this.range || last.f !== f || last.w !== w || last.e !== e || last.y !== eyes;
      const due = !last || (moved ? now - last.at >= GAP_MS : now - last.at >= BEAT_MS);
      const v = this.o.grain ? ZERO : { x: r2(this.speed.x), y: r2(this.speed.y) };
      const moving = v.x !== 0 || v.y !== 0;
      const msg = { t: AREA_TAG, k: 'p', p: [mine.x, mine.y], ...(moving ? { v: [v.x, v.y] } : {}), s: this.range, ...(f ? { f: 1 } : {}), ...(w ? { w: 1 } : {}), ...(e ? { e: 1 } : {}), ...(n ? { n: 1 } : {}), ...(this.eyes !== undefined ? { y: this.eyes } : {}) };
      if (due && this.o.links.send(id, msg, { reliable: false, key: 'area' })) {
        this.sent.set(id, { at: now, p: mine, v, s: this.range, f, w, e, ...(eyes !== undefined ? { y: eyes } : {}), ...(last ? { prev: { at: last.at, p: last.p, v: last.v } } : {}) });
        this.owed.delete(id);
      }
    }
    this.askWayIn(now);
  }

  /** Alone, or now and then: a contact of the open world is asked to find this player's place. */
  private askWayIn(now: number): void {
    const here = this.here!;
    for (const [n, since] of [...this.welcoming]) {
      const them = this.known.get(n);
      if (!them || now - since > ASK_MS) {
        this.welcoming.delete(n);
        if (!this.linked.has(n) && !this.asking.has(n)) this.o.links.release(n);
        continue;
      }
      if (this.o.links.send(n, { t: AREA_TAG, k: 'm', l: this.near(n, this.at(them, now), them.s) }, { reliable: true })) {
        this.welcoming.delete(n);
        // Kept a moment, like any link no longer needed: a newcomer in its cell is often a neighbour from now on.
        if (!this.linked.has(n) && !this.asking.has(n)) this.linked.set(n, now);
      }
    }
    for (const [c, a] of [...this.asking]) {
      if (now - a.since > ASK_MS) {
        this.asking.delete(c);
        if (!this.linked.has(c)) this.o.links.release(c);
        continue;
      }
      const mine = this.rough(here);
      if (!a.sent) a.sent = this.o.links.send(c, { t: AREA_TAG, k: 'j', p: [mine.x, mine.y], s: this.range, n: this.o.me, h: 0 }, { reliable: true });
    }
    let alone = true;
    for (const o of this.known.values()) if (now - o.heardAt < FRESH_MS) alone = false;
    if (alone ? now - this.joinAt < JOIN_MS : now - this.rejoinAt < REJOIN_MS) return;
    if (alone) this.joinAt = now;
    else this.rejoinAt = now;
    const fresh = this.o.contacts().filter((c) => {
      const o = this.known.get(c);
      return c !== this.o.me && !this.asking.has(c) && !(o && now - o.heardAt < FRESH_MS);
    });
    if (!fresh.length) return;
    // Alone: the two best not asked yet. Otherwise one, a different one each time (from the eight best).
    const pick = alone ? fresh.slice(0, Math.max(0, Math.min(2, JOIN_MOST - this.asking.size))) : [fresh[this.round++ % Math.min(8, fresh.length)]!];
    for (const c of pick) {
      this.asking.set(c, { since: now, sent: false });
      this.o.links.connect(c);
    }
  }

  /** Tells `to` about the players near it that this one knows of: within sight of it, or in cells next to its own. */
  private introduce(to: string): void {
    const them = this.known.get(to);
    if (!them) return;
    const now = this.now();
    const told = this.told.get(to) ?? new Map<string, number>();
    this.told.set(to, told);
    const cell = this.cells.get(to);
    const there = this.at(them, now);
    // The nearest to it first: in a crowd all are within its sight, and those are the ones it needs.
    // Its nearest few are told again every 2 s (they move), the others every 15 s.
    const near: [string, Place, Other, number][] = [];
    for (const [id, o] of this.known) {
      if (id === to || now - o.heardAt >= FRESH_MS) continue;
      const p = this.at(o, now);
      const d = dist(p, there);
      if (!cell?.has(id) && d > Math.max(them.s, o.s) * MARGIN) continue;
      near.push([id, p, o, d]);
    }
    near.sort((x, y) => x[3] - y[3] || (x[0] < y[0] ? -1 : 1));
    const list: Entry[] = [];
    for (const [i, [id, p, o]] of near.entries()) {
      if (now - (told.get(id) ?? -Infinity) < (i < MAX_LIST ? RETELL_NEAR_MS : RETELL_MS)) continue;
      list.push(entry(id, p, o.v, o.s));
      told.set(id, now);
      if (list.length >= MAX_LIST) break;
    }
    if (list.length) this.o.links.send(to, { t: AREA_TAG, k: 'm', l: list }, { reliable: true });
  }

  /** A place told by someone else: kept unless what this player heard itself is newer than 2 s. */
  private learn(id: string, p: Place, v: Place, s: number, now: number): void {
    const o = this.known.get(id);
    if (!o) this.known.set(id, { p, v, s, at: now, heardAt: -Infinity, looks: false, keeps: false, sees: false });
    else if (now - o.at >= 2000) Object.assign(o, { p, v, s, at: now });
  }

  /** Where a known player is at `now`: from its last place and speed. */
  private at(o: Other, now: number): Place {
    return ahead(o.p, o.v, o.at, now);
  }

  /** For a newcomer at `p`: this player and the others whose cells would touch its own, or within sight of it. */
  private near(n: string, p: Place, s: number): Entry[] {
    const now = this.now();
    const others = [...this.known].filter(([id, o]) => id !== n && now - o.heardAt < FRESH_MS).map(([id, o]) => [id, o, this.at(o, now)] as const);
    const cell = delaunayNeighbours([p, this.here!, ...others.map(([, , q]) => q)])[0]!;
    const list: Entry[] = [entry(this.o.me, this.rough(this.here!), this.o.grain ? ZERO : this.speed, this.range)];
    others.forEach(([id, o, q], i) => {
      if (list.length < MAX_LIST && (cell.has(i + 2) || dist(q, p) <= Math.max(s, o.s) * MARGIN)) list.push(entry(id, q, o.v, o.s));
    });
    return list;
  }

  private unlink(id: string): void {
    this.linked.delete(id);
    this.connectedAt.delete(id);
    this.sent.delete(id);
    if (!this.asking.has(id) && !this.welcoming.has(id)) this.o.links.release(id);
  }

  private drop(id: string, why: 'far' | 'left'): void {
    this.known.delete(id);
    this.told.delete(id);
    this.introAt.delete(id);
    this.owed.delete(id);
    for (const t of this.told.values()) t.delete(id);
    if (this.linked.has(id)) this.unlink(id);
    if (this.seen.delete(id)) this.emit(id, false, why);
  }

  private emit(peer: string, seen: boolean, why?: 'far' | 'left'): void {
    for (const fn of [...this.fns]) fn(peer, seen, why);
  }
}
