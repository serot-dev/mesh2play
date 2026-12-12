// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Multi-process load test with real HTTP and real WebRTC.
 *
 *   npx tsx examples/load/run.ts --hub http://127.0.0.1:8080 --admin dev-admin-token \
 *     --workers 4 --players 25 --room 5 --play 20 --economy 20
 *
 * Each worker is a separate OS process. Players are grouped in rooms that
 * span processes; they meet through the hub (long-poll signalling), open
 * WebRTC data channels with each other and exchange binary packets at 20 Hz,
 * while judges push receipt batches to the hub. Run the same script from
 * several machines (with different --offset) against your staging hub to
 * test with real networks.
 */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1]! : d;
};
const hub = arg('hub', 'http://127.0.0.1:8080'), admin = arg('admin', 'dev-admin-token');
const W = Number(arg('workers', '4')), P = Number(arg('players', '25')), ROOM = Number(arg('room', '5'));
const PLAY = Number(arg('play', '15')), ECON = Number(arg('economy', '15')), OFFSET = Number(arg('offset', '0'));
const runId = `${Date.now().toString(36)}-${OFFSET}`;

const pct = (xs: number[], p: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((xs.length * p) / 100))]! : NaN);
const fmt = (xs: number[]) => `p50 ${pct(xs, 50).toFixed(1)} · p95 ${pct(xs, 95).toFixed(1)} · p99 ${pct(xs, 99).toFixed(1)} ms (${xs.length})`;

const workers = Array.from({ length: W }, (_, w) => fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), [hub, String(OFFSET + w * P), String(P), String(ROOM), admin], { execArgv: ['--import', 'tsx'] }));
const all = <T>(cmd: string, extra: Record<string, unknown> = {}) =>
  Promise.all(workers.map((w) => new Promise<T>((resolve) => {
    const on = (m: { cmd: string }) => {
      if (m.cmd !== cmd) return;
      w.off('message', on);
      resolve(m as T);
    };
    w.on('message', on);
    w.send({ cmd, ...extra });
  })));
await Promise.all(workers.map((w) => new Promise((r) => w.once('message', r))));

console.log(`hub ${hub} · ${W} processes × ${P} players = ${W * P} players, rooms of ${ROOM}`);
let t = performance.now();
const reg = await all<{ players: number; errors: number }>('register');
const made = reg.reduce((n, r) => n + r.players, 0);
console.log(`register: ${made} accounts in ${((performance.now() - t) / 1000).toFixed(1)} s`);
if (made < W * P) {
  // From one machine every player shares one address, and the hub's per-address limit refuses most of them.
  console.log(`  only ${made}/${W * P} signed up: from one machine, raise the hub's per-address limit (npm run hub:dev with RATE=1000000 BCRYPT_COST=8; PHP: rate_per_minute) or use several machines (--offset)`);
}

t = performance.now();
const con = await all<{ connected: number; connectMs: number[] }>('connect', { run: runId });
const connectMs = con.flatMap((c) => c.connectMs);
console.log(`webrtc mesh: ${con.reduce((n, c) => n + c.connected, 0)}/${W * P} players fully connected to their room in ${((performance.now() - t) / 1000).toFixed(1)} s · time to connect ${fmt(connectMs)}`);

const play = await all<{ sent: number; got: number; rtts: number[] }>('play', { arg: PLAY });
const sent = play.reduce((n, p) => n + p.sent, 0), got = play.reduce((n, p) => n + p.got, 0);
console.log(`gameplay: ${sent} packets sent, ${got} received (${((100 * got) / Math.max(1, sent)).toFixed(2)}% delivered, unreliable) · RTT ${fmt(play.flatMap((p) => p.rtts))}`);

const eco = await all<{ receipts: number; lat: Record<string, number[]>; errors: number }>('economy', { arg: ECON });
console.log(`economy: ${eco.reduce((n, e) => n + e.receipts, 0)} receipts final in ${ECON} s`);
const lat: Record<string, number[]> = {};
for (const e of eco) for (const [k, v] of Object.entries(e.lat)) (lat[k] ??= []).push(...v);
for (const [k, v] of Object.entries(lat)) console.log(`  hub ${k.padEnd(12)} ${fmt(v)}`);
console.log(`errors: ${eco.reduce((n, e) => n + e.errors, 0)}`);
for (const w of workers) w.send({ cmd: 'stop' });
setTimeout(() => process.exit(0), 500);
