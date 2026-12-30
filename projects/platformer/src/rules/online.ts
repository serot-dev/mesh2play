// Mesh2Play — developed by Serot.Dev — MIT License
// The race online, with nobody waiting for anybody (Verified P2P). Each runner is a race of its own
// (`soloStart`): its screen runs it at once with its buttons, and the others predict it exactly from
// the buttons it sends. What runners do to each other is worked out by the screen of whoever it
// happens to, from what that screen sees (`contacts`): a fireball or a mine that reaches it, a push,
// a dropped coin it runs into (asked from its owner, so two runners never both get it). Items that
// need the others (lightning, swap, seeker, comet) are aimed by the screen of whoever used them.
// The bots are runners too, run by the screen that added them; anyone else predicts them alike,
// since a bot's buttons come from its own state.
import { own, type OwnKind } from 'mesh2play';
import { BODIES } from './bodies';
import { ITEM_IDS } from './items';
import {
  COMET_DELAY,
  HZ,
  LAST_CALL,
  LAST_CALL_AT,
  MINE_BLAST,
  MINE_TRIGGER,
  PODIUM,
  RaceSim,
  SEEKER_FLIGHT,
  inRace,
  isInput,
  soloStart,
  standings,
  type RaceSetup,
  type RaceState,
  type Runner,
} from './race';
import type { Track } from './track';

/** Milliseconds after the start message before the race's tick 0: everyone has it by then. */
export const START_MARGIN_MS = 1500;

/** The runner a thing is: a player's own runner is the player's key; a bot's, its name (`owner/bot-1` → `bot-1`). */
const runnerOf = (thing: string): string => thing.slice(thing.indexOf('/') + 1);

const overlap = (ax: number, ay: number, aw: number, ah: number, bx: number, by: number, bw: number, bh: number) =>
  ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

const number = (v: unknown, max: number): boolean => Number.isFinite(v) && Math.abs(v as number) <= max;
const text = (v: unknown): boolean => typeof v === 'string' && v.length <= 200;

/** What a runner holds: the most each number can be (true or false for the rest). */
const RUNNER: Readonly<Record<string, number | 'flag'>> = {
  x: 1e7, y: 1e7, vx: 500, vy: 500, ground: 'flag', face: 1, gate: 1e3, finish: 1e9, over: 1e6, respawn: 1e4, coyote: 1e3, buffer: 1e3, jumpHeld: 'flag',
  actionHeld: 'flag', falls: 1e6, coins: 1e6, itemSince: 1e9, stun: 1e4, safe: 1e4, doubleUntil: 1e9, airJumped: 'flag', turboUntil: 1e9, shieldUntil: 1e9,
  magnetUntil: 1e9, starUntil: 1e9, rocketUntil: 1e9, slowUntil: 1e9, guardUntil: 1e9, launch: 1e3, bounce: 'flag', pipe: 1e3, on: 1e3,
};
/** What a race lists of what its runner drops, throws or uses, and the numbers in each. */
const LISTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  mines: { x: 1e7, y: 1e7, armed: 1e9, on: 1e3, dx: 1e6, vy: 500 },
  blasts: { x: 1e7, y: 1e7, at: 1e9 },
  fireballs: { x: 1e7, y: 1e7, vx: 500, vy: 500, life: 1e4 },
  seekers: { x: 1e7, y: 1e7, life: 1e4 },
  comets: { hit: 1e9 },
  loose: { x: 1e7, y: 1e7, vx: 500, vy: 500, at: 1e9 },
  puffs: { x: 1e7, y: 1e7, at: 1e9 },
  casts: { n: 1e9, tick: 1e9 },
  gave: { n: 1e9, tick: 1e9 },
  incoming: { at: 1e9 },
};
/** The most things in one of those lists. */
const MOST = 64;

/**
 * Checks a runner's race from the network, whole: this screen runs it, draws it and reads what is in
 * it, so nothing in it may be missing, out of the circuit or without end. Anything else is ignored.
 */
