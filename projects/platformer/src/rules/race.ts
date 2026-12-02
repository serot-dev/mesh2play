// Mesh2Play — developed by Serot.Dev — MIT License
// The race itself: a deterministic step(inputs) that every screen runs with the same inputs and
// gets the same result. Integers only, players in a fixed order, no clock, no Math.random: that is
// what lets rollback rewind and replay a few ticks and every screen agree.
import type { RollbackSim } from '@mesh2play/sync';
import { BODIES, type BodyId } from './bodies';
import { TILE, Track, type TrackData } from './track';

/** Ticks per second of the rules. */
export const HZ = 60;

/** Input bits, one per action (the order of `ACTIONS`). */
export const LEFT = 1;
export const RIGHT = 2;
export const JUMP = 4;
/**
 * Uses the first item carried. The inventory holds two in a queue: using the first moves the
 * second up, so no button is needed to choose between them.
 */
export const ACTION = 8;
/** The actions in bit order, for `ActionInput`. */
export const ACTIONS = ['left', 'right', 'jump', 'action'] as const;

/** Whether a value from the network is a valid input: a whole number using only our four bits. */
export const isInput = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < 16;

/** Units per tick² pulling down. */
const GRAVITY = 2;
const MAX_FALL = 36;
/** Speed gained per tick when running, lost per tick when letting go (on the ground / in the air). */
const ACCEL = 1;
const FRICTION_GROUND = 2;
const FRICTION_AIR = 1;
/** Releasing jump early caps the rise at this speed: a tap is a hop, holding is a full jump. */
const JUMP_CUT = -12;
/** A jump still works this many ticks after running off an edge, and a press this many ticks before landing counts. */
const COYOTE = 6;
const BUFFER = 6;
/** Ticks frozen at the checkpoint after a fall. */
const RESPAWN = 45;
/** Countdown before the start: 3 s. */
export const COUNTDOWN = 3 * HZ;
/** Once the first runner finishes, the rest have 15 s. */
export const AFTER_FIRST = 15 * HZ;
/** Speed the heavy runner needs to break crates. */
const SMASH_SPEED = 8;
/** Space between runners on the starting grid. */
const GRID_GAP = 90;

/** One runner. Position is the top-left corner of its hitbox, in world units. */
export interface Runner {
  body: BodyId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: boolean;
  /** Looking left (-1) or right (1), for drawing. */
  face: number;
  /** Index of the last gate passed (0 = start). */
  gate: number;
  /** Tick it crossed the finish (-1 = still racing), and how far past the line it was then (a tie-break). */
  finish: number;
  over: number;
  /** Ticks still frozen after a fall (0 = running). */
  respawn: number;
  coyote: number;
  buffer: number;
  jumpHeld: boolean;
  /** Falls so far, for the results. */
  falls: number;
}

/** Everything that changes during a race: what rollback saves and restores. */
export interface RaceState {
  tick: number;
  phase: 'countdown' | 'race' | 'done';
  /** Tick the race started (end of the countdown). */
  start: number;
  /** Tick the first runner finished (-1 = nobody yet). */
  firstFinish: number;
  /** Tick the race ended (-1 = still on). */
  end: number;
  /** Player ids, sorted: the order every screen processes them in. */
  order: string[];
  /** Crates broken so far, as tile indices (`y × width + x`), in the order they broke. */
  broken: number[];
  runners: Record<string, Runner>;
}

/** Who races, with which body. Every screen of a match must get the same setup. */
export interface RaceSetup {
  track: TrackData;
  players: { id: string; body: BodyId }[];
}

/** The race as a rollback simulation (`Netplay` drives it). */
export class RaceSim implements RollbackSim<RaceState, number> {
  readonly track: Track;
  state: RaceState;

