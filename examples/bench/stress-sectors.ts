// Mesh2Play — developed by Serot.Dev — MIT License
// Tries to break the sector system and prints what a host pays in a siege.
// Run: npx tsx examples/bench/stress-sectors.ts
import { SectorGrid } from '@mesh2play/world';
import { ElasticSectors, TimeDilation } from '@mesh2play/mesh';
import { selectTribunal, latencyWeight, measuredRtt } from '@mesh2play/trust';
import { DeltaCodec, Replicator, quantize } from '@mesh2play/sync';
import { Rng } from '@mesh2play/core';

const rng = new Rng(42);
const out: Record<string, unknown> = {};
const fightIn = (e: ElasticSectors, pts: { x: number; y: number }[]) => new Set(pts.map((p) => e.sectorAt(p.x, p.y).id)).size;

// A. A player strafing ±1 tile on a sector border for 60 s at 20 Hz.
{
  const g = new SectorGrid({ width: 512, height: 512, sectorSize: 64 });
  let naive = 0, sticky = 0, prev = g.sectorOf(63, 10), owner = prev;
  for (let t = 0; t < 1200; t++) {
    const x = 64 + (rng.int(0, 200) - 100) / 100;
    const s = g.sectorOf(x, 10);
    if (s !== prev) naive++;
    prev = s;
    const o = g.ownerOf(owner, x, 10, 2);
    if (o !== owner) sticky++;
    owner = o;
  }
  out['A. handoffs/min on a border (naive → sticky)'] = `${naive} → ${sticky}`;
}

// B. Two nodes, slightly different views of the same crowd.
{
  const pts = Array.from({ length: 70 }, () => ({ x: rng.int(0, 255), y: rng.int(0, 255) }));
  const auth = new ElasticSectors({ width: 256, height: 256, maxLoad: 64 });
  const other = new ElasticSectors({ width: 256, height: 256, maxLoad: 64 });
  auth.update(pts);
  other.update(pts.slice(0, 64));
  const before = JSON.stringify(auth.toJSON()) === JSON.stringify(other.toJSON());
  other.load(auth.toJSON());
  out['B. layouts agree (each computes → published)'] = `${before} → ${JSON.stringify(auth.toJSON()) === JSON.stringify(other.toJSON())}`;
}

// C. 80 players fighting a boss on the world's centre lines.
{
  const pts = Array.from({ length: 80 }, () => ({ x: 128 + rng.int(-10, 10), y: 128 + rng.int(-10, 10) }));
  const e = new ElasticSectors({ width: 256, height: 256, maxLoad: 64 });
  e.update(pts);
  const cut = fightIn(e, pts);
  e.pin('boss', { x: 112, y: 112, w: 32, h: 32 });
  e.update(pts);
  out['C. sectors a boss fight is cut into (unpinned → pinned)'] = `${cut} → ${fightIn(e, pts)}`;
}

// D. One 400 ms GC pause on a 50 ms tick.
{
  const d = new TimeDilation({ budgetMs: 50 });
  for (let i = 0; i < 10; i++) d.record(10);
  d.record(400);
  out['D. game speed after one GC pause'] = `${d.speedBp / 100}%`;
}

// E. A far node trying to look close (one colluding measurer reports 1 ms).
{
  const honest = Array.from({ length: 20 }, (_, i) => 40 + i * 10);
  let selfReported = 0, measured = 0;
  for (let s = 0; s < 1000; s++) {
    const base = honest.map((rtt, i) => ({ id: `n${i}`, weight: latencyWeight(100, rtt) }));
    if (selectTribunal(`b${s}`, 1, [...base, { id: 'far', weight: latencyWeight(100, 1) }], { size: 3 }).some((c) => c.id === 'far')) selfReported++;
    if (selectTribunal(`b${s}`, 1, [...base, { id: 'far', weight: latencyWeight(100, measuredRtt([1, 300, 310])) }], { size: 3 }).some((c) => c.id === 'far')) measured++;
  }
  out['E. seats won by a far node (self-reported → measured by others)'] = `${(selfReported / 10).toFixed(1)}% → ${(measured / 10).toFixed(1)}%`;
}

// F. Siege: 600 players in 64x64 tiles. What does each host pay per tick?
{
  const players = Array.from({ length: 600 }, (_, i) => ({ id: i, x: 2000 + rng.int(0, 63), y: 2000 + rng.int(0, 63), hp: 100 }));
  const e = new ElasticSectors({ width: 4096, height: 4096, maxLoad: 64 });
  e.update(players);
  const hosts = e.sectors().filter((s) => s.load > 0);
  const busiest = Math.max(...hosts.map((s) => s.load));
  const rep = new Replicator({ maxUpdates: 48 });
  const own = players.slice(0, busiest);
  const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int' });
  let bytes = 0, bin = 0, ms = 0;
  for (let tick = 0; tick < 40; tick++) {
    for (const p of players) { p.x += rng.int(-1, 1) * 0.25; p.y += rng.int(-1, 1) * 0.25; if (rng.int(0, 9) === 0) p.hp--; }
    const t0 = performance.now();
    const views = players.map((p) => ({ x: quantize(p.x, 0.25), y: quantize(p.y, 0.25), hp: p.hp }));
    const packets = own.map((me) => rep.build(me.id, tick, players.map((p, i) => [p.id, views[i]!, Math.hypot(p.x - me.x, p.y - me.y)] as const)));
    if (tick < 20) continue;
    ms += performance.now() - t0;
    for (const pkt of packets) if (pkt) {
      bytes += JSON.stringify(pkt).length;
      bin += codec.encode(pkt).length;
    }
  }
  const kbps = (bytes / 20) * 20 / 1000;
  out['F. siege: sectors used / busiest sector'] = `${hosts.length} / ${busiest} players`;
  out['F. siege host upload at 20 Hz, 48 updates per client (JSON → DeltaCodec)'] = `${(kbps / 1000).toFixed(2)} → ${((bin / 20) * 20 / 1e6).toFixed(2)} MB/s`;
  out['F. siege host CPU for replication'] = `${(ms / 20).toFixed(1)} ms per tick`;
}
console.table(out);