export function isRace(v: unknown, track?: Track): v is RaceState {
  const s = v as RaceState & Record<string, unknown>;
  if (!s || typeof s !== 'object' || !Array.isArray(s.order) || s.order.length !== 1 || typeof s.order[0] !== 'string') return false;
  if (!s.runners || typeof s.runners !== 'object' || !Object.hasOwn(s.runners, s.order[0])) return false;
  const r = s.runners[s.order[0]] as Runner & Record<string, unknown>;
  if (!r || typeof r !== 'object' || !Object.hasOwn(BODIES, r.body)) return false;
  for (const [k, most] of Object.entries(RUNNER)) if (most === 'flag' ? typeof r[k] !== 'boolean' : !number(r[k], most)) return false;
  const whole = (list: unknown, most: number): list is number[] => Array.isArray(list) && list.length <= most && list.every((n) => Number.isInteger(n) && n >= 0 && n <= 1e9);
  if (!whole(r.taken, 5000) || !whole(r.pipeTo, 2) || r.pipeTo.length !== 2 || !Array.isArray(r.items) || r.items.length > 2 || !r.items.every((i) => ITEM_IDS.includes(i))) return false;
  if (!Number.isInteger(r.gate) || r.gate < 0 || !Number.isInteger(r.on) || r.on < -1) return false;
  if (!whole(s.broken, 5000) || !whole(s.boxes, 1000) || !whole(s.enemies, 1000)) return false;
  for (const [k, fields] of Object.entries(LISTS)) {
    const list = s[k];
    if (!Array.isArray(list) || list.length > MOST) return false;
    for (const x of list as Record<string, unknown>[]) if (!x || typeof x !== 'object' || !Object.entries(fields).every(([f, most]) => number(x[f], most))) return false;
  }
  if (!s.mines.every((m) => Number.isInteger(m.on) && m.on >= -1) || ![...s.seekers, ...s.comets].every((k) => text(k.target)) || !s.gave!.every((g) => text(g.to))) return false;
  if (track && (r.gate >= track.gates.length || [r.on, ...s.mines.map((m) => m.on)].some((on) => on >= track.movers.length) || s.boxes.length !== track.boxes.length || s.enemies.length !== track.enemies.length)) return false;
  if (!Number.isInteger(s.tick) || ![s.tick, s.start, s.end, s.bolt, s.next].every((n) => number(n, 1e9))) return false;
  return s.solo === true && (s.phase === 'countdown' || s.phase === 'race' || s.phase === 'done');
}

/**
 * The runner kind of the world: `race()` is the race being run (the same setup on every screen,
 * set before `world.match`). One `RaceSim` per race steps any runner's state.
 */
export function runnerKind(race: () => RaceSetup | null): OwnKind<RaceState, number> {
  let cached: { setup: RaceSetup; sim: RaceSim } | null = null;
  const sim = (): RaceSim => {
    const setup = race();
    if (!setup) throw new Error('Platform Race: no race is on');
    if (cached?.setup !== setup) cached = { setup, sim: new RaceSim(setup) };
    return cached.sim;
  };
  // The race's clock is everyone's: on a device that slept (a tab left for a while) its runner stood
  // still, and the race went on.
  const at = (state: RaceState, tick: number): RaceSim => {
    const s = sim();
    s.restore(state);
    s.state.tick = tick - 1;
    return s;
  };
  return own<RaceState, number>({
    idle: 0,
    spawn: (thing) => soloStart(race()!, runnerOf(thing)),
    step: (state, input, ctx) => {
      const s = at(state, ctx.tick);
      s.step({ [state.order[0]!]: input });
      return s.state;
    },
    affect: (state, action, ctx) => {
      const s = at(state, ctx.tick);
      s.apply(action.name, action.data, action.by, action.by === ctx.owner);
      return s.state;
    },
    // (No `echo` of its own: a runner whose signal drops brakes and stands where it is on the others'
    // screens, as its player's does if its phone was locked. A bot runs on: its buttons come from its state.)
    isInput,
    isState: (v): v is RaceState => isRace(v, race() ? sim().track : undefined),
    smooth: 120,
    // A fall back to a checkpoint, a passage or a swap: drawn at once, not slid across the screen.
    snap: (a, b) => {
      const ra = a.runners[a.order[0]!], rb = b.runners[b.order[0]!];
      return !ra || !rb || Math.abs(ra.x - rb.x) > 160 || Math.abs(ra.y - rb.y) > 160;
    },
  });
}

