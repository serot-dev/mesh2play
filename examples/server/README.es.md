[English](README.md) · **Español**

# Con un servidor tuyo

`examples/server/mini-server.ts` es un servidor HTTP + WebSocket real que puedes arrancar y al que te puedes conectar:

Necesita Node 20 o posterior y una copia del repositorio con `npm ci && npm run build` ejecutado una vez.

```bash
SESSION_SECRET=$(openssl rand -hex 32) npx tsx examples/server/mini-server.ts
npx tsx examples/server/smoke.ts     # en otra terminal
```

La prueba de humo se registra, se conecta con la cookie de sesión, camina hacia el oeste y comprueba que su posición vuelve en los paquetes delta:

```
Position updates: 5; x went from 63 to 59
```

Qué contiene, paso a paso, está explicado en [Con un servidor tuyo](#hazlo-paso-a-paso):

1. Mapa generado, mundo ECS y rejilla AOI.
2. Un sistema de movimiento cuyo ritmo decide el servidor.
3. `AuthService` con registro y login por HTTP y cookie `HttpOnly`.
4. `WsServerTransport` que autentica el WebSocket con esa cookie.
5. `MessageRouter` con una intención validada.
6. `FixedLoop` a 20 Hz y deltas de `Replicator` a 10 Hz.

Para añadir UDP, pon un `WebTransportServerTransport` al lado, emite tickets en una ruta HTTPS y usa `connectBest` en el cliente ([Red](https://serot-dev.github.io/mesh2play/es/guide/connection)).

## Un servidor autoritativo

```
 Navegador / móvil                    Servidor de juego                       Datos
┌─────────────────────┐ intenciones  ┌─────────────────────────────┐        ┌──────────┐
│ controles, dibujo   │ ───────────▶ │ @mesh2play/weave (valida)   │        │ Postgres │
│ (mesh2play)         │              │ tus reglas  (kit de juego:  │ ─────▶ │ cuentas  │
│ @mesh2play/verified │ ◀─────────── │   entidades, quién está     │        │ objetos  │
└─────────────────────┘ cambios de   │   cerca)                    │        └──────────┘
                        lo cercano   │ @mesh2play/verified         │
                                     │   (Replicator)              │
                                     └─────────────────────────────┘
```

El cliente nunca decide nada importante: *speedhack*, duplicación de objetos y edición de memoria quedan descartados por diseño.

## Servidores virtuales por región

Un **servidor virtual** agrupa a los jugadores de una zona geográfica (EU, NA, ASIA…) para tener menos ping. Técnicamente es el mismo servidor desplegado en otra región, con su propio mundo o compartiendo la base de datos de cuentas.

## Cuando un proceso no basta

Divide por lo que no habla con el resto, lo más barato primero:

- **Instancias**: cada mazmorra, arena o partida en su propio proceso (o máquina), con los jugadores que tiene. Entre ellas no cruza nada salvo la base de datos de cuentas.
- **Regiones**: un [servidor virtual](#servidores-virtuales-por-region) por zona, cada uno con su propio mundo.
- **El mundo en las máquinas de los jugadores**: el mundo abierto de [`joinWorld`](https://serot-dev.github.io/mesh2play/es/guide/open-world), donde cada jugador ejecuta lo que controla y unos pocos llevan lo que comparten todos. Ahí nada crece con la multitud, así que ningún proceso hay que dividirlo. Ver [Escalar a millones](https://serot-dev.github.io/mesh2play/es/guide/scaling).

## Capacidad medida

La [prueba de carga](../bench/README.es.md) ejecuta el servidor de la mazmorra (movimiento, IA de monstruos, combate, AOI, replicación por deltas y codificación MessagePack) en **un solo proceso de Node**:

| Jugadores | Tick medio | Tick p99 | Presupuesto |
|---|---|---|---|
| 250 | ~1,8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

Es decir, un proceso aguanta aproximadamente entre 1000 y 2000 jugadores simultáneos a 20 Hz con esa carga; a partir de ahí, divídelo como arriba. Los números dependen de tu lógica y de tu hardware: ejecuta `npm run bench` en el tuyo.

Consejos:

- Red a 10 Hz aunque la simulación vaya a 20 Hz.
- `msgpackCodec()` en producción; carril no fiable para posiciones.
- Duerme a los monstruos sin jugadores cerca (`aoi.anyNear(x, y, 'player')`).
- Usa `Replicator({ maxUpdates })` para limitar el ancho de banda por cliente.

## Persistencia

Guarda los personajes al desconectar y cada 30–60 s. Las operaciones de valor (comercio, subastas) deben ser **transacciones** de base de datos, nunca dos escrituras separadas.

## Hazlo paso a paso

Para un juego en el que un servidor lo decide todo: porque lo quieres llevar tú, o ya lo llevas. La mayoría no lo necesita ([Inicio rápido](https://serot-dev.github.io/mesh2play/es/guide/quick-start)): cada jugador ejecuta sus propias cosas y lo que comparten lo llevan unos pocos de ellos.

En unas 130 líneas montarás un servidor multijugador funcional: cuentas con contraseña, WebSocket autenticado, un mundo ECS con movimiento por casillas y **replicación por deltas**, para que cada jugador reciba solo lo que ha cambiado cerca de él.

El archivo completo es `examples/server/mini-server.ts`; `examples/server/smoke.ts` lo prueba de principio a fin.

### 1. El mundo

```ts
import { World, defineComponent, AOIGrid, generateTerrain, stepDir } from './game-kit';

const map = generateTerrain({ width: 128, height: 128, seed: 42, towns: [{ x: 58, y: 58, w: 12, h: 12 }] });
const Position = defineComponent('position', { x: 64, y: 64, dir: 4 });
const Input = defineComponent('input', { dir: -1, nextMove: 0 });
const world = new World({ seed: 42 });
const aoi = new AOIGrid({ cellSize: 16 });
```

- `generateTerrain` es determinista: la misma semilla da el mismo mapa en servidor y cliente.
- Los **componentes** son datos simples. Una entidad es solo un número con componentes.
- `AOIGrid` sabe qué hay cerca de cualquier punto sin recorrer todo el mundo.

### 2. Un sistema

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

### 3. Cuentas

```ts
import { AuthService, MemoryAccountStore, sessionCookie } from '@mesh2play/hub/server';

const auth = new AuthService({ store: new MemoryAccountStore(), sessionSecret: process.env.SESSION_SECRET! });
const r = await auth.register(email, password);   // o auth.login(...)
if (r.ok) res.setHeader('set-cookie', sessionCookie('sid', r.token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
```

La sesión vive en una cookie `HttpOnly` que JavaScript no puede leer. Cambia `MemoryAccountStore` por tu base de datos implementando [`AccountStore`](https://serot-dev.github.io/mesh2play/es/packages/hub#tu-base-de-datos).

### 4. WebSocket autenticado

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

### 5. Solo intenciones, siempre validadas

```ts
import { z } from 'zod';

const router = new MessageRouter<Meta>();
router.on('input', z.object({ t: z.literal('input'), dir: z.number().int().min(-1).max(7) }), (conn, msg) => {
  world.get(conn.meta.entity!, Input)!.dir = msg.dir;
});
transport.onConnection((conn) => router.attach(conn));
```

Lo que no pase el esquema se descarta; quien insista con basura o inunde el servidor es expulsado.

### 6. Bucle y replicación por deltas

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

### 7. El cliente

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