  constructor(setup: RaceSetup) {
    this.track = new Track(setup.track);
    const order = setup.players.map((p) => p.id).sort();
    if (order.length === 0 || order.length > 8) throw new RangeError('RaceSim: 1 to 8 players');
    if (new Set(order).size !== order.length) throw new Error('RaceSim: player ids must be unique');
    const start = this.track.gates[0]!;
    const runners: Record<string, Runner> = Object.create(null) as Record<string, Runner>;
    order.forEach((id, slot) => {
      const body = BODIES[setup.players.find((p) => p.id === id)!.body];
      runners[id] = {
        body: body.id,
        // The grid goes back from the start line; the order is the sorted ids, the same everywhere.
        x: start.spawnX - body.w / 2 - slot * GRID_GAP,
        y: start.spawnY - body.h,
        vx: 0,
        vy: 0,
        ground: true,
        face: 1,
        gate: 0,
        finish: -1,
        over: 0,
        respawn: 0,
        coyote: 0,
        buffer: 0,
        jumpHeld: false,
        falls: 0,
      };
    });
    this.state = {
      tick: 0,
      phase: 'countdown',
      start: COUNTDOWN,
      firstFinish: -1,
      end: -1,
      order,
      runners,
      broken: [],
    };
  }

  snapshot(): RaceState {
    return structuredClone(this.state);
  }

  restore(state: RaceState): void {
    this.state = structuredClone(state);
  }

  step(inputs: Readonly<Record<string, number>>): void {
    const s = this.state;
    s.tick++;
    if (s.phase === 'done') return;
    if (s.phase === 'countdown') {
      // Holding jump through the countdown must not jump at the start: only a new press does.
      for (const id of s.order) s.runners[id]!.jumpHeld = ((inputs[id] ?? 0) & JUMP) !== 0;
      if (s.tick >= s.start) s.phase = 'race';
      return;
    }
    for (const id of s.order) this.run(s.runners[id]!, s.runners[id]!.finish >= 0 ? 0 : (inputs[id] ?? 0));
    this.pushes();
    for (const id of s.order) this.gates(s.runners[id]!);
    const all = s.order.every((id) => s.runners[id]!.finish >= 0);
    if (all || (s.firstFinish >= 0 && s.tick - s.firstFinish >= AFTER_FIRST)) {
      s.phase = 'done';
      s.end = s.tick;
    }
  }

  /** One runner's tick: running, jumping, gravity, walls and floors, hazards. */
  private run(r: Runner, input: number): void {
    if (r.respawn > 0) {
      r.respawn--;
      r.jumpHeld = (input & JUMP) !== 0;
      return;
    }
    const body = BODIES[r.body];
    const dir = (input & RIGHT ? 1 : 0) - (input & LEFT ? 1 : 0);
    const friction = r.ground ? FRICTION_GROUND : FRICTION_AIR;
    if (dir !== 0) {
      r.face = dir;
      // Turning around brakes first, then accelerates.
      r.vx += dir * (Math.sign(r.vx) === -dir ? ACCEL + friction : ACCEL);
    } else r.vx = r.vx > 0 ? Math.max(0, r.vx - friction) : Math.min(0, r.vx + friction);
    // Faster than the top speed (a push, sand): slow back down to it, without stopping dead.
    const top = r.ground && this.onSand(r) ? body.maxSpeed >> 1 : body.maxSpeed;
    if (r.vx > top) r.vx = Math.max(top, r.vx - friction);
    if (r.vx < -top) r.vx = Math.min(-top, r.vx + friction);

    const jump = (input & JUMP) !== 0;
    if (jump && !r.jumpHeld) r.buffer = BUFFER;
    r.jumpHeld = jump;
    r.coyote = r.ground ? COYOTE : Math.max(0, r.coyote - 1);
    if (r.buffer > 0 && r.coyote > 0) {
      r.vy = -body.jumpSpeed;
      r.buffer = 0;
      r.coyote = 0;
      r.ground = false;
    }
    r.buffer = Math.max(0, r.buffer - 1);
    if (!jump && r.vy < JUMP_CUT) r.vy = JUMP_CUT;
    r.vy = Math.min(MAX_FALL, r.vy + GRAVITY);

    this.moveX(r, r.vx);
    this.moveY(r, r.vy);
    if (this.inWater(r) || r.y > this.track.height + 2 * TILE) this.fall(r);
  }

