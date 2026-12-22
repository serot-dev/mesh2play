---
description: "Jugar sin conexión con Mesh2Play: las acciones van a una cadena de intentos en el dispositivo, los cofres tiran de ella, y al volver la conexión el hub acepta la sesión o marca una repetición desde una copia restaurada."
---

# Jugar sin conexión, y repeticiones detectadas

Sin conexión el juego sigue: cada acción que importa va a una cadena de intentos guardada en el dispositivo, y los cofres tiran de ella. Al volver la conexión el hub comprueba la cadena; restaurar una copia para jugar otra vez un tramo se detecta.

<Demo src="/demos/concepts/offline.html" code="examples/concepts/offline/main.ts" title="Jugar sin conexión, y repeticiones detectadas" :height="840" />

## Qué enseña

- **Arrancar sin conexión**: sin conexión no se puede comprobar la sesión guardada, así que `Mesh2Play.create` arranca sin conexión (`game.account` es `null`) y todo sigue funcionando.
- **`game.record(tick, action)`**: una acción que importa (un combate, un golpe, un botín) va a la cadena de intentos, una cadena de hashes guardada en el dispositivo.
- **Cofres sin conexión**: `game.loot` tira de la cadena, así que la tirada queda registrada y se comprueba después.
- **`game.sync()`**: al volver la conexión se reconecta con la sesión guardada y envía la cabeza de la cadena. El hub acepta una sesión por cada punto de partida.
- **Se marca una repetición**: restaurar una copia trae un punto de partida antiguo; volver a jugar desde él crea una segunda sesión distinta desde el mismo punto, y el hub la marca. Los casos honrados (un segundo dispositivo, datos borrados, una respuesta perdida, dos pestañas) están probados para no marcarse nunca.
- **`game.close()`**: el juego que se sustituye suelta el registro sin conexión, para que el nuevo pueda registrar al momento (cerrar o recargar la página lo hace solo).

## El código

`DeviceStore` es el almacenamiento del dispositivo, que la demo puede copiar para jugar la copia de seguridad. `start` abre el juego desde él, como lo hace una app. *Luchar* registra una acción, *Abrir un cofre* tira de `game.loot`, *Sincronizar* informa de la sesión; el interruptor de conexión corta el hub como una red caída.

<<< @/../examples/concepts/offline/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/offline.html`.

## Pruébalo tú

- Quita la conexión sin reiniciar y abre un cofre: el juego dice que no hay conexión (los combates se siguen registrando, no necesitan red). Un juego de verdad lo muestra y juega sin conexión desde el siguiente arranque.
- Sincroniza dos veces seguidas: la segunda no hay nada que enviar.
- Registra algo más que acciones: el hash del estado (`game.record(tick, action, hash)`), para que un tribunal pueda repetir la sesión.

## En tu juego

Lee [Pocos jugadores, solo y offline](/es/guide/offline): cuántos jugadores hacen falta, el botín sellado, las cadenas de intentos, y lo que no se puede hacer sin conexión (los resultados sin conexión son provisionales hasta que se validan).
