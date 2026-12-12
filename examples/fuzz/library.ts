// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Library fuzz: hostile values (as a cheating peer could send them) into every entry point
 * that reads data from other players. A good entry point either ignores the value or throws an
 * Error and keeps its state; it never hangs, never takes seconds, never lets NaN or a prototype
 * key into the game state, and keeps working afterwards.
 *
 * Run: npx tsx examples/fuzz/library.ts [iterations]
 */
import { Rng } from '@mesh2play/core';
import { Chat, CrowdShards, ElasticSectors, Netplay } from '@mesh2play/mesh';
import { DeltaCodec, ReplicaStore } from '@mesh2play/sync';
import { RemoteActions } from '@mesh2play/world';

const N = Number(process.argv[2] ?? 3000);
const rng = new Rng(42);
const pick = <T>(xs: readonly T[]): T => xs[rng.int(0, xs.length - 1)]!;

/** A value a hostile peer could send as JSON (plus what a JS peer could send over a structured-clone channel). */
function hostile(depth = 0): unknown {
  const atoms: unknown[] = [null, undefined, true, false, 0, -0, 1, -1, 0.5, NaN, Infinity, -Infinity, 2 ** 53, -(2 ** 53), 1e308, Number.MAX_SAFE_INTEGER,
    '', 'a', 'x'.repeat(100_000), '\u0000', '\ud800', '__proto__', 'constructor', 'm2p.np', 'act', 'act-ack', 'chat', 'say', 'me', 'p1', 'p2', '42', '-1'];
  if (depth > 3 || rng.chance(4000)) return pick(atoms);
  if (rng.chance(5000)) {
    // Long arrays hold atoms only, so the fuzzer itself stays small.
    const len = pick([0, 1, 2, 3, 70, 5000]);
    return Array.from({ length: len }, () => (len > 70 ? pick(atoms) : hostile(depth + 1)));
  }
  const keys = ['t', 'm', 'i', 'uid', 'origin', 'target', 'tick', 'action', 'hops', 'applied', 'need', 'of', 'sync', 'h', 'fix', 'state', 'drop', 'last',
    'spawn', 'update', 'despawn', 'channel', 'text', 'to', 'cuts', 'pins', 'shards', '__proto__', 'constructor', 'x', 'y'];
  const o: Record<string, unknown> = {};
  for (let k = 0; k < rng.int(0, 6); k++) Object.defineProperty(o, pick(keys), { value: hostile(depth + 1), enumerable: true, configurable: true, writable: true });
  return o;
}

/** A real message with some of its fields (at any depth) swapped for hostile values. */
function mutate(v: unknown, depth = 0): unknown {
  if (rng.chance(1500)) return hostile(depth + 2);
  if (Array.isArray(v)) return v.map((x) => mutate(x, depth + 1));
  if (v && typeof v === 'object') {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (!rng.chance(500)) o[k] = mutate(x, depth + 1);
    return o;
  }
  return v;
}

const problems: string[] = [];
const time = <T>(what: string, fn: () => T): T | undefined => {
  const t0 = performance.now();
  try {
    return fn();
  } catch (e) {
    if (!(e instanceof Error)) problems.push(`${what}: threw a non-Error ${String(e)}`);
    else if (!(e instanceof TypeError || e instanceof RangeError || /^[A-Za-z]+: /.test(e.message))) problems.push(`${what}: unexpected ${e.name}: ${e.message.slice(0, 120)}`);
    return undefined;
  } finally {
    const ms = performance.now() - t0;
    if (ms > 200) problems.push(`${what}: took ${Math.round(ms)} ms`);
  }
};
const bad = (v: unknown): boolean => {
  if (typeof v === 'number') return !Number.isFinite(v);
  if (Array.isArray(v)) return v.some(bad);
  if (v && typeof v === 'object') return Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null ? false : Object.keys(v).includes('__proto__') || Object.values(v).some(bad);
  return false;
};

// 1. DeltaCodec.decode: random bytes and mutated good packets.
const codec = new DeltaCodec({ x: { step: 0.1 }, y: { step: 0.1 }, hp: 'int', name: 'str' });
const good = codec.encode({ tick: 5, spawn: [[1, { x: 1, y: 2, hp: 3, name: 'a' }]], update: [[2, { x: 4 }]], despawn: [3] });
for (let i = 0; i < N * 10; i++) {
  const b = rng.chance(5000) ? Uint8Array.from({ length: rng.int(0, 64) }, () => rng.int(0, 255)) : good.map((x) => (rng.chance(1500) ? rng.int(0, 255) : x));
  const p = time('DeltaCodec.decode', () => codec.decode(b));
  if (p && bad(p)) problems.push(`DeltaCodec.decode let a bad value through: ${JSON.stringify(p).slice(0, 100)}`);
}

// 2. ReplicaStore.apply: hostile packets change nothing or throw and change nothing.
const store = new ReplicaStore();
store.apply({ tick: 1, spawn: [[1, { x: 1 }]] });
for (let i = 0; i < N; i++) {
  const before = JSON.stringify([...store.entities]);
  const tpl = { tick: i + 2, spawn: [[rng.int(1, 5), { x: 1, y: 2, name: 'n' }]], update: [[1, { x: 3 }], [rng.int(1, 9), { hp: 4 }]], despawn: [rng.int(1, 5)] };
  const r = time('ReplicaStore.apply', () => store.apply((rng.chance(2000) ? hostile() : mutate(tpl)) as never));
  if (r === undefined && JSON.stringify([...store.entities]) !== before) problems.push('ReplicaStore.apply threw but changed state');
  for (const [id, s] of store.entities) if (!Number.isSafeInteger(id) || bad(s)) problems.push(`ReplicaStore holds a bad entity ${id}: ${JSON.stringify(s).slice(0, 80)}`);
}

