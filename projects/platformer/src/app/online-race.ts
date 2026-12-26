// Mesh2Play — developed by Serot.Dev — MIT License
// One race on this screen, online: this player's runner (and the bots it added) run here at once;
// the others are predicted from what they send, and stand still if their signal drops. Every tick
// this screen works out what happens to its own runners because of the others (`contacts`) and sends
// it; every frame it puts the whole race together to draw it (`compose`). A screen that was away (a
// locked phone, no signal, the page closed) asks the others what it missed, so it never shows a
// result that is not the race's.
import type { ThingView, World, WorldShared } from 'mesh2play';
import { autopilot } from '../rules/autopilot';
import { compose, contacts, ending, onePerRunner, placeOf, readReport, reportOf, runnerOf, ContactMemo, type Ending, type Report, type Seen } from '../rules/online';
import { BUTTONS, HZ, RaceSim, soloStart, standings, withPlace, type RaceSetup, type RaceState } from '../rules/race';
import { WITNESSES, confirmed, type Claim, type ResultState } from '../rules/result';
import { isTrackId } from '../rules/room';
import { RunCheck, RunRecorder, Sightings, readLog, type RunLog } from '../rules/run';

/** The race the world's runner kind steps (set before each race's match starts). */
export interface RaceHolder {
  setup: RaceSetup | null;
  /** Whether a player is in the race still (the result's committee). */
  raced?: (player: string) => boolean;
  /** How the race before ended, for whoever was away when it did. */
  before?: { match: string; report: Report };
}

export interface OnlineRaceOptions {
  world: World;
  holder: RaceHolder;
  /** The match id, the same on every screen. */
  match: string;
  setup: RaceSetup;
  /** The hub's time of tick 0 (the countdown starts then on every screen). */
  start: number;
  /** This player runs in it (a player who arrived during the vote only watches). */
  runs: boolean;
  /** Bots this screen runs (the one that started the race). */
  bots: readonly string[];
  /** This player closed the game and is back: its runner, as the others last had it. */
  back?: RaceState;
}

/** Ticks a screen that was away waits for an answer or for somebody to come, and between its questions. */
const NOBODY = 15 * HZ;
const ASK = 2 * HZ;
/** Ticks at once that mean that the device slept. */
const SLEPT = HZ;
/** Ticks after the race in which a player who had left it is still shown how it ended, if it comes back. */
const RESULTS = 60 * HZ;
/** Ticks that a bot's screen may be silent before another takes the bot over. */
const ORPHAN = 3 * HZ;

/** Milliseconds of each frame spent checking the others' runs, once the race is over. */
const CHECK_MS = 4;

type RunnerView = ThingView<RaceState>;

export class OnlineRace {
  readonly setup: RaceSetup;
  /** A race to draw: its state is the whole race as this screen sees it. */
  readonly display: RaceSim;
  private readonly memo = new Map<string, ContactMemo>();
  /** Dropped coins this screen asked for: hidden here at once. */
  private readonly hidden = new Set<string>();
  /** Runners that left, as they last were (they stay in the results). */
  private readonly gone = new Map<string, RaceState>();
  private readonly last = new Map<string, RaceState>();
  private readonly botIds: ReadonlySet<string>;
  private composed: RaceState | null = null;
  private agreed: RaceState | null = null;
  private end: Ending = { firstFinish: -1, closeAt: -1, end: -1, over: false };
  private readonly offs: (() => void)[] = [];
  private ended = false;
  /** Steps the automatic runner's view of this player (the test page). */
  private readonly autoSim: RaceSim;
  /** For the rankings: this runner's log, what this screen saw of everyone, the logs of the others being checked, and what is said of them. */
  private readonly recorder = new RunRecorder();
  private readonly sightings = new Sightings();
  private readonly logs = new Map<string, RunLog>();
  private readonly checks = new Map<string, RunCheck>();
  private readonly result: WorldShared<ResultState, Claim> | null;
  private handedOver = false;
  /** The bots this screen runs now, and since when each of the others' has been without its screen. */
  private readonly bots: Set<string>;
  private readonly orphans = new Map<string, number>();
  private readonly people: readonly string[];
  /**
   * This screen was away for a part of the race: when it last asked how the race goes, whether its
   * device slept (or closed the page), and since when it is back `alone`, or with somebody to answer.
   */
  private missed: { asked: number; slept: boolean; alone: boolean; since: number } | null = null;
  private lastTick = 0;
  /** How the race ended while this screen was away, as the others said. */
  private told = false;
  /** Nobody was left to say how it ended. */
  private unknown = false;

