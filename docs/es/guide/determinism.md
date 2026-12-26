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
| `Math.pow`, `Math.sin`, `Math.atan2`… | `dmath` ([abajo](#los-mismos-digitos-en-todos-los-navegadores)); en reglas con enteros, tablas (`ExpTable`), `isqrt`, `ipow` |
| Recorrer datos externos sin orden | componentes ECS (orden de inserción estable) o claves ordenadas |
| Llamadas de red o disco dentro de un sistema | entradas que llegan como acciones |
| Cambiar el estado que recibe tu `step`, o guardar en él un `Map`, un `Date` o un `NaN` | un estado nuevo de valores simples (`{ ...s, hp: s.hp - 5 }`) |

El lint del proyecto prohíbe `Math.random` en los paquetes de simulación.

## Los mismos dígitos en todos los navegadores

`+ − × ÷` y `Math.sqrt` dan los mismos dígitos en todas partes. `Math.sin`, `cos`, `tan`, `atan2`, `exp`, `log`, `pow` y `hypot` no tienen por qué: JavaScript deja los últimos dígitos a cada navegador, así que dos jugadores honrados que corren el mismo paso pueden acabar con dos estados distintos. `dmath` tiene las mismas funciones, iguales en todos los dispositivos:

```ts
import { dmath } from '@mesh2play/core';

const at = { x: s.x + dmath.cos(s.dir) * s.speed, y: s.y + dmath.sin(s.dir) * s.speed };
const dir = dmath.atan2(target.y - s.y, target.x - s.x);
```

Úsalo en todos los `step` (el de una cosa propia y el de una compartida). Si aun así el paso de una cosa compartida usa `Math.sin`, los jugadores con motores distintos no coincidirán de vez en cuando: el comité se queda con el estado de la mayoría y sigue, y no se culpa a nadie (cada miembro dice qué motor tiene, `engineMark()`).

## El estado es simple, y nadie lo cambia

Lo que dan el `spawn` y el `step` de una cosa compartida pasa por `plain`: valores JSON simples, congelados. Así, un descuido que haría que dos pantallas se separasen en silencio se dice al momento, en la consola del desarrollador, con el sitio exacto: `state.boss.hp is NaN`, `Cannot assign to read only property 'hp'`. El tick en que pasa no cambia nada, igual en todas las pantallas, y la cosa sigue. Una acción que hace fallar el paso no corre para nadie, y las de los demás sí: nadie puede parar a un jefe mandándole algo sin sentido.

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
