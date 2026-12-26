// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Load benchmark: N simulated players on one Dungeon server process.
 * Measures the full server cost per tick (simulation + AOI + delta
 * replication + MessagePack encoding) and bandwidth per player.
 *
 * Run: npx tsx examples/bench/load.ts 250 1000 2000
 */
import { performance } from 'node:perf_hooks';
import { Rng } from '@mesh2play/core';
import { BaseConnection, type Connection, type ServerTransport, type TransportKind } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { createDungeon } from '../dungeon/server';

const codec = msgpackCodec();
let bytes = 0;

/** Connection that only encodes and counts bytes (what a socket would send). */
class CountingConnection extends BaseConnection<{ name: string }> {
  readonly kind: TransportKind = 'memory';
  protected rawSend(msg: unknown) {
    bytes += (codec.encode(msg) as Uint8Array).length;
  }
  protected rawClose() {}
}

class BenchTransport implements ServerTransport<{ name: string }> {
  fns: ((c: Connection<{ name: string }>) => void)[] = [];
  onConnection(fn: (c: Connection<{ name: string }>) => void) {
    this.fns.push(fn);
  }
  connect(name: string) {
    const c = new CountingConnection({ name });
    this.fns.forEach((f) => f(c));
    return c;
  }
  async close() {}
}

async function run(players: number) {
  bytes = 0;
  const transport = new BenchTransport();
  const size = Math.max(256, Math.ceil(Math.sqrt(players) * 24));
  // Players spawn scattered over the map so the AOI behaves like a real world.
  const d = createDungeon({ transport, seed: 1, size, wolves: players * 2, spawn: 'random' });
  const rng = new Rng(9);
  const conns = Array.from({ length: players }, (_, i) => transport.connect(`bot${i}`));
  const ticks = 200;
  const times: number[] = [];
  for (let t = 0; t < ticks; t++) {
    // Each bot changes direction now and then (only intents, like a real client).
    for (const c of conns) if (rng.chance(500)) c.handleMessage({ t: 'input', dir: rng.int(-1, 7) });
    const t0 = performance.now();
    d.tick();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const p99 = times[Math.floor(times.length * 0.99)]!;
  const seconds = ticks / 20;
  console.log(
    `${String(players).padStart(5)} players · map ${size}x${size} · tick avg ${avg.toFixed(2)} ms · p99 ${p99.toFixed(2)} ms ` +
      `(budget 50 ms) · ${((bytes / players / seconds) / 1024).toFixed(1)} KiB/s per player`,
  );
}

const counts = process.argv.slice(2).map(Number).filter(Boolean);
for (const n of counts.length ? counts : [250, 1000]) await run(n);
