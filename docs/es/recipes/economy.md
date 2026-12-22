# Economía fiable

**Regla:** todo lo que tiene valor (oro, objetos, experiencia, casas) solo cambia mediante **recibos finales** firmados por un tribunal, o mediante operaciones atómicas del hub (tienda, intercambios, mercado). Nunca por lo que guarda el cliente.

## Dos capas, como un banco

| | Equivale a | Qué guarda | Cómo se lee |
|---|---|---|---|
| **Posesiones** (`m2p_balances`, `m2p_items`) | el saldo de la cuenta | saldos y objetos actuales, quién tiene qué, qué está bloqueado | `hub.assets()`: una búsqueda por índice |
| **Libro de cuentas** (`m2p_ledger`) | el extracto del banco | todos los recibos finales, en orden, para siempre | `hub.ledger()`: para auditorías, historial y estado propio |

Ver un inventario nunca recorre el libro de cuentas. Medido en PostgreSQL con **2 millones de objetos y 200.000 cuentas**: la consulta tarda **0,24 ms** (búsqueda por índice) y la petición completa `GET /v1/assets` unos 9 ms. Las filas antiguas del libro se pueden archivar: el estado actual ya está en las tablas de posesiones.

## 1. Los tribunales crean valor con recibos

Dos tipos de recibo actualizan las posesiones automáticamente al hacerse finales:

```ts
// grant: monedas y/o objetos nuevos
{ kind: 'grant', player: accountId, data: { add: { gold: 120, xp: 300 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }, … }
// consume: todo o nada (si al jugador le falta algo, no cambia nada y se crea una marca para el administrador)
{ kind: 'consume', player: accountId, data: { remove: { gold: 50 }, items: ['<uid>'] }, … }
// modify: cambia atributos de objetos (mejoras, reparaciones, niveles); null borra una clave
{ kind: 'modify', player: accountId, data: { items: [{ uid: '<uid>', attrs: { level: 2 } }] }, … }
// grant también concede membresías y desbloqueos: data.entitle { vip: 30 } (días, 0 = permanente)
```

Por defecto, el uid de cada objeto es `<idRecibo>:<índice>`, así que un mismo recibo nunca puede crear un objeto dos veces; los prefijos `shop:`, `order:` y `admin:` están reservados al hub. Cuando una mecánica paga lo que crea (crafteo, mejoras de pago), usa un solo recibo **`transact`** (`remove`, `destroy`, `modify`, `add`, `items`, `entitle`) para que no se cree nada si no se paga todo; mira [Añadir mecánicas nuevas](/es/guide/extending). Cualquier otro `kind` (por ejemplo `quest_done`) solo va al libro de cuentas.

`player` es un id de cuenta o una de sus claves de dispositivo (un jugador como lo conoce la malla): las dos van a la cuenta. Quién puede juzgar: cuentas distintas con reputación o claves de confianza del operador, nunca el beneficiario (ni una de sus claves); con `committeeValuePerHour`, también jugadores sin reputación, como cuando el comité de una cosa compartida da su botín (`gives`): dos cuentas como mínimo, cada una dentro de lo que puede avalar por hora, y solo `grant` o una nota (un paso de una misión): nunca lo que quita o mueve lo de un jugador, ni un `score`. Los recibos que incumplen las reglas de economía no cambian nada y crean una marca `economy_*` para el administrador (`economy_insufficient`, `economy_item_unavailable`, `economy_duplicate_item`, `economy_bad_receipt`, `economy_overflow`, `economy_not_earnable`).

```ts
const batcher = new ReceiptBatcher({ members, maxSize: 200, maxWaitMs: 10_000 });
batcher.add({ kind: 'grant', player: accountId, data: { add: { gold: 120 } }, sector, tick, checkpoint: root, value: 120 }, now);
const sealed = batcher.seal(now);
if (sealed) node.publish('batch-sig', { root: sealed.header.root, sig: signBatch(sk, pk, sealed.receipts) });
node.subscribe('batch-sig', async ({ root, sig }) => {
  const ready = batcher.addSignature(root, sig);
  if (ready) await hub.submitBatch(ready);
});
```

Los recibos que valen `auditAboveValue` o más (contando lo que de verdad mueven, no solo el `value` declarado) esperan a una auditoría independiente antes de contar.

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

Las compras en la tienda, los intercambios y las ventas en el mercado son operaciones atómicas del hub: mira [Comercio y mercado](/es/recipes/trading) y [Construcción, casas y mejoras](/es/recipes/composition); los productos con dinero real, en [Tienda con dinero real](/es/recipes/store).

## Para qué sirve el guardado en la nube

Ajustes, controles, marcas del tutorial e instantáneas en caché. Nunca para cosas de valor.
