---
description: "Crafteo con las reglas de Mesh2Play y un host que decide: materiales, herramientas, probabilidad de éxito, y por qué editar tu propia pantalla no cambia nada."
---

# Crafteo decidido por una autoridad

El dispositivo de un jugador es el host: guarda todas las mochilas y comprueba cada crafteo con las mismas reglas. El otro jugador solo pide, y lo que ve es lo que dice el host.

<Demo src="/demos/concepts/craft.html" code="examples/concepts/craft/main.ts" title="Crafteo decidido por una autoridad" :height="540" />

## Qué enseña

- **Recetas como datos** (`CraftRecipe`): materiales, herramientas que no se gastan y una probabilidad de éxito en puntos básicos (7000 = 70%).
- **`craft`** es todo o nada: si faltan materiales, falta la herramienta o la mochila está llena, no cambia nada; una tirada fallida gasta los materiales, como dice la receta.
- **`craftable`**: cuántos podría crear cada receta ahora mismo, mostrado en los botones.
- **Una autoridad**: el host es el id más bajo, así que los dos jugadores coinciden sin hablarlo. Los jugadores envían intenciones (`gather`, `craft`), nunca resultados; lo demás se ignora.
- **Pedir hasta recibir respuesta** (`sync`): un mensaje que llega antes de que el otro lado escuche se pierde, así que una pantalla pide su mochila cuando ya escucha, y vuelve a pedirla cada segundo hasta que llega.

## El código

`items` y `RECIPES` son los datos del juego. La parte del host guarda una mochila por jugador, comprueba cada intención con `craft` y responde con la mochila como datos (`BagView`): cada pantalla redacta el resultado en su idioma. La otra parte solo envía intenciones y dibuja lo que llega.

<<< @/../examples/concepts/craft/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/craft.html`.

## Pruébalo tú

- Haz que la espada requiera nivel: `reqLevel: 5`, y pasa `{ level }` a `craft`. El host la rechaza con `req_level`.
- Sube la probabilidad de la espada de fuego a `10000` (siempre) o bájala a `1000` (10%).
- Dale a la mochila 3 huecos (`createInventory(3)`) y verás el crafteo rechazado con `no_room`, sin perder nada.

## En tu juego

En un mundo compartido el jugador craftea en su propia pantalla como aquí, y un crafteo con valor se convierte en un recibo firmado (quitar los materiales, añadir el resultado), así que no se puede falsificar ni hacer dos veces: mira [Objetos, efectos, crafteo, misiones y PvP](/es/recipes/gameplay#crafteo) y [Economía fiable](/es/recipes/economy).
