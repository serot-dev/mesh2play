// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, HubClock } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

/** A fake hub whose clock and answer times the test controls, and a fake monotonic clock. */
function setup(hubTime: () => number, delays: number[]) {
  let mono = 1000;
  const hub = {
    async health() {
      const d = delays.shift() ?? 10;
      mono += d / 2; // the request travels…
      const time = hubTime();
      mono += d / 2; // …and the answer comes back
      return { time };
    },
  };
  return { clock: new HubClock(hub, () => mono), advance: (ms: number) => (mono += ms) };
}

describe('HubClock', () => {
  it('reads the hub time, keeping the fastest of several answers', async () => {
    const hubNow = 1_700_000_000_000;
    const { clock } = setup(() => hubNow, [400, 20, 300]);
    await clock.sync();
    expect(clock.uncertainty).toBe(10); // half of the fastest round trip (20 ms)
    // The fastest answer was read 10 ms before it arrived; the two later answers took 300 ms more.
    expect(Math.abs(clock.now() - (hubNow + 10 + 300))).toBeLessThanOrEqual(clock.uncertainty);
  });

  it('moves with the monotonic clock, not with the device date', async () => {
    const { clock, advance } = setup(() => 5_000, [0]);
    await clock.sync(1);
    const before = clock.now();
    advance(2500);
    expect(clock.now()).toBe(before + 2500);
  });

  it('throws before sync, and keeps the last measurement when the hub cannot be reached', async () => {
    let up = true;
    const clock = new HubClock({ health: async () => (up ? { time: 42_000 } : Promise.reject(new Error('down'))) }, () => 0);
    expect(() => clock.now()).toThrow(/sync/);
    await clock.sync(1);
    up = false;
    await expect(clock.sync()).rejects.toThrow('down');
    expect(clock.now()).toBe(42_000);
  });

  it('works against a real hub', async () => {
    let t = 1_800_000_000_000;
    const hub = createHub({ secret: 'c'.repeat(40), now: () => t });
    const client = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const clock = new HubClock(client);
    expect(Math.abs((await clock.sync()) - t)).toBeLessThan(1000);
    t += 60_000; // the hub's clock is only read by sync()
    expect(clock.now() - 1_800_000_000_000).toBeLessThan(1000);
  });
});
