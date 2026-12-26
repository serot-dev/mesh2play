---
description: "El hola mundo de los juegos online con Mesh2Play: dos jugadores en una sala se ven moverse, sin servidor de juego."
---

# Mover un jugador y verlo en otra pantalla

El hola mundo de un juego online: cada jugador mueve su héroe y ve moverse al otro. El hub solo presenta a los jugadores; a partir de ahí hablan directamente.

<Demo src="/demos/concepts/move.html" code="examples/concepts/move/main.ts" title="Mover un jugador y verlo en otra pantalla" :height="470" />

## Qué enseña

- **Lo tuyo, al momento** (`own`): tu héroe se mueve en tu pantalla en cuanto pulsas, sin pedir permiso a nadie.
- **Los demás, donde están**: un jugador envía su entrada cuando cambia, no su posición todo el rato, y las otras pantallas ejecutan con ella el mismo `step`. Entre dos mensajes no se inventa nada, y un cambio que llega tarde se suaviza.
- **Las reglas son una función** (`step`): lo que entra, lo que sale y nada de fuera. Eso es lo que permite que las ejecuten todas las pantallas.
- **Comprobar lo que llega** (`isInput`, `isState`): otro jugador puede enviar cualquier cosa.
- **Controles como en un juego**: las teclas cuentan mientras están pulsadas (sin esperar a la repetición del teclado), dos a la vez van en diagonal; haz clic, o mantén y arrastra, para caminar hacia un sitio.

## El código

`hero` dice qué controla un jugador y sus reglas. `joinWorld` (aquí, `p.world`) mete a todos en una sala; `world.move` dice qué quiere ahora este jugador, y `world.view('hero')` da el héroe de cada uno para dibujarlo.

<<< @/../examples/concepts/move/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/move.html`.

## Pruébalo tú

- Haz a uno más rápido: añade `speed` a `Hero` y úsalo en `step`. Las dos pantallas coinciden, porque las dos lo ejecutan.
- Pon una pared: que `step` no deje al héroe dentro. A un cliente modificado que la atraviese lo devuelven a su sitio las demás pantallas.
- Pon `smooth: 0` en `hero`: un cambio de dirección que llega tarde salta en vez de deslizarse.

## En tu juego

Con `joinWorld({ hub, game, things, room })` y la dirección de tu hub no hay nada más. Para un mundo sin salas, di dónde está un héroe (`position`) y hasta dónde ve un jugador (`sight`): [El mundo abierto](/es/guide/open-world). Para algo que compartan todos, el siguiente paso es [craftear juntos](/es/examples/concepts/craft).
