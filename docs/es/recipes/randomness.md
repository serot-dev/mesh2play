# Azar

Elige la fuente adecuada para cada cosa:

| Necesidad | Usa | Por qué |
|---|---|---|
| Tiradas de combate, IA, mapas procedurales | `Rng` + `seedFrom` | La misma secuencia en todos los dispositivos, así que todos coinciden |
| Botín que no se puede volver a tirar | `game.loot(idCaja)` / `sealedRng` | Semilla sellada por el hub para cada cuenta y caja |
| Quién juzga, sorteado en privado | `sortitionTicket` / `resolveSortition` (VRF) | Nadie sabe quién hasta que enseñan su papeleta |
| Azar público que nadie controla | `DrandVerifier` | Faro de la League of Entropy, verificado sin conexión |
| Claves criptográficas | `generateKeyPair` | Azar del sistema operativo, nunca `Rng` |

## Dados deterministas

Dentro de las reglas de una cosa, `ctx.random()` ya es eso: los mismos números para esa cosa y ese tick en todas las pantallas. Para lo tuyo:

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, 'tick', tick));   // misma semilla → mismas tiradas en todas partes
const damage = rng.int(10, 20);
if (rng.chance(1500)) crit();                            // 15 % (puntos básicos)
const enemy = rng.pick(enemies);
```

El lint prohíbe `Math.random` en los paquetes de simulación: una sola llamada haría que dos dispositivos no coincidieran. Guarda el estado del `Rng` en tu snapshot (`rng.getState()`) para que el rollback repita los mismos números.

## Botín sin repetir tiradas

```ts
const rng = await game.loot(`boss:${bossId}`);   // la misma tirada en cada intento hasta reclamarla
const drop = rng.pick(dropTable);
await game.claimLoot(`boss:${bossId}`);           // reclamada: la próxima vez que caiga este jefe se vuelve a tirar
```

Usa **ids de caja estables** (`boss:7`, `chest:forest:17`, `daily:2026-11-25`), nunca algo que controle el cliente como un tick o una hora: el hub sella una tirada por caja y solo avanza tras `claimLoot`, así que renombrar, recargar o rechazar una mala tirada no sirve de nada. Sin conexión, la tirada se encadena en el registro de intentos; repetir el combate desde una copia se detecta al sincronizar ([detalles](/es/guide/offline)).

## Sortear jueces

```ts
const draw = { beacon: beaconValue, match: matchId, epoch };
const ticket = sortitionTicket(miClaveSecreta, miClavePublica, draw, miPeso);
// cada uno enseña su papeleta; todos los dispositivos calculan los mismos tres:
const jueces = resolveSortition(tickets, draw, 3, weightOf);
```

## Azar público

```ts
const drand = new DrandVerifier();                 // quicknet: un valor cada 3 s
const res = await fetch(`https://api.drand.sh/${DRAND_QUICKNET.hash}/public/${drand.roundAt(Date.now())}`);
const randomness = drand.verify(await res.json()); // null si alguien lo ha manipulado
```
