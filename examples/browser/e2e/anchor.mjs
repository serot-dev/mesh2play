// Mesh2Play — developed by Serot.Dev — MIT License
/* global window, setTimeout */
// An anchor and real Chrome pages: two that let no UDP out (as on a school's or an office's
// network) play in a room through it; and two that can, link directly in a moment, playing through it
// meanwhile, with none of their signals through the hub.
//   node examples/browser/e2e/anchor.mjs
// Needs Chrome (CHROME=path) and puppeteer-core (PUPPETEER=path to its entry, or installed).
import { createServer } from 'node:http';
import { build } from 'esbuild';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { sources } from '../../../scripts/sources.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const js = (await build({ entryPoints: [path.join(here, 'anchor.ts')], bundle: true, format: 'esm', write: false, target: 'es2022', alias: sources() })).outputFiles[0].text;
const page = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>`));
await new Promise((r) => page.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${page.address().port}`;
const { createHub, toNodeHandler } = await import(path.join(root, 'packages/hub/dist/server.js'));
const { createAnchor, anchorKey } = await import(path.join(root, 'packages/anchor/dist/index.js'));
const secret = 'the secret of the anchor of this test', free = createServer();
await new Promise((r) => free.listen(0, '127.0.0.1', r));
const anchorPort = free.address().port;
await new Promise((r) => free.close(r));
const hub = createHub({ secret: 'a'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, allowedOrigins: [origin], iceServers: [], anchors: [{ url: `http://127.0.0.1:${anchorPort}`, key: anchorKey(secret), region: 'test' }] });
// The signals that open links handed to the hub, by pair.
const signals = new Map();
const hubSrv = createServer(toNodeHandler(async (req) => {
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/signal/send')) {
    const body = await req.clone().json().catch(() => null);
    const sig = (() => { try { return JSON.parse(body?.data ?? ''); } catch { return null; } })();
    if (sig?.t === 'rtc' && sig.ch === undefined) {
      const pair = [body.from, body.to].sort().join('|');
      signals.set(pair, (signals.get(pair) ?? 0) + 1);
    }
  }
  return hub.fetch(req);
}));
await new Promise((r) => hubSrv.listen(0, '127.0.0.1', r));
const hubUrl = `http://127.0.0.1:${hubSrv.address().port}`, run = Date.now().toString(36);
const anchor = await createAnchor({ hub: hubUrl, game: { id: `anchor-${run}` }, secret, port: anchorPort, log: () => {} });
while (!anchor.stats().hub) await new Promise((r) => setTimeout(r, 50));
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default; // a dev dependency: no browser is downloaded
const errors = [], steps = [];
/** Two pages in a room, with UDP or without: what they see once they see each other move. */
const play = async (udp) => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new'] });
  const open = async (name, room) => {
    const p = await (await browser.createBrowserContext()).newPage();
    p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    p.on('console', (m) => m.type() === 'error' && !m.text().includes('404') && errors.push(`${name}: ${m.text()}`));
    await p.goto(`${origin}/?hub=${encodeURIComponent(hubUrl)}&run=${run}&room=${room}&udp=${udp}`);
    return p;
  };
  const state = (p) => p.evaluate(() => (window.error ? { error: window.error } : (window.state?.() ?? null)));
  const until = async (pages, ok, s = 30) => {
    let st = [];
    for (const end = Date.now() + s * 1000; Date.now() < end; ) {
      st = await Promise.all(pages.map(state));
      if (st.some((x) => x?.error)) break;
      if (st.every(Boolean) && ok(st)) return st;
      await new Promise((r) => setTimeout(r, 100));
    }
    console.log(JSON.stringify({ steps, states: st, errors, anchor: anchor.stats() }));
    console.log('browser e2e: FAILED');
    process.exit(1);
  };
  const a = await open('ana', '');
  const [{ code }] = await until([a], ([x]) => !!x.code && x.anchor === 'test');
  const b = await open('ben', code);
  const t = Date.now();
  const st = await until([a, b], (all) => all.every((x) => x.other > 5));
  const first = { ms: Date.now() - t, routes: st.map((x) => x.route) }, pair = st.map((x) => x.me).sort().join('|');
  const settled = async (route) => (await until([a, b], (all) => all.every((x) => x.route === route))).map((x) => x.route);
  return { first, settled, signals: () => signals.get(pair) ?? 0, close: () => browser.close() };
};

const blocked = await play(0);
const through = await blocked.settled('bridge');
// (Asking the hub who is in the room as it comes round, every 15 s, would be late.)
steps.push({ blocked: through.join() === 'bridge,bridge' && anchor.stats().carrying === 1, soon: blocked.first.ms < 8000 });
const slow = blocked.first.ms;
await blocked.close();
// UDP allowed: straight to each other, signalled through the anchor.
const open = await play(1);
steps.push({ direct: (await open.settled('direct')).join() === 'direct,direct', signalsThroughHub: open.signals() === 0 });
await open.close();
const ok = !errors.length && steps.every((s) => Object.values(s).every(Boolean));
console.log(JSON.stringify({ steps, ms: { blocked: slow, open: open.first.ms }, first: open.first.routes, hubSignals: open.signals(), errors }));
console.log(ok ? 'browser e2e: with an anchor, two Chrome pages that let no UDP out play through it, and two that do link directly with no signal through the hub' : 'browser e2e: FAILED');
await anchor.close();
page.close();
hubSrv.close();
process.exit(ok ? 0 : 1);