  constructor(private readonly o: OnlineRaceOptions) {
    this.setup = o.setup;
    this.display = new RaceSim(o.setup);
    this.autoSim = new RaceSim(o.setup);
    this.botIds = new Set((o.setup.bots ?? []).map((b) => b.id));
    this.people = o.setup.players.map((p) => p.id).filter((id) => !this.botIds.has(id));
    this.bots = new Set(o.bots);
    o.holder.setup = o.setup;
    o.holder.raced = (p) => this.people.includes(p) && !this.gone.has(p);
    o.world.match(o.match, { start: o.start, spawn: o.runs && !o.back });
    if (o.back) {
      o.world.spawn('runner', '', o.back);
      this.miss(true);
    }
    for (const b of o.bots) o.world.spawn('runner', b, soloStart(o.setup, b));
    // (The short circuit of the tests has no ranking.)
    this.result = isTrackId(o.setup.track.id) ? o.world.shared<ResultState, Claim>(`result:${o.match}`) : null;
    this.offs.push(
      o.world.on('affected', (a, kind, name) => {
        if (kind === 'runner' && !name) this.recorder.act(a.tick, a.name, a.data, a.by === this.me);
      }),
      o.world.on('tick', (t) => {
        if (this.lastTick ? t - this.lastTick > SLEPT : this.missed) this.miss(true);
        this.lastTick = t;
        if (o.runs) this.recorder.tick(t, (o.world.view<RaceState>('runner').get(this.me)?.input as number | undefined) ?? 0);
        this.react();
      }),
      o.world.on('message', (from, m) => this.receive(from, m)),
    );
    const offline = () => this.miss(false);
    globalThis.addEventListener?.('offline', offline);
    this.offs.push(() => globalThis.removeEventListener?.('offline', offline));
    this.update();
  }

  /** This player's runner id (its key). */
  get me(): string {
    return this.o.world.me;
  }

  /** The race as this screen sees it now, to draw (null before anything is known). */
  get state(): RaceState | null {
    return this.composed;
  }

  /**
   * The race as every screen agrees on it: each runner as its own screen last sent it. The results
   * come from this, so every screen shows the same times and places.
   */
  get known(): RaceState | null {
    return this.agreed;
  }

  /** This screen's buttons for the next ticks (with its place, which the item boxes need). */
  input(buttons: number): void {
    if (!this.o.runs || this.ended) return;
    const { place, racers } = placeOf(this.composed, this.me);
    this.o.world.move(withPlace(buttons & BUTTONS, place, racers));
    for (const b of this.bots) {
      const p = placeOf(this.composed, b);
      this.o.world.move(withPlace(0, p.place, p.racers), 'runner', b);
    }
  }

  /** Runners standing still because their player is not there: it left its screen, or its signal dropped. */
  absent(): Map<string, 'away' | 'silent'> {
    const out = new Map<string, 'away' | 'silent'>();
    for (const v of this.views()) if (v.owner === v.state.order[0] && v.owner !== this.me && (v.away || v.echo)) out.set(v.owner, v.away ? 'away' : 'silent');
    return out;
  }

  /** This player closed the game in the middle of the race and came back. */
  get partly(): boolean {
    return !!this.o.back;
  }

  /** This screen was away, and asks the others what it missed. */
  get asking(): boolean {
    return !!this.missed && !this.ended;
  }

  /** It ended while this screen was away, and nobody was left to say how: there is no result to show. */
  get lost(): boolean {
    return this.unknown;
  }

