# Con un servidor tuyo

Para un juego en el que un servidor lo decide todo: porque lo quieres llevar tú, o ya lo llevas. La mayoría no lo necesita ([Inicio rápido](/es/guide/quick-start)): cada jugador ejecuta sus propias cosas y lo que comparten lo llevan unos pocos de ellos.

En unas 130 líneas montarás un servidor multijugador funcional: cuentas con contraseña, WebSocket autenticado, un mundo ECS con movimiento por casillas y **replicación por deltas**, para que cada jugador reciba solo lo que ha cambiado cerca de él.

El archivo completo es `examples/server/mini-server.ts`; `examples/server/smoke.ts` lo prueba de principio a fin.

## 1. El mundo

```ts
import { World, defineComponent, AOIGrid, generateTerrain, stepDir } from '@mesh2play/game';

const map = generateTerrain({ width: 128, height: 128, seed: 42, towns: [{ x: 58, y: 58, w: 12, h: 12 }] });
const Position = defineComponent('position', { x: 64, y: 64, dir: 4 });
const Input = defineComponent('input', { dir: -1, nextMove: 0 });
const world = new World({ seed: 42 });
const aoi = new AOIGrid({ cellSize: 16 });
```

- `generateTerrain` es determinista: la misma semilla da el mismo mapa en servidor y cliente.
- Los **componentes** son datos simples. Una entidad es solo un número con componentes.
- `AOIGrid` sabe qué hay cerca de cualquier punto sin recorrer todo el mundo.

## 2. Un sistema

Los sistemas se ejecutan cada tick en orden fijo:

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
      input.nextMove = tick + 9;          // una casilla cada 450 ms
      aoi.set(e, nx, ny, 'player');
    }
  },
});
```

El ritmo de movimiento lo decide el **servidor**. Un cliente modificado puede enviar mil mensajes por segundo y seguirá andando igual de rápido: el *speedhack* simplemente no funciona.

## 3. Cuentas

```ts
import { AuthService, MemoryAccountStore, sessionCookie } from '@mesh2play/hub/server';

const auth = new AuthService({ store: new MemoryAccountStore(), sessionSecret: process.env.SESSION_SECRET! });
const r = await auth.register(email, password);   // o auth.login(...)
if (r.ok) res.setHeader('set-cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
```

La sesión vive en una cookie `HttpOnly` que JavaScript no puede leer. Cambia `MemoryAccountStore` por tu base de datos implementando [`AccountStore`](/es/packages/hub#cuentas-en-un-servidor-propio#tu-base-de-datos).

## 4. WebSocket autenticado

```ts
import { WsServerTransport, MessageRouter } from '@mesh2play/weave';
import { msgpackCodec } from '@mesh2play/weave/msgpack';

const transport = new WsServerTransport(wss, {
  codec: msgpackCodec(),
  allowedOrigins: ['https://mijuego.com'],
  authenticate: async (req) => {
    const account = await auth.authenticate(readCookie(req.headers.cookie, 'sid'));
    return account ? { accountId: account.id } : null;   // null = rechazada
  },
});
```

## 5. Solo intenciones, siempre validadas

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>();
router.on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (conn, msg) => {
  world.get(conn.meta.entity!, Input)!.dir = msg.dir;
});
transport.onConnection((conn) => router.attach(conn));
```

Lo que no pase el esquema se descarta; quien insista con basura o inunde el servidor es expulsado.

## 6. Bucle y replicación por deltas

```ts
const replicator = new Replicator();
const loop = new FixedLoop((tick) => {
  world.step();
  if (tick % 2) return; // red a 10 Hz
  for (const conn of players) {
    const me = world.get(conn.meta.entity!, Position)!;
    const visible = [...aoi.near(me.x, me.y)].map((id) => {
      const p = world.get(id, Position)!;
      return [id, { x: p.x, y: p.y, d: p.dir }] as const;
    });
    const packet = replicator.build(conn.id, tick, visible);   // apariciones, campos cambiados, desapariciones
    if (packet) conn.send({ t: 'delta', ...packet });
  }
}, { tickRate: 20 });
runLoop(loop);
```

El coste por jugador depende de lo que tiene alrededor, no del tamaño del mundo, y solo viajan los campos que cambian.

## 7. El cliente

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
// En cada frame: const p = smooth.get(id)!.sample(performance.now()); sprite.position = iso.toScreen(p.x, p.y);
```

## Siguientes pasos

- Combate, botín, habilidades y efectos: [`@mesh2play/game`](/es/packages/game) y el [ejemplo de la mazmorra](/es/examples/dungeon).
- Controles sin lag: [Ocultar la latencia](/es/guide/latency) y el [duelo jugable con rollback](/es/examples/duel).
- Transportes UDP: [Red y UDP](/es/guide/networking).
- El mismo juego sin servidor: [Inicio rápido](/es/guide/quick-start).
