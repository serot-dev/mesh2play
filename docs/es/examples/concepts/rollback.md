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
- **Cuatro formas de mostrar al otro jugador mientras su entrada viaja**, para comparar con el selector (abajo, cuándo conviene cada una). Tu propio cuadrado siempre está en el presente.
- **Haz clic o toca para ir allí** (mantén y arrastra para dirigirlo), o mantén las flechas. La entrada del juego es una dirección, así que un clic se convierte en la más cercana de 8 direcciones hasta que el cuadrado llega, sin zigzag. Tu entrada cuenta 2 ticks tarde (el retardo de entrada), así que el camino se planea desde donde lo dejarán las entradas ya enviadas, no desde donde se dibuja: si no, se pasa del punto, vuelve y tiembla allí. Se para sobre el punto, a menos de 2 px.

## Qué modo, cuándo

Cómo se mueve el otro cuadrado mientras su entrada aún está en camino. Medido con 200 ms de latencia: cuánto se pasó del punto donde el otro jugador se paró.

| Modo | Qué ves | Se pasó de la parada | Cuándo conviene |
|---|---|---|---|
| **Mostrar solo lo que pasó de verdad** (por defecto) | Al otro jugador desde el estado asentado (`session.settledState`), hecho solo con entradas que llegaron: nunca se equivoca, así que nunca se corrige; va tarde lo que dure la latencia. | 0 | La mayoría de juegos: movimiento, cooperativos, carreras, cualquiera donde importa más una imagen fluida que el contacto exacto. Lo que hacen los shooters y los MMO con los demás jugadores ([interpolación de entidades](/es/guide/latency)). Con una latencia normal el retraso no se nota. |
| Inventar un poco y después suponer que se para | `predict` mantiene la última entrada unos pocos ticks (`ahead`) y luego supone que el jugador se paró. | 12 px | Juegos de lucha y acción, donde necesitas al rival cerca del presente para medir tus movimientos, y los jugadores no mantienen una dirección mucho tiempo. |
| Suponer que se para | `predict` siempre devuelve "sin entrada". | 0 | Juegos donde los jugadores casi siempre están quietos y se mueven a toques (tácticos, puzles de plataformas); arrancar tarde queda mejor que pasarse. |
| Inventar: sigue haciendo lo mismo | Lo que hace `Netplay` si no le das `predict`. | 44 px | Juegos donde los jugadores mantienen una dirección mucho tiempo (carreras, vuelo): la suposición suele acertar. Si falla, se pasa toda la latencia. |

**Suavizado en pantalla** (la casilla) hace que un cuadrado corregido se deslice a su sitio en vez de saltar; solo cambia el dibujo, nunca el estado del juego. Déjalo activado con los tres modos que inventan; con *solo lo que pasó de verdad* no hay nada que corregir.

## El código

`Game` es el juego entero. `p.join()` enlaza a los jugadores; con `joinWorld` lo hace una sala, y [`lockstep`](/es/recipes/netplay) es todo esto en una llamada: aquí `Netplay`, que va por debajo, enseña cómo funciona. Los dos jugadores empiezan con la misma lista ordenada de jugadores, y cada 1/60 s cada uno llama a `play.tick(input)` y dibuja. El objeto `slow` solo añade la latencia del control; `predict` y `settled` son el selector, `draw(…, shown)` el suavizado.

<<< @/../examples/concepts/rollback/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/rollback.html`.

## Pruébalo tú

- Sube la latencia a 250 ms y mueve los dos cuadrados a la vez: más rollbacks, pero las pantallas siguen iguales.
- Añade `inputDelay: 4` a `new Netplay(...)`: menos rollbacks y un poco más de retraso en tus propios movimientos.
- Rompe el determinismo a propósito: usa `Math.random()` en `step`. Con `onDesync` verás que las pantallas lo detectan y se corrigen.

## En tu juego

Tu clase de juego solo necesita `snapshot`, `restore` y `step`. Lee [Online como en local](/es/recipes/netplay) para las opciones (`inputDelay`, `dropAfter`, `onDesync`…) y qué pasa cuando un jugador se va.
