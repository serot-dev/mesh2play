---
description: "Botín sellado con game.loot y claimLoot: el hub sella una semilla por cuenta y cofre, así que abrir otra vez, recargar o cambiar de dispositivo muestra el mismo botín, y un botín se recoge una sola vez."
---

# Botín justo que nadie puede repetir

El hub sella una semilla aleatoria por cuenta y cofre, y solo tira una nueva cuando se recoge el botín. Abrir otra vez, recargar o cambiar de dispositivo muestra el mismo botín, y un botín se recoge una sola vez. Los dos paneles son dos dispositivos del mismo jugador.

<Demo src="/demos/concepts/loot.html" code="examples/concepts/loot/main.ts" title="Botín justo que nadie puede repetir" :height="535" />

## Qué enseña

- **Una tabla de botín como datos** (`DropTableSchema`, `rollDrops`): probabilidades en puntos básicos, cantidades, y elecciones de una entre varias con pesos.
- **`game.loot(boxId)`**: la semilla sellada del hub para esta cuenta y cofre, sacada de un secreto que solo conoce el hub. Se pide una vez y luego se responde de memoria: pídela pronto (cuando el cofre aparece) y la muerte del jefe no espera a la red.
- **`claimLoot(boxId)`**: el botín queda recogido, y la siguiente vez que se abra el mismo cofre se vuelve a tirar. Hasta entonces cada intento da el mismo botín, así que no se gana nada por no recoger uno malo.
- **Dos dispositivos, un botín**: el ordenador de Ana ve el mismo botín que su móvil, y cuando el móvil lo recoge, al ordenador se le rechaza (`conflict`) y recibe la siguiente tirada en vez de la antigua.
- **Ids de cofre estables**: `chest:forest:1`, nunca algo que controle el jugador, como la hora.

## El código

`CHEST` es la tabla de botín. *Abrir* pide la semilla sellada y tira la tabla con ella; *Quedármelo* lo recoge y, si ya se recogió en el otro dispositivo, lo dice y no da nada.

<<< @/../examples/concepts/loot/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/loot.html`.

## Pruébalo tú

- Cambia las probabilidades: el anillo con `weight: 1` y la espada con `weight: 3`.
- Usa un cofre por día: `daily:${new Date().toISOString().slice(0, 10)}` (la fecha a partir de la hora del hub, con `HubClock`).
- Dale suerte a un jugador: `rollDrops(CHEST, rng, 2000)` (+20% a cada probabilidad).

## En tu juego

Lee [Botín y drops](/es/recipes/drops) (botín de grupo: personal, compartido o los dos) y [Aleatoriedad](/es/recipes/randomness). En un juego el botín se convierte en un objeto propio con un recibo `grant`, así que no se puede dar dos veces.
