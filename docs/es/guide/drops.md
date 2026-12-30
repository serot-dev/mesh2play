---
description: "Botín con Mesh2Play: tablas como datos, tiradas que nadie puede repetir, un jefe para un grupo, personal o compartido, y lo que queda en el suelo."
---
# Botín

Piezas que combinas según tu diseño:

| Pieza | Te da |
|---|---|
| `DropTable` + `rollDrops` (`@mesh2play/core`) | tablas de botín como datos, con tiradas deterministas |
| `Rng` / `sealedRng` | la misma tirada en todos los dispositivos, o una tirada que nadie puede repetir |
| `distributeLoot` + `lootGrants` ([kit de juego](/es/examples/game-kit)) | quién se lleva qué en grupo: personal, compartido o las dos cosas |
| `gives`, en una cosa `shared` | el botín pasa a ser un objeto real de su jugador, [firmado por quienes lo vieron](/es/guide/proof-of-play) y guardado por el hub |

<Drawing name="loot" />

## 1. Tablas de botín como datos

```ts
import { rollDrops, type DropTable } from '@mesh2play/core';

const lobo: DropTable = [
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { item: 'wolf_pelt', chance: 3500 },
  { chance: 200, oneOf: [{ item: 'jade_ring', weight: 3 }, { item: 'bone_necklace', weight: 1 }] },
];
```

## 2. Tirar

**Jugando solo (un cofre, un jefe para ti):** con una semilla que sella el hub, para que recargar o volver a intentarlo dé lo mismo.

```ts
game.loot(`boss:${bossId}`);                                   // al empezar: pide la semilla sellada antes
// ... combate ...
const drops = rollDrops(tablaJefe, await game.loot(`boss:${bossId}`)); // al matarlo: responde desde memoria
void game.claimLoot(`boss:${bossId}`); // en segundo plano: la próxima muerte vuelve a tirar
```

La semilla no cambia hasta que se reclama, así que pedirla al empezar no cuesta nada y saca la red del momento de la muerte.

**Jugando juntos:** dentro de las reglas de la cosa, con números que son los mismos en todas las pantallas: `ctx.random()`, o `new Rng(seedFrom(…))`.

```ts
const drops = rollDrops(lobo, new Rng(seedFrom('wolf', wolfId, fight)));   // [{ item: 'gold', qty: 23 }, …]
```

Esa tirada la puede calcular cualquiera, así que un cliente modificado puede saberla un momento antes. Para un premio en el que eso importe, dale a cada jugador su semilla sellada (la `seed` de cada participante, más abajo).

## 3. Darlo: un jefe para un grupo

