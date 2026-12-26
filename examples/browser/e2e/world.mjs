// Mesh2Play — developed by Serot.Dev — MIT License
/* global window, setTimeout, URL, fetch */
// The open world in real Chrome pages, a real hub over HTTP: no rooms, each player links over
// WebRTC only with the players near it, and sees one come into sight and go out of it; a fourth comes
// near all three, and a link of its own that is cut comes back signalled through another player, not
// the hub; then three enter a big room, which plays by
// areas too. The first two keep a chest, and the third, far from them, watches what it gives. All
// the signalling goes through an edge hub; the home hub only signs in and seats.
//   node examples/browser/e2e/world.mjs
// Needs Chrome (CHROME=path) and puppeteer-core (PUPPETEER=path to its entry, or installed).
import { createServer } from 'node:http';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const pkgs = ['core', 'ecs', 'world', 'rules', 'sync', 'net', 'trust', 'auth', 'hub', 'mesh', 'client', 'sdk', 'verified'];
const js = (await build({ entryPoints: [path.join(here, 'world.ts')], bundle: true, format: 'esm', write: false, target: 'es2022',
  alias: { ...Object.fromEntries(pkgs.map((p) => [`@mesh2play/${p}`, path.join(root, `packages/${p}/src/index.ts`)])), mesh2play: path.join(root, 'packages/mesh2play/src/index.ts') } })).outputFiles[0].text;
