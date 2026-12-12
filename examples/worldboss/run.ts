// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by thousands of players spread over elastic sectors.
 * Writes frames (truth next to what three players see) to examples/worldboss/frames/.
 *
 * Run: npx tsx examples/worldboss/run.ts [players]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { runWorldBoss } from './worldboss';

const players = Number(process.argv[2] ?? 2000);
const t0 = performance.now();
const r = await runWorldBoss({ players, frames: [200, 900], framesAfterKill: [4, 30], watch: [3, 7, 11] });
console.log(`${players} players · ${r.result} after ${r.seconds.toFixed(0)} s (computed in ${((performance.now() - t0) / 1000).toFixed(0)} s) · ${r.deaths} deaths`);
console.log(`sectors: ${r.sectors.final} at the end, busiest ${r.sectors.maxLoad} players · ${r.handoffs} handoffs · ownership errors ${r.ownershipErrors}`);
console.log(`boss damage ${r.bossDamage} + ${r.lateDamage} after it fell = hero damage ${r.heroDamage}? ${r.bossDamage + r.lateDamage === r.heroDamage} · boss owner gets ${r.bossInPerTick} messages per tick`);
console.table(r.latency);
console.log(`down per player: median ${r.downKbps.p50} kbit/s, max ${r.downKbps.max} · busiest player host up ${r.hostUpKbps.max} kbit/s (${r.hostUpKbps.profile})`);
console.log(`position error vs truth: all heroes in view mean ${r.positionError.mean} tiles (p95 ${r.positionError.p95}), heroes within 5 tiles mean ${r.positionError.nearMean} (p95 ${r.positionError.nearP95}) · area hits ${r.aoeHits}`);
console.log(`chests: ${r.chests.claimed}/${r.chests.dropped} picked up · hub mismatches ${r.hubMismatches}`);
mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
for (const f of r.frames) writeFileSync(new URL(`./frames/tick-${f.tick}.svg`, import.meta.url), f.svg);
