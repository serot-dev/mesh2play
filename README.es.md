<p align="center"><img src="docs/public/banner.jpg" alt="Mesh2Play, by Serot.Dev" width="100%"></p>

# Mesh2Play

**Versión 0.5.0** · desarrollado por **Serot.Dev** · Licencia MIT

**Una librería TypeScript para que varias personas compartan algo online, en tiempo real:** un juego, una experiencia online o la app de un equipo. Lo que pasa en vivo va directo de una persona a otra, y un servidor pequeño, el **hub**, guarda lo que debe durar. Cuesta lo que una web.

**[Documentación](https://serot-dev.github.io/mesh2play/es/)** · [English](README.md) · [Ejemplos para probar](https://serot-dev.github.io/mesh2play/es/examples/) · [Juego de demostración](https://serot-dev.github.io/mesh2play/es/games/platform-race) · [Avisar de un fallo](https://github.com/serot-dev/mesh2play/issues)

<p align="center"><img src="docs/public/drawings/mesh-es.svg" alt="Personas enlazadas entre sí, y un hub pequeño que guarda lo que dura" width="420"></p>

## Qué puedes hacer

| | Por ejemplo | Empieza aquí |
|---|---|---|
| **Juegos** | Carreras, tiros, cartas, cooperativos, un mundo abierto con miles | [Tu primer juego](https://serot-dev.github.io/mesh2play/es/guide/quick-start) |
| **Experiencias online** | Una sala virtual, un concierto, una clase, un museo que se visita en grupo | [Tu primera experiencia online](https://serot-dev.github.io/mesh2play/es/guide/virtual-room) |
| **Apps colaborativas** | Un tablero de tareas, una pizarra, una votación, un editor | [Tu primera app colaborativa](https://serot-dev.github.io/mesh2play/es/guide/board) |

```bash
npm i mesh2play            # en tu app
npm i -D @mesh2play/hub    # un hub en tu ordenador, para desarrollar
```

```ts
import { joinWorld, presence, shared } from 'mesh2play';

const world = await joinWorld({
  hub: 'https://hub.example.com',
  app: { id: 'my-app', version: '1' },
  things: {
    cursor: presence<{ x: number; y: number }>(), // cada cual tiene el suyo
    votes: shared<number, 'up'>({ spawn: () => 0, step: (n, ups) => n + ups.length }), // de todos: lo llevan unos pocos, que se comprueban
  },
});
```

## Qué te da

- **Nadie espera.** Cada persona ve al momento lo que hace. Si alguien tiene mala conexión, o se va, los demás siguen.
- **Un hub en cualquier hosting.** Una carpeta PHP que subes, o un programa Node: la misma API y las mismas pruebas.
- **Hacer trampas sale poco a cuenta.** Lo que alguien gana cuenta solo si lo firman quienes lo vieron ([Proof-of-Play](https://serot-dev.github.io/mesh2play/es/guide/proof-of-play)).
- **Todo el mundo conecta.** A quien no puede enlazar directamente le lleva otra persona, sin poder leerlo ([Conexión](https://serot-dev.github.io/mesh2play/es/guide/connection)).
- **De dos a miles.** 3.000 personas alrededor de una misma cosa, medido en simulación ([Partidas grandes](https://serot-dev.github.io/mesh2play/es/guide/big-matches)).
- **Lo de alrededor ya está hecho.** Cuentas, salas, invitaciones, amistades, chat, voz, partidas guardadas, objetos, intercambios, una tienda, un panel para tu equipo.

Lo que cuesta frente a otras formas, y cuándo es mejor un servidor propio: [Qué es Mesh2Play](https://serot-dev.github.io/mesh2play/es/guide/introduction).

## Paquetes

Casi todas las apps necesitan solo `mesh2play` y un hub; los otros cuatro vienen con él.

| Paquete | Qué hace |
|---|---|
| [`mesh2play`](packages/mesh2play) | La entrada: `joinWorld`, salas, mundo abierto, partidas guardadas, controles |
| [`@mesh2play/hub`](packages/hub) | El hub para Node y su cliente. Para un hosting PHP, [`hub-php/`](hub-php/README.es.md) |
| [`@mesh2play/verified`](packages/verified) | Quién lleva cada cosa, y quién la comprueba |
| [`@mesh2play/weave`](packages/weave) | Cómo llegan los mensajes: enlaces, relevos, árboles, chat, voz |
| [`@mesh2play/proof`](packages/proof) | Recibos firmados, sorteos y auditorías |
| [`@mesh2play/core`](packages/core) | Azar con semilla, las mismas cuentas en cada navegador, relojes |

Cómo encajan: [ARCHITECTURE](ARCHITECTURE.es.md).

## El juego de demostración

**[Platform Race](https://serot-dev.github.io/mesh2play/es/games/platform-race)**: carreras de plataformas de 1 a 8, con bots, objetos, cinco circuitos y controles táctiles. Para ejecutarlo en tu ordenador (Node.js 20 o posterior; en Windows escribe `npm.cmd`):

```bash
npm install                                   # una vez, en la raíz
npm run hub --prefix projects/platformer     # terminal 1: el hub del juego
npm run dev --prefix projects/platformer     # terminal 2: el juego, en http://localhost:5173
```

## Trabajar en la librería

```bash
npm install
npm run check        # tipos, lint, código sin usar, documentación, pruebas, compilación, ejemplos
npm run e2e:browser  # en un Chrome de verdad
npm run docs:dev     # la web de documentación
```

```
packages/      la librería, con sus pruebas
hub-php/       el hub para hosting PHP (PHP 8.3 o posterior, sin Composer)
examples/      ejemplos que se ejecutan, y código para copiar (game-kit)
projects/      juegos de demostración enteros
native/        núcleo en Rust para motores nativos, con C y C#
docs/          la web, en inglés y español
```

[Contribuir](CONTRIBUTING.es.md) · [Hoja de ruta](ROADMAP.es.md) · [Cambios](CHANGELOG.md) · [Núcleo nativo](native/README.es.md) · [Auditoría interna](AUDIT.es.md) · [Seguridad](SECURITY.md)

**Lo que aún falta, y conviene saber:** una auditoría de seguridad independiente ([su alcance](AUDIT-SCOPE.md)) y una prueba de carga con muchos dispositivos reales. La API puede cambiar antes de la `1.0`.

## Licencia

MIT: [LICENSE](LICENSE). Desarrollado por Serot.Dev.
