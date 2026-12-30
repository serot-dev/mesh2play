---
description: "Inicio rápido: dos jugadores en una sala, cada uno mueve a su personaje y los dos van a por el mismo cofre, sin servidor de juego, en unos quince minutos."
---
# Inicio rápido

Dos jugadores en una sala, cada uno moviendo a su personaje al momento, y un cofre que solo uno puede abrir. Sin servidor de juego. Todo lo de esta página se ejecuta en CI como `examples/quick-start/run.ts`.

| Quieres… | Camino |
|---|---|
| Un juego o una app online: cuentas, salas o un mundo abierto, sin que nadie espere a nadie | **Esta página** |
| Dos jugadores y nada tuyo en internet | [Juegos sin servidor](/es/recipes/serverless) |
| Un servidor tuyo que lo decida todo | [Con un servidor tuyo](/es/guide/first-game) |

## 1. Instalar

```bash
npm i mesh2play @mesh2play/hub
```

Un juego lleva solo lo que importa, y el hub nunca va dentro ([tamaños](/es/guide/installation#que-se-instala)).

## 2. Arrancar un hub

El hub es lo único que alojas: cuentas, salas y lo que se guarda. El juego en sí corre entre los jugadores.

**En tu ordenador:**

```ts
// hub.ts — ejecútalo con: npx tsx hub.ts
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const hub = createHub({
  secret: 'dev-only-secret-change-me-0123456789abcdef',
  allowedOrigins: ['http://localhost:5173'],
  guests: { ttlDays: 7 },                                             // jugar sin cuenta
  roomTypes: { party: { max: 4, visibility: ['private', 'public'] } },
});
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

**De verdad:** sube `hub-php/` a cualquier alojamiento con PHP 8.3 o posterior y abre `install.php` ([en cinco minutos](/es/guide/hub#instalar-en-cpanel-en-5-minutos)), o pon el de Node en un servidor.

## 3. Di qué es cada cosa

```ts
import { joinWorld, own, shared } from 'mesh2play';

type Hero = { x: number; y: number };
type Move = { dx: number; dy: number };
type Chest = { owner: string | null };

// Lo que controla un jugador: lo ejecuta él, al momento. Los demás lo predicen con exactitud.
const hero = own<Hero, Move>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, m) => ({ x: h.x + m.dx, y: h.y + m.dy }),
});

// Lo que es de todos: lo llevan entre unos cuantos jugadores, y sigue se vaya quien se vaya.
const chest = shared<Chest, null>({
  spawn: () => ({ owner: null }),
  step: (c, actions, _near, ctx) => {
    for (const a of actions) {
      if (c.owner) ctx.refuse(a);     // alguien llegó antes
      else c = { owner: a.by };
    }
    return c;
  },
});
```

`step` son las reglas de tu juego, tick a tick. Corre en varias pantallas y tiene que dar lo mismo en todas: nada de fuera (`Math.random`, la fecha), y un estado nuevo en lugar de cambiar el que recibe ([Determinismo](/es/guide/determinism)).

## 4. Jugar

```ts
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'my-game', version: '1' },
  things: { hero, chest },
  room: { create: { type: 'party', visibility: 'private' } }, // o { join: code }
});
show(world.room!.code);                                        // seis caracteres para mandar a un amigo

onkeydown = () => world.move({ dx: 1, dy: 0 });                // el tuyo se mueve al momento
onkeyup = () => world.move({ dx: 0, dy: 0 });

const box = world.shared<Chest, null>('chest');
button.onclick = async () => {
  const { outcome } = box.attempt('open', null);
  if ((await outcome) === 'conflict') toast('Alguien llegó antes');
};

requestAnimationFrame(function draw() {
  for (const h of world.view<Hero>('hero').values()) drawHero(h.state, h.owner === world.me);
  drawChest(box.state.owner);
  requestAnimationFrame(draw);
});
```

Eso es todo. `joinWorld` inicia sesión (aquí, como invitado), toma la hora del hub, enlaza a los jugadores entre sí y mantiene esos enlaces: si dos no pueden enlazarse, otro jugador lleva sus mensajes, y si uno se queda callado nadie se para.

## 5. Qué sigue

| Para | Mira |
|---|---|
| Un mundo sin salas, donde cada jugador se encuentra con los que tiene cerca | [El mundo abierto](/es/guide/open-world) |
| Ajedrez, cartas, un concurso, una votación | [Por turnos](/es/guide/turns) |
| Lucha, deportes, estrategia: una partida que cada pantalla ejecuta entera | [Online tan fácil como en local](/es/recipes/netplay) |
| Enlaces de invitación, salas públicas, amigos | [Salas con amigos](/es/recipes/rooms) |
| Cuentas, partidas guardadas, oro y objetos que nadie puede inventarse | [Cuentas y sesiones](/es/guide/sdk), [Economía fiable](/es/recipes/economy) |
| Qué pasa por debajo | [Cómo funciona](/es/guide/how-it-works) |
| Qué piezas necesita tu juego | [Qué piezas para cada juego](/es/guide/game-types) |

## Antes de publicar

- Un `secret` de verdad (64 caracteres hexadecimales al azar), tu página en `allowed_origins` y HTTPS en todo.
- Cloudflare o similar delante del hub ([DDoS y abusos](/es/guide/security#ddos-y-abusos)).
- El STUN viene de serie, gratis; añade un TURN o un [edge hub](/es/guide/edge-hubs) si algunos de tus jugadores están en redes que bloquean UDP ([conectar jugadores por internet](/es/guide/hub#conectar-jugadores-por-internet-stun-y-turn)).
- [Buenas prácticas](/es/guide/best-practices).
