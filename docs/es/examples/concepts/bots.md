---
description: "Bots sin servidor en Mesh2Play: dos jugadores llevan seis bots entre los dos, y los bots siguen cuando quien los lidera cierra la página."
---

# Bots que mueven los jugadores

Seis bots persiguen a quien tengan más cerca. No los mueve ningún servidor: los llevan los dos jugadores entre ellos, y cuando uno se va siguen donde estaban.

<Demo src="/demos/concepts/bots.html" code="examples/concepts/bots/main.ts" title="Bots que mueven los jugadores" :height="560" />

## Qué enseña

- **Un bot no es de nadie** (`shared`): un jugador lidera los seis; el otro también los ejecuta, y comprueba. El registro dice quién lidera.
- **Siguen** cuando se cierra la página del líder: el otro los toma en el mismo paso.
- **Saben dónde están los jugadores** (`near`) y qué les hacen (`act`): un bot al que das cae en las dos pantallas.
- **Con suavidad, aunque cambien diez veces por segundo** (`InterpolationBuffer`).

## El código

`pack` son sus reglas; con `world.shared('pack', …)` en cada pantalla ya los tienes.

<<< @/../examples/concepts/bots/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/bots.html`.

## Pruébalo tú

- Hazlos más rápidos: el `5` de `step` es cuánto anda un bot en un paso.
- Haz que huyan: que caminen hacia el lado contrario del jugador más cercano.
- Dales tres vidas, y que al llegar a cero no se levanten.

## En tu juego

Cómo llenar una partida de 40, cuánto cuesta y qué mirar en una sala grande: [Bots que mueven los jugadores](/es/guide/bots).
