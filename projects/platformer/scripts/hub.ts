// Mesh2Play — developed by Serot.Dev — MIT License
// A hub for playing on your own network. Run it next to `npm run dev`: the Vite server passes /v1 on
// to it, so the game and the hub share one address and no cross-origin setup is needed. Then open
// http://<this computer's address>:5173 on every device.
//
// Accounts, runner names and profiles are kept in `.hub/state.json` (saved every 10 s and when the hub
// stops), with the hub's secret in `.hub/secret`: restarting the hub keeps every account and every
// remembered session. Both files are readable only by you (they hold password hashes and the key
// that signs sessions). Delete the folder to start over.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createHub, toNodeHandler } from '@mesh2play/hub';

const dir = process.env.HUB_DIR ?? '.hub';
const stateFile = `${dir}/state.json`;
const secretFile = `${dir}/secret`;
mkdirSync(dir, { recursive: true, mode: 0o700 });
if (!process.env.HUB_SECRET && !existsSync(secretFile))
  writeFileSync(secretFile, randomBytes(48).toString('hex'), { mode: 0o600 });

const hub = createHub({
  secret: process.env.HUB_SECRET ?? readFileSync(secretFile, 'utf8').trim(),
  bcryptCost: 10,
  // One runner name per account: the player's name in the races.
  maxCharacters: 1,
  // Guests race online with only a runner name; the hub keeps none of their progress (it stays on
  // their device) until they add an email and a password. An unused guest is deleted after 7 days.
  guests: { ttlDays: 7 },
  // A race holds 8 runners: the hub itself turns away a ninth, in public and private rooms alike.
  roomLimits: { 'pub:platformer:': 8, 'race-': 8 },
  // STUN/TURN for the players (GET /v1/ice). The default, free public STUN, is enough on your own
  // network and for most players over the internet; TURN_URLS and TURN_SECRET add your own TURN
  // (coturn with use-auth-secret) for the few networks that allow no direct connection.
  ...(process.env.TURN_SECRET
    ? { turn: { urls: (process.env.TURN_URLS ?? '').split(',').filter(Boolean), secret: process.env.TURN_SECRET } }
    : {}),
  // Only the Vite server reaches this hub (it listens on 127.0.0.1), and it passes on each player's
  // address: the limits apply per player.
  trustProxyHeaders: true,
  // Requests a minute per address: enough for several windows of one computer (a test with a
  // private window) and for a player joining rooms.
  ratePerMinute: 1000,
  restore: existsSync(stateFile) ? readFileSync(stateFile, 'utf8') : undefined,
});

// Atomic save: a crash in the middle never leaves a half-written file.
const save = () => {
  writeFileSync(`${stateFile}.tmp`, hub.snapshot(), { mode: 0o600 });
  renameSync(`${stateFile}.tmp`, stateFile);
};
const timer = setInterval(save, 10_000);
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    clearInterval(timer);
    save();
    process.exit(0);
  });

const port = Number(process.env.PORT ?? 8080);
const server = createServer(toNodeHandler(hub.fetch));
// A request has 30 s to arrive whole: a client sending one byte at a time cannot hold memory for long.
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, '127.0.0.1', () =>
  console.log(`hub on http://127.0.0.1:${port}/v1/health (data in ${dir}/)`),
);
