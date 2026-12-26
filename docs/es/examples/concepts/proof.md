---
description: "Proof-of-Play con Mesh2Play: acciones firmadas, jueces que las repiten con las mismas reglas, y un hub que solo apunta una puntuación con las firmas de los jueces."
---

# Proof-of-Play: un resultado que nadie puede falsificar

Cada toque se firma con la clave de su jugador y se envía a todos. Al final cada jugador pide a los demás que juzguen su puntuación: repiten los toques firmados con las mismas reglas y solo firman el resultado verdadero. El hub solo apunta una puntuación con esas firmas.

<Demo src="/demos/concepts/proof.html" code="examples/concepts/proof/main.ts" title="Proof-of-Play: un resultado que nadie puede falsificar" :height="1080" />

## Qué enseña

- **Acciones firmadas** (`signInput`, `verifyInput`): cada toque lleva el jugador, un número de secuencia y el tick, firmados con la clave del dispositivo. Nadie puede pulsar en nombre de otro jugador (la trampa se ignora) ni repetir un toque antiguo.
- **Las reglas son una función** (`score`): solo cuentan los toques dentro de los 10 segundos de carrera, y como mucho uno cada 3 ticks, así que los 20 toques del autoclic en un tick cuentan como uno. Todos los jueces ejecutan exactamente esto.
- **Los jueces solo firman la verdad** (`signReceipt`): un jugador envía lo que dice como un recibo; los demás repiten sus toques y solo firman si la puntuación coincide. *Decir que hice 99* no consigue firmas.
- **El hub necesita las firmas** (`submitReceipts`): un recibo sin quórum de jueces se rechaza (`rejected`), y un jugador nunca puede juzgarse a sí mismo. Un recibo `score` aceptado va a la clasificación (`leaderboard`).
- **`HubClock`** da a todas las pantallas la misma hora de carrera, así que los ticks de los toques firmados significan lo mismo en todas.

## El código

`score` son las reglas. Cada jugador firma sus toques y los envía a todos; *Empezar carrera* envía la hora de inicio en el reloj del hub. Un segundo después del final cada jugador dice lo que suman sus propios toques, reúne las firmas de los jueces y envía el recibo al hub; la clasificación muestra lo que apuntó el hub.

<<< @/../examples/concepts/proof/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/proof.html`.

## Pruébalo tú

- Cambia las reglas (`GAP = 1`): un juez con las reglas antiguas rechaza las puntuaciones nuevas. Todos los jueces deben usar las mismas reglas.
- Haz que un juez sea deshonesto (que firme cualquier cosa): con tres jugadores el otro juez sigue negándose, y un recibo necesita los dos (`quorum`).
- Ponle valor al recibo (`value: 5000`): el hub lo deja pendiente de una auditoría antes de que cuente.

## En tu juego

Lo que ganan juntos los jugadores no necesita nada de esto escrito a mano: una [cosa compartida](/es/guide/how-it-works#lo-que-da) dice qué da, y lo firman quienes la llevan. Los jueces son para lo que va a una clasificación o vale mucho: tus propias máquinas, o jugadores que se ganaron la reputación (esta demo deja juzgar a cuentas nuevas con `judgeMinReputation: 0`; por defecto se piden 100). Lee [Proof-of-Play](/es/guide/proof-of-play) y [Economía fiable](/es/recipes/economy).
