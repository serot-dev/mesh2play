import { describe, expect, it } from 'vitest';
import { History } from '../src';

describe('History (lag compensation)', () => {
  it('returns the world the shooter saw, clamped to maxRewind', () => {
    const h = new History<number>({ keep: 10, maxRewind: 4 });
    for (let t = 1; t <= 20; t++) h.record(t, t * 10);
    expect(h.at(20, 18)).toBe(180);
    expect(h.at(20, 3)).toBe(160);          // too old: oldest allowed world (20 - 4)
    expect(h.at(20, 99)).toBe(200);         // future: now
    expect(h.at(20, Number.NaN)).toBe(200);
    expect(h.clampedBy(20, 3)).toBe(13);
    expect(h.clampedBy(20, 17)).toBe(0);
  });
  it('drops old snapshots, ignores out-of-order ticks and fills gaps with the previous one', () => {
    const h = new History<string>({ keep: 5, maxRewind: 4 });
    h.record(10, 'a'); h.record(12, 'b'); h.record(11, 'x'); h.record(12, 'y');
    expect(h.at(12, 11)).toBe('a');
    expect(h.at(12, 12)).toBe('b');
    h.record(20, 'c');
    expect(h.at(20, 16)).toBeUndefined();   // 10 and 12 fell out of the window
    expect(h.at(20, 20)).toBe('c');
  });
  it('maxRewind never exceeds what is kept', () => {
    const h = new History<number>({ keep: 3, maxRewind: 100 });
    for (let t = 1; t <= 10; t++) h.record(t, t);
    expect(h.at(10, 0)).toBe(8);
  });
});
