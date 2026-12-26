// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Netplay } from '../src';

describe('Netplay', () => {
  it('keeps two players in sync over a lossy, laggy network', async () => {
    type In = { dx: number };
    // Deterministic toy game: positions move by the inputs.
    const game = () => {
      let st = { a: 0, b: 0, t: 0 };
      return {
        get state() { return st; },
        snapshot: () => ({ ...st }),
        restore: (s: unknown) => { st = { ...(s as typeof st) }; },
        step: (inp: Readonly<Record<string, In>>) => { st = { a: st.a + inp.a!.dx, b: st.b + inp.b!.dx * 2, t: st.t + 1 }; },
      };
    };
    // In-memory links: 3–6 frames of latency, 20% loss on the fast lane.
    let frame = 0;
    const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
    const handlers = new Map<string, (from: string, msg: unknown) => void>();
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const links = (me: string, other: string) => ({
      broadcast: (msg: unknown, opts?: { reliable?: boolean }) => {
        if (opts?.reliable === false && rnd() < 0.2) return 1;
        queue.push({ at: frame + 3 + Math.floor(rnd() * 4), to: other, from: me, msg: structuredClone(msg) });
        return 1;
      },
      onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
    });
    const ga = game(), gb = game();
    const pa = new Netplay<In>({ links: links('a', 'b'), me: 'a', players: ['a', 'b'], sim: ga, emptyInput: { dx: 0 } });
    const pb = new Netplay<In>({ links: links('b', 'a'), me: 'b', players: ['a', 'b'], sim: gb, emptyInput: { dx: 0 } });
    for (frame = 0; frame < 300; frame++) {
      for (const m of queue.filter((q) => q.at <= frame)) handlers.get(m.to)?.(m.from, m.msg);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > frame));
      if (frame < 240) {
        pa.tick({ dx: (frame % 7) - 3 });
        pb.tick({ dx: frame % 3 });
      } else {
        pa.tick({ dx: 0 });
        pb.tick({ dx: 0 });
      }
    }
    const done = Math.min(pa.currentTick, pb.currentTick) - 12;
    expect(done).toBeGreaterThan(200);
    // Same confirmed history on both screens.
    expect(ga.state.a).toBe(gb.state.a);
    expect(ga.state.b).toBe(gb.state.b);
    expect(pa.stats.rollbacks + pb.stats.rollbacks).toBeGreaterThan(0);
  });
});

describe('Netplay input checks', () => {
  it('an input that fails isInput is ignored, as if it had not arrived', async () => {
    type In = { dx: number };
    const seen: unknown[] = [];
    let st = 0;
    const sim = {
      snapshot: () => st,
      restore: (s: unknown) => { st = s as number; },
      step: (inp: Readonly<Record<string, In>>) => { seen.push(inp.b); st += inp.b!.dx; },
    };
    let deliver: (from: string, msg: unknown) => void = () => {};
    const links = { broadcast: () => 1, onMessage: (fn: (from: string, msg: unknown) => void) => ((deliver = fn), () => {}) };
    const isIn = (v: unknown): v is In => !!v && typeof (v as In).dx === 'number' && Number.isFinite((v as In).dx);
    const p = new Netplay<In>({ links, me: 'a', players: ['a', 'b'], sim, emptyInput: { dx: 0 }, isInput: isIn, dropAfter: 0 });
    deliver('b', { t: 'm2p.np', m: 'match', i: [[2, { dx: 'boom' }], [3, null], [4, { dx: 1 }]] });
    for (let i = 0; i < 6; i++) p.tick({ dx: 0 });
    expect(seen.every((x) => isIn(x))).toBe(true); // the garbage never reached step()
    expect(st).toBeGreaterThanOrEqual(1); // the good input counted (later ticks may predict it again)
  });
});
