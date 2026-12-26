// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Netplay } from '@mesh2play/verified';

type In = { dx: number };
const game = () => {
  let st = { a: 0, b: 0, t: 0 };
  return {
    get state() { return st; },
    snapshot: () => ({ ...st }),
    restore: (s: unknown) => { st = { ...(s as typeof st) }; },
    step: (inp: Readonly<Record<string, In>>) => { st = { a: st.a + inp.a!.dx, b: st.b + inp.b!.dx * 2, t: st.t + 1 }; },
  };
};

/**
 * Two screens over a bad network: loss on the fast lane, bursts where nothing arrives, latency spikes.
 * A screen that waits for a slow peer (a stall) used to replace the input it had already sent.
 */
function run(o: { loss: number; burstEvery: number; burstLen: number; base: number; jitter: number; spikeEvery: number; spike: number; frames: number; seed: number }) {
  let frame = 0, seed = o.seed;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const inBurst = () => o.burstEvery > 0 && frame % o.burstEvery < o.burstLen;
  const links = (me: string, other: string) => ({
    broadcast: (msg: unknown, opts?: { reliable?: boolean }) => {
      if (opts?.reliable === false && (rnd() < o.loss || inBurst())) return 1;
      const delay = o.base + Math.floor(rnd() * o.jitter) + (o.spikeEvery > 0 && frame % o.spikeEvery < 5 ? o.spike : 0) + (inBurst() ? o.burstLen : 0); // reliable is retransmitted after the burst
      queue.push({ at: frame + delay, to: other, from: me, msg: structuredClone(msg) });
      return 1;
    },
    onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
  });
  const ga = game(), gb = game();
  let desyncs = 0;
  const onDesync = () => void desyncs++;
  const pa = new Netplay<In>({ links: links('a', 'b'), me: 'a', players: ['a', 'b'], sim: ga, emptyInput: { dx: 0 }, onDesync });
  const pb = new Netplay<In>({ links: links('b', 'a'), me: 'b', players: ['a', 'b'], sim: gb, emptyInput: { dx: 0 }, onDesync });
  for (frame = 0; frame < o.frames + 200; frame++) {
    for (const m of queue.filter((q) => q.at <= frame)) handlers.get(m.to)?.(m.from, m.msg);
    queue.splice(0, queue.length, ...queue.filter((q) => q.at > frame));
    const playing = frame < o.frames;
    pa.tick({ dx: playing ? (frame % 7) - 3 : 0 });
    pb.tick({ dx: playing ? frame % 3 : 0 });
  }
  return { ga, gb, pa, pb, desyncs: () => desyncs };
}

describe('Netplay over a bad network', () => {
  for (const [name, o] of [
    ['50% loss', { loss: 0.5, burstEvery: 0, burstLen: 0, base: 3, jitter: 4, spikeEvery: 0, spike: 0 }],
    ['80% loss', { loss: 0.8, burstEvery: 0, burstLen: 0, base: 3, jitter: 4, spikeEvery: 0, spike: 0 }],
    ['1 s with nothing every 5 s (a train tunnel)', { loss: 0.1, burstEvery: 300, burstLen: 60, base: 3, jitter: 4, spikeEvery: 0, spike: 0 }],
    ['latency spikes of 0.5 s and heavy jitter', { loss: 0.2, burstEvery: 0, burstLen: 0, base: 2, jitter: 15, spikeEvery: 90, spike: 30 }],
  ] as const) {
    it(`${name}: both screens end on the same state`, () => {
      for (const seed of [1, 2, 3]) {
        const { ga, gb, pa, pb, desyncs } = run({ ...o, frames: 900, seed });
        // The game is deterministic: the screens must never drift (they did under jitter, and the
        // desync check hid it by fixing them every second).
        expect(desyncs()).toBe(0);
        // Both kept playing (a screen too far ahead waits: stalls, not a fork)…
        expect(Math.min(pa.currentTick, pb.currentTick)).toBeGreaterThan(o.burstEvery || o.spikeEvery ? 800 : 900);
        // …and agree on everything both have confirmed (t differs by the ticks one is ahead).
        expect({ a: ga.state.a, b: ga.state.b }).toEqual({ a: gb.state.a, b: gb.state.b });
      }
    });
  }
});
