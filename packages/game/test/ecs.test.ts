// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { World, defineComponent } from '@mesh2play/game';

const Pos = defineComponent('pos', { x: 0, y: 0 });
const Hp = defineComponent('hp', { hp: 10 });

function sim(seed: number) {
  const w = new World({ seed }).register(Pos, Hp);
  for (let i = 0; i < 50; i++) {
    const e = w.spawn();
    w.add(e, Pos, { x: i });
    if (i % 2) w.add(e, Hp);
  }
  w.addSystem({
    name: 'wander',
    run: (world) => {
      for (const [, p] of world.query(Pos)) p.x += world.rng.int(-1, 1);
    },
  });
  w.addSystem({
    name: 'decay',
    run: (world) => {
      for (const [e, , h] of world.query(Pos, Hp)) if (--h.hp <= 0) world.despawn(e);
    },
  });
  return w;
}

describe('World', () => {
  it('queries only entities with every component', () => {
    const w = sim(1);
    expect([...w.query(Pos, Hp)].length).toBe(25);
    expect([...w.query(Pos)].length).toBe(50);
  });

  it('despawn removes every component', () => {
    const w = new World();
    const e = w.spawn();
    w.add(e, Pos);
    w.despawn(e);
    expect(w.has(e, Pos)).toBe(false);
    expect(w.exists(e)).toBe(false);
  });

  it('runs systems by order', () => {
    const w = new World();
    const log: string[] = [];
    w.addSystem({ name: 'b', order: 2, run: () => log.push('b') });
    w.addSystem({ name: 'a', order: 1, run: () => log.push('a') });
    w.step();
    expect(log).toEqual(['a', 'b']);
    expect(w.tick).toBe(1);
  });

  it('two replicas with the same seed produce the same hash', () => {
    const a = sim(99), b = sim(99);
    for (let i = 0; i < 30; i++) {
      a.step();
      b.step();
      expect(a.hash()).toBe(b.hash());
    }
    const c = sim(98), d = sim(99);
    for (let i = 0; i < 5; i++) {
      c.step();
      d.step();
    }
    expect(c.hash()).not.toBe(d.hash()); // randomness diverges
  });

  it('snapshot/restore continues identically', () => {
    const a = sim(5);
    for (let i = 0; i < 4; i++) a.step();
    const b = sim(0);
    b.restore(a.snapshot());
    for (let i = 0; i < 10; i++) {
      a.step();
      b.step();
    }
    expect(b.hash()).toBe(a.hash());
  });

  it('rejects duplicate component names', () => {
    const w = new World().register(Pos);
    expect(() => w.register(defineComponent('pos', { z: 1 }))).toThrow();
  });
});

describe('World.restore with a bad snapshot', () => {
  it('refuses it and keeps the world as it was', () => {
    const w = new World({ seed: 1 });
    w.register(Pos);
    const e = w.spawn();
    w.add(e, Pos, { x: 3, y: 4 });
    const before = w.hash();
    const good = w.snapshot();
    const bads = [
      { ...good, components: { ...good.components, ghost: [[1, {}]] } }, // unknown component
      { ...good, components: { pos: [[999, { x: 0, y: 0 }]] } },        // id past nextId: would be handed out again
      { ...good, components: { pos: [['1', { x: 0, y: 0 }]] } },
      { ...good, tick: -1 },
      { ...good, nextId: 1.5 },
      { ...good, rng: [0, 0, 0, 0] },                                   // a generator that returns 0 forever
      { ...good, rng: ['a', 1, 2, 3] },
      { ...good, components: { pos: [[1, () => 1]] } },                 // cannot be copied
    ];
    for (const b of bads) {
      expect(() => w.restore(b as never)).toThrow();
      expect(w.hash()).toBe(before);
    }
    w.restore(good);
    expect(w.hash()).toBe(before);
  });
});

describe('review: snapshots keep entities without components', () => {
  it('a spawned entity with no component survives snapshot and restore', () => {
    const w = new World({ seed: 3 });
    const a = w.spawn();
    const b = w.spawn();
    const C = defineComponent('c', { v: 0 });
    w.add(b, C, { v: 1 });
    const w2 = new World({ seed: 9 }).register(C);
    w2.restore(w.snapshot());
    expect(w2.exists(a)).toBe(true);
    expect(w2.hash()).toBe(w.hash());
  });
});
