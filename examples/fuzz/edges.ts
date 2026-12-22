// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Degenerate settings: the smallest, largest and oddest options each piece accepts, run for a
 * while. Nothing may throw a TypeError, loop forever, or turn numbers into NaN.
 *
 * Run: npx tsx examples/fuzz/edges.ts
 */
import { AOIGrid } from '@mesh2play/world';
import { DualTopic, SimNet } from '@mesh2play/mesh';
import { RollbackSession } from '@mesh2play/sync';
import { InterpolationBuffer } from '@mesh2play/client';
import { Committee, committeeSize } from '@mesh2play/verified';

const problems: string[] = [];
const check = (what: string, fn: () => void) => {
  const t0 = performance.now();
  try {
    fn();
  } catch (e) {
    problems.push(`${what}: ${(e as Error).name}: ${(e as Error).message.slice(0, 120)}`);
  }
  if (performance.now() - t0 > 2000) problems.push(`${what}: took ${Math.round(performance.now() - t0)} ms`);
};
const finite = (what: string, ...xs: number[]) => xs.every(Number.isFinite) || problems.push(`${what}: non-finite ${xs.join(',')}`);

// Rollback: one player, no delay, no prediction, tiny history.
for (const o of [{ inputDelay: 0, maxPrediction: 0 }, { inputDelay: 0, maxPrediction: 1, history: 1 }, { inputDelay: 10, maxPrediction: 0 }, { inputDelay: 0, maxPrediction: 12, history: 0 }]) {
  for (const players of [['a'], ['a', 'b']]) {
    check(`RollbackSession ${JSON.stringify(o)} ${players.length}p`, () => {
      let v = 0;
      const s = new RollbackSession<number, number>({ snapshot: () => v, restore: (x) => void (v = x), step: (i) => void (v += Object.values(i).reduce((a, b) => a + b, 0)) }, { players, local: 'a', emptyInput: 0, ...o });
      for (let t = 0; t < 300; t++) {
        s.addLocalInput(1);
        if (players.length > 1) s.addRemoteInput('b', t, 1);
        s.advance();
      }
      finite('rollback state', v);
      if (players.length === 1 && v < 250) problems.push(`RollbackSession ${JSON.stringify(o)} alone: only ${v} ticks ran in 300 frames`);
    });
  }
}

// AOI grid: tiny and huge cells, negative and huge coordinates.
for (const cellSize of [1, 0.5, 1e6]) {
  check(`AOIGrid cell ${cellSize}`, () => {
    const g = new AOIGrid({ cellSize });
    let id = 1;
    for (const [x, y] of [[0, 0], [-1e9, 1e9], [1e15, -1e15], [0.1, -0.1], [3, 4]]) g.set(id++, x!, y!);
    void [...g.within(0, 0, 10)];
    void [...g.within(0, 0, 1e7)];
  });
}

// Committees at their limits: one member, sixteen, no candidates, odd ticks and leases.
for (const o of [{ size: 1 }, { size: 16 }, { size: 0 }, { size: 3, tickMs: 1, leaseMs: 1 }, { size: 3, tickMs: 1e6 }, { size: 3, leaseMs: 0 }]) {
  check(`Committee ${JSON.stringify(o)}`, () => {
    const sim = new SimNet({ seed: 1 });
    const ids = ['a', 'b', 'c'];
    const all = ids.map((id) => {
      const l = sim.add(id);
      for (const p of ids) if (p < id) l.hold(p);
      const c = new Committee<{ n: number }, number>({
        me: id, id: 'x', links: l, now: () => sim.t, candidates: () => (o.size === 0 ? [] : ids.map((p) => ({ id: p }))), ...o,
        spec: { spawn: () => ({ n: 0 }), step: (s, acts) => ({ n: s.n + acts.length }) },
      });
      l.onMessage((from, m) => c.receive(from, m));
      return c;
    });
    sim.run(5000, (t) => {
      if (t % 50 === 0) for (const c of all) c.tick();
      if (t % 500 === 0) all[t % 3]!.act({ name: 'poke', data: 1 });
    });
    for (const c of all) finite(`Committee ${JSON.stringify(o)} state`, c.state.n, c.at, c.confirmed, c.currentTerm);
  });
}
for (const candidates of [0, 1, 2, 1e9, -1, NaN]) check(`committeeSize ${candidates}`, () => finite('committeeSize', committeeSize({ importance: 'high', cheaters: 0.1, candidates })));

// Trees with no neighbours, one child each, and nobody to pass totals to.
for (const o of [{ fanout: 1 }, { fanout: 0 }, { fanout: 64 }, { upMs: 0 }]) {
  check(`DualTopic ${JSON.stringify(o)}`, () => {
    const sim = new SimNet({ seed: 2 });
    const ids = ['r', 'a', 'b', 'c', 'd'];
    const trees = ids.map((id) => {
      const l = sim.add(id);
      const t = new DualTopic<number, number>({ me: id, name: 't', root: 'r', now: () => sim.t, links: { send: (p, m, x) => l.send(p, m, x), connect: (p) => l.hold(p), release: (p) => l.unhold(p) }, near: () => (id === 'r' ? [] : ['r']), ...o });
      l.onMessage((from, m) => t.receive(from, m));
      return t;
    });
    sim.run(4000, (t) => {
      if (t % 50 === 0) for (const x of trees) x.tick();
      if (t % 100 === 0) trees[0]!.publish(t);
      if (t % 300 === 0) trees[1 + (t % 4)]!.add(1);
    });
    finite(`DualTopic ${JSON.stringify(o)} sum`, trees[0]!.totalOf('a') + trees[0]!.totalOf('b'));
  });
}

// Interpolation with time going backwards, equal times, and huge jumps.
check('InterpolationBuffer', () => {
  const b = new InterpolationBuffer(100, 1);
  b.push(0, 0, 0);
  b.push(0, 5, 5);
  b.push(-10, 1, 1);
  b.push(1e15, 1e300, -1e300);
  const p = b.sample(5e14);
  finite('interpolation', p.x, p.y, p.z);
  const q = new InterpolationBuffer(0, 0);
  q.push(1, 1, 1);
  q.sample(2);
});

console.log(`${problems.length} problems`);
for (const p of problems) console.log(' -', p);
