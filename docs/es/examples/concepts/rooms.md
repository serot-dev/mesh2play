---
description: "Salas y emparejamiento con Mesh2Play: la cola del hub junta a jugadores de habilidad parecida, una sala privada es un código que compartes, y después el juego va entre los jugadores."
---

# Salas y emparejamiento

Una sala es solo un nombre: todos los que entran con el mismo nombre se conectan entre sí. La cola del hub pone en la misma partida a jugadores de habilidad parecida; una sala privada es un código que das a tus amigos.

<Demo src="/demos/concepts/rooms.html" code="examples/concepts/rooms/main.ts" title="Salas y emparejamiento" :height="880" />

## Qué enseña

- **Emparejamiento** (`findMatch`, `matchStatus`, `cancelMatch`): cada jugador entra en la cola con su habilidad; el hub junta a Ana (1000) con Ben (1040) y a Cai (1500) con Dan (1560), y da a cada pareja su propia sala. Consultar el estado también mantiene vivo el ticket.
- **La ventana se abre con el tiempo**: un ticket acepta a otros a menos de 100 de su habilidad, y 10 más por cada segundo que espera, así que nadie espera para siempre. Pon en la cola solo a Ana y a Cai y se encuentran a los 40 segundos más o menos.
- **Una sala privada**: 8 caracteres hexadecimales aleatorios que nadie puede adivinar. Quien tiene el código entra con `p.join(room)`, los mismos 3 pasos de conexión de todos los ejemplos.
- **El hub solo presenta a los jugadores**: una vez en la sala hablan directamente (el saludo va de jugador a jugador).

## El código

`SKILL` es la puntuación de cada jugador (la decide tu juego: Elo, nivel, equipo). `enter` entra en una sala y muestra quién está. La parte de emparejamiento entra en la cola, consulta cada segundo y entra en la sala que da el hub; la parte privada crea un código o lo lee.

<<< @/../examples/concepts/rooms/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/rooms.html`.

## Pruébalo tú

- Hazlo 2v2: `findMatch('duel-2v2', 4, skill)`. Los cuatro se encuentran en una sala.
- Dale a Cai una habilidad de 1100: ahora Ana, Ben y Cai están cerca, y quién coincide con quién depende de quién entró antes en la cola.
- Usa el nombre de la cola para la región o el mapa: `'duel-1v1:eu'`. Los jugadores solo coinciden con los de la misma cola.

## En tu juego

Lee [Salas con amigos](/es/recipes/rooms) (invitaciones entre amigos, que solo los amigos pueden enviar) y [Emparejamiento](/es/recipes/matchmaking) (grupos que entran juntos en la cola, bloqueos respetados). En la sala de la partida, usa [`Netplay`](/es/recipes/netplay) para juegos de acción o mensajes para juegos por turnos.
