// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Generates cross-language test vectors from the TypeScript reference.
 * The Rust core must reproduce every value bit for bit.
 * Run: npx tsx native/vectors.ts
 */
import { writeFileSync } from 'node:fs';
import { Rng, canonicalJson, fnv1a, hashState, seedFrom } from '@mesh2play/core';
import { DeltaCodec, type DeltaPacket } from '@mesh2play/sync';
import { SectorGrid } from '@mesh2play/world';
import {
  AttemptChain, MerkleTree, batchHeader, hashValue, publicKeyOf, receiptId, sealedRng, signBatch, signValue, type Receipt,
} from '@mesh2play/trust';

const rng = [0, 1, 42, 123456789, 4294967295].map((seed) => {
  const r = new Rng(seed);
  const next = Array.from({ length: 8 }, () => r.next());
  const ints = Array.from({ length: 8 }, () => r.int(1, 6));
  const wide = Array.from({ length: 4 }, () => r.int(-1_000_000, 3_000_000_000));
  const chances = Array.from({ length: 8 }, () => r.chance(2500));
  return { seed, next, ints, wide, chances, state: r.getState().map((x) => x >>> 0) };
});

const seedParts: (string | number)[][] = [[], ['a'], ['a', 1], [1, 'a'], ['1'], [1], [1.5, -3, 0.1], ['ñ😀', 'z'], ['sealed', 'ab'.repeat(32), 'boss', 7], [1e21, 2 ** 53]];
const seeds = seedParts.map((parts) => ({ parts, seed: seedFrom(...parts) }));

const values: unknown[] = [
  null, true, false, 0, -0, 1, -1, 0.1, 1.5, 1e21, 1e-7, 123456789012, 2 ** 53, -2.5e-300,
  'plain', 'quote " back \\ nl \n tab \t cr \r bs \b ff \f ctl \u0001\u001f del \u007f', 'ñandú 😀    €',
  [], {}, [1, [2, [3]]],
  { b: 1, a: 2, A: 3, é: 4, z: { y: [null, { d: 1, c: 2 }] }, '😀': 5, 'ｚ': 6, '': 7, '10': 8, '9': 9 },
];
const json = values.map((v) => ({ value: v, canonical: canonicalJson(v), hashState: hashState(v), hashValue: hashValue(v) }));
const fnv = ['', 'a', 'mesh2play', 'ñ😀'].map((s) => ({ s, h: fnv1a(s) }));

const sk = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
const pk = publicKeyOf(sk);
const signed = values.slice(15).map((v) => ({ value: v, sig: signValue(sk, v) }));

const receipts: Receipt[] = Array.from({ length: 5 }, (_, i) => ({
  kind: 'gold', player: `p${i}`, data: { gold: i * 10, note: 'ñ' }, sector: 3, tick: 100 + i, checkpoint: 'cp-1', value: i * 10,
}));
const receiptVectors = {
  receipts,
  ids: receipts.map(receiptId),
  merkle: [1, 2, 3, 4, 5].map((n) => new MerkleTree(receipts.slice(0, n)).root),
  header: batchHeader(receipts),
  batchSig: signBatch(sk, pk, receipts),
};

const chain = new AttemptChain('cp-genesis');
const heads = [chain.append(1, { move: 'n' }), chain.append(5, { attack: 7 }, 'state-hash'), chain.append(5, [1, 2.5, 'x'])];
const sealed = sealedRng('ab'.repeat(32), 'boss', 7);
const sealedInts = Array.from({ length: 8 }, () => sealed.int(1, 1000));

const schema: [string, 'int' | 'f32' | 'f64' | 'bool' | 'str' | { step: number }][] = [['x', { step: 0.25 }], ['y', { step: 0.25 }], ['hp', 'int'], ['alive', 'bool'], ['name', 'str'], ['speed', 'f32'], ['mass', 'f64']];
const codec = new DeltaCodec(Object.fromEntries(schema));
const packets: DeltaPacket[] = [
  { tick: 0 },
  { tick: 1, despawn: [7, 3, 1_000_000] },
  { tick: 123456789, spawn: [[42, { x: -12.25, y: 3.5, hp: 100, alive: true, name: 'Ana ñ', speed: 1.5, mass: 0.1, guild: 'Rojos', score: -42, ratio: 0.333, ok: false, nada: null }]] },
  { tick: 2 ** 40, update: [[9_007_199_254_740_991, { hp: null, x: 2000.75 }], [3, { y: -0.25 }], [-5, { hp: -64 }]] },
  { tick: 9, spawn: [[1, { x: 1e6 }]], update: [[2, { x: 0.1, y: 0.37 }]], despawn: [0] },
];
const delta = { schema, packets: packets.map((p) => { const bytes = codec.encode(p); return { packet: p, hex: Buffer.from(bytes).toString('hex'), decoded: codec.decode(bytes) }; }) };

const grid = new SectorGrid({ width: 500, height: 300, sectorSize: 64 });
const walk = Array.from({ length: 40 }, (_, i) => ({ x: 62 + (i % 5) * 0.75 + Math.floor(i / 10) * 10, y: 63 + (i % 3) }));
let owner: number | undefined;
const sectors = { width: 500, height: 300, size: 64, margin: 2, points: walk.map((p) => ({ ...p, sector: grid.sectorOf(p.x, p.y), owner: (owner = grid.ownerOf(owner, p.x, p.y, 2)) })) };

writeFileSync(
  new URL('./core/tests/vectors.json', import.meta.url),
  JSON.stringify({ rng, seeds, json, fnv, keys: { sk, pk }, signed, receipts: receiptVectors, attempt: { checkpoint: 'cp-genesis', heads, log: chain.toJSON() }, sealed: { seed: 'ab'.repeat(32), labels: ['boss', 7], ints: sealedInts }, delta, sectors }, null, 1),
);
console.log('vectors written');
