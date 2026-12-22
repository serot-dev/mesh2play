// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * A raid boss fought to the end by six players on very different connections,
 * kept by a committee whose leader crashes, a dropped player, three judges
 * auditing it and loot granted through the hub.
 *
 * Run: npx tsx examples/raid/run.ts
 */
import { runRaid } from './raid';

const r = await runRaid();
console.log(`${r.result} after ${r.seconds.toFixed(0)} s · led by ${r.host}${r.failoverAt !== null ? ` · it crashed at ${(r.failoverAt / 1000).toFixed(1)} s, the other member took over` : ''} · ${r.deaths} deaths`);
console.table(r.latency.map((l) => ({ player: l.name, 'RTT to first leader (ms)': l.rttToHost, 'press → seen p50 (ms)': l.p50, p95: l.p95, presses: l.presses, 'down kbit/s': l.kbps })));
console.log(`divergences ${r.divergences} · ghost entities ${r.ghosts} · loot reached the hub twice: ${r.duplicates}`);
for (const [p, h] of Object.entries(r.hub)) console.log(`  ${p.padEnd(16)} ${String(h.gold).padStart(4)} gold  ${h.items.join(', ')}`);
if (r.result !== 'victory' || r.divergences || r.ghosts || r.duplicates) process.exit(1);
