// Mesh2Play — developed by Serot.Dev — MIT License
// A run checked by the others. A runner's race is run by its own screen, so a modified game could say
// any time. But a race is only its rules, its buttons and what the others did to it: when a runner
// finishes it hands over that log (`RunLog`), and each other screen runs it again (`RunCheck`). The
// run counts for the rankings if it gives, tick by tick, what that screen saw arrive while they raced
// (`Sightings`), and if nobody pushed it or swapped with it but runners who were there. A run that is
// not confirmed only stays out of the rankings: nobody is called a cheat for it.
import { bucketOf, NO_SWAP, type Bucket } from './items';
import { HZ, PLACE_SHIFT, RACERS_SHIFT, RaceSim, isInput, soloStart, type RaceSetup, type RaceState } from './race';

/**
 * Something that happened to a runner: ticks since the one before, and a push along the track (`dx`,
 * `dvx`), one that stood it on somebody's head (`y`), or any other action, its data and whether its own
 * screen decided it. (Pushes, one for each tick two runners touch, are nearly all of it.)
 */
type Act = [after: number, dx: number, dvx: number] | [after: number, y: number] | [after: number, name: string, data: unknown, self: boolean];

/** What a runner's own screen did in a race. Ticks are the race's, from 1. */
export interface RunLog {
  /** The buttons (with the place), each time they change: tick, input, tick, input… */
  inputs: number[];
  acts: Act[];
  /** Ticks that never ran there (a device that slept): the last before and the first after, in pairs. */
  gaps: number[];
}

/** Ticks a race can last (the last call comes long before), and actions a log may hold. */
const LONGEST = 20 * 60 * HZ;
const MOST_ACTS = 20_000;

/** Writes this screen's own log, as each tick runs. */
export class RunRecorder {
  readonly log: RunLog = { inputs: [], acts: [], gaps: [] };
  private last = 0;
  private acted = 0;
  private input = -1;

  /** Something happened to the runner, just before tick `t` runs. */
  act(t: number, name: string, data: unknown, self: boolean): void {
    if (this.log.acts.length >= MOST_ACTS) return;
    const after = t - this.acted, p = data as { dx?: number; dvx?: number; y?: number };
    this.acted = t;
    this.log.acts.push(name !== 'push' || !self ? [after, name, data ?? null, self] : p.y === undefined ? [after, p.dx ?? 0, p.dvx ?? 0] : [after, p.y]);
  }

  /** Tick `t` ran with this input. */
  tick(t: number, input: number): void {
    if (t !== this.last + 1) this.log.gaps.push(this.last, t);
    this.last = t;
    if (input === this.input) return;
    this.input = input;
    this.log.inputs.push(t, input);
  }
}

/** Checks a log from the network: a copy of it, or null if it is not one. */
export function readLog(v: unknown): RunLog | null {
  const l = v as RunLog;
  if (!l || typeof l !== 'object' || !Array.isArray(l.inputs) || !Array.isArray(l.acts) || !Array.isArray(l.gaps)) return null;
  if (l.inputs.length % 2 || l.gaps.length % 2 || l.inputs.length > 2 * LONGEST || l.gaps.length > LONGEST || l.acts.length > MOST_ACTS) return null;
  const tick = (t: unknown, from: number) => Number.isInteger(t) && (t as number) >= from && (t as number) <= LONGEST;
  for (let i = 0; i < l.inputs.length; i += 2) if (!tick(l.inputs[i], i ? l.inputs[i - 2]! + 1 : 1) || !isInput(l.inputs[i + 1])) return null;
  for (let i = 0; i < l.gaps.length; i += 2) if (!tick(l.gaps[i], i ? l.gaps[i - 1]! : 0) || !tick(l.gaps[i + 1], l.gaps[i]! + 1)) return null;
  let at = 0;
  for (const a of l.acts as unknown[]) {
    if (!Array.isArray(a) || !Number.isInteger(a[0]) || a[0] < 0 || (at += a[0] as number) > LONGEST || at < 1) return null;
    const push = (a.length === 2 || a.length === 3) && a.every((n) => Number.isSafeInteger(n));
    if (!push && !(a.length === 4 && typeof a[1] === 'string' && typeof a[3] === 'boolean')) return null;
  }
  return { inputs: [...l.inputs], acts: [...l.acts], gaps: [...l.gaps] };
}

/** Where a runner was at a tick, as its own screen said (`finish`: the tick it finished, or -1). */
interface Sighting {
  t: number;
  x: number;
  y: number;
  gate: number;
  finish: number;
}

