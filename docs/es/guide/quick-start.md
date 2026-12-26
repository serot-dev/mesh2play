---
description: "Inicio rápido: dos jugadores conectados de igual a igual con Mesh2Play en unos 15 minutos, en TypeScript."
---
# Inicio rápido

De cero a dos jugadores hablando de igual a igual en unos 15 minutos. Todo lo de esta página se ejecuta en CI como `examples/quick-start/run.ts`.

## Elige tu camino

| Quieres… | Camino |
|---|---|
| Un juego online con cuentas, mundos y anti-trampas | **Esta página** (hub + SDK) |
| Dos jugadores sin ninguna infraestructura | [Juegos sin servidor](/es/recipes/serverless) |
| Un servidor autoritativo clásico que gestionas tú | [Tu primer juego](/es/guide/first-game) |

## 1. Instalar

```bash
npm i @mesh2play/sdk @mesh2play/mesh @mesh2play/net @mesh2play/core
```

En tu bundle solo acaba lo que importas; los ejemplos y la documentación **no** forman parte de los paquetes de npm ([tamaños](/es/guide/installation#que-se-instala)).

## 2. Arrancar un hub

**En local** (para desarrollar; añade `restore` y `snapshot()` para conservar los datos entre reinicios):

```ts
// dev-hub.ts — ejecútalo con: npx tsx dev-hub.ts
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const hub = createHub({
  secret: 'dev-only-secret-change-me-0123456789abcdef',
  allowedOrigins: ['http://localhost:5173'],
  worlds: [{ id: 'global', name: 'Global' }, { id: 'eu1', name: 'Europa 1', region: 'eu' }],
});
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

En este repositorio basta con `npm run hub:dev`.

**En producción**: sube `hub-php/` a cualquier hosting con PHP ≥ 8.3, abre `install.php` y listo ([guía completa](/es/guide/hub#instalar-en-cpanel-en-5-minutos)).

## 3. Iniciar sesión y elegir mundo

```ts
import { Mesh2Play } from '@mesh2play/sdk';

const game = await Mesh2Play.create({ hubUrl: 'http://localhost:8080', store: localStorage });
if (!game.account) await game.login(email, password);   // o register / loginWithGoogle
const me = (await game.deviceKey()).publicKey;           // la clave de firma de este dispositivo

const worlds = await game.worlds();                      // muestra un selector de servidor
const room = `${worlds[0].id}:town`;                     // "eu1:town"
```

## 4. Encontrar jugadores y conectar directamente

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

const signaler = new HubSignaler({ hub: game.hub!, room, peer: me });
const { iceServers } = await game.hub!.iceServers();    // STUN/TURN del hub, para que jugadores de redes distintas se encuentren
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());                // jugadores que ya están; los nuevos entran solos

links.onMessage((from, msg) => console.log(from, msg));
links.onStatus((peer, s) => s === 'open' && links.send(peer, { t: 'hola' }));

links.broadcast({ t: 'chat', text: 'hola a todos' });    // canal fiable
links.broadcast({ t: 'pos', x, y }, { reliable: false }); // canal rápido, tipo UDP
```

`PeerLinks` resuelve lo delicado: solo un lado inicia cada apretón de manos WebRTC, los recién llegados se aceptan solos y los enlaces caídos se reconectan.

## 5. Escribir el juego de forma determinista

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, tick));            // todos los jugadores calculan las mismas tiradas
const loot = await game.loot(`cofre:${chestId}`);        // sellado por el hub: sin repetir tiradas
```

Para acción en tiempo real envuelve los enlaces en `Netplay` ([Online tan fácil como en local](/es/recipes/netplay)); para mundos tipo MMO, `joinWorld` con el mundo abierto: cada jugador ejecuta sus propias cosas y los comités llevan las compartidas ([El mundo abierto](/es/guide/open-world)). ¿No sabes cuál? Mira [Qué piezas para cada juego](/es/guide/game-types).

## 6. Proteger lo que tiene valor

El oro, los objetos y la experiencia salen de recibos firmados y se reconstruyen con `game.rebuild(…)`, nunca del guardado en la nube. Mira [Economía fiable](/es/recipes/economy).

## 7. Antes de publicar

- `secret` real (64 caracteres hex aleatorios), `allowed_origins` configurado y HTTPS en todo.
- Cloudflare (o similar) delante del hub: mira [DDoS y abusos](/es/guide/security#ddos-y-abusos).
- STUN (y, si quieres, TURN) configurados en el hub: por defecto trae servidores STUN públicos y gratuitos; ver [Conectar jugadores por internet](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn).
- Lee [Buenas prácticas](/es/guide/best-practices).
