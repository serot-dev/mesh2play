// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { runDue } from '../src/app/pace';
import { HZ } from '../src/rules/race';

const TICK_MS = 1000 / HZ;

describe('the race clock', () => {
  it('a tick that waited for inputs is caught up afterwards: the screen does not stay behind', () => {
    const p = { startedAt: 0, ticks: 0, synced: -1 };
    let moved = 0;
    for (let f = 1; f <= 200; f++) {
      const waiting = f > 50 && f <= 70; // a third of a second without someone's inputs
      runDue(p, f * TICK_MS, () => (waiting ? false : (moved++, true)), () => 0);
    }
    expect(moved).toBe(p.ticks); // only ticks that ran are counted…
    expect(p.ticks).toBe(200); // …and the 20 that waited were caught up
  });

  it('a screen ahead of the others gives a tick back now and then', () => {
    const p = { startedAt: 0, ticks: 0, synced: -1 };
    for (let f = 1; f <= 121; f++) runDue(p, f * TICK_MS, () => true, () => 4);
    expect(p.ticks).toBeLessThan(121);
    expect(p.ticks).toBeGreaterThanOrEqual(121 - 4 * 2);
  });
});
