# Determinismo

Una simulación es **determinista** cuando, partiendo del mismo estado y con las mismas entradas, produce exactamente el mismo resultado en cualquier máquina.

Es la base de todo lo avanzado de Mesh2Play:

- **Rollback**: re-simular unos ticks con entradas corregidas y llegar al estado correcto.
- **Auditorías**: un tercero repite un trozo de partida y comprueba el resultado.
- **Comités y tribunales**: varios jugadores ejecutan la misma cosa compartida y comparan una huella de 32 bytes.
- **Repeticiones y depuración**: con el estado inicial y las entradas, cualquier bug se reproduce siempre.

## Las reglas

| ❌ No uses | ✅ Usa |
|---|---|
| `Math.random()` | `world.rng` / `Rng` de `@mesh2play/core` |
| `Date.now()` dentro de la simulación | el número de `tick` |
| Decimales en reglas (`hp * 1.15`) | enteros y puntos básicos: `applyBp(hp, 11500)` |
| `Math.pow`, `Math.sin`… en reglas | tablas precalculadas (`ExpTable`), `isqrt`, `ipow` |
| Recorrer datos externos sin orden | componentes ECS (orden de inserción estable) o claves ordenadas |
| Llamadas de red o disco dentro de un sistema | entradas que llegan como acciones |

El lint del proyecto prohíbe `Math.random` en los paquetes de simulación.

## Puntos básicos

Los porcentajes se expresan en **puntos básicos** (bp): `10000 = 100 %`.

```ts
import { applyBp } from '@mesh2play/core';
applyBp(250, 1500);   // 15 % de 250 = 37 (redondeo hacia abajo)
rng.chance(250);      // 2,5 % de probabilidad
```

## Azar con semilla y azar sellado

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(1234);
rng.int(1, 6);                                                   // entero sin sesgo
const lootRng = new Rng(seedFrom(beaconValue, monsterId, tick)); // azar «sellado»
```

Si una de las partes es un valor del [faro](/es/packages/trust#faro-de-azar-sellado) que aún no se ha publicado, nadie puede prever el resultado.

## Compruébalo

```ts
const a = createSim(seed), b = createSim(seed);
for (let i = 0; i < 1000; i++) { a.step(); b.step(); }
expect(a.hash()).toBe(b.hash());
```

Añade un test así a tu juego. Si alguna vez falla, se ha colado algo no determinista.

En una partida en vivo, `Netplay` lo comprueba por ti: cada 60 ticks los pares comparan un hash del estado asentado, y `onDesync(tick, jugador)` salta si una pantalla se ha separado. Después, la pantalla separada toma el estado del grupo más grande de pantallas iguales y sigue desde ahí (`onResync`), así que la partida continúa; aun así, regístralo y arregla la causa, porque volverá a pasar.
