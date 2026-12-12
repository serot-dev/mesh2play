// Mesh2Play — developed by Serot.Dev — MIT License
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
  it('with gaps in the record, never a world older than the rewind allowed', () => {
    // It used to return the latest snapshot at or before the clamped tick, however old.
    const h = new History<string>({ keep: 30, maxRewind: 4 });
    h.record(10, 'old');
    h.record(18, 'recent');
    expect(h.at(20, 16)).toBe('recent'); // 10 is 10 ticks back, past the 4 allowed
    expect(h.at(20, 19)).toBe('recent');
    h.record(21, 'now');
    expect(h.at(30, 25)).toBeUndefined(); // nothing kept within 26..30
  });
  it('maxRewind never exceeds what is kept', () => {
    const h = new History<number>({ keep: 3, maxRewind: 100 });
    for (let t = 1; t <= 10; t++) h.record(t, t);
    expect(h.at(10, 0)).toBe(8);
  });
});

describe('RollbackSession history', () => {
  it('accepts a late input as far back as the history it keeps (it used 4 × maxPrediction whatever `history` said)', async () => {
    const { RollbackSession } = await import('../src');
    const sim = { s: 0, snapshot: () => sim.s, restore: (v: number) => (sim.s = v), step: () => void sim.s++ };
    const r = new RollbackSession<number, number>(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0, maxPrediction: 2, history: 100 });
    for (let t = 0; t < 60; t++) {
      r.addLocalInput(0);
      r.addRemoteInput('b', t, 0);
      r.advance();
    }
    expect(r.acceptsTick(20)).toBe(true); // 40 back: within `history`, past 4 × maxPrediction
    expect(r.acceptsTick(-1)).toBe(false);
  });
});
