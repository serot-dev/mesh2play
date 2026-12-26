// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Soak test of the Node hub: thousands of rooms, signals, messages, parties, queues and saves, an
 * hour of (fake) time between rounds; the heap must stay flat (nothing temporary is kept).
 *
 *   node --expose-gc --import tsx examples/bench/soak.ts [rounds]
 */
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/trust';
let t = 1_000_000_000;
const hub = createHub({ secret: 's'.repeat(40), adminToken: 'A', bcryptCost: 4, ratePerMinute: 1e12, now: () => t });
const mk = async (i: number) => {
  const c = new HubClient({ url: 'http://h', fetch: (u, init) => hub.fetch(new Request(u, init)), timeoutMs: 0 });
  const r = await c.register(`s${i}@x.dev`, 'a-good-password');
  const k = generateKeyPair(); await c.registerKey(k.secretKey, k.publicKey);
  return { c, id: r.account.id, k };
};
const users = await Promise.all(Array.from({ length: 20 }, (_, i) => mk(i)));
for (const u of users) for (const v of users) if (u !== v) await u.c.requestFriend(v.id).catch(() => {});
const heap = () => { (globalThis as { gc?: () => void }).gc?.(); return Math.round(process.memoryUsage().heapUsed / 1e6); };
const rounds = Number(process.argv[2] ?? 10);
for (let round = 0; round < rounds; round++) {
  for (let i = 0; i < 2000; i++) {
    const u = users[i % users.length]!, v = users[(i * 7 + 3) % users.length]!;
    const room = `room-${round}-${i % 50}`;
    t += 50;
    await u.c.announce(room, u.k.publicKey).catch(() => {});
    await u.c.poll(room, u.k.publicKey, 0).catch(() => {});
    await u.c.signal(room, u.k.publicKey, v.k.publicKey, 'x'.repeat(200)).catch(() => {});
    await u.c.sendMessage(v.id, 'hello').catch(() => {});
    await u.c.call("POST", "/match", { queue: `q-${round}`, size: 2 }).catch(() => {});
    await u.c.call('POST', '/party', {}).catch(() => {});
    await u.c.call('POST', '/party/leave', {}).catch(() => {});
    await u.c.call('POST', '/loot/reveal', { boxId: `b-${i % 10}` }).catch(() => {});
    await u.c.sharedPut(`player:${u.id}`, `k${i % 5}`, 0, { i }).catch(() => {});
    await u.c.call('GET', '/messages').catch(() => {});
  }
  t += 3_600_000; // an hour later: everything temporary should be swept
  await users[0]!.c.health();
  console.log(`round ${round}: heap ${heap()} MB`);
}
