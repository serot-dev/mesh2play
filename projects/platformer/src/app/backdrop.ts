// Mesh2Play — developed by Serot.Dev — MIT License
// Behind the menus, a race goes on: three automatic runners (one of each body) on one of the
// circuits, with items. It shows what the game is before anyone presses a button.
import { BODY_IDS } from '../rules/bodies';
import { RaceSim } from '../rules/race';
import { autopilot } from '../rules/autopilot';
import { TRACKS } from '../tracks';
import { Painter, paletteColor, type Look } from './render';
import { TICK_MS } from './stage';

export class Backdrop {
  private readonly painter: Painter;
  private sim!: RaceSim;
  private looks = new Map<string, Look>();
  private prev = new Map<string, { x: number; y: number }>();
  private startedAt = 0;
  private ticks = 0;
  private round = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.painter = new Painter(canvas.getContext('2d')!);
    this.restart();
  }

  /** A new race on the next circuit. */
  private restart(): void {
    const track = TRACKS[this.round++ % TRACKS.length]!;
    const players = BODY_IDS.map((body, i) => ({ id: `r${i}`, body }));
    this.sim = new RaceSim({ track, players, seed: this.round });
    this.looks = new Map(players.map((p, i) => [p.id, { name: '', color: paletteColor(p.body, i % 3) }]));
    this.painter.reset();
    this.startedAt = performance.now();
    this.ticks = 0;
  }

  frame(now: number): void {
    if (
      !this.canvas.isConnected ||
      this.canvas.offsetParent === null ||
      getComputedStyle(this.canvas).visibility === 'hidden'
    ) {
      this.startedAt = now - this.ticks * TICK_MS; // paused while hidden
      return;
    }
    const s = this.sim.state;
    const due = Math.min(Math.floor((now - this.startedAt) / TICK_MS), this.ticks + 4);
    while (this.ticks < due) {
      this.prev = new Map(s.order.map((id) => [id, { x: s.runners[id]!.x, y: s.runners[id]!.y }]));
      this.sim.step(Object.fromEntries(s.order.map((id) => [id, autopilot(this.sim, id)])));
      this.ticks++;
    }
    if (s.phase === 'done' || s.firstFinish >= 0) return this.restart();
    this.painter.draw({
      sim: this.sim,
      me: 'r0',
      looks: this.looks,
      prev: this.prev,
      alpha: 1,
      settled: null,
      preview: true,
    });
  }
}
