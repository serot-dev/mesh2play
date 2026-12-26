// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Query fuzz: odd query strings on every GET route, on the Node hub and a PHP hub. Prints
 * any 5xx and any route where the two hubs answer a different status.
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx tsx examples/fuzz/query.ts
 */
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

const php = process.env.M2P_PHP_HUB ?? 'http://127.0.0.1:8789';
const node = createHub({ secret: 'd'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e9 });
const sides = [
  { name: 'node', c: new HubClient({ url: 'http://node', fetch: (i, init) => node.fetch(new Request(i, init)) }) },
  { name: 'php', c: new HubClient({ url: php }) },
];
const email = `fz${Date.now()}@x.io`;
for (const s of sides) await s.c.register(email, 'password-123');

const paths = ['/me', '/me/export', '/worlds', '/signal/poll', '/save', '/ledger', '/assets', '/shop', '/trades', '/market',
  '/store', '/store/orders', '/beacon', '/leaderboards/main', '/friends', '/match', '/shared/world', '/shared/world/k', '/party',
  '/messages', '/invites', '/guilds/x', '/receipts/ab', '/nodes/ab', '/characters', '/characters/x/save'];
const names = ['after', 'limit', 'room', 'peer', 'wait', 'channels', 'mail', 'cursor', 'currency', 'offset', 'kind', 'queue', 'around'];
const values = ['', '-1', '0', '1e3', '99999999999999999999', '1.5', 'abc', '%00', 'a,b,,c', '９', '0x10', ' 1', '%E2%80%AE'];

const status = async (c: HubClient, p: string) => {
  try { await c.call('GET', p); return 200; } catch (e) { return e instanceof HubError ? e.status : -1; }
};
let bad = 0;
for (const p of paths) for (const n of names) for (const v of [...values, null]) {
  const q = v === null ? `${n}[]=1` : `${n}=${v}`;
  const path = `${p}?${q}`;
  const [a, b] = await Promise.all(sides.map((s) => status(s.c, path)));
  if (a! >= 500 || b! >= 500 || a === -1 || b === -1 || a !== b) { bad++; console.log(path, 'node', a, 'php', b); }
}
// Repeated and odd names: both hubs must read them the same way (the first one wins, names literal).
for (const q of ['after=0&after=abc', 'after=abc&after=0', 'a.b=1', 'channels=global&channels=nope', 'limit=5&limit=']) {
  const [a, b] = await Promise.all(sides.map((s) => status(s.c, `/messages?${q}`)));
  if (a !== b) { bad++; console.log('/messages?' + q, 'node', a, 'php', b); }
}
console.log(`${paths.length * names.length * (values.length + 1)} requests per hub, ${bad} odd`);
