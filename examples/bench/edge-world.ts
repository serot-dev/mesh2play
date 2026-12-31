// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What a big open world asks of the hub, with edge hubs and without:
 * `npx tsx examples/bench/edge-world.ts [players=2000] [edge hubs=4]`.
 * The hub runs in a process of its own and the edge hubs in another; this one has the players, each in
 * its game's mesh and in the open world, and one in ten signals another every second.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { HubClient } from '@mesh2play/hub';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { createEdge, edgeKey } from '@mesh2play/edge';
import { generateKeyPair, signValue } from '@mesh2play/proof';
import { EdgeLink, EdgeSignals, HubSignaler, greets } from '@mesh2play/weave';

const [players, edges, role] = [Number(process.argv[2] ?? 2000), Number(process.argv[3] ?? 4), process.argv[4]];
const PORT = 38_800, url = `http://127.0.0.1:${PORT}`, secret = (i: number) => `the secret of edge hub ${i} of the benchmark`;
const edgeUrl = (i: number) => `http://127.0.0.1:${PORT + 1 + i}`;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let was = process.cpuUsage(), at = performance.now(), requests = 0;
if (role) {
  process.on('message', () => {
    const used = process.cpuUsage(was), s = (performance.now() - at) / 1000;
    process.send!({ cpu: Math.round((used.user + used.system) / 1e4 / s), mb: Math.round(process.memoryUsage().rss / 1e6), requests: Math.round(requests / s) });
    [was, at, requests] = [process.cpuUsage(), performance.now(), 0];
  });
}
if (role === 'hub') {
  const hub = createHub({
    secret: 'h'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, guests: { perIpPerHour: 1e6 }, roomLimits: { 'm:': 1e5, 'w:': 1e5 },
    edges: [...Array(edges)].map((_, i) => ({ url: edgeUrl(i), key: edgeKey(secret(i)) })),
  });
  createServer(toNodeHandler((r) => (requests++, hub.fetch(r)))).listen(PORT, '127.0.0.1', () => process.send!('ready'));
} else if (role === 'edges') {
  const all = await Promise.all([...Array(edges)].map((_, i) => createEdge({ hub: url, app: { id: 'bench' }, secret: secret(i), port: PORT + 1 + i, maxPerAddress: 1e6, maxLinks: 1e6, log: () => {} })));
  while (!all.every((e) => e.stats().hub)) await wait(20);
  process.send!('ready');
} else {
  const start = async (what: string) => {
    const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(import.meta.url), String(players), String(edges), what], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    const answer = () => new Promise<{ cpu: number; mb: number; requests: number }>((r) => child.once('message', r as never));
    await answer();
    return { child, load: () => (child.send('?'), answer()) };
  };
  for (const through of [false, true]) {
    const hub = await start('hub'), helpers = through ? await start('edges') : undefined;
    const took: number[] = [], all: { me: string; scene: HubSignaler; mesh: HubSignaler }[] = [];
    let sent = 0;
    const join = async (i: number) => {
      const c = new HubClient({ url }), k = generateKeyPair(), me = k.publicKey, sign = (v: unknown) => signValue(k.secretKey, v);
      await c.guest();
      await c.registerKey(k.secretKey, me);
      let signals: EdgeSignals | undefined;
      if (through) {
        const { pass } = await c.iceServers();
        const link = new EdgeLink({ url: edgeUrl(i % edges), edge: edgeKey(secret(i % edges)), me, sign });
        await new Promise<void>((r) => link.onStatus((s) => s === 'open' && r()));
        signals = new EdgeSignals({ hub: c, me, sign, pass: pass!, link: () => link });
      }
      const computer = i % 2 === 0;
      const in_ = (room: string) => new HubSignaler({ hub: signals ?? c, room, peer: me, fastPoll: 300, greeterPoll: 5000, greeter: (n) => greets(me, room, n, computer) });
      const p = { me, mesh: in_('m:bench'), scene: in_('w:bench') };
      p.scene.onMessage((m) => took.push(performance.now() - (m as { at: number }).at));
      await p.mesh.start();
      await p.scene.start();
      p.mesh.carry(p.scene);
      all.push(p);
    };
    for (let i = 0; i < players; i += 50) await Promise.all([...Array(Math.min(50, players - i))].map((_, j) => join(i + j)));
    const any = () => all[Math.floor(Math.random() * all.length)]!;
    const timer = setInterval(() => {
      for (let i = 0; i < players / 100; i++) any().scene.send({ t: 'offer', to: any().me, at: performance.now(), sdp: 'x'.repeat(1500) } as never);
      sent += players / 100;
    }, 100);
    await wait(5000);
    await Promise.all([hub.load(), helpers?.load()]);
    [sent] = [0, (took.length = 0)];
    await wait(15_000);
    const [h, e] = await Promise.all([hub.load(), helpers?.load()]);
    clearInterval(timer);
    const s = sent;
    await wait(2000);
    took.sort((a, b) => a - b);
    const ms = (q: number) => Math.round(took[Math.floor(q * (took.length - 1))] ?? NaN);
    console.log(`${players} players, ${through ? `${edges} edge hubs` : 'no edge hub'}: the hub gets ${h.requests} requests a second, ${h.cpu} % of a core, ${h.mb} MB` +
      `${e ? `; the edge hubs, together, ${e.cpu} % of a core, ${e.mb} MB` : ''}; ${Math.round(s / 15)} signals a second, ${Math.min(100, Math.round((100 * took.length) / s))} % arrive, half in ${ms(0.5)} ms, 99 % in ${ms(0.99)} ms`);
    hub.child.kill();
    helpers?.child.kill();
    for (const p of all) for (const s of [p.mesh, p.scene]) s.stop();
    await wait(500);
  }
  process.exit(0);
}