// 3. RemoteActions.receive.
const acts = new RemoteActions<unknown>({ me: 'me', send: () => {}, ownerOf: (id) => (id === 1 ? 'me' : id === 2 ? 'p2' : undefined) });
for (let i = 0; i < N; i++) {
  const from = pick(['p1', 'p2', '__proto__']);
  const tpl = rng.chance(5000) ? { t: 'act', uid: `${from}:${i}`, origin: from, target: rng.int(0, 3), tick: i, action: { dmg: 5 }, hops: rng.int(0, 5) } : { t: 'act-ack', uid: `me:${rng.int(0, 9)}`, applied: true };
  const evs = time('RemoteActions.receive', () => acts.receive(from, (rng.chance(2000) ? hostile() : mutate(tpl)) as never));
  for (const e of evs ?? []) if (e.type === 'apply' && (!Number.isSafeInteger(e.target) || typeof e.origin !== 'string')) problems.push(`RemoteActions applied a bad action ${JSON.stringify(e).slice(0, 80)}`);
  if (evs && !Array.isArray(evs)) problems.push('RemoteActions.receive returned a non-array');
  time('RemoteActions.tick', () => acts.tick(i));
}

// 4. Layouts published by a region's authority (or someone pretending to be it).
const crowd = new CrowdShards();
const elastic = new ElasticSectors({ width: 256, height: 256 });
const goodCrowd = (() => { const c = new CrowdShards(); c.update(500, ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']); return c.toJSON(); })();
const goodElastic = (() => { const e = new ElasticSectors({ width: 256, height: 256, maxLoad: 4 }); e.update(Array.from({ length: 60 }, (_, k) => ({ x: (k * 37) % 256, y: (k * 91) % 256 }))); e.pin('boss', { x: 10, y: 10, w: 20, h: 20 }); return e.toJSON(); })();
for (let i = 0; i < N; i++) {
  const l = rng.chance(2000) ? hostile() : mutate(rng.chance(5000) ? goodCrowd : goodElastic);
  time('CrowdShards.load', () => crowd.load(l as never));
  time('ElasticSectors.load', () => elastic.load(l as never));
}
if (crowd.shards.length) time('CrowdShards.ownerOf after fuzz', () => crowd.ownerOf(5));
time('ElasticSectors.sectorAt after fuzz', () => elastic.sectorAt(10, 10));

// 5. Chat and Netplay: what arrives from a peer.
type Fn = (from: string, msg: unknown) => void;
const fakeLinks = () => {
  const fns: Fn[] = [];
  return { fns, links: { broadcast: () => 1, send: () => true, onMessage: (fn: Fn) => (fns.push(fn), () => {}) } };
};
const c = fakeLinks();
const chat = new Chat({ links: c.links });
const lines: unknown[] = [];
chat.onLine((l) => lines.push(l));
for (let i = 0; i < N; i++) {
  const m = rng.chance(2000) ? hostile() : mutate(pick([{ t: 'm2p.chat', c: 'say', x: 'hello' }, { t: 'm2p.chat', c: 'whisper', w: true, x: 'psst' }]));
  time('Chat receive', () => c.fns.forEach((fn) => fn(pick(['p1', 'p2']), m)));
}
for (const l of lines as { text: unknown; channel: unknown }[]) if (typeof l.text !== 'string' || typeof l.channel !== 'string') problems.push(`Chat delivered a line with a bad text or channel: ${JSON.stringify(l).slice(0, 80)}`);

const n = fakeLinks();
type S = { v: number };
const np = new Netplay<number>({
  links: n.links, me: 'me', players: ['me', 'p1', 'p2'], emptyInput: 0,
  sim: (() => {
    let s: S = { v: 0 };
    return { snapshot: () => ({ ...s }), restore: (x: S) => void (s = { ...x }), step: (inputs: Record<string, number>) => void (s = { v: s.v + Object.keys(inputs).length }) };
  })(),
});
for (let i = 0; i < N; i++) {
  const match = (np as unknown as { match: string }).match;
  const tpl = pick<object>([
    { t: 'm2p.np', m: match, i: [[np.currentTick + rng.int(-3, 3), rng.int(0, 3)]] },
    { t: 'm2p.np', m: match, need: rng.int(0, 50), of: 'me' },
    { t: 'm2p.np', m: match, sync: 60, h: 123 },
    { t: 'm2p.np', m: match, fix: 60, of: 'p1' },
    { t: 'm2p.np', m: match, fix: 60, of: 'me', state: { v: 1 } },
    { t: 'm2p.np', m: match, drop: 'p2', last: 10 },
  ]);
  const m = rng.chance(2000) ? hostile() : mutate(tpl);
  time('Netplay receive', () => n.fns.forEach((fn) => fn(pick(['p1', 'p2', 'me', 'x']), m)));
  if (i % 10 === 0) time('Netplay.tick', () => np.tick(0));
}

console.log(`reached: ${lines.length} chat lines shown, ${store.entities.size} replicated entities, netplay at tick ${np.currentTick}, ${crowd.shards.length} crowd shards loaded`);
console.log(`${N} rounds per entry point · ${problems.length} problems`);
for (const p of [...new Set(problems)].slice(0, 40)) console.log(' -', p);