  /**
   * A player of this race who closed the game is back: its runner, as it was, to go on with it (null:
   * it is not one of its people, or the race ended with it).
   */
  runnerFor(player: string): RaceState | null {
    if (player === this.me || !this.people.includes(player) || this.missed) return null;
    if (this.end.over && (!this.agreed?.runners[player]?.gone || this.o.world.tick - this.end.end > RESULTS)) return null;
    return this.gone.get(player) ?? this.last.get(player) ?? null;
  }

  /** What the automatic runner of the test page presses for this player. */
  auto(): number {
    const mine = this.o.world.view<RaceState>('runner').get(this.me)?.state;
    if (!mine) return 0;
    this.autoSim.restore(mine);
    return autopilot(this.autoSim, this.me);
  }

  /** Runs what is due and puts the race together for this frame. */
  frame(): RaceState | null {
    this.o.world.frame();
    this.update();
    if (this.end.over && !this.unknown) this.confirm();
    return this.composed;
  }

  /** Whether this runner's time counts for the rankings: two of the others confirmed it (null: it cannot). */
  get ranked(): boolean | null {
    const time = this.agreed?.runners[this.me]?.finish ?? -1;
    if (!this.result || time < 0 || this.people.length <= WITNESSES || this.partly) return null;
    return confirmed(this.result.state, { who: this.me, track: this.setup.track.id, time: time - this.agreed!.start });
  }

  /** Leaves the race (the pause menu, the room): the others drop this runner at once. */
  leave(): void {
    this.dispose();
    this.o.world.match(`${this.o.match}:left`, { spawn: false });
  }

  dispose(): void {
    if (this.end.over && !this.unknown && this.agreed) this.o.holder.before = { match: this.o.match, report: reportOf(this.agreed, this.end.end) };
    this.ended = true;
    for (const off of this.offs.splice(0)) off();
    // (What was agreed a moment ago is still signed and sent.)
    this.result?.close();
  }

  // ---- The rankings: each screen runs the others' races again, once this one is over

  private receive(from: string, raw: unknown): void {
    const m = raw as { t?: unknown; match?: unknown; log?: unknown; report?: unknown };
    if (m?.t === 'pf.how') return this.tell(from, m.match);
    if (m?.t === 'pf.known' && m.match === this.o.match && this.missed && this.people.includes(from)) return this.learn(readReport(m.report, this.setup, this.o.world.tick));
    if (m?.t !== 'pf.run' || m.match !== this.o.match || this.logs.has(from) || !this.people.includes(from)) return;
    const log = readLog(m.log);
    if (log) this.logs.set(from, log);
  }

  /** The race is over: hands this runner's log over, and checks the others' a little each frame. */
  private confirm(): void {
    const { result } = this, { world, match, runs } = this.o, known = this.agreed!;
    // (Who closed the game in the middle has not the whole race: neither its own, nor what it saw.)
    if (!result || this.people.length <= WITNESSES || this.partly) return;
    if (!this.handedOver) {
      this.handedOver = true;
      if (runs && known.runners[this.me]!.finish >= 0) for (const p of this.people) if (p !== this.me) world.send({ t: 'pf.run', match, log: this.recorder.log }, p);
    }
    const until = performance.now() + CHECK_MS;
    for (const [who, log] of this.logs) {
      if (!this.checks.has(who)) this.checks.set(who, new RunCheck(this.setup, who, log, this.sightings, this.gone.size));
      const check = this.checks.get(who)!;
      if (check.result) continue;
      const found = check.run(() => performance.now() < until);
      if (!found) return; // goes on next frame
      if (!('time' in found)) continue;
      result.act('saw', { who, track: this.setup.track.id, time: found.time });
      if (standings(known)[0] === who) result.act('saw', { who, track: this.setup.track.id });
    }
  }

  // ---- What this screen missed while it was away

  /** This screen was out of the race (`slept`: its device, or the page was closed): it asks the others what it missed. */
  private miss(slept: boolean): void {
    if (this.end.over || !this.o.runs) return;
    this.missed = { asked: -Infinity, slept: slept || !!this.missed?.slept, alone: true, since: this.o.world.tick };
  }

