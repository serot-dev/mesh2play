// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Auth header fuzz: odd `Authorization` headers on `/v1/me`, Node hub vs a PHP hub.
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx tsx examples/fuzz/auth.ts
 */
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

const php = process.env.M2P_PHP_HUB ?? 'http://127.0.0.1:8789';
const node = createHub({ secret: 'd'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e9 });
const sides = [
  { url: 'http://node', f: (i: string, init?: RequestInit) => node.fetch(new Request(i, init)), token: '' },
  { url: php, f: (i: string, init?: RequestInit) => fetch(i, init), token: '' },
];
const email = `fa${Date.now()}@x.io`;
for (const s of sides) s.token = (await new HubClient({ url: s.url, fetch: s.f as typeof fetch }).register(email, 'password-123')).token;

const forms = (t: string) => [`Bearer ${t}`, `bearer ${t}`, `BEARER ${t}`, `Bearer  ${t}`, `Bearer ${t} `, ` Bearer ${t}`, `Bearer\t${t}`,
  `Bearer ${t}x`, `Bearer ${t.slice(0, -1)}`, `Bearer ${t.split('.').slice(0, 2).join('.')}.`, `Basic ${t}`, t, 'Bearer', 'Bearer ',
  `Bearer ${t},Bearer ${t}`, `Bearer ${t.replace(/\./g, '..')}`, `Bearer ${'a'.repeat(9000)}`];
let bad = 0;
const count = forms('x').length;
for (let i = 0; i < count; i++) {
  const st = await Promise.all(sides.map(async (s) => {
    const r = await s.f(`${s.url}/v1/me`, { headers: { authorization: forms(s.token)[i]! } });
    // A web server in front (nginx: 8 KiB of headers) may refuse a huge header with its own page
    // before PHP runs: a refusal all the same, as Apache's own 400/404 in the path suite.
    return r.status === 400 && !(r.headers.get('content-type') ?? '').includes('json') ? 'front-refused' : r.status;
  }));
  const same = st[0] === st[1] || (st[1] === 'front-refused' && st[0] === 401);
  if (st.some((x) => typeof x === 'number' && x >= 500) || !same) { bad++; console.log(i, forms('TOKEN')[i]!.slice(0, 40), 'node', st[0], 'php', st[1]); }
}
console.log(`${count} headers, ${bad} odd`);
