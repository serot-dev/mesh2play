#!/usr/bin/env node
// Mesh2Play — developed by Serot.Dev — MIT License
/** The anchor from the command line: `npx @mesh2play/anchor` (see `USAGE`). */
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { anchorKey, createAnchor } from './index';

const USAGE = `An anchor for a Mesh2Play game: https://serot-dev.github.io/mesh2play/guide/anchors

  npx @mesh2play/anchor key
      The key to list in the hub's "anchors". Its secret is ANCHOR_SECRET; without one, a new one is made.

  ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.example.com --game race
      --world eu1        one of the hub's worlds, if the game has them
      --port 8788        where it listens (or PORT)
      --proxy            it is behind a proxy or a cloud's balancer: players' addresses come in X-Forwarded-For
      --links 2000       most players at once
      --mbps 100         most it carries for others, in Mbit/s

To watch what the game's shared things give, start it from code with "things": createAnchor({ … }).`;

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: { hub: { type: 'string' }, game: { type: 'string' }, world: { type: 'string' }, port: { type: 'string' }, proxy: { type: 'boolean' }, links: { type: 'string' }, mbps: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
});
const secret = process.env.ANCHOR_SECRET;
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
  if (!secret) console.log(`ANCHOR_SECRET=${s}\n(new: keep it with the anchor's settings, and show it to nobody)\n`);
  console.log(`key: ${anchorKey(s)}\n(for the hub's "anchors", with the anchor's address)`);
} else if (v.help || !v.hub || !v.game) {
  console.log(USAGE);
  process.exit(v.help ? 0 : 1);
} else {
  if (!secret) stop('ANCHOR_SECRET is missing: `npx @mesh2play/anchor key` makes one');
  const port = number('port', v.port ?? process.env.PORT), links = number('links', v.links), mbps = number('mbps', v.mbps);
  const anchor = await createAnchor({
    hub: v.hub, game: { id: v.game }, secret: secret!,
    ...(v.world ? { world: v.world } : {}), ...(port ? { port } : {}), ...(links ? { maxLinks: links } : {}), ...(mbps ? { bytesPerSecond: (mbps * 1e6) / 8 } : {}), ...(v.proxy ? { trustProxy: true } : {}),
  }).catch((e: Error) => stop(e.message));
  console.log(`mesh2play anchor: listening on port ${anchor.port}, key ${anchor.key}`);
  // Told to stop (a new version, the machine going down): the players are let go, and link with another.
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void anchor.close().then(() => process.exit(0)));
}
