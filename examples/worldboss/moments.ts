// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Replays moments of the world boss with frames before, during and after:
 * two players walking towards each other across a sector border, and a
 * hero's death and respawn. The simulation is deterministic, so a first run
 * finds the moments and later runs replay them with frames.
 *
 * Run: npx tsx examples/worldboss/moments.ts [players]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { HERO0, TICK_MS, runWorldBoss } from './worldboss';

const players = Number(process.argv[2] ?? 300);
const seed = 'moments';
const first = await runWorldBoss({ players, seed });
mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
const save = (name: string, frames: { tick: number; svg: string }[], at: number) => {
  for (const f of frames) writeFileSync(new URL(`./frames/${name}${f.tick - at >= 0 ? '+' : ''}${f.tick - at}.svg`, import.meta.url), f.svg);
};

// 1. A border crossing with someone walking the other way, close by.
const c = first.crossings.find((x) => x.facing !== null && !x.recut); // walked over the border, not re-cut
if (!c) throw new Error('no crossing with someone walking the other way');
const cross = await runWorldBoss({
  players, seed, watch: [c.hero - HERO0, c.facing! - HERO0],
  frames: [-20, -10, 0, 10, 20].map((d) => c.tick + d), focus: { x: c.x, y: c.y, size: 30 },
});
save('crossing', cross.frames, c.tick);
console.log(`crossing: p${c.hero - HERO0} changes sector at tick ${c.tick}; p${c.facing! - HERO0} walks the other way, close by`);

// 2. A death and the respawn 8 s later, watched by the victim and the closest player.
const d = first.deathLog[0];
if (!d) {
  console.log('death: nobody died in this run (try more players)');
  process.exit(0);
}
const respawn = d.tick + 8000 / TICK_MS;
const death = await runWorldBoss({
  players, seed, watch: [d.hero - HERO0, (d.hero - HERO0 + 1) % players],
  frames: [d.tick - 2, d.tick + 2, respawn - 2, respawn + 10], focus: { x: 80, y: 80, size: 90 },
});
save('death', death.frames, d.tick);
console.log(`death: p${d.hero - HERO0} falls at tick ${d.tick} near (${d.x}, ${d.y}), respawns at tick ${respawn}`);
console.log(`replays identical: ${[cross, death].every((r) => r.handoffs === first.handoffs && r.heroDamage === first.heroDamage)}`);
