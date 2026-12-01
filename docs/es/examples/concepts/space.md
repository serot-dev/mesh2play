---
description: "Un cuarto que decora cada jugador, guardado por el hub en un espacio que solo su dueño puede escribir: cualquiera puede visitarlo, nadie más puede mover nada, y las versiones evitan que dos dispositivos se pisen."
---

# Decora tu propio espacio

Cada jugador tiene un cuarto que el hub guarda en un espacio que solo su dueño puede escribir. Cualquiera puede visitarlo y mirar; nadie más puede mover nada, y dos dispositivos del mismo jugador nunca se pisan.

<Demo src="/demos/concepts/space.html" code="examples/concepts/space/main.ts" title="Decora tu propio espacio" :height="720" />

## Qué enseña

- **Un espacio de jugador** (`player:<id de cuenta>`): el hub solo deja escribirlo a su dueño (y a los servidores en los que confíes), tenga la reputación que tenga otro jugador. Cualquiera con sesión puede leerlo.
- **Versiones** (`sharedPut(space, key, version, data)`): cada escritura dice qué versión sustituye; si otro dispositivo escribió antes, el hub responde `conflict`, y se vuelve a leer el cuarto y se hace el cambio encima.
- **Visitar**: Ben lee el cuarto de Ana con `sharedGet`. Cuando Ana lo cambia, avisa a sus visitantes por la conexión directa, y ellos lo vuelven a leer del hub: el mensaje es solo un aviso, lo que se dibuja siempre sale del hub.
- **Comprobar lo que lees**: los datos los escribió un cliente, así que `asRoom` solo deja muebles conocidos en una cuadrícula del tamaño correcto.
- **El hub rechaza la trampa**: Ben escribiendo en el cuarto de Ana recibe `forbidden`.

## El código

`ITEMS` y `asRoom` definen y comprueban un cuarto. `load` lee el cuarto de un jugador; `place` cambia una casilla y la guarda, reintentando si hay `conflict`. Los jugadores se dicen su id de cuenta (da nombre a su espacio) cuando se abre una conexión, y `room-changed` pide a los visitantes que vuelvan a leer.

<<< @/../examples/concepts/space/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/space.html`.

## Pruébalo tú

- Abre el cuarto solo a amigos: guarda en el espacio una lista de visitantes permitidos, y haz que tu juego muestre el cuarto solo a ellos (leer sigue siendo público: guarda lo privado en otro sitio).
- Añade una segunda clave: `sharedPut(space, 'garden', …)`. Un espacio de jugador admite hasta 1.000 claves y 4 MiB.
- Deja que dos dispositivos de Ana decoren a la vez (`sameAccount: true` en `playground`) y mira cómo las versiones resuelven el conflicto.

## En tu juego

Lee [Un mundo compartido persistente](/es/recipes/shared-world): quién puede escribir cada espacio, límites de tamaño, y bloques para mundos tipo Minecraft con `VoxelWorld`. Una casa, una base, una parcela, la sede de un gremio: el mismo patrón.