/** What this screen saw of every runner while they raced: each state that came from its own screen. */
export class Sightings {
  private readonly of = new Map<string, Sighting[]>();
  /** Where this screen's Echo of a runner was while nothing arrived from it. */
  private readonly guessed = new Map<string, Sighting[]>();
  /** This screen's tick when it first saw each runner finished. */
  readonly finishedAt = new Map<string, number>();

  /** A runner's state at tick `t`, from its own screen (`now`: this screen's tick). */
  see(id: string, t: number, state: RaceState, now: number): void {
    const r = add(this.of, id, t, state);
    if (r && r.finish >= 0 && !this.finishedAt.has(id)) this.finishedAt.set(id, now);
  }

  /** A runner whose signal dropped, as its Echo is here at tick `t`: about where the others show it. */
  guess(id: string, t: number, state: RaceState): void {
    add(this.guessed, id, t, state);
  }

  list(id: string): readonly Sighting[] {
    return this.of.get(id) ?? [];
  }

  /** Where each of the others was, between two ticks (and the last time before). */
  *around(id: string, from: number, to: number): Iterable<readonly Sighting[]> {
    for (const [other, list] of this.of) if (other !== id) yield [...between(list, from, to), ...between(this.guessed.get(other) ?? [], from, to)];
  }
}

/** Notes a runner's state, if it is a newer one. */
function add(to: Map<string, Sighting[]>, id: string, t: number, state: RaceState): Sighting | null {
  const list = to.get(id) ?? [], r = state.runners[id];
  if (!r || t <= (list.at(-1)?.t ?? 0)) return null;
  const s = { t, x: r.x, y: r.y, gate: r.gate, finish: r.finish };
  list.push(s);
  to.set(id, list);
  return s;
}

/** The sightings between two ticks, and the one before. */
function between(list: readonly Sighting[], from: number, to: number): readonly Sighting[] {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.t < from) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < list.length && list[end]!.t <= to) end++;
  return list.slice(Math.max(0, lo - 1), end);
}

/** Runners act on each other where a screen shows them, a little apart from where they are: this many ticks and units. */
const SEEN_TICKS = HZ;
const SEEN_REACH = 1000;
/** A runner has to be seen from the start, and its finish has to arrive this soon: a run worked out later is no run. */
const LATE = 5 * HZ;
/** What its screen told a runner of its place may be this many ticks old (it just swapped, or fell). */
const PLACE_TICKS = 15;
/** From the least that a box gives to the most. */
const BUCKETS: readonly Bucket[] = ['front', 'middle', 'back'];

/**
 * One runner's log run again on this screen, a little at a time (a race takes a phone some tenths of
 * a second): call `run` until it answers.
 */
export class RunCheck {
  private readonly sim: RaceSim;
  private readonly seen: readonly Sighting[];
  private t = 0;
  private input = 0;
  private i = 0;
  private a = 0;
  private g = 0;
  private s = 0;
  /** The tick of the action read last. */
  private acted = 0;
  private boxes = 0;
  /** Where it was in the last ticks. */
  private readonly recent: { x: number; gate: number }[] = [];
  /** Why it is not confirmed, or its time in ticks. */
  result: { time: number } | { no: string } | undefined;

  /** `gone`: how many runners left during the race. */
  constructor(private readonly setup: RaceSetup, private readonly id: string, private readonly log: RunLog, private readonly sightings: Sightings, private readonly gone = 0) {
    this.sim = new RaceSim({ ...setup, bots: [] });
    this.sim.state = soloStart(setup, id);
    this.seen = sightings.list(id);
    if (!this.seen.length || this.seen[0]!.t > this.sim.state.start + LATE) this.result = { no: 'not seen from the start' };
  }

  /** Runs ticks while `more()` (asked every few): the answer once there is one. */
  run(more: () => boolean): { time: number } | { no: string } | undefined {
    while (!this.result && more()) for (let k = 0; k < 30 && !this.result; k++) this.tick();
    return this.result;
  }