El jefe es una [cosa compartida](/es/guide/things#cosas-compartidas-de-todos): lo llevan los jugadores que hay allí, se vaya quien se vaya. `gives` dice qué da el tick que lo mata, y el hub lo guarda una sola vez.

```ts
import { seedFrom } from '@mesh2play/core';
import { type DropTable } from '@mesh2play/core';
import { distributeLoot, lootGrants } from './game-kit';
import { shared } from 'mesh2play';

type Boss = { fight: number; hp: number; damage: Record<string, number> };

const forEach: DropTable = [{ item: 'gold', chance: 10000, min: 200, max: 400 }];                                  // para cada uno
const forOne: DropTable = [{ chance: 3000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }];  // uno para el grupo

const boss = shared<Boss, null>({
  importance: 'high',
  spawn: () => ({ fight: 1, hp: 5000, damage: {} }),
  step: (b, _actions, _near, ctx) => {
    let hp = b.hp;
    const damage = { ...b.damage };
    for (const [player, n] of ctx.added) if (hp > 0) {      // los golpes de cada jugador, exactos
      hp = Math.max(0, hp - n);
      damage[player] = (damage[player] ?? 0) + n;
    }
    return { ...b, hp, damage };
  },
  gives: (before, after) => {
    if (before.hp <= 0 || after.hp > 0) return [];          // solo el tick que lo mata
    const loot = distributeLoot({
      id: `boss-7:${after.fight}`,                          // único para siempre: nada se da dos veces
      seed: seedFrom('boss-7', after.fight),
      participants: Object.entries(after.damage).map(([id, contribution]) => ({ id, contribution })),
      personal: forEach,
      shared: forOne,
      assign: 'contribution',  // o 'random', 'round-robin', 'need-greed', 'leader', 'last-hit', 'top', 'free'
      minShareBp: 300,         // al menos un 3 % del daño para recibir algo
    });
    return lootGrants(loot, { currencies: ['gold'] })
      .map((g) => ({ id: `boss-7:${after.fight}:${g.player}`, player: g.player, ...g.data }));
  },
});
```

Cada jugador golpea con `raid.add(daño)`. Todos los miembros del comité calculan el mismo botín, sea cual sea el orden de los jugadores, así que un líder que se va justo después de matarlo no cambia nada: el siguiente envía los mismos recibos y el hub guarda cada uno una vez. Cuánto puede dar un comité por hora lo decides tú ([quién puede firmar, y cuánto](/es/guide/proof-of-play#quien-puede-firmar-y-cuanto)).

## 4. Personal, compartido o las dos cosas

`distributeLoot` decide quién se lleva qué. Dale una tabla `personal` (cada jugador tira la suya), una tabla `shared` (una tirada para el grupo y cada objeto para un jugador), o las dos.

| Quieres | Usa |
|---|---|
| Que cada jugador tenga su propio botín | `personal` |
| Un objeto para todo el grupo | `shared` con una entrada (`chance: 10000`) |
| Las dos cosas (oro para todos, un objeto raro para uno) | `personal` + `shared` |
| Dueño al azar | `assign: 'random'` (por defecto) |
| Más daño, más probabilidad | `assign: 'contribution'` |
| Turnos entre muertes | `assign: 'round-robin'`, guarda `result.cursor` para la siguiente |
| Necesidad antes que codicia | `assign: 'need-greed'` y `need: ['crown']` por jugador |
| Lo reparte el líder | `assign: 'leader'`, `leader` |
| Solo para el último golpe | `assign: 'last-hit'`, `lastHit` (al azar si ese jugador no tiene derecho) |
| Solo para quien más contribuyó | `assign: 'top'` |
| Cualquier condición de tu juego | `assign: (item, eligible, rng) => id`, `personal: (jugador) => tabla` |
| En el suelo, reservado a su dueño | `onGround: true` (los objetos personales además son privados) |
| Para quien lo recoja primero | `assign: 'free'`: los objetos quedan en `result.ground` y deciden las reglas de la cosa |
| Repartir un bote de oro | `split: ['gold']` (partes iguales, el resto a sorteo) |
| Nada para quien no hizo nada | `minShareBp` |
| Una tirada por jugador que nadie puede repetir | la `seed` de cada participante sale de `game.loot(boxId)` |

`examples/raid` (`npx tsx examples/raid/run.ts`) lo hace en el otro extremo: un jefe derrotado hasta el final por seis jugadores con conexiones distintas, un líder que se cae, y tres jueces tuyos que calculan el botín y lo firman.

## 5. En el suelo: quién puede cogerlo

Con `onGround: true` no se entrega nada: cada objeto cae en `result.ground` como un `GroundDrop`. Uno personal es de su dueño y privado (`private`); uno compartido lo ven todos y queda reservado a su dueño (el último golpe, con `assign: 'last-hit'`), o es de cualquiera con `assign: 'free'`. Guárdalos en el estado de la cosa y que sus reglas digan quién coge qué:

```ts
import { distributeLoot, lootGrants, pickUpError, pickedUp, type GroundDrop, type LootAward } from './game-kit';

type Boss = { hp: number; ground: GroundDrop[]; taken: LootAward[] /* … */ };

// step: un jugador pidió uno con raid.attempt('pick', uid)
for (const a of actions) {
  const drop = ground.find((d) => d.uid === a.data);
  if (pickUpError(drop, a.by)) ctx.refuse(a);                // no está, ya lo cogieron, o es de otro
  else {
    taken = [...taken, pickedUp(drop!, a.by)];
    ground = ground.filter((d) => d !== drop);
  }
}

// gives: lo que se cogió en este tick
gives: (before, after) => after.taken.slice(before.taken.length).map((t) => ({
  id: t.uid, player: t.player, ...lootGrants({ awards: [t] }, { currencies: ['gold'] })[0]!.data,
})),
```

Dos jugadores que van a por lo mismo a la vez oyen `confirmed` y `conflict` ([intentos](/es/guide/things#que-le-hacen-los-jugadores)). Para liberar un objeto reservado al cabo de un rato, quítale el dueño (`owner`) en `step`.

`canSee(drop, player)` dice qué objetos debe dibujar una pantalla. Solo eso: el estado de una cosa compartida está en todos los dispositivos que la siguen, así que un cliente modificado puede leer qué le cayó a otro. No puede cogerlo. Cuando no se pueda ver ni eso, un servidor tuyo envía a cada jugador solo lo que diga `canSee`; `examples/loot` lo ejecuta con cuatro clientes, uno de ellos modificado para hacer trampas (va a por todo, pide el cofre desde lejos, adivina los uid de los demás, coge dos veces):

<Shot src="/frames/loot-ground.png" alt="Izquierda: lo que tiene el servidor. Después, cada pantalla: cada jugador solo ve sus objetos privados (discontinuos) y el cofre reservado a cai, que dio el último golpe. Abajo: todo recogido por su dueño; el tramposo solo consiguió su propio oro">

**Qué ves:** un slime al que mata cai. Fila de arriba, justo después: lo que tiene el servidor y lo que ve cada uno de los cuatro jugadores. Fila de abajo, más tarde: todo recogido.

**Leyenda:** puntos, jugadores (el del anillo blanco es el dueño de esa pantalla); cuadrados pequeños, objetos soltados; el cuadrado grande, el cofre; relleno amarillo, oro. El color de un objeto dice quién puede recogerlo; un borde discontinuo significa que es privado y solo lo ve su dueño. *eve* es un cliente modificado que hace trampas.

**Fíjate en:** cada pantalla solo muestra sus propios objetos privados, y el cofre está reservado a cai, que dio el golpe final. En la fila de abajo cada cosa la recogió su dueño: el tramposo solo consiguió su propio oro.

</Shot>

## 6. Tus propias condiciones

`'last-hit'` y `'top'` son atajos. Cualquier condición de tu juego funciona igual: pon en los participantes lo que necesites y pasa una función.

```ts
type Heroe = { id: string; contribution: number; team?: string; usedKey?: boolean };

const result = distributeLoot<Heroe>({
  id: `vault:${vaultId}:${opened}`, seed, participants: heroes, onGround: true,
  // Compartido: la reliquia es de quien abrió la cámara; todos la ven, solo él puede cogerla.
  shared: tablaReliquia,
  assign: (item, eligible, rng) => eligible.find((p) => p.usedKey)?.id, // undefined: libre para cualquiera
  // Personal: una insignia solo para quien va en equipo, nada para quien va solo.
  personal: (p) => (p.team ? tablaInsignia : undefined),
});
```

La función recibe los jugadores con derecho ordenados por id y un `rng` con semilla para sorteos. Tiene que ser determinista (nada de `Math.random` ni del reloj) para que todos los miembros del comité obtengan la misma respuesta, y solo puede elegir a un jugador con derecho. Un botín compartido que solo cae con una condición («solo si el jefe murió en menos de 2 minutos») es aún más sencillo: pasa otra tabla `shared`.

## Variantes

- **Trueque después**: los jugadores cambian lo que les tocó con [intercambios](/es/guide/trading) (objeto por objeto, objeto por oro, o varios de cada).
- **Protección contra la mala suerte**: lleva un contador en el libro (`kind: 'pity'`) o en los atributos de un objeto y sube `luckBp`.

## Pruébalo

<Demo src="/demos/concepts/loot.html" title="Dos van a por un cofre" code="examples/concepts/loot/main.ts" />

## Si algo falla, y qué sigue

- La consola dice que el hub rechazó un regalo: [quién puede firmar, y cuánto](/es/guide/proof-of-play).
- Sigue con [la economía](/es/guide/economy) y [el comercio](/es/guide/trading).
