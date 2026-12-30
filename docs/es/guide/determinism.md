---
description: "Escribe reglas que den lo mismo en todos los dispositivos: determinismo, las mismas cuentas en cada navegador, números enteros y dados que nadie puede trucar."
---
# Determinismo y azar

Una simulación es **determinista** cuando, partiendo del mismo estado y con las mismas entradas, produce exactamente el mismo resultado en cualquier máquina.

Es la base de todo lo avanzado de Mesh2Play:

- **Rollback**: re-simular unos ticks con entradas corregidas y llegar al estado correcto.
- **Auditorías**: un tercero repite un trozo de partida y comprueba el resultado.
- **Comités y jueces**: varios jugadores ejecutan la misma cosa compartida y comparan una huella de 32 bytes.
- **Repeticiones y depuración**: con el estado inicial y las entradas, cualquier bug se reproduce siempre.

<Drawing name="determinism" />

## Las reglas

| ❌ No uses | ✅ Usa |
|---|---|
| `Math.random()` | `world.rng` / `Rng` de `@mesh2play/core` |
| `Date.now()` dentro de la simulación | el número de `tick` |
| Decimales en reglas (`hp * 1.15`) | enteros y puntos básicos: `applyBp(hp, 11500)` |
| `Math.pow`, `Math.sin`, `Math.atan2`… | `dmath` ([abajo](#los-mismos-digitos-en-todos-los-navegadores)); en reglas con enteros, tablas (`ExpTable`), `isqrt` |
| Recorrer datos externos sin orden | un `Map` que se llena en el mismo orden en todas partes, o claves ordenadas |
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

## El azar

Elige la fuente adecuada para cada cosa:

| Necesidad | Usa | Por qué |
|---|---|---|
| Tiradas de combate, IA, mapas procedurales | `Rng` + `seedFrom` | La misma secuencia en todos los dispositivos, así que todos coinciden |
| Botín que no se puede volver a tirar | `game.loot(idCaja)` / `sealedRng` | Semilla sellada por el hub para cada cuenta y caja |
| Quién juzga, sorteado en privado | `sortitionTicket` / `resolveSortition` (VRF) | Nadie sabe quién hasta que enseñan su papeleta |
| Azar público que nadie controla | `DrandVerifier` | Faro de la League of Entropy, verificado sin conexión |
| Claves criptográficas | `generateKeyPair` | Azar del sistema operativo, nunca `Rng` |

### Dados deterministas

Dentro de las reglas de una cosa, `ctx.random()` ya es eso: los mismos números para esa cosa y ese tick en todas las pantallas. Para lo tuyo:

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, 'tick', tick));   // misma semilla → mismas tiradas en todas partes
const damage = rng.int(10, 20);
if (rng.chance(1500)) crit();                            // 15 % (puntos básicos)
const enemy = rng.pick(enemies);
```

El lint prohíbe `Math.random` en los paquetes de simulación: una sola llamada haría que dos dispositivos no coincidieran. Guarda el estado del `Rng` en tu snapshot (`rng.getState()`) para que el rollback repita los mismos números.

### Botín sin repetir tiradas

```ts
const rng = await game.loot(`boss:${bossId}`);   // la misma tirada en cada intento hasta reclamarla
const drop = rng.pick(dropTable);
await game.claimLoot(`boss:${bossId}`);           // reclamada: la próxima vez que caiga este jefe se vuelve a tirar
```

Usa **ids de caja estables** (`boss:7`, `chest:forest:17`, `daily:2026-11-25`), nunca algo que controle el cliente como un tick o una hora: el hub sella una tirada por caja y solo avanza tras `claimLoot`, así que renombrar, recargar o rechazar una mala tirada no sirve de nada. Sin conexión, la tirada se encadena en el registro de intentos; repetir el combate desde una copia se detecta al sincronizar ([detalles](/es/guide/offline)).

### Sortear jueces

```ts
const draw = { beacon: beaconValue, match: matchId, epoch };
const ticket = sortitionTicket(miClaveSecreta, miClavePublica, draw, miPeso);
// cada uno enseña su papeleta; todos los dispositivos calculan los mismos tres:
const jueces = resolveSortition(tickets, draw, 3, weightOf);
```

### Azar público

```ts
const drand = new DrandVerifier();                 // quicknet: un valor cada 3 s
const res = await fetch(`https://api.drand.sh/${DRAND_QUICKNET.hash}/public/${drand.roundAt(Date.now())}`);
const randomness = drand.verify(await res.json()); // null si alguien lo ha manipulado
```

## Compruébalo

```ts
const a = createSim(seed), b = createSim(seed);
for (let i = 0; i < 1000; i++) { a.step(); b.step(); }
expect(a.hash()).toBe(b.hash());
```

Añade un test así a tu juego. Si alguna vez falla, se ha colado algo no determinista.

En una partida en vivo, `Netplay` lo comprueba por ti: cada 60 ticks los pares comparan un hash del estado asentado, y `onDesync(tick, jugador)` salta si una pantalla se ha separado. Después, la pantalla separada toma el estado del grupo más grande de pantallas iguales y sigue desde ahí (`onResync`), así que la partida continúa; aun así, regístralo y arregla la causa, porque volverá a pasar.

## Sigue

Ya sabes cómo funciona. [Salas y emparejamiento](/es/guide/rooms) es la primera pieza para construir.
