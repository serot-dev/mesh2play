# Botín y drops

Piezas que combinas según tu diseño:

| Pieza | Te da |
|---|---|
| `DropTableSchema` + `rollDrops` (`@mesh2play/rules`) | tablas de botín como datos, con tiradas deterministas |
| `Rng` / `sealedRng` | la misma tirada en todos los dispositivos, o una tirada que nadie puede repetir |
| Recibos `grant` | el botín se convierte en un objeto real con dueño |
| `distributeLoot` + `lootGrants` (`@mesh2play/rules`) | quién se lleva qué en grupo: personal, compartido o las dos cosas |

## 1. Tablas de botín como datos

```ts
import { DropTableSchema, rollDrops } from '@mesh2play/rules';

const lobo = DropTableSchema.parse([
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { item: 'wolf_pelt', chance: 3500 },
  { chance: 200, oneOf: [{ item: 'jade_ring', weight: 3 }, { item: 'bone_necklace', weight: 1 }] },
]);
```

## 2. Tirar

**En un mundo compartido (tribunal):** usa el `Rng` del mundo, para que todos los jueces saquen lo mismo y se pueda auditar.

```ts
const drops = rollDrops(lobo, world.rng, player.luckBp);   // [{ item: 'gold', qty: 23 }, …]
```

**Botín personal (en solitario, cofres de jefe):** usa una semilla sellada, para que recargar o reintentar dé lo mismo.

```ts
game.loot(`boss:${bossId}`);                                   // al empezar: pide la semilla sellada antes
// ... combate ...
const drops = rollDrops(tablaJefe, await game.loot(`boss:${bossId}`)); // al matarlo: responde desde memoria
void game.claimLoot(`boss:${bossId}`); // en segundo plano: la próxima muerte vuelve a tirar
```

La semilla no cambia hasta que se reclama, así que pedirla al empezar no cuesta nada y saca la red del momento de la muerte.

## 3. Botín en el suelo: ¿para quién es?

El botín vive en la simulación (una entidad en el suelo). Recogerlo es una entrada más; el tribunal decide de forma determinista quién llegó primero y emite un recibo:

```ts
const uid = `drop:${sector}:${tick}:${n}`;   // determinista: el mismo botín nunca se puede entregar dos veces
batcher.add({ kind: 'grant', player: quienLoCoge, data: { add: { gold: 23 }, items: [{ uid, kind: 'ring.jade', attrs: { quality: 2 } }] }, sector, tick, checkpoint, value: 50 }, now);
```

El botín valioso (`value ≥ auditAboveValue`) espera a una auditoría antes de contar.

## 4. Botín de grupo: personal, compartido o las dos cosas

`distributeLoot` decide quién se lleva qué después de una muerte. Dale una tabla `personal` (cada jugador tira la suya), una tabla `shared` (una tirada para el grupo y cada objeto para un jugador), o las dos.

```ts
import { DropTableSchema, distributeLoot, lootGrants } from '@mesh2play/rules';
import { seedFrom } from '@mesh2play/core';

const result = distributeLoot({
  id: `boss:${bossInstance}:${killTick}`,                   // único para siempre (la instancia del jefe, no solo su tipo): los uids salen de aquí
  seed: seedFrom(beaconValue, bossId, killTick),            // nadie lo conocía antes de la muerte
  participants: raid.map((p) => ({ id: p.account, contribution: p.damage + p.healing, need: p.needs })),
  personal: DropTableSchema.parse([{ item: 'gold', chance: 10000, min: 200, max: 400 }]),          // para todos
  shared: DropTableSchema.parse([{ chance: 3000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }]), // uno para la banda
  assign: 'contribution',  // o 'random', 'round-robin', 'need-greed', 'leader', 'last-hit', 'top', 'free'
  minShareBp: 300,         // al menos un 3 % de la contribución total para recibir algo
});
for (const g of lootGrants(result, { currencies: ['gold'] }))
  batcher.add({ kind: 'grant', player: g.player, data: g.data, sector, tick: killTick, checkpoint, value: 50 }, now);
```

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
| Para quien lo recoja primero | `assign: 'free'`: los objetos quedan en `result.ground` y tu simulación decide |
| Repartir un bote de oro | `split: ['gold']` (partes iguales, el resto a sorteo) |
| Nada para quien no hizo nada | `minShareBp` |
| Una tirada por jugador que nadie puede repetir | la `seed` de cada participante sale de `game.loot(boxId)` |

