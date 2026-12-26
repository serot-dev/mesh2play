// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Hub load benchmark: what the hub pays per player. Measures the reference
 * TypeScript hub in-process (no network) for the three requests that
 * dominate at scale: idle signalling polls, receipt batches and saves.
 * Point M2P_HUB at a deployed hub (e.g. the PHP one) to measure it instead.
 *
 * Run: npx tsx examples/bench/hub-load.ts
 */
import { performance } from 'node:perf_hooks';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch, signReceipt, type Receipt } from '@mesh2play/trust';

const remote = process.env.M2P_HUB;
const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e9 });
const client = () =>
  remote ? new HubClient({ url: remote }) : new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });

async function measure(name: string, n: number, conc: number, fn: (i: number) => Promise<unknown>) {
  let i = 0;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: conc }, async () => { while (i < n) await fn(i++); }));
  const s = (performance.now() - t0) / 1000;
  console.log(`${name.padEnd(34)} ${(n / s).toFixed(0).padStart(7)} req/s`);
  return n / s;
}

const users = await Promise.all(Array.from({ length: 4 }, async (_, u) => {
  const c = client();
  await c.register(`bench${u}${Date.now()}@test.dev`, 'a-good-password');
  const k = generateKeyPair();
  await c.registerKey(k.secretKey, k.publicKey);
  await c.announce('bench-room', k.publicKey);
  return { c, k };
}));

const poll = await measure('signal poll (idle player)', 4000, 16, (i) => users[i % 4]!.c.poll('bench-room', users[i % 4]!.k.publicKey));
await measure('save (cloud save)', 2000, 16, async (i) => {
  const u = users[i % 4]!;
  const cur = await u.c.load();
  return u.c.save(cur.version, { i }).catch(() => {});
});
const keys = users.map((u) => u.k.publicKey);
const batch = await measure('receipt batch (20 receipts, 3 sigs)', 200, 8, (i) => {
  const subs = Array.from({ length: 20 }, (_, j) => {
    const r: Receipt = { kind: 'xp', player: `p${j}`, data: { xp: 10 }, sector: 1, tick: i * 100 + j, checkpoint: `cp${i}-${j}`, value: 5 };
    return { receipt: r, members: keys.slice(0, 3), signatures: users.slice(0, 3).map((u) => signReceipt(u.k.secretKey, u.k.publicKey, r)) };
  });
  return users[0]!.c.submitReceipts(subs);
});

const agg = await measure('aggregated batch (100 receipts)', 100, 8, (i) => {
  const list: Receipt[] = Array.from({ length: 100 }, (_, j) => ({ kind: 'xp', player: `p${j}`, data: { xp: 10 }, sector: 2, tick: i * 1000 + j, checkpoint: `agg${i}`, value: 5 }));
  return users[0]!.c.submitBatch({ receipts: list, members: keys.slice(0, 3), signatures: users.slice(0, 3).map((u) => signBatch(u.k.secretKey, u.k.publicKey, list)) });
});

// Capacity model: an idle player polls every 10 s and re-announces every 60 s
// (≈ 7 req/min); an active one submits receipts via its tribunal in batches.
const idlePerProcess = Math.floor((poll * 60) / 7);
console.log(`\n≈ ${idlePerProcess.toLocaleString('en')} connected idle players per hub process (signalling only)`);
console.log(`≈ ${Math.floor(batch * 20).toLocaleString('en')} receipts/s per hub process (individually signed)`);
console.log(`≈ ${Math.floor(agg * 100).toLocaleString('en')} receipts/s per hub process (aggregated batches)`);