  /** Another player asks how a race goes: this one, or the one before (if this screen saw it whole). */
  private tell(to: string, match: unknown): void {
    const { before } = this.o.holder;
    const report =
      match === this.o.match ? (this.agreed && !this.missed && !this.unknown ? reportOf(this.agreed, this.end.over ? this.end.end : -1) : null)
      : before && before.match === match ? before.report
      : null;
    if (report) this.o.world.send({ t: 'pf.known', match, report }, to);
  }

  /** What the others say of the part of the race that this screen missed. */
  private learn(report: Report | null): void {
    if (!report || !this.missed || !this.agreed || !this.composed) return;
    const { me } = this;
    if (report.end >= 0) {
      // It is over: the results are theirs, with this runner's own finish if it was in time.
      const own = this.agreed.runners[me]!;
      const finishes = report.runners.map((b) => b.finish).filter((f) => f >= 0);
      for (const s of [this.composed, this.agreed]) {
        s.runners = Object.fromEntries(report.runners.map((b) => [b.id, b.id === me && own.finish >= 0 && own.finish <= report.end ? own : { ...(s.runners[b.id] ?? this.start(b.id)), ...b }]));
        s.order = Object.keys(s.runners).sort();
        s.firstFinish = finishes.length ? Math.min(...finishes) : -1;
        s.closeAt = s.end = report.end;
        s.phase = 'done';
      }
      this.end = { firstFinish: this.agreed.firstFinish, closeAt: report.end, end: report.end, over: true };
      this.told = true;
      this.missed = null;
      return;
    }
    // Still on: those this screen does not see are as they say. If they see somebody it does not, it asks again.
    const seen = new Set(this.views().map((v) => v.state.order[0]!));
    let all = true;
    for (const b of report.runners) {
      if (seen.has(b.id)) continue;
      const s = this.gone.get(b.id) ?? soloStart(this.setup, b.id);
      this.gone.set(b.id, { ...s, runners: { [b.id]: { ...s.runners[b.id]!, ...b } } });
      all &&= b.gone;
    }
    if (all) this.missed = null;
    else this.missed.since = this.o.world.tick;
  }

  /** A runner as it was at the start (one that this screen never saw). */
  private start(id: string): RaceState['runners'][string] {
    return soloStart(this.setup, id).runners[id]!;
  }

  /**
   * This screen was away and does not know yet what it missed: it asks, and the race is not over here
   * until somebody answers. With nobody left to ask, there is no result.
   */
  private ask(views: readonly RunnerView[]): void {
    const missed = this.missed!, { world } = this.o, { tick } = world;
    const alone = !views.some((v) => v.owner !== this.me && !v.echo);
    if (alone !== missed.alone || globalThis.navigator?.onLine === false) Object.assign(missed, { alone, since: tick });
    if (tick - missed.asked >= ASK) {
      missed.asked = tick;
      world.send({ t: 'pf.how', match: this.o.match });
    }
    const late = tick - missed.since > NOBODY;
    if (late && !alone) this.missed = null; // they were away too
    else if (late && (missed.slept || this.end.over)) {
      this.unknown = true;
      this.missed = null;
      this.end = { ...this.end, end: tick, over: true };
    } else this.end = { ...this.end, over: false };
  }

  // ---- The race of every runner, put together

  /** Every runner in the race, once each. */
  private views(): RunnerView[] {
    return onePerRunner(this.o.world.view<RaceState>('runner').values(), this.people);
  }

