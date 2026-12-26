// Mesh2Play — developed by Serot.Dev — MIT License
/* global window, setTimeout, URL, fetch, location */
// Two real Chrome pages, a real hub over HTTP with CORS: login, signalling, WebRTC, messages.
//   node examples/browser/e2e/run.mjs [voice|outage]       (a Node hub it starts; `voice`: a call with fake microphones;
//                                                           `outage`: the hub goes down mid-game and comes back)
//   HUB=http://127.0.0.1:8787 PAGE_PORT=8820 node …         (a PHP hub allowing http://127.0.0.1:8820)
//   TURN=turn:127.0.0.1:3478 node …                         (privacy: 'relay' through a TURN server, user m2p / secret)
// Needs Chrome (CHROME=path) and puppeteer-core (PUPPETEER=path to its entry, or installed).
import { createServer } from 'node:http';
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../../..');
const pkgs = ['core', 'ecs', 'world', 'rules', 'sync', 'net', 'trust', 'auth', 'hub', 'mesh', 'client', 'sdk'];
const mode = ['voice', 'outage'].includes(process.argv[2]) ? process.argv[2] : 'data';
const which = mode === 'voice' ? 'voice.ts' : 'page.ts';
const js = (await build({ entryPoints: [path.join(here, which)], bundle: true, format: 'esm', write: false, target: 'es2022',
  alias: Object.fromEntries(pkgs.map((p) => [`@mesh2play/${p}`, path.join(root, `packages/${p}/src/index.ts`)])) })).outputFiles[0].text;
const page = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><script type="module">${js.replace(/<\/script/g, '<\\/script')}</script>`));
await new Promise((r) => page.listen(Number(process.env.PAGE_PORT ?? 0), '127.0.0.1', r));
// PAGE_HOST=game.test serves the page from a name Chrome maps to 127.0.0.1: plain HTTP that is not
// localhost, i.e. not a secure context (a game on a LAN), where crypto.subtle and randomUUID are missing.
const host = process.env.PAGE_HOST ?? '127.0.0.1';
const origin = `http://${host}:${page.address().port}`;
const { createHub, toNodeHandler } = await import(path.join(root, 'packages/hub/dist/server.js'));
const hub = createHub({ secret: 'e'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, allowedOrigins: [origin] });
const hubSrv = createServer(toNodeHandler(hub.fetch));
await new Promise((r) => hubSrv.listen(0, '127.0.0.1', r));
// HUB=<url> runs it against another hub (the PHP one), whose allowed_origins must list this page.
const hubUrl = process.env.HUB ?? `http://127.0.0.1:${hubSrv.address().port}`;
const puppeteer = (await import(process.env.PUPPETEER ?? 'puppeteer-core')).default; // a dev dependency: no browser is downloaded
const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--headless=new', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.PAGE_HOST ? [`--host-resolver-rules=MAP ${process.env.PAGE_HOST} 127.0.0.1`] : [])] });
const run = Date.now().toString(36), errors = [];
const open = async (me) => {
  const ctx = await browser.createBrowserContext(); // its own localStorage, like another device
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${me}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${me}: ${m.text()}`));
  await p.goto(`${origin}/?hub=${encodeURIComponent(hubUrl)}&me=${me}&run=${run}${process.env.TURN ? `&relay=${encodeURIComponent(process.env.TURN)}` : ''}`);
  return p;
};
const a = await open('ana'), b = await open('ben');
const state = (p) => p.evaluate(() => (window.error ? { error: window.error } : window.state ? window.state() : null));
let sa, sb;
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 500));
  [sa, sb] = [await state(a), await state(b)];
  if (sa?.error || sb?.error || (sa?.got?.length && sb?.got?.length && (!process.env.TURN || (sa.via && sb.via))) || (sa?.heard?.length && sb?.heard?.length)) break;
}
let outage = null;
if (mode === 'outage' && sa?.open === 1) {
  // The hub goes down in the middle of the game: players keep playing with each other (WebRTC), and
  // when it comes back the signalling carries on by itself.
  const before = (await state(a)).ticks;
  hubSrv.closeAllConnections?.();
  await new Promise((r) => hubSrv.close(r));
  await new Promise((r) => setTimeout(r, 8000));
  const during = (await state(a)).ticks - before;
  const port = Number(new URL(hubUrl).port);
  const again = createServer(toNodeHandler(hub.fetch));
  await new Promise((r) => again.listen(port, '127.0.0.1', r));
  await new Promise((r) => setTimeout(r, 6000));
  const back = await a.evaluate(() => fetch(new URL(location.href).searchParams.get('hub') + '/v1/health').then((r) => r.ok, () => false));
  // Their signalling is polling again: a player who arrives now reaches them through the hub.
  const c = await open('cai');
  let joined = 0;
  for (let i = 0; i < 40 && joined < 2; i++) {
    await new Promise((r) => setTimeout(r, 500));
    joined = (await state(c))?.open ?? 0;
  }
  outage = { packetsDuringOutage: during, stillOpen: (await state(a)).open, hubBack: back, newcomerLinks: joined };
  again.close();
}
// The timelines are printed only when the test fails (see page.ts).
const brief = (x) => x && { ...x, trace: undefined };
console.log(JSON.stringify({ ana: brief(sa), ben: brief(sb), outage, errors }));
// While the hub is down its polls are refused, and the one in flight when it stopped is cut: Chrome
// reports that as a reset, a closed connection or an empty response, depending on the exact moment.
if (mode === 'outage') {
  const expected = /ERR_(CONNECTION_(REFUSED|RESET|CLOSED)|EMPTY_RESPONSE)/;
  errors.splice(0, errors.length, ...errors.filter((e) => !expected.test(e)));
}
const ok = !errors.length && (mode === 'outage' ? outage?.packetsDuringOutage > 20 && outage.stillOpen >= 1 && outage.hubBack && outage.newcomerLinks === 2 : mode === 'voice'
  ? sa?.heard?.length >= 1 && sb?.heard?.length >= 1
  : sa?.open === 1 && sb?.open === 1 && sa.got.some((m) => m.hello === 'ben') && sb.got.some((m) => m.hello === 'ana') && sa.big === 400_000 && sb.big === 400_000
    && (!process.env.TURN || (sa.via === 'relay' && sb.via === 'relay'))); // through TURN when asked
if (!ok) console.log(`ana timeline: ${JSON.stringify(sa?.trace)}\nben timeline: ${JSON.stringify(sb?.trace)}`);
console.log(ok ? (mode === 'outage' ? 'browser e2e: the game went on player to player while the hub was down, and the hub came back' : mode === 'voice' ? 'browser e2e: two Chrome pages hear each other (VoiceChat over WebRTC)' : 'browser e2e: two Chrome pages logged in, met through the hub and talked over WebRTC (a 400 KB message in pieces too)') : 'browser e2e FAILED');
await browser.close(); page.close(); if (mode !== 'outage') hubSrv.close();
process.exit(ok ? 0 : 1);
