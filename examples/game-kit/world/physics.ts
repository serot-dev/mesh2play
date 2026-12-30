// Mesh2Play — developed by Serot.Dev — MIT License
import { isqrt } from '@mesh2play/core';

/**
 * Fixed-point deterministic physics. Positions and velocities are integers
 * in 1/{@link FX} of a tile (Q.8 by default), so every device — phone,
 * desktop, a WASM build — computes bit-identical results. Floats are never
 * used, which is what lets several players compare state hashes.
 */
export const FX = 256;

/** Converts tiles to fixed-point (rounding toward zero). */
export const toFx = (tiles: number): number => Math.trunc(tiles * FX);
/** Converts fixed-point to tiles (for rendering only). */
export const fromFx = (v: number): number => v / FX;

/** A physics body (fixed-point position, velocity and size). */
export interface Body {
  id: number;
  /** Centre, fixed-point. */
  x: number;
  y: number;
  /** Velocity, fixed-point units per tick. */
  vx: number;
  vy: number;
  /** Circle radius, fixed-point. */
  r: number;
  /** Mass (integer > 0); 0 = static (walls, buildings). */
  mass: number;
}

/** Options for `FixedPhysics`. */
export interface PhysicsOptions {
  /** Whether tile (x, y) blocks movement. */
  solid?: (tx: number, ty: number) => boolean;
  /** Velocity damping per tick in basis points (default 8000 = keep 80%). */
  frictionBp?: number;
  /** Broad-phase cell size in fixed-point (default 4 tiles). */
  cell?: number;
}

/**
 * Minimal deterministic world for circles: integration, tile collisions and
 * body-vs-body separation with a spatial hash. Enough for top-down ARPGs
 * (characters, monsters, projectiles, knock-back). Iteration order is by id,
 * so results never depend on insertion order or hash-map iteration.
 */
export class FixedPhysics {
  readonly bodies = new Map<number, Body>();
  private readonly cell: number;

  constructor(private readonly o: PhysicsOptions = {}) {
    this.cell = o.cell ?? 4 * FX;
  }

  add(b: Body): Body {
    for (const k of ['x', 'y', 'vx', 'vy', 'r', 'mass'] as const) {
      if (!Number.isInteger(b[k])) throw new TypeError(`FixedPhysics: ${k} must be an integer`);
    }
    this.bodies.set(b.id, b);
    return b;
  }

  remove(id: number): void {
    this.bodies.delete(id);
  }

  /** Advances one tick. Returns pairs of ids that touched. */
  step(): [number, number][] {
    const list = [...this.bodies.values()].sort((a, b) => a.id - b.id);
    const keep = this.o.frictionBp ?? 8000;
    for (const b of list) {
      if (b.mass === 0) continue;
      this.moveAxis(b, b.vx, 0);
      this.moveAxis(b, 0, b.vy);
      b.vx = Math.trunc((b.vx * keep) / 10_000);
      b.vy = Math.trunc((b.vy * keep) / 10_000);
    }
    return this.separate(list);
  }

  /** Moves along one axis and stops at solid tiles. */
  private moveAxis(b: Body, dx: number, dy: number): void {
    if (!dx && !dy) return;
    if (!this.o.solid) {
      b.x += dx;
      b.y += dy;
      return;
    }
    // In steps of at most half a tile: a fast body used to jump straight through a thin wall,
    // since only where it would land was checked. It now stops at the last free step.
    const n = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / (FX / 2));
    for (let i = 1; i <= n; i++) {
      const nx = b.x + Math.trunc((dx * i) / n) - Math.trunc((dx * (i - 1)) / n);
      const ny = b.y + Math.trunc((dy * i) / n) - Math.trunc((dy * (i - 1)) / n);
      if (this.hitsTile(nx, ny, b.r)) {
        if (dx) b.vx = 0;
        if (dy) b.vy = 0;
        return;
      }
      b.x = nx;
      b.y = ny;
    }
  }

  private hitsTile(x: number, y: number, r: number): boolean {
    const x0 = Math.floor((x - r) / FX), x1 = Math.floor((x + r - 1) / FX);
    const y0 = Math.floor((y - r) / FX), y1 = Math.floor((y + r - 1) / FX);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (this.o.solid!(tx, ty)) return true;
    return false;
  }

  private separate(list: Body[]): [number, number][] {
    // A cell at least as wide as the two largest bodies, or two big bodies could overlap unseen.
    const cell = Math.max(this.cell, 2 * list.reduce((m, b) => Math.max(m, b.r), 0));
    const grid = new Map<string, Body[]>();
    const key = (cx: number, cy: number) => `${cx},${cy}`;
    for (const b of list) {
      const k = key(Math.floor(b.x / cell), Math.floor(b.y / cell));
      const cellList = grid.get(k);
      if (cellList) cellList.push(b);
      else grid.set(k, [b]);
    }
    const contacts: [number, number][] = [];
    for (const a of list) {
      const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          for (const b of grid.get(key(cx + ox, cy + oy)) ?? []) {
            if (b.id <= a.id) continue;
            const dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
            const d2 = dx * dx + dy * dy;
            if (d2 >= min * min) continue;
            contacts.push([a.id, b.id]);
            if (a.mass === 0 && b.mass === 0) continue;
            const d = Math.max(1, isqrt(d2));
            const push = min - d;
            // Unit direction in fixed-point; coincident centres push along +x.
            const ux = d2 === 0 ? FX : Math.trunc((dx * FX) / d), uy = d2 === 0 ? 0 : Math.trunc((dy * FX) / d);
            const total = a.mass + b.mass;
            const shareA = a.mass === 0 ? 0 : b.mass === 0 ? FX : Math.trunc((b.mass * FX) / total);
            const shareB = FX - shareA;
            // Integer-only: split the overlap by mass, then project on the direction.
            const pa = Math.trunc((push * shareA) / FX), pb = Math.trunc((push * shareB) / FX);
            this.nudge(a, -Math.trunc((ux * pa) / FX), -Math.trunc((uy * pa) / FX));
            this.nudge(b, Math.trunc((ux * pb) / FX), Math.trunc((uy * pb) / FX));
          }
        }
      }
    }
    return contacts;
  }

  /** A push apart never puts a body inside a wall: it moves only if the new place is free. */
  private nudge(b: Body, dx: number, dy: number): void {
    if (this.o.solid && this.hitsTile(b.x + dx, b.y + dy, b.r)) return;
    b.x += dx;
    b.y += dy;
  }
}
