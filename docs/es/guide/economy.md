---
description: "Una economía con Mesh2Play: oro y objetos que solo cambian con recibos firmados o con operaciones del hub, nunca con lo que diga una pantalla."
---
# Una economía de fiar

**Regla:** todo lo que tiene valor (oro, objetos, experiencia, casas) solo cambia mediante **recibos finales**, firmados por quienes vieron cómo se ganó ([Proof-of-Play](/es/guide/proof-of-play)), o mediante operaciones atómicas del hub (tienda, intercambios, mercado). Nunca por lo que guarda el cliente.

<Drawing name="economy" />

En una app vale igual para lo que cuente: puntos de un curso, créditos, entradas a un evento.

## Dos capas, como un banco

| | Equivale a | Qué guarda | Cómo se lee |
|---|---|---|---|
| **Posesiones** (`m2p_balances`, `m2p_items`) | el saldo de la cuenta | saldos y objetos actuales, quién tiene qué, qué está bloqueado | `hub.assets()`: una búsqueda por índice |
| **Libro de cuentas** (`m2p_ledger`) | el extracto del banco | todos los recibos finales, en orden, para siempre | `hub.ledger()`: para auditorías, historial y estado propio |

Ver un inventario nunca recorre el libro de cuentas. Medido en PostgreSQL con **2 millones de objetos y 200.000 cuentas**: la consulta tarda **0,24 ms** (búsqueda por índice) y la petición completa `GET /v1/assets` unos 9 ms. Las filas antiguas del libro se pueden archivar: el estado actual ya está en las tablas de posesiones.

## 1. Los jugadores lo ganan: recibos

