// Mesh2Play — developed by Serot.Dev — MIT License
/** Differential fuzzing: 30,000 valid, mutated and random packets decoded by TypeScript and Rust must give the same result. */
import { execFileSync } from 'node:child_process';
import { DeltaCodec, type DeltaPacket, type EntityState, type FieldCodec } from '../packages/verified/src/index';

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const schema: [string, FieldCodec][] = [['x', { step: 0.25 }], ['hp', 'int'], ['name', 'str'], ['ok', 'bool'], ['f', 'f32'], ['d', 'f64']];
const codec = new DeltaCodec(Object.fromEntries(schema));
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const ri = (n: number) => Math.floor(rnd() * n);
const names = ['x', 'hp', 'name', 'ok', 'f', 'd', 'zz', 'q', 'w'];
const loose = (): EntityState[string] => [ri(1000) - 500, rnd() * 100, `é${ri(9)}`, rnd() < 0.5, null][ri(5)]!;
const state = (): EntityState => {
  const s: EntityState = {};
  for (let i = 0; i < ri(5); i++) {
    const k = ri(9);
    s[names[k]!] = k === 0 ? ri(100) / 4 : k === 1 ? ri(1000) - 500 : k === 2 ? `n${ri(9)}` : k === 3 ? rnd() < 0.5 : k < 6 ? rnd() * 10 : loose();
  }
  return s;
};
const packets: Uint8Array[] = [];
for (let i = 0; i < 30000; i++) {
  const p: DeltaPacket = { tick: ri(1e6) };
  if (rnd() < 0.7) p.spawn = Array.from({ length: ri(4) }, () => [ri(1e5), state()]);
  if (rnd() < 0.7) p.update = Array.from({ length: ri(4) }, () => [ri(1e5), state()]);
  if (rnd() < 0.5) p.despawn = Array.from({ length: ri(4) }, () => ri(1e5));
  let b = codec.encode(p);
  const m = ri(5);
  if (m === 1) {
    b = b.slice();
    b[ri(b.length)] ^= 1 << ri(8);
  } else if (m === 2) b = b.slice(0, ri(b.length));
  else if (m === 3) b = Uint8Array.from([...b, ri(256)]);
  else if (m === 4) b = Uint8Array.from({ length: ri(24) }, () => ri(256));
  packets.push(b);
}
const hex = packets.map((b) => Buffer.from(b).toString('hex')).join('\n') + '\n';
const bin = new URL('./core/target/release/examples/delta_fuzz', import.meta.url).pathname;
const out = execFileSync(bin, [JSON.stringify(schema)], { input: hex, maxBuffer: 1 << 28 }).toString().trim().split('\n');
const sortKeys = (v: Json): Json =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k]!)])) : v;
let diffs = 0, refused = 0, slowest = 0;
for (let i = 0; i < packets.length; i++) {
  let ts = 'ERR';
  const t = performance.now();
  try {
    ts = JSON.stringify(sortKeys(JSON.parse(JSON.stringify(codec.decode(packets[i]!))) as Json));
  } catch (e) {
    refused++;
    if (!(e instanceof RangeError || e instanceof TypeError)) {
      diffs++;
      console.log('not a RangeError/TypeError:', (e as Error).message);
    }
  }
  slowest = Math.max(slowest, performance.now() - t);
  const rs = out[i] === 'ERR' ? 'ERR' : JSON.stringify(sortKeys(JSON.parse(out[i]!) as Json));
  if (rs !== ts && diffs++ < 8) console.log('DIFF', Buffer.from(packets[i]!).toString('hex'), '\n TS', ts.slice(0, 200), '\n RS', rs.slice(0, 200));
}
console.log(`delta fuzz: ${packets.length} packets, ${refused} refused, ${diffs} differences, slowest decode ${slowest.toFixed(2)} ms`);
if (diffs) process.exit(1);
