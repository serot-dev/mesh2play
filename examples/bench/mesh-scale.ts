// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Scale benchmark of the player mesh on a simulated network: how a
 * broadcast (checkpoint, beacon, presence) spreads through N nodes, how
 * much each node pays for it, and what happens when 20% crash at once.
 *
 * Run: npx tsx examples/bench/mesh-scale.ts 1000 5000 10000
 */
import { performance } from 'node:perf_hooks';
import { buildSimMesh } from '@mesh2play/mesh';

const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (!sizes.length) sizes.push(1000, 5000, 10000);

console.log('nodes  | build  | reach   | max hops | avg hops | full spread | copies/node | after 20% crash');
for (const n of sizes) {
  const t0 = performance.now();
  const mesh = buildSimMesh({ nodes: n, seed: `bench-${n}`, regions: 6, pingEvery: 1000 });
  mesh.run(1500, 250);
  const build = performance.now() - t0;

  const broadcast = () => {
    const hops: number[] = [];
    let last = 0;
    const offs = mesh.nodes.map((node) =>
      node.subscribe('bench', (_d, m) => {
        hops.push(m.hops);
        last = mesh.net.now;
      }),
    );
    const alive = mesh.nodes.filter((x) => !mesh.net.isDown(x.id));
    const g = (x: (typeof alive)[number]) => x.stats.gossipDelivered + x.stats.gossipDuplicates;
    const sentBefore = alive.reduce((s, x) => s + g(x), 0);
    const start = mesh.net.now;
    alive[0]!.publish('bench', { t: start });
    mesh.run(5000, 250);
    const sent = alive.reduce((s, x) => s + g(x), 0) - sentBefore; // gossip copies received
    offs.forEach((f) => f());
    return { reach: hops.length / (alive.length - 1), hops, spread: last - start, perNode: sent / alive.length };
  };

  const a = broadcast();
  for (let i = 0; i < n; i += 5) mesh.net.setDown(`n${i}`);
  mesh.run(4000, 250);
  mesh.heal();
  mesh.run(1000, 250);
  const b = broadcast();
  const avg = a.hops.reduce((s, h) => s + h, 0) / a.hops.length;
  console.log(
    `${String(n).padEnd(6)} | ${(build / 1000).toFixed(1).padStart(4)}s  | ${(a.reach * 100).toFixed(2)}% | ${String(Math.max(...a.hops)).padStart(8)} | ${avg.toFixed(2).padStart(8)} | ${String(a.spread).padStart(8)} ms | ${a.perNode.toFixed(1).padStart(9)} | ${(b.reach * 100).toFixed(2)}% reach, ${b.spread} ms`,
  );
}
