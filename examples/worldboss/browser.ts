// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The world boss in the browser (the docs' "Run it" page): fewer players than the terminal version,
 * and the frames drawn on the page instead of written to files.
 */
import { runWorldBoss } from './worldboss';

const frame = (globalThis as { __m2pFrame?: (svg: string, caption: string) => void }).__m2pFrame;
const players = 60;
console.log(`${players} players fight the boss over elastic sectors…`);
const r = await runWorldBoss({ players, frames: [200, 600], framesAfterKill: [4], watch: [3, 7, 11] });
console.log(`${r.result} after ${r.seconds.toFixed(0)} s of game time · ${r.deaths} deaths`);
console.log(`sectors: ${r.sectors.final} at the end, busiest ${r.sectors.maxLoad} players · ${r.handoffs} handoffs · ownership errors ${r.ownershipErrors}`);
console.log(`boss damage ${r.bossDamage} + ${r.lateDamage} after it fell = hero damage ${r.heroDamage}? ${r.bossDamage + r.lateDamage === r.heroDamage}`);
console.log(`position error vs truth: mean ${r.positionError.mean} tiles (p95 ${r.positionError.p95})`);
console.log(`chests: ${r.chests.claimed}/${r.chests.dropped} picked up · hub mismatches ${r.hubMismatches}`);
for (const f of r.frames) frame?.(f.svg, `Tick ${f.tick}: the truth (left) next to what three players see`);
