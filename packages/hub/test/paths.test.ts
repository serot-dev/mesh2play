// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Hostile path and query parameters (traversal, SQL, bad percent-encoding, invalid UTF-8,
 * huge ids) get the same status and error code from the Node and PHP hubs, and
 * never a 500. Runs when M2P_PHP_HUB is set.
 */
import { expect, it } from 'vitest';
import { createHub } from '@mesh2play/hub/server';
const php = process.env.M2P_PHP_HUB!;
const hub = createHub({ secret: 'd'.repeat(40), adminToken: 'a'.repeat(32), bcryptCost: 4, ratePerMinute: 1e9 });
type Err = { error?: string };
const node = (p: string, init?: RequestInit) => hub.fetch(new Request('http://n/v1' + p, init));
const remote = (p: string, init?: RequestInit) => fetch(php + '/v1' + p, init);
async function token(f: typeof node) {
  const email = `p${Math.random().toString(36).slice(2)}@ex.com`;
  const r = await f('/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Correct-horse-9' }) });
  const j = (await r.json()) as { token: string }; return j.token;
}
it.skipIf(!php)('hostile path parameters: same answer from both hubs, never a 500', async () => {
  const tn = await token(node), tp = await token(remote);
  expect(tn && tp).toBeTruthy();
  const vals = ['%zz', 'a+b', '%ED%A0%80', '%', '..%2F..%2Fetc', '%2F', '%00', "1'%20OR%201=1--", 'x'.repeat(300), '%F0%9F%98%80', '-1', '0', '1e3', '%25', '%C0%AF', 'null', 'a%20b', '%E2%80%AE'];
  const tmpl: [string, string][] = [['GET','/assets/V/contents'],['DELETE','/friends/V'],['POST','/friends/V'],['POST','/friends/V/block'],['GET','/guilds/V'],['POST','/guilds/V/join'],['POST','/guilds/V/leave'],['GET','/leaderboards/V'],['POST','/market/V/buy'],['POST','/market/V/cancel'],['GET','/nodes/V'],['GET','/receipts/V'],['POST','/trades/V/accept'],['POST','/trades/V/cancel']];
  let diffs = 0;
  for (const [m, t] of tmpl) for (const v of vals) {
    const p = t.replace('V', v);
    const init = (tok: string) => ({ method: m, headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, ...(m === 'GET' ? {} : { body: '{}' }) });
    const a = await node(p, init(tn)); const b = await remote(p, init(tp));
    const ea = a.status >= 400 ? ((await a.json().catch(() => ({}))) as Err).error : '';
    const eb = b.status >= 400 ? ((await b.json().catch(() => ({ error: 'NOTJSON' }))) as Err).error : '';
    // Apache answers some of these itself (an encoded slash, bad percent-encoding) with its own
    // 400/404 page before PHP runs: a web server's refusal, not a hub difference (HubClient maps it by status).
    if (eb === 'NOTJSON' && (b.status === 400 || b.status === 404)) continue;
    if (a.status !== b.status || ea !== eb || a.status >= 500 || b.status >= 500) { diffs++; console.log('D', m, p.slice(0, 50), a.status, ea, '|', b.status, eb); }
  }
  const qs = ['', '0', '-5', '2', '2.5', '1e3', '12abc', 'abc', '%20', '9'.repeat(20), 'x'.repeat(200)];
  const qt = ['/leaderboards/b?limit=V', '/ledger?after=V', '/ledger?limit=V', '/ledger?player=V', '/market?limit=V', '/market?kind=V', '/assets?limit=V', '/assets?account=V', '/assets?after=V'];
  for (const t of qt) for (const v of qs) {
    const p = t.replace('V', v);
    const init = (tok: string) => ({ headers: { authorization: `Bearer ${tok}` } });
    const a = await node(p, init(tn)); const b = await remote(p, init(tp));
    const ea = a.status >= 400 ? ((await a.json().catch(() => ({}))) as Err).error : JSON.stringify(Object.keys(await a.json() as object).sort());
    const eb = b.status >= 400 ? ((await b.json().catch(() => ({ error: 'NOTJSON' }))) as Err).error : JSON.stringify(Object.keys(await b.json() as object).sort());
    if (a.status !== b.status || ea !== eb || a.status >= 500 || b.status >= 500) { diffs++; console.log('D', p.slice(0, 50), a.status, ea, '|', b.status, eb); }
  }
  // Body sizes: the same limit per route (64 KiB, 80 KiB for saves and purchases, 512 KiB for webhooks).
  // (The Apple webhook is left out: whether it exists depends on each hub's configuration.)
  const routes = 'POST /auth/register;POST /auth/login;POST /auth/google;POST /auth/logout-all;POST /auth/password;POST /keys;POST /signal/announce;POST /signal/send;PUT /save;POST /receipts;POST /receipts/batch;POST /shop/buy;POST /trades;POST /trades/x/accept;POST /trades/x/cancel;POST /market;POST /market/x/buy;POST /market/x/cancel;PUT /assets/x/contents;POST /store/checkout;POST /store/webhook/stripe;POST /store/iap;POST /store/webhook/custom;POST /edge/ticket;POST /audits;POST /reports;POST /loot/reveal;POST /loot/claim;POST /offline/sync;POST /friends/x;POST /friends/x/block;POST /guilds;POST /guilds/x/join;POST /guilds/x/leave;POST /admin/resolve;POST /admin/trust;POST /admin/grant;POST /admin/ban'.split(';').map((r) => r.split(' ') as [string, string]);
  for (const kb of [60, 70, 90, 600]) for (const auth of [true, false]) for (const [m, p] of routes) {
    const body = JSON.stringify({ pad: 'x'.repeat(kb * 1024) });
    const init = (tok: string) => ({ method: m, headers: { ...(auth ? { authorization: `Bearer ${tok}` } : {}), 'content-type': 'application/json' }, body });
    const a = await node(p, init(tn)); const b = await remote(p, init(tp));
    const ea = a.status >= 400 ? ((await a.json().catch(() => ({}))) as Err).error : '';
    const eb = b.status >= 400 ? ((await b.json().catch(() => ({ error: 'NOTJSON' }))) as Err).error : '';
    if (a.status !== b.status || ea !== eb || a.status >= 500 || b.status >= 500) { diffs++; console.log('D', kb, auth, m, p, a.status, ea, '|', b.status, eb); }
  }
  expect(diffs).toBe(0);
}, 60_000);