  private tick(): void {
    const { log, sim, id } = this;
    // The next tick that ran there (a device that slept skipped some: the race's clock went on).
    if (log.gaps[this.g] === this.t && this.g < log.gaps.length) {
      this.t = log.gaps[this.g + 1]!;
      this.g += 2;
    } else this.t++;
    const t = this.t;
    if (t > LONGEST) return this.no('it never finishes');
    sim.state.tick = t - 1;
    for (; this.a < log.acts.length && this.acted + log.acts[this.a]![0] <= t; this.a++) {
      const act = log.acts[this.a]!;
      this.acted += act[0];
      if (this.acted !== t) return this.no('an action in a tick that never ran');
      const [name, data, self] = act.length === 4 ? [act[1], act[2], act[3]] : ['push', act.length === 3 ? { dx: act[1], dvx: act[2] } : { y: act[1] }, true];
      if (!this.fair(name, data, t)) return this.no(`${name} from nobody at tick ${t}`);
      sim.apply(name, data, '', self);
    }
    if (log.inputs[this.i] === t) {
      this.input = log.inputs[this.i + 1]!;
      this.i += 2;
    }
    const { x, gate } = sim.state.runners[id]!;
    this.recent.push({ x, gate });
    if (this.recent.length > PLACE_TICKS) this.recent.shift();
    sim.step({ [id]: this.input });
    // It took a box: what was in it goes by the place that it said it had.
    const boxes = sim.state.boxes.reduce((n, b) => n + b, 0);
    if (boxes > this.boxes && !this.placed(t)) return this.no(`not in that place at tick ${t}`);
    this.boxes = boxes;
    const r = sim.state.runners[id]!;
    // What came from its screen at this tick, while they raced, is what its log gives.
    while (this.s < this.seen.length && this.seen[this.s]!.t < t) return this.no(`seen at tick ${this.seen[this.s]!.t}, which never ran`);
    const s = this.seen[this.s];
    if (s?.t === t) {
      this.s++;
      if (s.x !== r.x || s.y !== r.y || s.gate !== r.gate || s.finish !== r.finish) return this.no(`elsewhere at tick ${t}`);
    }
    if (r.finish < 0) return;
    // Finished: it has to have been said then, not worked out later.
    const heard = this.sightings.finishedAt.get(id);
    if (heard === undefined || heard - r.finish > LATE) return this.no('its finish came late');
    this.result = { time: r.finish - sim.state.start };
  }

  private no(why: string): void {
    this.result = { no: why };
  }

  /**
   * Whether an action could be. What it can do at most is in the rules (`RaceSim.apply`); here, that a
   * push or a swap that takes it forward had another runner there. The rest gives no advantage.
   */
  private fair(name: string, data: unknown, t: number): boolean {
    const d = (data && typeof data === 'object' ? data : {}) as Record<string, number>;
    const r = this.sim.state.runners[this.id]!;
    if (name === 'push') return ((d.dx ?? 0) <= 0 && (d.dvx ?? 0) <= 0 && d.y === undefined) || this.someone(t, r.x, r.y);
    // (Back is no gain, and nobody may have been seen there: two swaps in a row take a runner somewhere for an instant.)
    return name !== 'swap' || (d.x! <= r.x && d.gate! <= r.gate) || this.someone(t, d.x!, d.y!);
  }

  /** Whether this screen saw another runner near a point around tick `t` (or over it: one that falls is far down in a moment, and that is no gain). */
  private someone(t: number, x: number, y: number): boolean {
    for (const list of this.sightings.around(this.id, t - SEEN_TICKS, t + SEEN_TICKS))
      if (list.some((s) => Math.abs(s.x - x) <= SEEN_REACH && s.y - y <= SEEN_REACH)) return true;
    return false;
  }

  /**
   * Whether it may have been as far back as its input says: the further back, the more a box gives. (To
   * say that it is ahead of where it is gives less, so it needs no check.)
   */
  private placed(t: number): boolean {
    const place = (this.input >> PLACE_SHIFT) & 15, racers = (this.input >> RACERS_SHIFT) & 15, all = this.setup.players.length;
    const said = Math.max(1, place), back = (p: number, n: number) => BUCKETS.indexOf(bucketOf(p, n));
    const ahead = (s: Sighting) => this.recent.some((was) => s.finish >= 0 || s.gate > was.gate || (s.gate === was.gate && s.x > was.x));
    // Its own place after those who were ahead at times, and one more for what its screen saw late.
    let last = 2;
    for (const list of this.sightings.around(this.id, t - SEEN_TICKS, t + SEEN_TICKS)) if (list.some(ahead)) last++;
    for (let n = Math.max(1, all - this.gone); n <= all; n++) {
      const p = Math.min(n, last);
      if (back(p, n) >= back(said, Math.max(said, racers)) && (said <= NO_SWAP || p > NO_SWAP)) return true;
    }
    return false;
  }
}
