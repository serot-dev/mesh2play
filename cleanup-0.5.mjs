// Mesh2Play — developed by Serot.Dev — MIT License
// Removes the files of the 0.4 host model that 0.5 no longer has (sectors, crowd shards, the mode
// ladder, failover, the old gossip overlay and their examples), then this script itself.
// Run once from the repository root: node cleanup-0.5.mjs
import { existsSync, readdirSync, rmdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

const files = [
  'docs/es/guide/sectors.md',
  'docs/guide/sectors.md',
  'docs/public/examples/worldboss-crowd.png',
  'docs/public/frames/crowd-chart.png',
  'docs/public/frames/crowd-moments.png',
  'docs/public/frames/few-players.png',
  'docs/public/frames/worldboss-2000.png',
  'docs/public/frames/worldboss-chests.png',
  'docs/public/frames/worldboss-crash.png',
  'docs/public/frames/worldboss-crossing.png',
  'docs/public/frames/worldboss-picked.png',
  'docs/public/frames/worldboss-respawn.png',
  'docs/public/frames/worldboss-takeover.png',
  'examples/bench/mesh-scale.ts',
  'examples/bench/stress-sectors.ts',
  'examples/crowd/crowd.ts',
  'examples/crowd/frames/crowd-after.svg',
  'examples/crowd/frames/crowd-before.svg',
  'examples/crowd/frames/crowd-chart.svg',
  'examples/crowd/frames/crowd-during.svg',
  'examples/few/few.ts',
  'examples/few/frames/few.svg',
  'examples/worldboss/moments.ts',
  'native/core/src/sectors.rs',
  'packages/mesh/src/bootstrap.ts',
  'packages/mesh/src/crowd.ts',
  'packages/mesh/src/dilation.ts',
  'packages/mesh/src/elastic.ts',
  'packages/mesh/src/failover.ts',
  'packages/mesh/src/modes.ts',
  'packages/mesh/src/overlay.ts',
  'packages/mesh/src/simnet.ts',
  'packages/mesh/src/world-links.ts',
  'packages/mesh/test/crowd-example.test.ts',
  'packages/mesh/test/crowd.test.ts',
  'packages/mesh/test/few-example.test.ts',
  'packages/mesh/test/world-links.test.ts',
  'packages/mesh/test/worldboss.test.ts',
  'packages/world/src/actions.ts',
  'packages/world/src/handoff.ts',
  'packages/world/src/sectors.ts',
];

let removed = 0;
for (const f of files) {
  if (!existsSync(f)) continue;
  rmSync(f);
  removed++;
  // Folders left empty go too (examples/crowd, examples/few…).
  for (let d = dirname(f); d !== '.' && existsSync(d) && readdirSync(d).length === 0; d = dirname(d)) rmdirSync(d);
}
console.log(`${removed} of ${files.length} files removed`);
rmSync(new URL(import.meta.url).pathname);
