// Mesh2Play — developed by Serot.Dev — MIT License
// The game's hub. Two ways to run it:
//
// - `npm run hub`, next to `npm run dev`, for playing on your own network: the Vite server passes /v1
//   on to it, so the game and the hub share one address. Open http://<this computer's address>:5173
//   on every device.
// - `npm start` on a server: it builds the game and serves it and the hub on one address
//   (http://127.0.0.1:8080; put an HTTPS proxy such as Caddy in front of it). See the game's README,
//   "Put it online".
//
// Settings (environment variables): PORT (8080), HOST (127.0.0.1; 0.0.0.0 to answer other machines
// directly), HUB_DIR (.hub), HUB_SECRET (else one made and kept in HUB_DIR), HUB_ORIGINS (addresses of
// pages on another address allowed to use this hub, comma-separated, e.g. https://you.github.io),
// TRUST_PROXY (1 behind a proxy that sets X-Forwarded-For: on by default on 127.0.0.1, where only a
// proxy can reach it), TURN_URLS and TURN_SECRET (a TURN of your own), CF_TURN_KEY_ID and
// CF_TURN_API_TOKEN (Cloudflare's TURN: each player gets its own short-lived password; the token
// stays here), GOOGLE_CLIENT_ID (adds "Sign in with Google": the client id of your page's address,
// from the Google Cloud console).
//
// Accounts, runner names and profiles are kept in `.hub/state.json` (saved every 10 s and when the hub
// stops), with the hub's secret in `.hub/secret`: restarting the hub keeps every account and every
// remembered session. Both files are readable only by you (they hold password hashes and the key
// that signs sessions). Delete the folder to start over.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { cloudflareTurn, createHub, toNodeHandler } from '@mesh2play/hub/server';
import { BOARDS } from '../src/rules/result';

const dir = process.env.HUB_DIR ?? '.hub';
/** `--serve`: also serve the built game (`dist/`, from `npm run build`) on the same address. */
const serve = process.argv.includes('--serve') ? resolve('dist') : null;
if (serve && !existsSync(join(serve, 'index.html')))
  throw new Error('No dist/index.html: run `npm run build` first.');
const host = process.env.HOST ?? '127.0.0.1';
const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
const origins = (process.env.HUB_ORIGINS ?? '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
for (const o of origins)
  if (!/^https?:\/\/[^/\s]+$/.test(o)) throw new Error(`HUB_ORIGINS: not an origin: ${o}`);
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
  // Race rooms: 8 runners, public or private. The hub hands out the seats and signs them, so a ninth
  // waits in the queue; a runner who loses its signal keeps its seat for 30 s.
  roomTypes: { race: { max: 8, visibility: ['public', 'private'], holdSeconds: 30 } },
  // Signalling rooms of the races: never more than the room's players.
  roomLimits: { 'r:': 8 },
  // The rankings: times and wins, signed by those who raced (two accounts at least besides the runner).
  ...BOARDS,
  ...(process.env.GOOGLE_CLIENT_ID ? { googleClientId: process.env.GOOGLE_CLIENT_ID } : {}),
  // STUN/TURN for the players (GET /v1/ice). The default, free public STUN, is enough on your own
  // network and for most players over the internet; TURN_URLS and TURN_SECRET add your own TURN
  // (coturn with use-auth-secret) for the few networks that allow no direct connection.
  ...(process.env.TURN_SECRET
    ? {
        turn: {
          urls: (process.env.TURN_URLS ?? '').split(',').filter(Boolean),
          secret: process.env.TURN_SECRET,
        },
      }
    : {}),
  ...(process.env.CF_TURN_KEY_ID && process.env.CF_TURN_API_TOKEN
    ? {
        turnProvider: cloudflareTurn({
          keyId: process.env.CF_TURN_KEY_ID,
          apiToken: process.env.CF_TURN_API_TOKEN,
        }),
      }
    : {}),
  // Pages on other addresses that may use this hub (the game on GitHub Pages, for example).
  ...(origins.length ? { allowedOrigins: origins } : {}),
  // On 127.0.0.1 only a proxy reaches this hub (the Vite server, or Caddy on a server), and it passes
  // on each player's address: the limits apply per player. Answering other machines directly, the
  // header could be made up, so it is ignored unless TRUST_PROXY says otherwise.
  trustedIpHeaders: (process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : loopback) ? ['x-forwarded-for'] : [],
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
const timer = setInterval(() => {
  try {
    save();
  } catch (e) {
    console.error('could not save (it will try again):', e); // a full disk must not stop the hub
  }
}, 10_000);
for (const sig of ['SIGINT', 'SIGTERM'] as const)
  process.on(sig, () => {
    clearInterval(timer);
    save();
    process.exit(0);
  });

/** The built game's files (with `--serve`): everything that is not the hub's /v1. */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};
function game(root: string, req: IncomingMessage, res: ServerResponse): void {
  let path: string;
  try {
    path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    path = ''; // a malformed address: not found
  }
  // Only files inside dist/: a path that climbs out of it is not found.
  let file = path ? normalize(join(root, path)) : '';
  if (file !== root && !file.startsWith(root + sep)) file = '';
  if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!file || !existsSync(file) || !(req.method === 'GET' || req.method === 'HEAD')) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    return;
  }
  const body = readFileSync(file);
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'content-length': body.length,
    // The built files have their content's hash in their names; the page itself is checked each time.
    'cache-control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const port = Number(process.env.PORT ?? 8080);
const toHub = toNodeHandler(hub.fetch);
const server = createServer((req, res) => {
  if (!serve || (req.url ?? '').startsWith('/v1/')) return toHub(req, res);
  game(serve, req, res);
});
// A request has 30 s to arrive whole: a client sending one byte at a time cannot hold memory for long.
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, host, () =>
  console.log(
    serve
      ? `game and hub on http://${host}:${port}/ (data in ${dir}/)`
      : `hub on http://${host}:${port}/v1/health (data in ${dir}/)`,
  ),
);