  private update(): void {
    if (this.told || this.unknown) return; // as it ended
    const { world } = this.o, views = this.views();
    const now = new Set<string>();
    for (const v of views) {
      const id = v.state.order[0]!;
      now.add(id);
      this.last.set(id, v.last);
      this.sightings.see(id, v.lastTick, v.last, world.tick);
      if (v.echo) this.sightings.guess(id, world.tick, v.exact);
    }
    // A runner that disappeared left on purpose (or was kicked): it keeps its last state, marked gone.
    for (const [id, s] of this.last) if (!now.has(id) && !this.gone.has(id)) this.gone.set(id, s);
    for (const id of now) this.gone.delete(id);
    const shown = compose(this.me, views.map((v) => ({ id: v.id, state: v.state })), this.gone, this.hidden);
    const known = compose(this.me, views.map((v) => ({ id: v.id, state: v.last })), this.gone, this.hidden);
    if (!shown || !known) return;
    const stopped = new Set(views.filter((v) => v.last.phase === 'done').map((v) => v.last.order[0]!));
    const silent = new Set(views.filter((v) => v.echo).map((v) => v.state.order[0]!));
    this.end = ending(known, this.botIds, stopped, silent, known.tick);
    // Everybody silent at once: it is this screen that lost the signal.
    const others = views.filter((v) => v.owner !== this.me && v.owner === v.state.order[0]);
    if (!this.missed && others.length > 1 && others.every((v) => v.echo && !v.away)) this.miss(false);
    if (this.missed) this.ask(views);
    for (const s of [shown, known]) {
      s.firstFinish = this.end.firstFinish;
      s.closeAt = this.end.closeAt;
      // (Someone who was away may have gone on to the line once the race was over.)
      if (this.end.end >= 0) for (const [id, r] of Object.entries(s.runners)) if (r.finish > this.end.end) s.runners[id] = { ...r, finish: -1 };
      if (this.end.over) {
        s.phase = 'done';
        s.end = this.end.end;
      }
    }
    this.composed = shown;
    this.agreed = known;
    this.display.state = shown;
  }

  /**
   * The bots go on without the screen that ran them (it left, was locked or lost its signal): the
   * first of the people who are there takes them over where they are.
   */
  private keepBots(views: readonly RunnerView[]): void {
    const { world, runs } = this.o;
    if (!runs || this.end.over || this.missed) return;
    const there = new Set(views.filter((v) => v.owner === v.state.order[0] && !v.echo && !v.away).map((v) => v.owner));
    const first = this.people.find((p) => there.has(p)) === this.me;
    for (const id of this.botIds) {
      const v = views.find((x) => x.state.order[0] === id), state = v?.exact ?? this.last.get(id);
      if (this.bots.has(id)) {
        if (!v || v.owner === this.me) continue;
        world.despawn('runner', id); // another screen runs it, and comes first
        this.bots.delete(id);
      } else if (v && !v.echo && !v.away) this.orphans.delete(id);
      else {
        const since = this.orphans.get(id) ?? world.tick;
        this.orphans.set(id, since);
        if (!first || !state || (v && world.tick - since < ORPHAN)) continue;
        this.orphans.delete(id);
        this.bots.add(id);
        world.spawn('runner', id, state);
      }
    }
  }

  /** After each tick of this screen: what happens to its runners because of the others. */
  private react(): void {
    const { world } = this.o;
    const views = this.views();
    this.update();
    this.keepBots(views);
    const order = this.composed ? standings(this.composed).filter((p) => !this.composed!.runners[p]!.gone) : [];
    // (As they are, not as they are drawn: a smoothed position is between two, and no rule takes it.)
    // One whose player is not there goes through everyone, and everyone through it, on both screens alike.
    const others = (own: RunnerView): Seen[] =>
      views.filter((v) => v.id !== own.id).map((v) => ({ thing: v.id, owner: v.owner, name: v.name, state: v.exact, echo: v.echo || v.away || own.away }));
    for (const v of views) {
      if (v.owner !== world.me) continue; // only this screen's own runners
      let memo = this.memo.get(v.id);
      if (!memo) this.memo.set(v.id, (memo = new ContactMemo(v.state.tick)));
      // The race is over for everyone: this runner stops where it is (once), so every screen ranks it alike.
      const r = v.state.runners[v.state.order[0]!]!;
      if (this.end.end >= 0 && v.state.phase === 'race' && v.state.tick >= this.end.end && r.finish < 0 && !memo.done.has('end')) {
        memo.done.add('end');
        world.affect(world.me, 'end', {}, 'runner', v.name);
      }
      for (const c of contacts({ thing: v.id, owner: v.owner, name: v.name, state: v.state }, others(v), order, memo)) {
        if (c.action === 'take') this.hidden.add(`t${views.find((x) => x.owner === c.player && x.name === c.thing)?.id ?? ''}:${String(c.data.n)}`);
        world.affect(c.self ? world.me : c.player, c.action, c.data, 'runner', c.thing);
      }
    }
  }
}

export { runnerOf };
