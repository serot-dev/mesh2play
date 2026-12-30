#!/usr/bin/env node
// Mesh2Play — developed by Serot.Dev — MIT License
/** The edge hub from the command line: `npx @mesh2play/edge` (see `USAGE`). */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { edgeKey, createEdge } from './index';

const USAGE = `An edge hub for a Mesh2Play app: https://github.com/serot-dev/mesh2play/tree/main/packages/edge

  npx @mesh2play/edge key
      The key to list in the hub's "edges". Its secret is EDGE_SECRET; without one, a new one is made.

  EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.example.com --app race
      --world eu1        one of the hub's worlds, if the app has them
      --port 8788        where it listens (or PORT)
      --proxy            it is behind a proxy or a cloud's balancer: players' addresses come in X-Forwarded-For
      --links 2000       most players at once
      --mbps 100         most it carries for others, in Mbit/s

To watch what the app's shared things give, start it from code with "things": createEdge({ … }).`;

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: { hub: { type: 'string' }, app: { type: 'string' }, world: { type: 'string' }, port: { type: 'string' }, proxy: { type: 'boolean' }, links: { type: 'string' }, mbps: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
});
const secret = process.env.EDGE_SECRET;
const stop = (text: string): never => {
  console.error(text);
  process.exit(1);
};
const number = (name: 'port' | 'links' | 'mbps', text: string | undefined): number | undefined => {
  if (text === undefined) return undefined;
  const n = Number(text);
  return Number.isFinite(n) && n > 0 ? n : stop(`--${name}: a number, not "${text}"`);
};

if (positionals[0] === 'key') {
  const s = secret ?? randomBytes(32).toString('hex');
  if (!secret) console.log(`EDGE_SECRET=${s}\n(new: keep it with the edge hub's settings, and show it to nobody)\n`);
  console.log(`key: ${edgeKey(s)}\n(for the hub's "edges", with the edge hub's address)`);
} else if (v.help || !v.hub || !v.app) {
  console.log(USAGE);
  process.exit(v.help ? 0 : 1);
} else {
  if (!secret) stop('EDGE_SECRET is missing: `npx @mesh2play/edge key` makes one');
  const port = number('port', v.port ?? process.env.PORT), links = number('links', v.links), mbps = number('mbps', v.mbps);
  const edge = await createEdge({
    hub: v.hub, app: { id: v.app }, secret: secret!,
    ...(v.world ? { world: v.world } : {}), ...(port ? { port } : {}), ...(links ? { maxLinks: links } : {}), ...(mbps ? { bytesPerSecond: (mbps * 1e6) / 8 } : {}), ...(v.proxy ? { trustProxy: true } : {}),
  }).catch((e: Error) => stop(e.message));
  console.log(`mesh2play edge hub: listening on port ${edge.port}, key ${edge.key}`);
  // Told to stop (a new version, the machine going down): the players are let go, and link with another.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void edge.close().then(() => process.exit(0)));
}