/** Something one screen sends because of what it saw: to a thing of a player (`thing`: '' or a bot's name). */
export interface Contact {
  /** To this screen's own thing (it decided it). */
  self: boolean;
  player: string;
  thing: string;
  action: string;
  data: Record<string, unknown>;
}

/** What a screen has already handled for one of its runners: blasts, coins asked for and given, aimed items. */
export class ContactMemo {
  /** `since`: the tick its runner began to run on this screen (a bot taken over, a player who is back): what came before was handled then. */
  constructor(readonly since = 0) {}
  readonly done = new Set<string>();
  /** Since which tick it has been pressed against each other runner, and the last tick it was. */
  readonly pressed = new Map<string, { from: number; last: number }>();
}

/**
 * Two runners pressed together push each other this many ticks; then they go through each other until
 * they have been apart for `APART`. So nobody blocks the way (a runner that stands still at the mouth of
 * a tunnel), and two side by side, each seen a little ahead on the other's screen, do not hold each other back.
 */
const PRESSED = 40;
const APART = 30;

/** Another runner as this screen sees it. */
export interface Seen {
  thing: string;
  owner: string;
  name: string;
  state: RaceState;
  /** Its signal dropped, or its player is not looking: it stands about where it was. */
  echo?: boolean;
}

/**
 * What happens to this screen's runner `mine` (a thing of `owner` named `name`) because of the
 * others, as this screen sees them, and the items it used that need them. Pure: the same views give
 * the same contacts. Nobody bumps into an Echo, stands on it or swaps with it: its runner is not
 * there, and no other screen would see why this one moved.
 */
