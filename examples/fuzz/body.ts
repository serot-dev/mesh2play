// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Body fuzz: odd JSON bodies on every write route, on the Node hub and a PHP hub. Prints any
 * 5xx and any route where the two hubs answer a different status.
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx tsx examples/fuzz/body.ts
 */
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

const php = process.env.M2P_PHP_HUB ?? 'http://127.0.0.1:8789';
const node = createHub({ secret: 'd'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e9 });
const nodeFetch = (i: string, init?: RequestInit) => node.fetch(new Request(i, init));
const sides = [
  { name: 'node', url: 'http://node', f: nodeFetch, token: '' },
  { name: 'php', url: php, f: (i: string, init?: RequestInit) => fetch(i, init), token: '' },
];
const email = `fb${Date.now()}@x.io`;
for (const s of sides) s.token = (await new HubClient({ url: s.url, fetch: s.f as typeof fetch }).register(email, 'password-123')).token;

const routes = ['POST /keys', 'POST /signal/announce', 'POST /signal/send', 'POST /signal/attacked', 'PUT /save', 'POST /receipts',
  'POST /receipts/batch', 'POST /shop/buy', 'POST /trades', 'POST /trades/x/accept', 'POST /market', 'POST /market/x/buy',
  'PUT /assets/x/contents', 'POST /store/checkout', 'POST /store/iap', 'POST /edge/ticket', 'POST /audits', 'POST /reports',
  'POST /loot/reveal', 'POST /loot/claim', 'POST /offline/sync', 'POST /friends/x', 'POST /friends/x/block', 'POST /match',
  'PUT /shared/world/k', 'POST /party', 'POST /party/invite', 'POST /party/join', 'POST /party/kick', 'POST /party/lead',
  'POST /messages', 'POST /invites', 'POST /guilds', 'POST /guilds/x/join', 'POST /admin/trust', 'POST /admin/status', 'POST /admin/roles', 'POST /admin/mute', 'POST /admin/kick', 'POST /admin/ban', 'POST /market/x/bid', 'POST /exchange', 'POST /characters', 'POST /characters/x/rename', 'PUT /characters/x/save'];
const bodies = ['', 'null', '[]', '"x"', '1', '{}', '{', '{"a":1,"a":2}', '{"__proto__":{"admin":true}}', '{"constructor":{"prototype":{}}}',
  '{"text":"\\ud800"}', '{"to":1e400}', '{"size":-1,"queue":"q"}', '{"room":"r\\u0000"}', '[' .repeat(2000) + ']'.repeat(2000),
  '{"text":"' + 'x'.repeat(600) + '"}', '\ufeff', '{"x":"\\ud83d\\ude00"}', '{"x":"\\udc00"}', '{"value":' + '{"a":'.repeat(300) + '1' + '}'.repeat(300) + '}', '﻿{}'];

// Raw bytes that are not UTF-8: refused in both hubs, never turned into U+FFFD.
const raw: (string | Uint8Array<ArrayBuffer>)[] = [...bodies, new Uint8Array([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]), new Uint8Array([0xc0, 0xaf])];
let bad = 0, n = 0;
for (const r of routes) for (const b of raw) {
  const [method, path] = r.split(' ') as [string, string];
  const st = await Promise.all(sides.map(async (s) => {
    try {
      const res = await s.f(`${s.url}/v1${path}`, { method, body: b, headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/json' } });
      return res.status;
    } catch { return -1; }
  }));
  n++;
  if (st.some((x) => x >= 500 || x < 0) || st[0] !== st[1]) { bad++; console.log(r, typeof b === 'string' ? JSON.stringify(b.slice(0, 40)) : `bytes ${[...b].join(',')}`, 'node', st[0], 'php', st[1]); }
}
console.log(`${n} bodies per hub, ${bad} odd`);
