---
description: "Netcode con rollback usando Netplay: controles instantáneos, rivales predichos y las dos pantallas siempre iguales. Con un control de latencia simulada."
---

# Rollback: online que se siente local

En los juegos de acción la mejor sensación la da el rollback: tus movimientos se aplican al instante, los del otro se predicen y, cuando los reales llegan tarde, el juego retrocede y rehace los fotogramas que cambiaron.

<Demo src="/demos/concepts/rollback.html" code="examples/concepts/rollback/main.ts" title="Rollback: online que se siente local" :height="660" />

## Qué enseña

- **Un juego determinista** (`Game`): enteros, sin reloj, sin `Math.random`, con `snapshot`, `restore` y `step`. Con las mismas entradas da el mismo resultado en todos los dispositivos.
- **`Netplay`** hace el netcode: envía tu entrada, predice la del otro, retrocede si la predicción falló y se pausa si un jugador deja de responder.
- **Solo viajan las entradas** (`{ dx, dy }`), nunca las posiciones: no hay nada que un tramposo pueda editar.
- **`play.stats`**: rollbacks, fotogramas rehechos y esperas, debajo de cada panel.
- **Cuatro formas de mostrar al otro jugador mientras su entrada viaja**, para comparar con el selector. *Inventar* (repetir su última entrada) se siente instantáneo pero corre más allá de donde se paró toda la latencia, y luego vuelve de golpe. *Inventar un poco y después suponer que se para* (`predict` con `ahead`) lo deja en unos pocos fotogramas. *Suponer que se para* nunca se pasa pero arranca tarde. *Solo lo que pasó de verdad* (por defecto) lo dibuja desde el estado asentado (`session.settledState`): nunca se equivoca, así que nunca hay que corregir nada, y siempre llega tarde lo que dure la latencia. Tu propio cuadrado sigue en el presente. Es también lo que hacen los shooters y los MMO con los demás jugadores (consulta la [interpolación de entidades](/es/guide/latency)); con una latencia normal el retraso no se nota. Con 200 ms de latencia, el otro cuadrado se pasó de su parada 44 px, 12 px, 0 y 0.
- **Haz clic o toca para ir allí** (mantén y arrastra para dirigirlo), o mantén las flechas. La entrada del juego es una dirección, así que un clic se convierte en la más cercana de 8 direcciones hasta que el cuadrado llega, sin zigzag. Tu entrada cuenta 2 ticks tarde (el retardo de entrada), así que el camino se planea desde donde lo dejarán las entradas ya enviadas, no desde donde se dibuja: si no, se pasa del punto, vuelve y tiembla allí. Se para sobre el punto, a menos de 2 px.
- **Suavizado en pantalla**: el cuadrado se desliza a su sitio corregido en vez de saltar; solo cambia el dibujo, nunca el estado del juego.

## El código

`Game` es el juego entero. La conexión es `p.join()` (los tres pasos del [primer ejemplo](/es/examples/concepts/move)). Los dos jugadores empiezan con la misma lista ordenada de jugadores, y cada 1/60 s cada uno llama a `play.tick(input)` y dibuja. El objeto `slow` solo añade la latencia del control; `predict` y `settled` son el selector, `draw(…, shown)` el suavizado.

<<< @/../examples/concepts/rollback/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/rollback.html`.

## Pruébalo tú

- Sube la latencia a 250 ms y mueve los dos cuadrados a la vez: más rollbacks, pero las pantallas siguen iguales.
- Añade `inputDelay: 4` a `new Netplay(...)`: menos rollbacks y un poco más de retraso en tus propios movimientos.
- Rompe el determinismo a propósito: usa `Math.random()` en `step`. Con `onDesync` verás que las pantallas lo detectan y se corrigen.

## En tu juego

Tu clase de juego solo necesita `snapshot`, `restore` y `step`. Lee [Online como en local](/es/recipes/netplay) para las opciones (`inputDelay`, `dropAfter`, `onDesync`…) y qué pasa cuando un jugador se va.