export function contacts(
  me: { thing: string; owner: string; name: string; state: RaceState },
  others: readonly Seen[],
  order: readonly string[],
  memo: ContactMemo,
): Contact[] {
  const out: Contact[] = [];
  const s = me.state;
  const id = s.order[0]!;
  const r = s.runners[id]!;
  const { w, h } = BODIES[r.body];
  const self = (action: string, data: Record<string, unknown>) => out.push({ self: true, player: me.owner, thing: me.name, action, data });
  const to = (o: Seen, action: string, data: Record<string, unknown>) => out.push({ self: false, player: o.owner, thing: o.name, action, data });
  if (s.phase !== 'race') return out;
  const byRunner = new Map(others.map((o) => [o.state.order[0]!, o]));

  // Items this runner used that need the others: aimed from the order as this screen sees it.
  const racing = order.filter((p) => p === id || (byRunner.get(p)?.state.runners[p]?.finish ?? 0) < 0);
  const ahead = racing.slice(0, racing.indexOf(id));
  let swapped = false;
  for (const c of s.casts ?? []) {
    const key = `c${c.n}`;
    if (c.tick < memo.since || memo.done.has(key)) continue;
    memo.done.add(key);
    const just = byRunner.get(ahead.at(-1) ?? '');
    if (c.item === 'bolt') for (const p of ahead) {
      const o = byRunner.get(p);
      if (o) to(o, 'bolt', {});
    }
    if (c.item === 'comet') {
      const leader = byRunner.get(racing.find((p) => p !== id) ?? '');
      if (leader) to(leader, 'comet', { at: c.tick + COMET_DELAY });
    }
    if (c.item === 'seeker') {
      if (!just) self('aim', { n: c.n, target: '' }); // the leader's flies straight on
      else {
        self('aim', { n: c.n, target: just.state.order[0], hit: c.tick + SEEKER_FLIGHT });
        to(just, 'seeker', { at: c.tick + SEEKER_FLIGHT });
      }
    }
    const near = byRunner.get(ahead.filter((p) => !byRunner.get(p)?.echo).at(-1) ?? '');
    if (c.item === 'swap' && near) {
      const o = near.state.runners[near.state.order[0]!]!;
      if (o.respawn > 0 || o.pipe > 0 || r.respawn > 0 || r.pipe > 0) continue;
      const b = BODIES[o.body];
      const of = (x: Runner, wd: number, ht: number) => ({ x: x.x + wd / 2, y: x.y + ht, vx: x.vx, vy: x.vy, gate: x.gate, on: x.on, launch: x.launch, coyote: x.coyote, ground: x.ground, bounce: x.bounce });
      self('swap', of(o, b.w, b.h));
      to(near, 'swap', of(r, w, h));
      swapped = true;
    }
  }

  // Credited coins: someone this runner asked gave it one.
  for (const o of others) {
    for (const g of o.state.gave ?? []) {
      const key = `g${o.thing}:${g.n}`;
      if (g.to === me.thing && g.tick >= memo.since && !memo.done.has(key)) {
        memo.done.add(key);
        self('coin', {});
      }
    }
  }

  // (After a swap it is not here any more: what it touches is looked at where it is, next tick.)
  if (swapped || r.respawn > 0 || r.pipe > 0 || r.finish >= 0) return out;
  const cx = r.x + w / 2;
  for (const o of others) {
    const os = o.state;
    const oid = os.order[0]!;
    // Fireballs and the leader's seekers that reach this runner: hit, and gone for everyone.
    for (const f of os.fireballs) {
      const key = `f${o.thing}:${f.n}`;
      if (r.safe === 0 && !memo.done.has(key) && overlap(r.x, r.y, w, h, f.x - 15, f.y - 15, 30, 30)) {
        memo.done.add(key);
        self('hit', { kind: 'fireball', vx: Math.sign(f.vx) * 6 });
        to(o, 'gone', { what: 'fireball', n: f.n });
      }
    }
    for (const k of os.seekers) {
      const key = `s${o.thing}:${k.n}`;
      if (k.target === '' && !memo.done.has(key) && overlap(r.x, r.y, w, h, k.x - 20, k.y - 20, 40, 40)) {
        memo.done.add(key);
        self('hit', { kind: 'seeker', vx: Math.sign(cx - k.x) * 8 || 8, vy: -16 });
        to(o, 'gone', { what: 'seeker', n: k.n });
      }
    }
    // A mine this runner comes close to goes off (its blast reaches it), and someone else's blast.
    for (const m of os.mines) {
      const key = `b${o.thing}:${m.n}`;
      if (m.falling || os.tick < m.armed || memo.done.has(key)) continue;
      if (reach(m, r.x, r.y, w, h) <= MINE_TRIGGER) {
        memo.done.add(key);
        to(o, 'boom', { n: m.n });
        self('hit', { kind: 'mine', vx: cx < m.x ? -8 : 8, vy: -24 });
      }
    }
    for (const b of os.blasts) {
      const key = `b${o.thing}:${b.n}`;
      if (!memo.done.has(key) && os.tick - b.at < 10 && reach(b, r.x, r.y, w, h) <= MINE_BLAST) {
        memo.done.add(key);
        self('hit', { kind: 'mine', vx: cx < b.x ? -8 : 8, vy: -24 });
      }
    }
    // A coin someone dropped: asked from its owner (the first to ask gets it).
    if (r.stun === 0)
      for (const c of os.loose) {
        const key = `t${o.thing}:${c.n}`;
        if (!memo.done.has(key) && overlap(r.x, r.y, w, h, c.x - 25, c.y - 25, 50, 50)) {
          memo.done.add(key);
          to(o, 'take', { n: c.n, to: me.thing });
        }
      }
    // Pushes: the lighter runner moves more; landing on someone's head stands you on it.
    const p = os.runners[oid];
    if (!p || p.respawn > 0 || p.pipe > 0 || p.finish >= 0) continue;
    const B = BODIES[p.body];
    const A = BODIES[r.body];
    const ox = Math.min(r.x + A.w, p.x + B.w) - Math.max(r.x, p.x);
    const oy = Math.min(r.y + A.h, p.y + B.h) - Math.max(r.y, p.y);
    if (ox <= 0 || oy <= 0) continue;
    const held = memo.pressed.get(o.thing), touch = held && s.tick - held.last <= APART ? held : { from: s.tick, last: s.tick };
    if (o.echo) {
      // (Through it, and through its runner too if it is back while they are in one place.)
      memo.pressed.set(o.thing, { from: s.tick - PRESSED - 1, last: s.tick });
      continue;
    }
    if (oy < ox) {
      if (r.y + A.h / 2 < p.y + B.h / 2 && r.vy >= 0) self('push', { y: p.y - A.h });
      continue;
    }
    touch.last = s.tick;
    memo.pressed.set(o.thing, touch);
    if (s.tick - touch.from > PRESSED) continue;
    const left = r.x * 2 + A.w < p.x * 2 + B.w || (r.x * 2 + A.w === p.x * 2 + B.w && id < oid);
    const [L, R] = left ? [A, B] : [B, A];
    const total = L.weight + R.weight;
    const moveL = Math.floor((ox * R.weight) / total);
    const closing = left ? r.vx - p.vx : p.vx - r.vx;
    const dvx = closing > 0 ? (left ? -Math.trunc((closing * R.weight) / total) : Math.trunc((closing * L.weight) / total)) : 0;
    const dx = left ? -moveL : ox - moveL;
    if (dx || dvx) self('push', { dx, dvx });
  }
  return out;
}

