// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { FX, FixedPhysics, toFx } from '@mesh2play/world';
import { hashState } from '@mesh2play/core';

const world = (order: number[]) => {
  const p = new FixedPhysics({ solid: (tx) => tx >= 10 });
  for (const i of order) p.add({ id: i, x: toFx(2 + (i % 3) * 0.5), y: toFx(2 + i * 0.3), vx: 40 + i, vy: (i % 2 ? 1 : -1) * 7, r: FX / 2, mass: 1 + (i % 2) });
  return p;
};

describe('FixedPhysics', () => {
  it('is deterministic regardless of insertion order', () => {
    const a = world([0, 1, 2, 3, 4, 5]), b = world([5, 3, 1, 0, 2, 4]);
    for (let t = 0; t < 200; t++) {
      a.step();
      b.step();
    }
    const snap = (p: FixedPhysics) => [...p.bodies.values()].sort((x, y) => x.id - y.id).map((q) => ({ ...q }));
    expect(hashState(snap(a) as never)).toBe(hashState(snap(b) as never));
  });

  it('stops at walls and separates overlapping bodies', () => {
    const p = new FixedPhysics({ solid: (tx) => tx >= 10, frictionBp: 10_000 });
    const runner = p.add({ id: 1, x: toFx(8), y: toFx(5), vx: FX / 2, vy: 0, r: FX / 2, mass: 1 });
    for (let t = 0; t < 20; t++) p.step();
    expect(runner.x + runner.r).toBeLessThanOrEqual(10 * FX);
    expect(runner.vx).toBe(0);
    const q = new FixedPhysics();
    const a = q.add({ id: 1, x: 0, y: 0, vx: 0, vy: 0, r: FX, mass: 1 });
    const b = q.add({ id: 2, x: FX / 2, y: 0, vx: 0, vy: 0, r: FX, mass: 1 });
    expect(q.step()).toEqual([[1, 2]]);
    expect(b.x - a.x).toBeGreaterThan(FX / 2);
    expect(() => q.add({ id: 3, x: 0.5, y: 0, vx: 0, vy: 0, r: 1, mass: 1 })).toThrow();
  });
});

describe('review: fast bodies and walls', () => {
  it('a fast body stops at a thin wall instead of passing through, and a push never ends inside a wall', () => {
    const wall = (tx: number) => tx === 5;
    const p = new FixedPhysics({ solid: (tx) => wall(tx), frictionBp: 10_000 });
    const b = p.add({ id: 1, x: toFx(1), y: toFx(1), vx: toFx(8), vy: 0, r: 64, mass: 1 });
    p.step();
    expect(b.x + b.r).toBeLessThanOrEqual(toFx(5));
    const q = new FixedPhysics({ solid: (tx) => tx >= 3 });
    const a = q.add({ id: 1, x: toFx(2.5), y: 0, vx: 0, vy: 0, r: 64, mass: 1 });
    q.add({ id: 2, x: toFx(2.5) - 10, y: 0, vx: 0, vy: 0, r: 64, mass: 1 });
    q.step();
    expect(a.x + a.r).toBeLessThanOrEqual(toFx(3));
  });
});
