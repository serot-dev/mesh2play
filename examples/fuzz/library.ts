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
import { Chat, DualTopic, Netplay, TOPIC_TAG } from '@mesh2play/mesh';
import { DeltaCodec, ReplicaStore } from '@mesh2play/sync';
import { COMMITTEE_TAG, Committee } from '@mesh2play/verified';
import { MandateRoots } from '../../packages/mesh2play/src/mandates';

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
  const keys = ['t', 'm', 'i', 'k', 'n', 'term', 'l', 'a', 'q', 'w', 's', 'md', 'r', 'v', 'g', 'e', 'c', 'd', 'b', 'p', 'tick', 'need', 'of', 'sync', 'h', 'fix', 'state', 'drop', 'last',
    'spawn', 'update', 'despawn', 'channel', 'text', 'to', '__proto__', 'constructor', 'x', 'y'];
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

// 3. Committee.receive: what a member, a leader or anyone else could send to one keeping a shared thing.
type Boss = { hp: number };
const sent: unknown[] = [];
let clock = 0;
const keeper = new Committee<Boss, { d: number }>({
  me: 'me', id: 'boss', links: { send: (_p, m) => (sent.push(m), true) }, size: 3, tickMs: 100, now: () => clock,
  candidates: () => ['me', 'p1', 'p2', 'p3'].map((id) => ({ id })),
  spec: { spawn: () => ({ hp: 100 }), step: (b, acts) => ({ hp: b.hp - acts.reduce((t, a) => t + (typeof a.data?.d === 'number' ? a.data.d : 0), 0) }) },
});
for (let i = 0; i < 40; i++) {
  clock += 50;
  keeper.tick();
}
const commit = (k: string, x: object) => ({ t: COMMITTEE_TAG, i: 'boss', k, term: keeper.currentTerm, ...x });
for (let i = 0; i < N; i++) {
  const tpl = pick<object>([
    commit('b', { n: keeper.at + 1, l: 'p1', m: ['p1', 'me', 'p2'], a: [], h: 1 }),
    commit('k', { n: keeper.at, h: 1 }),
    commit('v', { c: 'p1', term: keeper.currentTerm + 1, n: keeper.at }),
    commit('x', { l: 'p1', m: ['p1', 'me'], md: [{ i: 'boss', term: 2, l: 'p1', m: ['p1', 'me'], v: [['p1', 'x']] }] }),
    commit('s', { n: 5, s: { hp: 3 }, h: 0, q: {}, w: {} }),
    commit('a', { a: { id: 'p1:1:1', by: 'p1', name: 'hit', data: { d: 3 } } }),
    commit('t', { p: 'p1', v: 10, s: 'sig' }),
    commit('m', {}),
    commit('g', {}),
  ]);
  const m = rng.chance(2000) ? hostile() : mutate(tpl);
  time('Committee.receive', () => keeper.receive(pick(['p1', 'p2', 'p3', 'x', '__proto__']), m));
  if (i % 5 === 0) {
    clock += 50;
    time('Committee.tick', () => keeper.tick());
  }
  if (sent.length > 1000) sent.length = 0;
}
if (bad(keeper.state) || !Number.isFinite(keeper.currentTerm)) problems.push(`Committee state went bad: ${JSON.stringify(keeper.state).slice(0, 80)} term ${keeper.currentTerm}`);

// 4. The trees many follow, and who leads them: what a neighbour, a parent or a child could send.
const tree = new DualTopic<unknown, number>({
  me: 'me', name: 'boss', root: 'r0', now: () => clock,
  links: { send: () => true, connect: () => {}, release: () => {} },
  near: () => ['p1', 'p2'],
});
for (let i = 0; i < N; i++) {
  const kind = pick(['d', 'j', 'q', 'c', 'p', 'k', 't', 'r', 'h', 'w', 'm', 'u', 'x', 'tell']);
  const tpl = { t: TOPIC_TAG, n: 'boss', k: kind, e: 1, d: { hp: 3 }, s: 'sig', r: 'r0', c: [], m: { '1:1': 2 }, v: 3, hs: ['p1'] };
  const m = rng.chance(2000) ? hostile() : mutate(tpl);
  time('DualTopic.receive', () => tree.receive(pick(['p1', 'p2', 'r0', 'x']), m));
  if (i % 10 === 0) {
    clock += 50;
    time('DualTopic.tick', () => tree.tick());
  }
}
const roots = new MandateRoots('boss');
roots.take([{ i: 'boss', term: 1, l: 'a', m: ['a', 'b', 'c'], v: [['a', ''], ['b', '']] }]);
for (let i = 0; i < N; i++) {
  const chain = rng.chance(2000) ? hostile() : mutate([{ i: 'boss', term: 2, l: 'b', m: ['b', 'a', 'c'], v: [['a', ''], ['b', '']] }]);
  time('MandateRoots.take', () => roots.take(Array.isArray(chain) ? chain : [chain]));
}
const cur = roots.current;
if (!cur || typeof cur.root !== 'string' || !Number.isFinite(cur.run)) problems.push(`MandateRoots lost its root: ${JSON.stringify(cur).slice(0, 80)}`);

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

console.log(`reached: ${lines.length} chat lines shown, ${store.entities.size} replicated entities, netplay at tick ${np.currentTick}, a committee in term ${keeper.currentTerm}, trees rooted at ${roots.current?.root}`);
console.log(`${N} rounds per entry point · ${problems.length} problems`);
for (const p of [...new Set(problems)].slice(0, 40)) console.log(' -', p);