/** From a point on the ground to the nearest point of a runner's box, in whole units. */
function reach(m: { x: number; y: number }, x: number, y: number, w: number, h: number): number {
  const dx = Math.max(x - m.x, 0, m.x - (x + w));
  const dy = Math.max(y - m.y, 0, m.y - (y + h));
  return Math.floor(Math.sqrt(dx * dx + dy * dy));
}

/**
 * The whole race from every runner's own race: the runners; the boxes, creatures and crates of
 * this screen's runner (`me`); what everyone dropped or threw. `gone`: runners who left, as they
 * last were. When the race ends is `ending`'s, not this.
 */
export function compose(
  me: string,
  views: Iterable<{ id: string; state: RaceState }>,
  gone: ReadonlyMap<string, RaceState>,
  hidden: ReadonlySet<string> = new Set(),
): RaceState | null {
  const all = [...views].map((v) => ({ thing: v.id, state: v.state }));
  const mine = all.find((v) => v.thing === me)?.state ?? all[0]?.state ?? [...gone.values()][0];
  if (!mine) return null;
  const runners: Record<string, Runner> = Object.create(null) as Record<string, Runner>;
  const out: RaceState = {
    ...mine,
    solo: false,
    phase: mine.phase === 'countdown' ? 'countdown' : 'race',
    firstFinish: -1,
    closeAt: -1,
    end: -1,
    order: [],
    runners,
    mines: [],
    blasts: [],
    fireballs: [],
    seekers: [],
    comets: [],
    loose: [],
    puffs: [],
    bolt: -1,
  };
  for (const [id, s] of gone) if (!all.some((v) => v.state.order[0] === id)) runners[id] = { ...s.runners[id]!, gone: true };
  for (const { thing, state: s } of all) {
    const id = s.order[0]!;
    runners[id] = s.runners[id]!;
    out.mines.push(...s.mines);
    out.blasts.push(...s.blasts);
    out.fireballs.push(...s.fireballs);
    out.comets.push(...s.comets);
    out.puffs.push(...s.puffs);
    out.loose.push(...s.loose.filter((c) => !hidden.has(`t${thing}:${c.n}`)));
    out.bolt = Math.max(out.bolt, s.bolt);
    out.seekers.push(...s.seekers);
  }
  out.order = Object.keys(runners).sort();
  // Seekers aimed at someone: drawn flying from where they were thrown to their target.
  out.seekers = out.seekers.map((k) => {
    const t = runners[k.target];
    if (!t || k.launch === undefined || k.hit === undefined) return k;
    const b = BODIES[t.body];
    const f = Math.min(1, Math.max(0, (out.tick - k.launch) / Math.max(1, k.hit - k.launch)));
    return { ...k, x: Math.round(k.x + (t.x + b.w / 2 - k.x) * f), y: Math.round(k.y + (t.y + b.h / 3 - k.y) * f) };
  });
  return out;
}

/** When the race ends, the same on every screen. */
export interface Ending {
  firstFinish: number;
  /** When the last call runs out (-1: not yet known). */
  closeAt: number;
  /** The race's last tick: the last call, or the moment every person finished (-1: not yet). */
  end: number;
  /** Every runner still in it has finished or stopped at `end`: the results can be shown. */
  over: boolean;
}

/**
 * When the race ends, worked out from what every runner's own screen sent (`known`: the runners as
 * their owners last had them), so every screen gets the same answer: the last call once the podium
 * is complete (or a minute after the first finisher), or as soon as every person has finished
 * (nobody waits for a bot). It is over when each runner still in it has finished or has stopped at
 * the end on its own screen (`stopped`); a runner whose signal is gone (`silent`) is not waited for
 * more than 3 seconds.
 */