Lo que ganan juntos los jugadores sale de una [cosa compartida](/es/guide/things#lo-que-da): su `gives` dice qué da un tick, quienes la llevan firman el recibo y el hub lo guarda una vez. No hay que escribir nada más:

```ts
const chest = shared<Chest, null>({
  spawn, step,
  gives: (before, after) => (!before.owner && after.owner
    ? [{ id: `cave-12:${after.opened}`, player: after.owner, add: { gold: 120 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }]
    : []),
});
```

`id` es único para siempre: el mismo cofre nunca da dos veces, lo envíe quien lo envíe. Un jefe entero con su botín está en [Botín y drops](/es/guide/drops#_3-darlo-un-jefe-para-un-grupo); quién puede firmar y hasta cuánto, en [Proof-of-Play](/es/guide/proof-of-play#quien-puede-firmar-y-cuanto).

### Los recibos en sí

Lo que dice `gives` se convierte en un `grant`. Los jueces con reputación (una máquina tuya, por ejemplo) también pueden firmar los demás tipos:

```ts
// grant: monedas y/o objetos nuevos (y membresías o desbloqueos: data.entitle { vip: 30 }, días, 0 = permanente)
{ kind: 'grant', player: accountId, data: { add: { gold: 120, xp: 300 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }, … }
// consume: todo o nada (si al jugador le falta algo, no cambia nada y se crea una marca para el administrador)
{ kind: 'consume', player: accountId, data: { remove: { gold: 50 }, items: ['<uid>'] }, … }
// modify: cambia atributos de objetos (mejoras, reparaciones, niveles); null borra una clave
{ kind: 'modify', player: accountId, data: { items: [{ uid: '<uid>', attrs: { level: 2 } }] }, … }
// transact: todo o nada (remove, destroy, modify, add, items, entitle): lo que fabrica un jugador se paga en el mismo paso
{ kind: 'transact', player: accountId, data: { remove: { gold: 50 }, destroy: ['<uid>'], items: [{ kind: 'weapon.sword' }] }, … }
```

Cualquier otro `kind` (`quest_done`) es una nota: solo va al libro de cuentas. El uid de un objeto es `<idRecibo>:<índice>` si no le das uno, así que el mismo recibo nunca puede crearlo dos veces; `shop:`, `order:` y `admin:` están reservados al hub. `player` es un id de cuenta o una de sus claves de dispositivo: las dos van a la cuenta.

- **Quién puede firmar.** Cuentas distintas, nunca la que se lo lleva. Los jugadores sin reputación solo dan, hasta `committeeValuePerHour` por hora para cada jugador que lo recibe.
- **Un recibo que incumple las reglas de la economía** no cambia nada y crea una marca para el equipo: `economy_insufficient`, `economy_item_unavailable`, `economy_duplicate_item`, `economy_bad_receipt`, `economy_overflow`, `economy_not_earnable`.
- **Uno que vale `auditAboveValue` o más**, contando lo que de verdad mueve y no solo el `value` que dice, espera a una auditoría independiente antes de contar.

Una máquina tuya que firma muchos los envía por lotes: una firma para cientos ([`ReceiptBatcher`](/es/packages/proof#receiptbatcher), [`submitBatch`](/es/packages/hub-api#lotes-de-recibos)).

## 2. Los jugadores consultan sus posesiones

```ts
const { balances, items } = await game.hub!.assets();       // { gold: 900, xp: 300 }, [{ uid, kind, attrs, locked }]
const ajenas = await game.hub!.assets(otraCuentaId);        // ver las de otro jugador (pantalla de intercambio)
```

Los inventarios grandes van por páginas: `hub.assets(undefined, { limit: 500, after: page.next })`. Una operación mueve como mucho 10¹² unidades y los saldos se quedan por debajo de 2⁵³; lo que se pase se rechaza (`economy_overflow`), nunca se redondea. `locked` indica por qué un objeto no se puede mover: `trade:<id>`, `market:<id>` o `in:<contenedor>`. `entitlements` lista las membresías y desbloqueos activos.

## 3. Estado propio desde el libro de cuentas

Para lo que el hub no modela (progreso de misiones, logros, reputación con facciones), reconstruye desde el libro:

```ts
const misiones = await game.rebuild(new Set<string>(), (s, r) => (r.kind === 'quest_done' ? new Set([...s, r.data.quest as string]) : s));
```

## Gastar

Las compras en la tienda, los intercambios y las ventas en el mercado son operaciones atómicas del hub: mira [Comercio](/es/guide/trading) y [Guardar y compartir un espacio](/es/guide/shared-world); los productos con dinero real, en [Tienda con dinero real](/es/guide/store).

## Clasificaciones

Una puntuación llega a una clasificación igual que el botín: en un recibo que firman otros, nunca porque lo diga su propio jugador. Lo más sencillo es una cosa compartida que la dé al acabar la partida:

```ts
const race: WorldShared<Race, never> = world.shared(`race-${match}`, {
  spawn,
  step,
  gives: (before: Race, after: Race) =>
    finishedNow(before, after).map((r) => ({
      id: `time/${match}/${r.player}`, // una vez por partida y jugador
      player: r.player,
      kind: 'score',
      data: { board: 'lap-times', score: r.time }, // un número entero
    })),
});
const { entries, mine } = await game.hub!.leaderboard('lap-times', 10); // los diez mejores, y tu puesto
```

Dile al hub cómo es cada una en sus [ajustes](/es/guide/hub-settings):

| Ajuste | Para |
|---|---|
| (ninguno) | La mejor puntuación de cada jugador, la más alta primero |
| `lowerIsBetter` | Gana la más baja: tiempos de vuelta |
| `sumBoards` | Las puntuaciones se suman: victorias, puntos de una temporada |
| `committeeBoards` | Las que pueden firmar los jugadores de una partida. Sin él, una puntuación necesita [jueces](/es/examples/judges) |

Con `committeeBoards` tienen que firmar dos cuentas además de la del jugador, así que una partida de dos no pone marcas. Unos jugadores de acuerdo podrían firmarse entre ellos: úsalo solo donde no haya un premio de valor.

## Para qué sirve el guardado en la nube

Ajustes, controles, marcas del tutorial e instantáneas en caché. Nunca para cosas de valor.

## Pruébalo

Lo que fabrica un jugador, pagado y entregado de una vez:

<Demo src="/demos/concepts/craft.html" title="Fabricar" code="examples/concepts/craft/main.ts" />

## Si algo falla, y qué sigue

- `insufficient`, o un aviso `economy_*` en el panel: el recibo pedía lo que no había.
- Sigue con [el comercio](/es/guide/trading) y [la tienda con dinero real](/es/guide/store).
