// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A world boss fought by a crowd in one open world, kept by a committee whose leader crashes
 * halfway. Writes frames (the truth next to what three players see) to examples/worldboss/frames/.
 *
 * Run: npx tsx examples/worldboss/run.ts [players] [seed]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { runWorldBoss } from './worldboss';

const players = Number(process.argv[2] ?? 300);
const seed = Number(process.argv[3] ?? 1);
const t0 = performance.now();
const r = await runWorldBoss({ players, seed, frames: [12_000], framesAfterFall: [600], watch: [11, 15, 19] });
const ok = r.result === 'victory' && r.hits.shown.length === 1 && r.chests.disputed === 0 && r.chests.picked === r.chests.dropped;
console.log(`${players} players · ${r.result} after ${r.seconds.toFixed(0)} s (computed in ${((performance.now() - t0) / 1000).toFixed(0)} s) · ${r.deaths} deaths · ${r.dodged} of the attacks' targets walked out in time`);
console.log(`committee of ${r.committee.size}; its leader crashed at ${((r.committee.crashAt ?? 0) / 1000).toFixed(1)} s, the whole crowd showed the next leader's state ${r.committee.followedMs === null ? 'never' : `${(r.committee.followedMs / 1000).toFixed(1)} s later`}, and it had ${r.committee.fewestAfter ?? '?'} members again 5 s after; no screen waited more than ${r.committee.stallMs ?? '?'} ms for the boss (every screen ran it on meanwhile), and ${r.committee.back || 'none'} went back to an older state of it`);
console.log(`hits: ${r.hits.sent} (${r.hits.byCrashed} by the leader that crashed); every screen shows ${r.hits.shown.join(' or ')}`);
console.log(`boss state under 0.5 s old on ${(100 * r.fresh).toFixed(1)} % of the screens; the trees' root gets ${r.rootPerSecond.toFixed(0)} of their messages a second; each player sends ${r.perPlayerPerSecond.toFixed(0)} a second`);
console.log(`chests: ${r.chests.picked} of ${r.chests.dropped} picked up, ${r.chests.disputed} that two screens give to different players`);
console.log(`each player's six nearest heroes: ${((100 * r.near.seen) / Math.max(1, r.near.checks)).toFixed(1)} % drawn one by one, ${r.near.error.toFixed(2)} off where they are on average`);
mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
for (const f of r.frames) writeFileSync(new URL(`./frames/at-${Math.round(f.at / 1000)}s.svg`, import.meta.url), f.svg);
const aliveHits = r.hits.sent - r.hits.byCrashed;
const exact = r.hits.shown.length === 1 && r.hits.shown[0]! - aliveHits >= r.hits.byCrashed - 1 && r.hits.shown[0]! - aliveHits <= r.hits.byCrashed;
if (!ok || !exact || r.committee.followedMs === null || r.committee.followedMs > 6000 || (r.committee.stallMs ?? Infinity) > 300 || r.committee.back > 0 || r.committee.fewestAfter !== r.committee.size || r.fresh < 0.97 || r.near.seen < r.near.checks * 0.97) {
  console.error('worldboss: something is off');
  process.exit(1);
}