  /** A tile nothing goes through right now: solid in the circuit and not a broken crate. */
  solidAt(tx: number, ty: number): boolean {
    if (!this.track.solid(tx, ty)) return false;
    return !(this.track.breakable(tx, ty) && this.state.broken.includes(ty * this.track.map.width + tx));
  }

  /** Moves sideways, stopping at walls. Speeds stay under one tile per tick, so nothing passes through one. */
  private moveX(r: Runner, dx: number, push = false): void {
    if (dx === 0) return;
    const { w, h } = BODIES[r.body];
    let nx = r.x + dx;
    const rows = this.rowsOf(r.y, h);
    const col = dx > 0 ? Math.floor((nx + w - 1) / TILE) : Math.floor(nx / TILE);
    this.smash(r, col, rows, push);
    if (rows.some((ty) => this.solidAt(col, ty))) {
      nx = dx > 0 ? col * TILE - w : (col + 1) * TILE;
      r.vx = dx > 0 ? Math.min(r.vx, 0) : Math.max(r.vx, 0);
    }
    r.x = nx;
  }

  /**
   * The heavy runner breaks the crates it runs into at speed (being pushed into them does not count),
   * losing a little speed for each column it breaks.
   */
  private smash(r: Runner, col: number, rows: number[], push: boolean): void {
    if (push || r.body !== 'heavy' || Math.abs(r.vx) < SMASH_SPEED) return;
    let broke = false;
    for (const ty of rows) {
      if (this.track.breakable(col, ty) && this.solidAt(col, ty)) {
        this.state.broken.push(ty * this.track.map.width + col);
        broke = true;
      }
    }
    if (broke) r.vx -= Math.sign(r.vx) * 2;
  }

  /** Moves up or down, landing on floors and platforms and bumping heads on ceilings. */
  private moveY(r: Runner, dy: number): void {
    const { w, h } = BODIES[r.body];
    const cols = this.colsOf(r.x, w);
    let ny = r.y + dy;
    r.ground = false;
    if (dy > 0) {
      const before = Math.floor((r.y + h - 1) / TILE);
      const row = Math.floor((ny + h - 1) / TILE);
      // A platform holds you only if your feet were above it before this tick: you jump up through it.
      const lands = cols.some((tx) => this.solidAt(tx, row) || (row > before && this.track.oneWay(tx, row)));
      if (lands) {
        ny = row * TILE - h;
        r.vy = 0;
        r.ground = true;
      }
    } else if (dy < 0) {
      const row = Math.floor(ny / TILE);
      if (cols.some((tx) => this.solidAt(tx, row))) {
        ny = (row + 1) * TILE;
        r.vy = 0;
      }
    }
    r.y = ny;
  }

  private rowsOf(y: number, h: number): number[] {
    const out: number[] = [];
    for (let ty = Math.floor(y / TILE); ty <= Math.floor((y + h - 1) / TILE); ty++) out.push(ty);
    return out;
  }

  private colsOf(x: number, w: number): number[] {
    const out: number[] = [];
    for (let tx = Math.floor(x / TILE); tx <= Math.floor((x + w - 1) / TILE); tx++) out.push(tx);
    return out;
  }

  /** Standing on sand: what is right under the feet. */
  private onSand(r: Runner): boolean {
    const { w, h } = BODIES[r.body];
    const below = Math.floor((r.y + h) / TILE);
    return this.colsOf(r.x, w).some((tx) => this.track.slow(tx, below));
  }

  /** In the water: not standing on anything and with water under the feet (a foot on the bank holds you). */
  private inWater(r: Runner): boolean {
    if (r.ground) return false;
    const { w, h } = BODIES[r.body];
    const feet = Math.floor((r.y + h - 1) / TILE); // the lowest row the body is in
    return this.colsOf(r.x, w).some((tx) => this.track.water(tx, feet));
  }

