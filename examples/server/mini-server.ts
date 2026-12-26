// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Minimal real game server: password accounts, authenticated WebSocket,
 * ECS world, area of interest and delta replication.
 * This is the code of the "Your first game" guide.
 *
 * Run:   SESSION_SECRET=$(openssl rand -hex 32) npx tsx examples/server/mini-server.ts
 * Test:  npx tsx examples/server/smoke.ts
 */
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { FixedLoop, runLoop } from '@mesh2play/core';
import { World, defineComponent, AOIGrid, generateTerrain, stepDir, type Entity } from '@mesh2play/game';
import { MessageRouter, WsServerTransport, type Connection } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { Replicator } from '@mesh2play/verified';
import { AuthService, MemoryAccountStore, readCookie, sessionCookie } from '@mesh2play/hub/server';

// 1. World --------------------------------------------------------------------
const map = generateTerrain({ width: 128, height: 128, seed: 42, towns: [{ x: 58, y: 58, w: 12, h: 12 }] });
const Position = defineComponent('position', { x: 64, y: 64, dir: 4 });
const Input = defineComponent('input', { dir: -1, nextMove: 0 });
const world = new World({ seed: 42 });
const aoi = new AOIGrid({ cellSize: 16 });

// Movement system: one tile every 9 ticks (450 ms) while a direction is held.
world.addSystem({
  name: 'movement',
  run: (w, tick) => {
    for (const [e, pos, input] of w.query(Position, Input)) {
      if (input.dir < 0 || tick < input.nextMove) continue;
      const [nx, ny] = stepDir(pos.x, pos.y, input.dir);
      pos.dir = input.dir;
      if (map.isBlocked(nx, ny)) continue;
      pos.x = nx;
      pos.y = ny;
      input.nextMove = tick + 9;
      aoi.set(e, nx, ny, 'player');
    }
  },
});

// 2. Accounts -----------------------------------------------------------------
const auth = new AuthService({
  store: new MemoryAccountStore(),
  sessionSecret: process.env.SESSION_SECRET ?? 'development-only-secret-change-me-0123456789',
});

// 3. HTTP: sign-up and login (use your favourite framework for the rest) -----
const server = http.createServer(async (req, res) => {
  if (req.method !== 'POST' || !['/register', '/login'].includes(req.url ?? '')) return void res.writeHead(404).end();
  let body = '';
  try {
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return void res.writeHead(413).end();
    }
  } catch {
    return void res.destroy(); // the client went away mid-body
  }
  let json: unknown;
  try {
    json = JSON.parse(body || '{}');
  } catch {
    return void res.writeHead(400).end(); // a throw here would be an unhandled rejection: it stops the whole server
  }
  const data = z.object({ email: z.string(), password: z.string() }).safeParse(json);
  if (!data.success) return void res.writeHead(400).end();
  const r = req.url === '/register'
    ? await auth.register(data.data.email, data.data.password)
    : await auth.login(data.data.email, data.data.password);
  if (!r.ok) return void res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify(r));
  res.writeHead(200, { 'set-cookie': sessionCookie('sid', r.token, { secure: false, maxAgeSeconds: auth.sessions.ttlSeconds }) }).end('{}');
});

// 4. WebSocket authenticated with the cookie ----------------------------------
type Meta = { accountId: string; entity?: Entity };
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const transport = new WsServerTransport<Meta>(wss, {
  codec: msgpackCodec(),
  authenticate: async (req) => {
    const account = await auth.authenticate(readCookie(req.headers.cookie, 'sid'));
    return account ? { accountId: account.id } : null;
  },
});

// 5. Client messages: ONLY intents, always validated --------------------------
const router = new MessageRouter<Meta>();
router.on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (conn, msg) => {
  const input = conn.meta.entity && world.get(conn.meta.entity, Input);
  if (input) input.dir = msg.dir;
});

const players = new Set<Connection<Meta>>();
const replicator = new Replicator();
transport.onConnection((conn) => {
  const e = world.spawn();
  world.add(e, Position);
  world.add(e, Input);
  aoi.set(e, 64, 64, 'player');
  conn.meta.entity = e;
  players.add(conn);
  conn.send({ t: 'welcome', you: e, map: map.toString(), w: map.width });
  router.attach(conn);
  conn.onClose(() => {
    world.despawn(e);
    aoi.delete(e);
    players.delete(conn);
    replicator.drop(conn.id);
  });
});

// 6. Loop: simulate, then send each player only what changed near them ------
const loop = new FixedLoop((tick) => {
  world.step();
  if (tick % 2) return; // network at 10 Hz
  for (const conn of players) {
    const me = world.get(conn.meta.entity!, Position)!;
    const visible = [...aoi.near(me.x, me.y)].map((id) => {
      const p = world.get(id, Position)!;
      return [id, { x: p.x, y: p.y, d: p.dir }] as const;
    });
    const packet = replicator.build(conn.id, tick, visible);
    if (packet) conn.send({ t: 'delta', ...packet });
  }
}, { tickRate: 20 });

const stop = runLoop(loop);
const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`Server on http://localhost:${port}`));
process.on('SIGINT', async () => {
  stop();
  await transport.close();
  server.close();
});
