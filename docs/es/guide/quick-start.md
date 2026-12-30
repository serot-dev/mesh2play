---
description: "Tu primer juego con Mesh2Play: dos jugadores en una sala, cada uno con su personaje, y un cofre que solo uno puede abrir, en unos quince minutos."
---
# Tu primer juego

**Tendrás** a dos jugadores en una sala, cada uno moviendo su personaje al momento, y un cofre que solo uno de los dos puede abrir. Se tarda unos quince minutos. Las pruebas siguen esta página al pie de la letra, en dos navegadores.

<Drawing name="first" />

## 1. Instalar

```bash
mkdir my-game
cd my-game
npm init -y
npm pkg set type=module
npm i mesh2play @mesh2play/hub
npm i -D vite tsx
```

`vite` enseña tu página y `tsx` arranca el hub; los dos son solo para desarrollar. Abajo creas tres archivos en esta carpeta: `hub.ts`, `index.html` y `main.ts`. Un juego lleva solo lo que importa, y el hub nunca va dentro ([tamaños](/es/guide/installation#que-se-instala)).

## 2. Arrancar un hub

El hub es lo único que alojas: cuentas, salas y lo que se guarda. El juego en sí corre entre los jugadores.

**En tu ordenador:**

```ts
// hub.ts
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

Arráncalo y déjalo en marcha: `npx tsx hub.ts`.

**De verdad:** sube `hub-php/` a cualquier alojamiento con PHP 8.3 o posterior y abre `install.php` ([en cinco minutos](/es/guide/hub#instalarlo-en-un-hosting-php)), o pon el de Node en un servidor.

## 3. Di qué es cada cosa

```ts
// main.ts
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

`step` son las reglas de tu juego, tick a tick. Corre en varias pantallas y tiene que dar lo mismo en todas: nada de fuera (`Math.random`, la fecha), y un estado nuevo en lugar de cambiar el que recibe ([Determinismo y azar](/es/guide/determinism)).

## 4. Jugar

La página:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>Mi juego</title>
<canvas width="600" height="300" style="border: 1px solid"></canvas>
<p><button>Abrir el cofre</button> <output></output></p>
<script type="module" src="/main.ts"></script>
```

Y el resto de `main.ts`, debajo de lo que ya tiene:

```ts
// main.ts, sigue
const invited = location.hash.slice(1); // el código de la sala, si vienes con un enlace
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'my-game', version: '1' },
  things: { hero, chest },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code; // ahora la dirección de esta página es la invitación

// El tuyo se mueve al momento.
const ways: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -5, dy: 0 }, ArrowRight: { dx: 5, dy: 0 }, ArrowUp: { dx: 0, dy: -5 }, ArrowDown: { dx: 0, dy: 5 },
};
onkeydown = (e) => { if (ways[e.key]) world.move(ways[e.key]!); };
onkeyup = () => world.move({ dx: 0, dy: 0 });

// El cofre es de todos: lo pides, y se te dice cómo fue.
const box = world.shared<Chest, null>('chest');
document.querySelector('button')!.onclick = async () => {
  const outcome = await box.attempt('open', null).outcome;
  document.querySelector('output')!.textContent = outcome === 'conflict' ? 'Alguien llegó antes' : outcome === 'confirmed' ? 'Es tuyo' : 'Prueba otra vez';
};

const canvas = document.querySelector('canvas')!, pen = canvas.getContext('2d')!;
requestAnimationFrame(function draw() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = box.state.owner ? 'silver' : 'goldenrod'; // el cofre, abierto o cerrado
  pen.fillRect(280, 130, 40, 30);
  for (const h of world.view<Hero>('hero').values()) {
    pen.fillStyle = h.owner === world.me ? 'royalblue' : 'tomato';
    pen.fillRect(h.state.x, h.state.y, 20, 20);
  }
  requestAnimationFrame(draw);
});
```

Eso es todo. `joinWorld` inicia sesión (aquí, como invitado), toma la hora del hub, enlaza a los jugadores entre sí y mantiene esos enlaces: si dos no pueden enlazarse, otro jugador lleva sus mensajes, y si uno se queda callado nadie se para.

## 5. Pruébalo

```bash
npx vite
```

1. Abre `http://localhost:5173`. Tu cuadrado se mueve con las flechas, y la dirección ahora acaba en el código de la sala.
2. Copia esa dirección entera en una **ventana privada** (o en otro navegador). Dos ventanas del mismo navegador son el mismo jugador; una privada es otro.
3. Muévete en una y mira la otra. Después pulsa el botón en las dos: a una le dice que el cofre es suyo, y a la otra que alguien llegó antes.

Para ver cómo se siente con mala red, mueve los controles de este, hecho igual:

<Demo src="/demos/concepts/move.html" title="Moverse y verse" code="examples/concepts/move/main.ts" />

## Qué sigue

| Para | Mira |
|---|---|
| Un mundo sin salas, donde cada jugador se encuentra con los que tiene cerca | [El mundo abierto](/es/guide/open-world) |
| Ajedrez, cartas, un concurso, una votación | [Por turnos](/es/guide/turns) |
| Lucha, deportes, estrategia: una partida que cada pantalla ejecuta entera | [Rollback: online tan fácil como local](/es/guide/netplay) |
| Enlaces de invitación, salas públicas, amigos | [Salas y emparejamiento](/es/guide/rooms) |
| Cuentas, partidas guardadas, oro y objetos que nadie puede inventarse | [Cuentas y personajes](/es/guide/accounts), [Una economía de fiar](/es/guide/economy) |
| Qué pasa por debajo | [Comités y árboles](/es/guide/committees) |
| Qué piezas necesita tu juego | [Qué piezas uso para lo mío](/es/guide/game-types) |

## Antes de publicar

- Un `secret` de verdad (64 caracteres hexadecimales al azar), tu página en `allowed_origins` y HTTPS en todo.
- Cloudflare o similar delante del hub ([DDoS y abusos](/es/guide/security#ddos-y-abusos)).
- El STUN viene de serie, gratis; añade un TURN o un [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) si algunos de tus jugadores están en redes que bloquean UDP ([conectar jugadores por internet](/es/guide/turn#que-hace-cada-uno-y-como-ponerlo)).
- [Seguridad y buenas prácticas](/es/guide/security).

Si entran pero no se ven, o el navegador muestra un error: [Cuando algo falla](/es/guide/troubleshooting).
