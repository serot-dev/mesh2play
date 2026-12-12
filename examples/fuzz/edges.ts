// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Degenerate settings: the smallest, largest and oddest options each piece accepts, run for a
 * while. Nothing may throw a TypeError, loop forever, or turn numbers into NaN.
 *
 * Run: npx tsx examples/fuzz/edges.ts
 */
import { AOIGrid } from '@mesh2play/world';
import { CrowdShards, ElasticSectors, TimeDilation } from '@mesh2play/mesh';
import { RollbackSession } from '@mesh2play/sync';
import { InterpolationBuffer } from '@mesh2play/client';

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

// Time dilation fed odd costs.
for (const o of [{}, { minBp: 0 }, { minBp: 10_000 }, { window: 1 }, { window: 0 }]) {
  check(`TimeDilation ${JSON.stringify(o)}`, () => {
    const d = new TimeDilation({ budgetMs: 50, ...o } as never);
    for (const cost of [0, 0, 1e9, -5, 50, NaN, Infinity, 0.0001]) {
      const r = (d as unknown as { record: (c: number, n?: number) => number }).record(cost);
      finite(`TimeDilation ${JSON.stringify(o)} after cost ${cost}`, Number(r ?? 0));
    }
  });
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

// Sectors and crowds at their limits.
check('ElasticSectors 16x16 minSize 16', () => {
  const e = new ElasticSectors({ width: 16, height: 16, maxLoad: 1 });
  e.update(Array.from({ length: 100 }, (_, i) => ({ x: i % 16, y: (i * 7) % 16 })));
  e.sectorAt(15, 15);
  e.sectorAt(-5, 99); // outside the world
});
check('ElasticSectors positions outside the world', () => {
  const e = new ElasticSectors({ width: 256, height: 256, maxLoad: 2 });
  e.update([{ x: -1000, y: 5 }, { x: 1e9, y: 1e9 }, { x: NaN, y: 3 }, { x: 10, y: 10 }, { x: 11, y: 10 }, { x: 12, y: 10 }]);
  e.sectors();
});
check('CrowdShards perShard 0, no candidates', () => {
  const c = new CrowdShards({ perShard: 0, maxShards: 0 });
  c.update(1e9, []);
  c.update(-5, ['a']);
  c.update(NaN, ['a', 'b']);
  c.ownerOf('x');
});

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