export function ending(known: RaceState, bots: ReadonlySet<string>, stopped: ReadonlySet<string>, silent: ReadonlySet<string>, tick: number): Ending {
  const r = known.runners;
  const all = inRace(known);
  const finishes = all.map((id) => r[id]!.finish).filter((f) => f >= 0).sort((a, b) => a - b);
  const firstFinish = finishes[0] ?? -1;
  const podium = Math.max(1, Math.min(PODIUM, all.length - 1));
  const closeAt = firstFinish < 0 ? -1 : Math.min(finishes.length >= podium ? finishes[podium - 1]! : Infinity, firstFinish + LAST_CALL_AT) + LAST_CALL;
  const people = all.filter((id) => !bots.has(id));
  let end = closeAt;
  if (people.length && people.every((id) => r[id]!.finish >= 0)) {
    const last = Math.max(...people.map((id) => r[id]!.finish));
    end = end < 0 ? last : Math.min(end, last);
  }
  const over = end >= 0 && all.every((id) => r[id]!.finish >= 0 || stopped.has(id) || (silent.has(id) && tick > end + 3 * HZ));
  return { firstFinish, closeAt, end, over };
}

/** This runner's place and how many race, as this screen sees them (it goes with the input). */
export function placeOf(state: RaceState | null, id: string): { place: number; racers: number } {
  if (!state) return { place: 1, racers: 1 };
  return { place: Math.max(1, standings(state).indexOf(id) + 1), racers: inRace(state).length };
}

/** A runner as a screen shows it, for `onePerRunner`. */
interface Shown {
  owner: string;
  echo: boolean;
  away: boolean;
  state: RaceState;
}

/**
 * One view of each runner. A bot whose screen goes silent is taken over by another, so for a moment
 * two screens may run it: the one that is there counts, then the first of the race's `people`.
 */
export function onePerRunner<V extends Shown>(views: Iterable<V>, people: readonly string[]): V[] {
  const best = new Map<string, V>();
  const rank = (v: V) => (v.echo || v.away ? people.length : 0) + people.indexOf(v.owner);
  for (const v of views) {
    const id = v.state.order[0]!, was = best.get(id);
    if (!was || rank(v) < rank(was)) best.set(id, v);
  }
  return [...best.values()];
}

// ---- What a player who was away missed

/** A runner in brief: what the places and the results need. */
export type Brief = Pick<Runner, 'x' | 'y' | 'gate' | 'finish' | 'over' | 'coins'> & { id: string; gone: boolean };

/** How a race goes, or how it ended, as a screen that did not miss any of it knows it. */
export interface Report {
  /** The race's last tick, once it is over (-1: still on). */
  end: number;
  runners: Brief[];
}

/** The report of a race that this screen has seen (`end`: its last tick if it is over here, else -1). */
export function reportOf(known: RaceState, end: number): Report {
  return {
    end,
    runners: known.order.map((id) => {
      const { x, y, gate, finish, over, coins, gone } = known.runners[id]!;
      return { id, x, y, gate, finish, over, coins, gone: !!gone };
    }),
  };
}

/** Checks a report from the network: a copy of it, or null if it is not one of this race (`tick`: now). */
export function readReport(v: unknown, setup: RaceSetup, tick: number): Report | null {
  const r = v as Report;
  if (!r || typeof r !== 'object' || !Array.isArray(r.runners) || r.runners.length !== setup.players.length) return null;
  const at = (t: unknown) => Number.isInteger(t) && (t as number) >= -1 && (t as number) <= tick + 5 * HZ;
  if (!at(r.end)) return null;
  const ids = new Set(setup.players.map((p) => p.id));
  const runners: Brief[] = [];
  for (const b of r.runners) {
    if (!b || typeof b !== 'object' || !ids.delete(b.id) || !at(b.finish) || typeof b.gone !== 'boolean') return null;
    for (const k of ['x', 'y', 'gate', 'over', 'coins'] as const) if (!Number.isFinite(b[k])) return null;
    if (!Number.isSafeInteger(b.coins) || b.coins < 0) return null;
    runners.push({ id: b.id, x: b.x, y: b.y, gate: b.gate, finish: b.finish, over: b.over, coins: b.coins, gone: b.gone });
  }
  return { end: r.end, runners };
}
