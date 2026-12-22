// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The world boss in the browser (the docs' "Run it" page): fewer players than the terminal version,
 * and the frames drawn on the page instead of written to files.
 */
import { runWorldBoss } from './worldboss';

const frame = (globalThis as { __m2pFrame?: (svg: string, caption: string) => void }).__m2pFrame;
const players = 60;
console.log(`${players} players fight a world boss kept by a committee of the players guarding it…`);
const r = await runWorldBoss({ players, frames: [12_000], framesAfterFall: [1500], watch: [9, 13, 17] });
console.log(`${r.result} after ${r.seconds.toFixed(0)} s of game time · ${r.deaths} deaths · ${r.dodged} walked out of an attack in time`);
console.log(`committee of ${r.committee.size}; its leader crashed at ${((r.committee.crashAt ?? 0) / 1000).toFixed(1)} s, the whole crowd followed the next one ${r.committee.followedMs === null ? 'never' : `${(r.committee.followedMs / 1000).toFixed(1)} s later`}`);
console.log(`hits: ${r.hits.sent}; every screen shows ${r.hits.shown.join(' or ')} · chests: ${r.chests.picked} of ${r.chests.dropped} picked up, ${r.chests.disputed} disputed`);
for (const f of r.frames) frame?.(f.svg, `${(f.at / 1000).toFixed(0)} s: the truth (left) next to what three players see`);
