// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What an anchor takes: `npx tsx examples/bench/anchor-load.ts [players=500] [pairs=100]`.
 * The anchor runs in a process of its own; this one opens the players' links and has pairs of players
 * that cannot link send each other a race's traffic (30 messages of 200 bytes a second each way).
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateKeyPair, signValue } from '@mesh2play/proof';
import { AnchorLink } from '@mesh2play/weave';

const [players, pairs] = [Number(process.argv[2] ?? 500), Number(process.argv[3] ?? 100)];
const child = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./anchor-server.ts', import.meta.url))], { stdio: ['ignore', 'pipe', 'inherit'] });
const next = () => new Promise<Record<string, number & string>>((r) => child.stdout.once('data', (d: Buffer) => r(JSON.parse(String(d)) as never)));
const { port, key } = await next();
const all: { link: AnchorLink; me: string; got: number }[] = [];
for (let i = 0; i < players; i++) {
  const k = generateKeyPair(), link = new AnchorLink({ url: `http://127.0.0.1:${port}`, anchor: String(key), me: k.publicKey, sign: (v) => signValue(k.secretKey, v) });
  await new Promise<void>((r) => link.onStatus((s) => s === 'open' && r()));
  all.push({ link, me: k.publicKey, got: 0 });
}
for (const p of all) p.link.onMessage(() => void p.got++);
await next(); // (what it took to let them in is not counted)
const idle = await next();
console.log(`${players} players linked, doing nothing: ${idle.cpu} % of a core, ${idle.mb} MB`);
const body = 'x'.repeat(200);
const timer = setInterval(() => {
  // (Sealed messages as `Weave` sends them: the anchor cannot tell what is inside.)
  for (let i = 0; i < pairs; i++) {
    const [a, b] = [all[2 * i]!, all[2 * i + 1]!];
    a.link.send({ t: 'm2p.w', to: b.me, n: 'n', c: body }, { reliable: false });
    b.link.send({ t: 'm2p.w', to: a.me, n: 'n', c: body }, { reliable: false });
  }
}, 1000 / 30);
await next();
const from = all.reduce((n, p) => n + p.got, 0), busy = await next(), carried = all.reduce((n, p) => n + p.got, 0) - from;
console.log(`${pairs} pairs playing through it: ${busy.cpu} % of a core, ${busy.mb} MB, ${Math.round(carried / 5)} messages a second carried`);
clearInterval(timer);
child.kill();
process.exit(0);