Cada juez con el mismo plan obtiene el mismo resultado, sea cual sea el orden de los jugadores. Los uids salen de `id`, así que un reintento o un cambio de host nunca pueden entregar nada dos veces. Todo el flujo funciona en `examples/raid` (`npx tsx examples/raid/run.ts`): un jefe derrotado hasta el final por seis jugadores con conexiones distintas, que lleva un comité cuyo líder se cae, y el botín llega al hub exactamente una vez.

## 5. En el suelo: quién lo ve y quién puede cogerlo

Con `onGround: true` no se entrega nada: cada objeto cae en `result.ground` como un `GroundDrop` con su dueño (`owner`). Los objetos personales son privados (`private`): solo los ve su dueño, así que con un 50 % de probabilidad más o menos a la mitad de los jugadores les aparece y la otra mitad no ve nada. Los compartidos los ven todos y quedan reservados a su dueño (el último golpe con `assign: 'last-hit'`); con `assign: 'free'` no tienen dueño.

La autoridad (host o tribunal) usa tres funciones y nunca se fía del cliente:

```ts
import { canSee, pickUpError, pickedUp } from '@mesh2play/rules';

const visible = drops.filter((d) => canSee(d, player));     // lo que se envía a este cliente: nada más sale nunca
const error = pickUpError(drops.find((d) => d.uid === uid), player); // 'not_found' | 'reserved' | null
if (!error && cerca(player, drop)) premiar(pickedUp(drop, player)); // después lootGrants → un recibo grant
```

`pickUpError` responde `'not_found'` para el objeto privado de otro, igual que para uno que no existe: los uid de los objetos se pueden adivinar, y una respuesta distinta le diría a un tramposo quién ha conseguido qué. Para liberar un objeto reservado al cabo de un rato, quítale el dueño (`owner`) en tu simulación.

`examples/loot` lo ejecuta con cuatro clientes, uno de ellos modificado para hacer trampas (va a por todo, pide el cofre desde lejos, adivina los uid de los demás, recoge dos veces):

<Shot src="/frames/loot-ground.png" alt="Izquierda: lo que tiene la autoridad. Después, cada pantalla: cada jugador solo ve sus objetos privados (discontinuos) y el cofre reservado a cai, que dio el último golpe. Abajo: todo recogido por su dueño; el tramposo solo consiguió su propio oro">

**Qué ves:** un slime al que mata cai. Fila de arriba, justo después: lo que tiene la autoridad y lo que ve cada uno de los cuatro jugadores. Fila de abajo, más tarde: todo recogido.

**Leyenda:** puntos, jugadores (el del anillo blanco es el dueño de esa pantalla); cuadrados pequeños, objetos soltados; el cuadrado grande, el cofre; relleno amarillo, oro. El color de un objeto dice quién puede recogerlo; un borde discontinuo significa que es privado y solo lo ve su dueño. *eve* es un cliente modificado que hace trampas.

**Fíjate en:** cada pantalla solo muestra sus propios objetos privados, y el cofre está reservado a cai, que dio el golpe final. En la fila de abajo cada cosa la recogió su dueño: el tramposo solo consiguió su propio oro.

</Shot>

## 6. Tus propias condiciones

`'last-hit'` y `'top'` son atajos. Cualquier condición de tu juego funciona igual: pon en los participantes lo que necesites y pasa una función.

```ts
type Heroe = { id: string; contribution: number; team?: string; usedKey?: boolean };

const result = distributeLoot<Heroe>({
  id: `vault:${vaultId}:${tick}`, seed, participants: heroes, onGround: true,
  // Compartido: la reliquia es de quien abrió la cámara; todos la ven, solo él puede cogerla.
  shared: tablaReliquia,
  assign: (item, eligible, rng) => eligible.find((p) => p.usedKey)?.id, // undefined: libre para cualquiera
  // Personal: una insignia solo para quien va en equipo, nada para quien va solo.
  personal: (p) => (p.team ? tablaInsignia : undefined),
});
```

La función recibe los jugadores con derecho ordenados por id y un `rng` con semilla para sorteos. Tiene que ser determinista (nada de `Math.random` ni del reloj) para que todos los jueces obtengan la misma respuesta, y solo puede elegir a un jugador con derecho. Un botín compartido que solo cae con una condición («solo si el jefe murió en menos de 2 minutos») es aún más sencillo: pasa otra tabla `shared`.

## Variantes

- **Trueque después**: los jugadores cambian lo que les tocó con [intercambios](/es/recipes/trading) (objeto por objeto, objeto por oro, o varios de cada).
- **Protección contra la mala suerte**: lleva un contador en el libro (`kind: 'pity'`) o en los atributos de un objeto y sube `luckBp`.