it.skipIf(!php)('registration inputs (emails, passwords, types): same answer from both hubs', async () => {
  const pws = ['😀😀😀😀', '😀'.repeat(18), '😀'.repeat(19), 'a'.repeat(72), 'a'.repeat(73), '😀'.repeat(60), 'x'.repeat(201), 'Password', 'PASSWORD1', 'CONTRASEÑA', 'abc\u0000defgh', 'é'.repeat(8), 'é'.repeat(4), '        ', 12345678, null, ['a'], ''];
  const emails = ['A@B.CO', ' a@b.co ', 'a@b', 'a@b.c', 'a..b@c.co', '.a@b.co', 'a@-b.co', 'a@b-.co', 'ñ@b.co', 'a@xn--bcher-kva.ch', 'a@bücher.ch', 'a+tag@b.co', '"a"@b.co', 'a@b.co\n', 'x'.repeat(65) + '@b.co', 'a@' + 'b'.repeat(64) + '.co', 7, null];
  let diffs = 0;
  const send = async (f: typeof node, body: unknown) => { const r = await f('/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return `${r.status} ${r.status >= 400 ? ((await r.json()) as { error: string }).error : ''}`; };
  for (const pw of pws) { const e = `p${Math.random().toString(36).slice(2)}@ex.com`; const a = await send(node, { email: e, password: pw }), b = await send(remote, { email: e, password: pw }); if (a !== b) { diffs++; console.log('PW', JSON.stringify(pw).slice(0, 40), a, '|', b); } }
  for (const em of emails) { const pw = 'Correct-horse-9'; const u = Math.random().toString(36).slice(2, 6); const e = typeof em === 'string' ? `${u}${em.trimStart()}`.replace(/^/, em.startsWith(' ') ? ' ' : '') : em; const a = await send(node, { email: e, password: pw }), b = await send(remote, { email: e, password: pw }); if (a !== b) { diffs++; console.log('EM', JSON.stringify(e).slice(0, 50), a, '|', b); } }
  expect(diffs).toBe(0);
}, 60_000);
