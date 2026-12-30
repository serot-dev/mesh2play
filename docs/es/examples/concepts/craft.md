---
description: "Crafteo con Mesh2Play cuando nadie manda sobre los demás: un taller que llevan los jugadores entre todos, y por qué editar tu propia pantalla no cambia nada."
---

# Craftear juntos, sin nadie al mando

El taller es una cosa compartida: lo llevan entre todos los jugadores que hay, y cada uno ejecuta las mismas reglas con lo que pide cada cual. Un jugador dice qué quiere hacer, nunca qué tiene.

<Demo src="/demos/concepts/craft.html" code="examples/concepts/craft/main.ts" title="Craftear juntos, sin nadie al mando" :height="540" />

## Qué enseña

- **Una cosa compartida** (`shared`): su estado son las mochilas de todos. Uno de los jugadores dirige y los demás también ejecutan cada tick, así que al que miente se le descubre, y si uno se va el taller sigue.
- **Pedir, no afirmar** (`act`): un jugador envía `gather` o `craft`, nunca un resultado. Su pantalla lo enseña al momento.
- **Recetas como datos** (`CraftRecipe`): materiales, herramientas que no se gastan y una probabilidad de éxito en puntos básicos (7000 = 70%).
- **`craft`** es todo o nada: si faltan materiales, falta la herramienta o la mochila está llena, no cambia nada; una tirada fallida gasta los materiales, como dice la receta. **`craftable`** dice cuántos podría crear cada receta ahora, y se ve en los botones.
- **Una suerte que sale igual para todos** (`ctx.random()`): el mismo número en ese tick en todas las pantallas.

## El código

`items` y `RECIPES` son los datos del juego. `workshop` es la cosa compartida: `step` ejecuta cada acción (`run`) sobre una copia de la mochila de ese jugador. El resto dibuja la mochila cuando cambia (`onState`) y envía lo que se pulsa.

<<< @/../examples/concepts/craft/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/craft.html`.

## Pruébalo tú

- Haz que la espada requiera nivel: `reqLevel: 5`, y pasa `{ level }` a `craft`. Se rechaza con `req_level`.
- Sube la probabilidad de la espada de fuego a `10000` (siempre) o bájala a `1000` (10%).
- Dale a la mochila 3 huecos (`createInventory(3)`) y verás el crafteo rechazado con `no_room`, sin perder nada.

## En tu juego

Estas mochilas duran lo que la sala. Los objetos que son del jugador para siempre los guarda el hub: lo que da una cosa compartida (`gives`) va a las posesiones del jugador, y un crafteo que los gasta es un recibo que firma una máquina tuya. Mira [crafteo](/es/guide/gameplay#crafteo) y [Una economía de fiar](/es/guide/economy).
