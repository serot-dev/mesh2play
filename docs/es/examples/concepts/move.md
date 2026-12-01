---
description: "El hola mundo de los juegos online con Mesh2Play: dos jugadores se conectan de igual a igual a través del hub y se ven moverse."
---

# Mover un jugador y verlo en otra pantalla

El hola mundo de un juego online: cada jugador mueve su personaje y ve moverse al otro. El hub solo presenta a los jugadores; las posiciones van directamente de uno a otro.

<Demo src="/demos/concepts/move.html" code="examples/concepts/move/main.ts" title="Mover un jugador y verlo en otra pantalla" :height="470" />

## Qué enseña

- **Conectar** en tres líneas: entrar en una sala del hub, saber quién está y conectarse directamente con ellos (`HubSignaler` + `PeerLinks`).
- **Enviar** tu posición a todos 15 veces por segundo con `reliable: false`: como UDP, un paquete perdido no se reenvía, lo sustituye el siguiente.
- **Comprobar** lo que llega (`isPos`) antes de usarlo: otro jugador puede enviar cualquier cosa.
- **Suavizar**: los demás jugadores se deslizan hacia su última posición conocida en vez de saltar.
- **Controles como en un juego**: las teclas cuentan mientras están pulsadas (sin esperar a la repetición del teclado), dos a la vez van en diagonal; haz clic, o mantén y arrastra, para caminar hacia un sitio.

## El código

El principio del archivo es la conexión. `links.onMessage` recibe las posiciones de los demás, `links.broadcast` envía la nuestra y `draw` lo pinta todo 60 veces por segundo.

<<< @/../examples/concepts/move/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/move.html`.

## Pruébalo tú

- Cambia `1000 / 15` por `1000 / 2`: dos actualizaciones por segundo. El otro jugador se mueve a saltos, y el suavizado (`0.25`) solo lo disimula en parte.
- Quita el suavizado (dibuja `o.x`, `o.y` en vez de `drawX`, `drawY`) y compara.
- Envía con `{ reliable: true }`: en una red mala, una posición perdida retendría las siguientes.

## En tu juego

Cambia `p.game` por tu propia instancia de `Mesh2Play` y `p.room` por el nombre de tu partida o sala: el resto es igual. Esto basta para juegos casuales en los que los jugadores se fían entre sí; para juegos competitivos usa [rollback](/es/examples/concepts/rollback) (solo viajan las entradas y cada pantalla calcula el mismo resultado) o un host que valide.
