**English** · [Español](README.es.md)

# With a server of your own

`examples/server/mini-server.ts` is a real HTTP + WebSocket server you can run and connect to:

Needs Node 20 or newer and a copy of the repository with `npm ci && npm run build` run once.

```bash
SESSION_SECRET=$(openssl rand -hex 32) npx tsx examples/server/mini-server.ts
npx tsx examples/server/smoke.ts     # in another terminal
```

The smoke test signs up, connects with the session cookie, walks west and checks that its position comes back through delta packets:

```
Position updates: 5; x went from 63 to 59
```

What it contains, step by step, is explained in [With a server of your own](#make-one-step-by-step):

1. Generated map, ECS world, AOI grid.
2. A movement system whose pace is decided by the server.
3. `AuthService` with sign-up and login over HTTP and an `HttpOnly` cookie.
4. `WsServerTransport` that authenticates the WebSocket with that cookie.
5. `MessageRouter` with one validated intent.
6. `FixedLoop` at 20 Hz and `Replicator` deltas at 10 Hz.

To add UDP, put a `WebTransportServerTransport` next to it, issue tickets on an HTTPS route and use `connectBest` on the client ([Networking](https://serot-dev.github.io/mesh2play/guide/connection)).

## An authoritative server

```
 Browser / phone                      Game server                             Data
┌─────────────────────┐   intents    ┌─────────────────────────────┐        ┌──────────┐
│ controls, drawing   │ ───────────▶ │ @mesh2play/weave (checks)   │        │ Postgres │
│ (mesh2play)         │              │ your rules       (game kit: │ ─────▶ │ accounts │
│ @mesh2play/verified │ ◀─────────── │   entities, who is near)    │        │ items    │
└─────────────────────┘ changes of   │ @mesh2play/verified         │        └──────────┘
                        what is near │   (Replicator)              │
                                     └─────────────────────────────┘
```

The client never decides anything important: speed hacks, item duplication and memory editing are ruled out by construction.

## Virtual servers per region

A **virtual server** groups players from one geographic area (EU, NA, ASIA…) to keep ping low. Technically it is the same server deployed in another region, with its own world or sharing the accounts database.

## When one process is not enough

Split by what does not talk to the rest, cheapest first:

- **Instances**: each dungeon, arena or match on its own process (or machine), with the players in it. Nothing crosses between them but the accounts database.
- **Regions**: a [virtual server](#virtual-servers-per-region) per area, each with its own world.
- **The world on the players' machines**: the open world of [`joinWorld`](https://serot-dev.github.io/mesh2play/guide/open-world), where each player runs what it controls and a few of them keep what everyone shares. Nothing there grows with the crowd, so no process needs splitting. See [Scaling to millions](https://serot-dev.github.io/mesh2play/guide/scaling).

## Measured capacity

The [load benchmark](../bench/README.md) runs the Dungeon server (movement, monster AI, combat, AOI, delta replication and MessagePack encoding) in **one Node process**:

| Players | Avg tick | p99 tick | Budget |
|---|---|---|---|
| 250 | ~1.8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

So a single process handles roughly 1000–2000 concurrent players at 20 Hz on that workload; beyond that, split it as above. Numbers depend on your game logic and hardware — run `npm run bench` on yours.

Tips:

- Network at 10 Hz even if the simulation runs at 20 Hz.
- `msgpackCodec()` in production; unreliable lane for positions.
- Put monsters to sleep when no player is near (`aoi.anyNear(x, y, 'player')`).
- Use `Replicator({ maxUpdates })` to cap bandwidth per client.

## Persistence

Save characters on disconnect and every 30–60 s. Value operations (trades, auctions) must be **database transactions**, never two separate writes.

## Make one, step by step

For a game where one server decides everything: you want to run it, or you already do. Most games need none ([Quick start](https://serot-dev.github.io/mesh2play/guide/quick-start)): each player runs its own things and what they share is kept by a few of them.

In about 130 lines you will build a working multiplayer server: password accounts, an authenticated WebSocket, an ECS world with tile movement, and **delta replication** so each player only receives what changed near them.

The complete file is `examples/server/mini-server.ts`; `examples/server/smoke.ts` tests it end to end.

### 1. The world

```ts
import { World, defineComponent, AOIGrid, generateTerrain, stepDir } from './game-kit';

const map = generateTerrain({ width: 128, height: 128, seed: 42, towns: [{ x: 58, y: 58, w: 12, h: 12 }] });
const Position = defineComponent('position', { x: 64, y: 64, dir: 4 });
const Input = defineComponent('input', { dir: -1, nextMove: 0 });
const world = new World({ seed: 42 });
const aoi = new AOIGrid({ cellSize: 16 });
```

- `generateTerrain` is deterministic: the same seed gives the same map on server and client.
- **Components** are plain data. An entity is just a number with components.
- `AOIGrid` knows what is near any point without scanning the whole world.

### 2. A system

Systems run every tick in a fixed order:

```ts
world.addSystem({
  name: 'movement',
  run: (w, tick) => {
    for (const [e, pos, input] of w.query(Position, Input)) {
      if (input.dir < 0 || tick < input.nextMove) continue;
      const [nx, ny] = stepDir(pos.x, pos.y, input.dir);
      pos.dir = input.dir;
      if (map.isBlocked(nx, ny)) continue;
      [pos.x, pos.y] = [nx, ny];
      input.nextMove = tick + 9;          // one tile every 450 ms
      aoi.set(e, nx, ny, 'player');
    }
  },
});
```

The **server** decides the movement pace. A modified client can send a thousand messages per second and still walks at the same speed: speed hacks simply do not work.

### 3. Accounts

```ts
import { AuthService, MemoryAccountStore, sessionCookie } from '@mesh2play/hub/server';

const auth = new AuthService({ store: new MemoryAccountStore(), sessionSecret: process.env.SESSION_SECRET! });
const r = await auth.register(email, password);   // or auth.login(...)
if (r.ok) res.setHeader('set-cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
```

The session lives in an `HttpOnly` cookie JavaScript cannot read. Swap `MemoryAccountStore` for your database by implementing [`AccountStore`](https://serot-dev.github.io/mesh2play/packages/hub#your-database).

### 4. Authenticated WebSocket

```ts
import { WsServerTransport, MessageRouter } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(),
  allowedOrigins: ['https://mygame.com'],
  authenticate: async (req) => {
    const account = await auth.authenticate(readCookie(req.headers.cookie, 'sid'));
    return account ? { accountId: account.id } : null;   // null = rejected
  },
});
```

### 5. Intents only, always validated

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>();
router.on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (conn, msg) => {
  world.get(conn.meta.entity!, Input)!.dir = msg.dir;
});
transport.onConnection((conn) => router.attach(conn));
```

Anything that fails the schema is dropped; clients that keep sending garbage or flood the server are kicked.

### 6. Loop and delta replication

```ts
const replicator = new Replicator();
const loop = new FixedLoop((tick) => {
  world.step();
  if (tick % 2) return; // network at 10 Hz
  for (const conn of players) {
    const me = world.get(conn.meta.entity!, Position)!;
    const visible = [...aoi.near(me.x, me.y)].map((id) => {
      const p = world.get(id, Position)!;
      return [id, { x: p.x, y: p.y, d: p.dir }] as const;
    });
    const packet = replicator.build(conn.id, tick, visible);   // spawns, changed fields, despawns
    if (packet) conn.send({ t: 'delta', ...packet });
  }
}, { tickRate: 20 });
runLoop(loop);
```

The cost per player depends on what is around them, not on the size of the world, and only changed fields travel.

### 7. The client

```ts
import { connectBest } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { ReplicaStore } from '@mesh2play/verified';
import { IsoProjection, VirtualJoystick, KeyboardDirection, InterpolationBuffer, screenDirToIsoDir } from 'mesh2play';

const net = await connectBest({ codec: msgpackCodec(), webSocket: { url: `wss://${location.host}/ws` } });
const mirror = new ReplicaStore();
const iso = new IsoProjection(64, 32);
const send = ({ dir }: { dir: number }) => net.send({ t: 'input', dir: screenDirToIsoDir(dir) });
new VirtualJoystick(document.getElementById('stick-zone')!).onChange(send);
new KeyboardDirection().onChange(send);

const smooth = new Map<number, InterpolationBuffer>();
net.onMessage((m: any) => {
  if (m.t !== 'delta') return;
  mirror.apply(m);
  for (const [id, e] of mirror.entities) {
    const b = smooth.get(id) ?? smooth.set(id, new InterpolationBuffer(100)).get(id)!;
    b.push(performance.now(), e.x as number, e.y as number);
  }
});
// Each frame: const p = smooth.get(id)!.sample(performance.now()); sprite.position = iso.toScreen(p.x, p.y);
```
