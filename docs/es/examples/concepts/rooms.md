---
description: "Salas y emparejamiento con Mesh2Play: la cola del hub mete a jugadores de habilidad parecida en una sala para ellos, una sala privada es un código de seis letras, y después el juego va entre los jugadores."
---

# Salas y emparejamiento

La cola del hub junta a jugadores de habilidad parecida, en una sala solo para ellos; una sala privada es un código que das a tus amigos. El hub da las plazas; después el juego va entre los jugadores.

<Demo src="/demos/concepts/rooms.html" code="examples/concepts/rooms/main.ts" title="Salas y emparejamiento" :height="880" />

## Qué enseña

- **Emparejamiento** (`world.rooms.match`): cada jugador busca partida con su habilidad; el hub junta a Ana (1000) con Ben (1040) y a Cai (1500) con Dan (1560), y cada pareja acaba en una sala en la que no puede entrar nadie más. `waiting` es cuántos hay en la cola, y `cancel()` la deja.
- **La ventana se abre con el tiempo**: un jugador coincide con otros a menos de 100 de su habilidad, y 10 más por cada segundo que espera, así que nadie espera para siempre. Pon en la cola solo a Ana y a Cai y se encuentran a los 40 segundos más o menos.
- **Una sala privada** (`world.rooms.create`, `join`): seis letras para escribir o decir.
- **Los tipos de sala son del hub** (`roomTypes`): cuántas plazas, quién las ve. Un jugador no puede hacer una sala de diez mil.
- **El hub solo presenta a los jugadores**: una vez en la sala hablan directamente (el saludo va de jugador a jugador).

## El código

`SKILL` es la puntuación de cada jugador (la decide tu juego: Elo, nivel, equipo). `world` empieza sin sala; entrar en una deja la anterior. Los tipos de sala del hub de esta página están al final.

<<< @/../examples/concepts/rooms/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/rooms.html`.

## Pruébalo tú

- Hazlo 2v2: `size: 4`, y un tipo de sala con cuatro plazas. Los cuatro se encuentran en una sala.
- Dale a Cai una habilidad de 1100: ahora Ana, Ben y Cai están cerca, y quién coincide con quién depende de quién entró antes en la cola.
- Añade `queue: 'duel-1v1:eu'`: los jugadores solo coinciden con los de la misma cola.

## En tu juego

Lee [Salas y emparejamiento](/es/guide/rooms) (enlaces, invitaciones entre amigos) y [Salas y emparejamiento](/es/guide/rooms) (grupos que entran juntos, bloqueos respetados). En la sala, [`lockstep`](/es/guide/netplay) para juegos de lucha, [`turns`](/es/guide/turns) para ajedrez o cartas.
