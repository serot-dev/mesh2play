# With a server of your own

For a game where one server decides everything: you want to run it, or you already do. Most games need none ([Quick start](/guide/quick-start)): each player runs its own things and what they share is kept by a few of them.

In about 130 lines you will build a working multiplayer server: password accounts, an authenticated WebSocket, an ECS world with tile movement, and **delta replication** so each player only receives what changed near them.

The complete file is `examples/server/mini-server.ts`; `examples/server/smoke.ts` tests it end to end.

## 1. The world

```ts
import { World, defineComponent, AOIGrid, generateTerrain, stepDir } from '@mesh2play/game';

const map = generateTerrain({ width: 128, height: 128, seed: 42, towns: [{ x: 58, y: 58, w: 12, h: 12 }] });
const Position = defineComponent('position', { x: 64, y: 64, dir: 4 });
const Input = defineComponent('input', { dir: -1, nextMove: 0 });
const world = new World({ seed: 42 });
const aoi = new AOIGrid({ cellSize: 16 });
```

- `generateTerrain` is deterministic: the same seed gives the same map on server and client.
- **Components** are plain data. An entity is just a number with components.
- `AOIGrid` knows what is near any point without scanning the whole world.

## 2. A system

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

## 3. Accounts

```ts
import { AuthService, MemoryAccountStore, sessionCookie } from '@mesh2play/hub/server';

const auth = new AuthService({ store: new MemoryAccountStore(), sessionSecret: process.env.SESSION_SECRET! });
const r = await auth.register(email, password);   // or auth.login(...)
if (r.ok) res.setHeader('set-cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
```

The session lives in an `HttpOnly` cookie JavaScript cannot read. Swap `MemoryAccountStore` for your database by implementing [`AccountStore`](/packages/hub#accounts-on-a-server-of-your-own#your-database).

## 4. Authenticated WebSocket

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

## 5. Intents only, always validated

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>();
router.on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (conn, msg) => {
  world.get(conn.meta.entity!, Input)!.dir = msg.dir;
});
transport.onConnection((conn) => router.attach(conn));
```

Anything that fails the schema is dropped; clients that keep sending garbage or flood the server are kicked.

## 6. Loop and delta replication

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

## 7. The client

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

## Next steps

- Combat, loot, skills and effects: [`@mesh2play/game`](/packages/game) and the [Dungeon example](/examples/dungeon).
- Zero-lag controls: [Hiding latency](/guide/latency) and the [playable rollback duel](/examples/duel).
- UDP transports: [Networking & UDP](/guide/networking).
- The same game with no server: [Quick start](/guide/quick-start).
