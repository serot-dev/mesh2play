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
- **Mostrar a los demás como lo hacen los shooters y los MMOs** (`InterpolationBuffer`): cada uno se dibuja 130 ms en el pasado, entre dos posiciones que llegaron de verdad, así que nunca salta ni inventa; si una actualización llega tarde o se pierde, sigue moviéndose hasta 150 ms (`extrapolateMs`) en vez de congelarse. Pruébalo con el control de pérdida de paquetes.
- **Controles como en un juego**: las teclas cuentan mientras están pulsadas (sin esperar a la repetición del teclado), dos a la vez van en diagonal; haz clic, o mantén y arrastra, para caminar hacia un sitio.

## El código

El principio del archivo es la conexión. `links.onMessage` mete cada posición que llega en el `InterpolationBuffer` de ese jugador, `links.broadcast` envía la nuestra y `draw` lo pinta todo 60 veces por segundo, a los demás donde dice su buffer.

<<< @/../examples/concepts/move/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/move.html`.

## Pruébalo tú

- Cambia `1000 / 15` por `1000 / 5`: cinco actualizaciones por segundo. Sube el retraso a unas dos de ellas (`400`) y vuelve a ser fluido, solo que más tarde.
- Pon `extrapolateMs: 0` y sube la pérdida de paquetes al 60%: el otro jugador se congela un momento de vez en cuando. Después pon el retraso a `0` (`new InterpolationBuffer(0, …)`): se nota cada paquete perdido.
- Envía con `{ reliable: true }`: en una red mala, una posición perdida retendría las siguientes.

## En tu juego

Cambia `p.game` por tu propia instancia de `Mesh2Play` y `p.room` por el nombre de tu partida o sala: el resto es igual. Esto basta para juegos casuales en los que los jugadores se fían entre sí; para juegos competitivos usa [rollback](/es/examples/concepts/rollback) (solo viajan las entradas y cada pantalla calcula el mismo resultado) o un host que valide.
