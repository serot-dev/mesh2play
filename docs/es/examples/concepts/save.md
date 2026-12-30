---
description: "Partidas en la nube con Mesh2Play: cargar y guardar con versiones, y resolver el conflicto cuando dos dispositivos del mismo jugador guardan a la vez."
---

# Guardar el progreso en la nube, desde varios dispositivos

El progreso de un jugador guardado en el hub, para que le siga a cualquier dispositivo. Los dos paneles son dos dispositivos del mismo jugador y muestran qué pasa cuando los dos guardan.

<Demo src="/demos/concepts/save.html" code="examples/concepts/save/main.ts" title="Guardar el progreso en la nube, desde varios dispositivos" :height="380" />

## Qué enseña

- **`game.load()`** devuelve la partida y su versión; **`game.save(version, data)`** la guarda.
- **Concurrencia optimista**: un guardado desde una versión antigua responde `conflict` en vez de sobrescribir lo que guardó el otro dispositivo.
- **Resolver el conflicto**: cargar la partida más nueva y rehacer encima tus cambios, para no perder nada.
- **Comprobar** los datos cargados (`isSave`): vienen de la red.

## El código

`changes` guarda lo que hizo el jugador desde que cargó, como funciones pequeñas. Ante un `conflict`, el código carga la partida del otro dispositivo, vuelve a aplicar esos mismos cambios y guarda. En el banco de pruebas los dos paneles entran en la misma cuenta (`sameAccount: true`).

<<< @/../examples/concepts/save/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/save.html`.

## Pruébalo tú

- Guarda en un dispositivo y pulsa Cargar en el otro: muestra los valores nuevos al momento.
- En vez de rehacer los cambios, muestra un diálogo: «¿Quedarte con el progreso de este dispositivo o con el del otro?».
- Guarda automáticamente cada 30 segundos y cuando la página se oculta (`visibilitychange`).

## En tu juego

Guarda en la partida lo que un jugador podría guardar en local: ajustes, aspecto, marcas de misiones. Lo que tiene valor (oro, objetos, clasificación) debe salir de resultados firmados, nunca de la partida guardada: mira [Una economía de fiar](/es/guide/economy).