const page = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>`));
await new Promise((r) => page.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${page.address().port}`;
const { createHub, toNodeHandler } = await import(path.join(root, 'packages/hub/dist/server.js'));
const hub = createHub({ secret: 'w'.repeat(40), adminToken: 'an-admin-token', bcryptCost: 4, ratePerMinute: 1e6, allowedOrigins: [origin], iceServers: [], committeeValuePerHour: 1000, witnessedValuePerHour: 5000, roomTypes: { royale: { max: 50, visibility: ['private'] } } });
// The links' signals handed to a hub, by pair; and every signalling request, by hub.
const hubSignals = new Map();
const signalling = { home: 0, edge: 0 };
// How often what is published was asked for.
let asked = 0;
// What things gave, as it came to the hub: with the signature of a witness, and without.
const gifts = { witnessed: [], alone: 0 };
const counted = (which, target) => async (req) => {
  if (new URL(req.url).pathname.includes('/signal/')) signalling[which]++;
  if (new URL(req.url).pathname.endsWith('/v1/publications')) asked++;
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/signal/send')) {
    const body = await req.clone().json().catch(() => null);
    const sig = (() => { try { return JSON.parse(body?.data ?? ''); } catch { return null; } })();
    if (sig?.t === 'rtc' && sig.ch === undefined) {
      const pair = [body.from, body.to].sort().join('|');
      hubSignals.set(pair, (hubSignals.get(pair) ?? 0) + 1);
    }
  }
  const res = target.fetch(req.clone());
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/receipts')) {
    const sent = (await req.json().catch(() => null))?.receipts ?? [], { results = [] } = await (await res).clone().json();
    for (const [i, r] of sent.entries()) if (!r.witness) gifts.alone++;
    else if (results[i]?.status === 'final') gifts.witnessed.push(r.witness.node);
  }
  return res;
};
const hubSrv = createServer(toNodeHandler(counted('home', hub)));
await new Promise((r) => hubSrv.listen(0, '127.0.0.1', r));
const hubUrl = `http://127.0.0.1:${hubSrv.address().port}`;
// An edge hub: signalling only, the same secret as the home hub (which hands out its tickets).
const edgeHub = createHub({ secret: 'w'.repeat(40), edgeOnly: true, homeUrl: hubUrl, revocationPollMs: 1000, ratePerMinute: 1e6, allowedOrigins: [origin] });
const edgeSrv = createServer(toNodeHandler(counted('edge', edgeHub)));
await new Promise((r) => edgeSrv.listen(0, '127.0.0.1', r));
const edgeUrl = `http://127.0.0.1:${edgeSrv.address().port}`;
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new'] });
const run = Date.now().toString(36), errors = [];
const open = async (name, x, extra = '') => {
  const ctx = await browser.createBrowserContext(); // its own storage: another device
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  // (The browser logs a 404 when a signal is for a player who left a moment before: expected.)
  p.on('console', (m) => m.type() === 'error' && !(m.text().includes('404') && m.location().url?.endsWith('/v1/signal/send')) && errors.push(`${name}: ${m.text()} ${m.location().url ?? ''}`));
  await p.goto(`${origin}/?hub=${encodeURIComponent(hubUrl)}&edge=${encodeURIComponent(edgeUrl)}&run=${run}&x=${x}${extra}`);
  return p;
};
const state = (p) => p.evaluate(() => (window.error ? { error: window.error } : window.state ? window.state() : null));
/** Waits (up to `s` seconds) until `ok` holds for the three states. */
const until = async (ok, s = 40) => {
  let st = [];
  for (let i = 0; i < s * 2; i++) {
    await new Promise((r) => setTimeout(r, 500));
    st = await Promise.all(pages.map(state));
    if (st.some((x) => x?.error)) fail(st);
    if (st.every(Boolean) && ok(st)) break;
  }
  if (!st.every(Boolean)) fail(st);
  return st;
};
const pages = [await open('ana', 0), await open('ben', 50), await open('cris', 400)];
const fail = (st) => {
  console.log(JSON.stringify({ states: st, errors }));
  console.log('browser e2e: FAILED');
  process.exit(1);
};
const sees = (s, other) => s.players.includes(other.me) && s.drawn.includes(other.me);
const steps = [];
// ana and ben are 50 apart and see each other; cris, 400 away, sees nobody and nobody sees it.
let [a, b, c] = await until(([x, y]) => sees(x, y) && sees(y, x));
steps.push({ near: sees(a, b) && sees(b, a) && c.players.length === 0 && !a.drawn.includes(c.me) });
// ana and ben keep a chest between them; cris, far from it, is drawn by the hub (the edge) to watch what it gives.
for (const p of [pages[0], pages[1]]) await p.evaluate(() => window.chest(false));
for (let i = 0; i < 30 && !gifts.witnessed.length; i++) {
  await new Promise((r) => setTimeout(r, 2000));
  await pages[0].evaluate(() => window.chest(true));
}
[a, b, c] = await until(() => true);
steps.push({ witness: gifts.witnessed.length > 0 && gifts.witnessed.every((k) => k === c.me) && c.players.length === 0 });
// cris walks over: it comes into sight of both.
await pages[2].evaluate(() => window.go(60, 30));
[a, b, c] = await until(([a, b, c]) => sees(c, a) && sees(c, b) && sees(a, c) && sees(b, c));
steps.push({ came: sees(c, a) && sees(c, b) && sees(a, c) && sees(b, c) });
// cris walks away again: out of sight of both, and its runner gone from their screens.
await pages[2].evaluate(() => window.go(400, 0));
[a, b, c] = await until(([a, b, c]) => !a.players.includes(c.me) && !b.players.includes(c.me) && !a.drawn.includes(c.me));
steps.push({ left: !a.players.includes(c.me) && !b.players.includes(c.me) && !a.drawn.includes(c.me) && sees(a, b), inWorld: a.scene === 'world' });
// dan, like a phone (it carries nothing for others), comes near all three.
pages.push(await open('dan', 900, '&bridge=0'));
await until(([, , , d]) => d.scene === 'world' && d.routes.length >= 2);
await pages[2].evaluate(() => window.go(60, 30));
await pages[3].evaluate(() => window.go(30, 10));
const near = ([a, b, c, d]) => [a, b, c].every((x) => sees(d, x) && sees(x, d)) && d.routes.length === 3 && d.routes.every((r) => r === 'direct');
let d;
[a, b, c, d] = await until(near);
steps.push({ dan: near([a, b, c, d]) });
// One of its links is cut: a new one, signalled through a player linked to both. None of its signals
// through the hub, or one (both sides may start it at once, before one knows such a player).
const viaHub = () => [a, b, c].reduce((n, x) => n + (hubSignals.get([x.me, d.me].sort().join('|')) ?? 0), 0);
const before = { signals: viaHub(), made: d.made };
await pages[3].evaluate(() => window.cut());
[a, b, c, d] = await until((st) => near(st) && st[3].made > before.made);
const cut = { made: d.made - before.made, viaHub: viaHub() - before.signals };
steps.push({ back: near([a, b, c, d]) && cut.made > 0, throughTheMesh: cut.viaHub <= 1 });
await pages[2].evaluate(() => window.go(400, 0));
// The three enter a big room (50 seats): ana and ben, 50 apart, see each other; cris, 400 away, nobody.
const code = await pages[0].evaluate(() => window.create());
await pages[1].evaluate((c) => window.join(c), code);
await pages[2].evaluate((c) => window.join(c), code);
// A new match: each walks back to its place.
for (const [i, x] of [0, 50, 400].entries()) await pages[i].evaluate((v) => window.go(v, 0), x);
[a, b, c] = await until(([x, y, z]) => x.scene === 'room' && z.scene === 'room' && sees(x, y) && sees(y, x));
steps.push({ room: a.scene === 'room' && c.scene === 'room' && sees(a, b) && sees(b, a) && c.players.length === 0 && !a.drawn.includes(c.me) });
// The staff publishes something: every page shows it, in the room or out of it, most of them told by another player.
const was = asked;
await fetch(`${hubUrl}/v1/admin/publications`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-token': 'an-admin-token' }, body: JSON.stringify({ id: 'hello', type: 'news', title: 'Hello' }) });
const t0 = Date.now();
[a, b, c, d] = await until((st) => st.every((x) => x.news[0] === 'Hello'), 90);
const news = { ms: Date.now() - t0, asked: asked - was };
steps.push({ news: [a, b, c, d].every((x) => x.news[0] === 'Hello') });
steps.push({ edge: signalling.home === 0 && signalling.edge > 0 });
const ok = !errors.length && steps.every((s) => Object.values(s).every(Boolean));
console.log(JSON.stringify({ steps, cut, news, signalling, gifts: { witnessed: gifts.witnessed.length, alone: gifts.alone }, ana: a, ben: b, cris: c, dan: d, errors }));
console.log(ok ? 'browser e2e: Chrome pages in an open world, then in a big room, link only with the players near them, over WebRTC; a link that was cut comes back through another player, not the hub; a player far away watches what a chest gives' : 'browser e2e: FAILED');
await browser.close(); page.close(); hubSrv.close(); edgeSrv.close();
process.exit(ok ? 0 : 1);
