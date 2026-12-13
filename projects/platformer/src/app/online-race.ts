// Mesh2Play — developed by Serot.Dev — MIT License
// One race on this screen, online: this player's runner (and the bots it added) run here at once;
// the others are predicted from what they send, and keep running as Echoes if their signal drops.
// Every tick this screen works out what happens to its own runners because of the others
// (`contacts`) and sends it; every frame it puts the whole race together to draw it (`compose`).
import type { World } from 'mesh2play';
import { autopilot } from '../rules/autopilot';
import { compose, contacts, ending, placeOf, runnerOf, type ContactMemo, type Ending, type Seen } from '../rules/online';
import { BUTTONS, RaceSim, soloStart, standings, withPlace, type RaceSetup, type RaceState } from '../rules/race';

/** The race the world's runner kind steps (set before each race's match starts). */
export interface RaceHolder {
  setup: RaceSetup | null;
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
}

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

  constructor(private readonly o: OnlineRaceOptions) {
    this.setup = o.setup;
    this.display = new RaceSim(o.setup);
    this.autoSim = new RaceSim(o.setup);
    this.botIds = new Set((o.setup.bots ?? []).map((b) => b.id));
    o.holder.setup = o.setup;
    o.world.match(o.match, { start: o.start, spawn: o.runs });
    for (const b of o.bots) o.world.spawn('runner', b, soloStart(o.setup, b));
    this.offs.push(o.world.on('tick', () => this.react()));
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
    for (const b of this.o.bots) {
      const p = placeOf(this.composed, b);
      this.o.world.move(withPlace(0, p.place, p.racers), 'runner', b);
    }
  }

  /** Runners moving as Echoes on this screen now: their signal dropped, they race on as stand-ins. */
  echoes(): Set<string> {
    const out = new Set<string>();
    for (const v of this.o.world.view<RaceState>('runner').values()) if (v.echo) out.add(v.state.order[0]!);
    return out;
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
    return this.composed;
  }

  /** Leaves the race (the pause menu, the room): the others drop this runner at once. */
  leave(): void {
    this.dispose();
    this.o.world.match(`${this.o.match}:left`, { spawn: false });
  }

  dispose(): void {
    this.ended = true;
    for (const off of this.offs.splice(0)) off();
  }

  private update(): void {
    const views = [...this.o.world.view<RaceState>('runner').values()];
    const now = new Set<string>();
    for (const v of views) {
      const id = v.state.order[0]!;
      now.add(id);
      this.last.set(id, v.last);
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
    for (const s of [shown, known]) {
      s.firstFinish = this.end.firstFinish;
      s.closeAt = this.end.closeAt;
      if (this.end.over) {
        s.phase = 'done';
        s.end = this.end.end;
      }
    }
    this.composed = shown;
    this.agreed = known;
    this.display.state = shown;
  }

  /** After each tick of this screen: what happens to its runners because of the others. */
  private react(): void {
    const { world } = this.o;
    const views = [...world.view<RaceState>('runner').values()];
    this.update();
    const order = this.composed ? standings(this.composed).filter((p) => !this.composed!.runners[p]!.gone) : [];
    const others = (thing: string): Seen[] =>
      views.filter((v) => v.id !== thing).map((v) => ({ thing: v.id, owner: v.owner, name: v.name, state: v.state }));
    for (const v of views) {
      if (v.owner !== world.me) continue; // only this screen's own runners
      let memo = this.memo.get(v.id);
      if (!memo) this.memo.set(v.id, (memo = new Set()));
      // The race is over for everyone: this runner stops where it is (once), so every screen ranks it alike.
      const r = v.state.runners[v.state.order[0]!]!;
      if (this.end.end >= 0 && v.state.phase === 'race' && v.state.tick >= this.end.end && r.finish < 0 && !memo.has('end')) {
        memo.add('end');
        world.affect(world.me, 'end', {}, 'runner', v.name);
      }
      for (const c of contacts({ thing: v.id, owner: v.owner, name: v.name, state: v.state }, others(v.id), order, memo)) {
        if (c.action === 'take') this.hidden.add(`t${views.find((x) => x.owner === c.player && x.name === c.thing)?.id ?? ''}:${String(c.data.n)}`);
        world.affect(c.self ? world.me : c.player, c.action, c.data, 'runner', c.thing);
      }
    }
  }
}

export { runnerOf };