  /** Back to the last gate passed, frozen for a moment. */
  private fall(r: Runner): void {
    const { w, h } = BODIES[r.body];
    const g = this.track.gates[r.gate]!;
    r.x = g.spawnX - w / 2;
    r.y = g.spawnY - h;
    r.vx = 0;
    r.vy = 0;
    r.ground = true;
    r.respawn = RESPAWN;
    r.buffer = 0;
    r.falls++;
  }

  /**
   * Runners who overlap push each other apart, the lighter one moving more, and share their speed
   * by weight: a heavy runner barging into a light one sends it off, a light one bounces off a heavy
   * one. Landing on someone's head stands you on it. Pairs go in the sorted order on every screen.
   */
  private pushes(): void {
    const { order, runners } = this.state;
    for (let i = 0; i < order.length; i++) {
      for (let j = i + 1; j < order.length; j++) {
        const a = runners[order[i]!]!;
        const b = runners[order[j]!]!;
        if (a.respawn > 0 || b.respawn > 0) continue; // a runner coming back after a fall is not solid yet
        const A = BODIES[a.body];
        const B = BODIES[b.body];
        const ox = Math.min(a.x + A.w, b.x + B.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + A.h, b.y + B.h) - Math.max(a.y, b.y);
        if (ox <= 0 || oy <= 0) continue;
        if (oy < ox) {
          // Mostly on top of each other: the upper one stands on the lower one's head.
          const [top, bottom, topBody] = a.y + A.h / 2 < b.y + B.h / 2 ? [a, b, A] : [b, a, B];
          if (top.vy >= 0) {
            top.y = bottom.y - topBody.h;
            top.vy = 0;
            top.ground = true;
          }
          continue;
        }
        // Side by side: left one goes left, right one goes right (a tie goes by the sorted order).
        const [l, r, L, R] = a.x * 2 + A.w <= b.x * 2 + B.w ? [a, b, A, B] : [b, a, B, A];
        const total = L.weight + R.weight;
        const moveL = Math.floor((ox * R.weight) / total);
        this.moveX(l, -moveL, true);
        this.moveX(r, ox - moveL, true);
        const closing = l.vx - r.vx;
        if (closing > 0) {
          l.vx -= Math.trunc((closing * R.weight) / total);
          r.vx += Math.trunc((closing * L.weight) / total);
        }
      }
    }
  }

  /** Gates are passed in order, one at a time; the finish records the tick and how far past the line. */
  private gates(r: Runner): void {
    const gates = this.track.gates;
    const centre = r.x + BODIES[r.body].w / 2;
    if (r.gate < gates.length - 1 && centre >= gates[r.gate + 1]!.x) {
      r.gate++;
      if (r.gate === gates.length - 1 && r.finish < 0) {
        r.finish = this.state.tick;
        r.over = centre - gates[r.gate]!.x;
        if (this.state.firstFinish < 0) this.state.firstFinish = this.state.tick;
      }
    }
  }
}

/**
 * Race order: finishers by finishing tick (two in the same tick: the one further past the line,
 * then the sorted id), then everyone else by gates passed and distance along the track.
 */
export function standings(state: RaceState): string[] {
  const r = state.runners;
  return [...state.order].sort((a, b) => {
    const A = r[a]!;
    const B = r[b]!;
    if (A.finish >= 0 || B.finish >= 0) {
      if (A.finish < 0) return 1;
      if (B.finish < 0) return -1;
      return A.finish - B.finish || B.over - A.over || (a < b ? -1 : 1);
    }
    return B.gate - A.gate || B.x + BODIES[B.body].w / 2 - (A.x + BODIES[A.body].w / 2) || (a < b ? -1 : 1);
  });
}

/** A runner's race time in ticks (or -1 if it has not finished). */
export const raceTime = (state: RaceState, id: string): number => {
  const r = state.runners[id];
  return r && r.finish >= 0 ? r.finish - state.start : -1;
};
