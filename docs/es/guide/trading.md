---
description: "Tiendas, intercambios y mercados con Mesh2Play: cada operación se hace entera o no se hace. Subastas, monedas y reglas propias."
---
# Comercio

Las tres formas de mover valor son **atómicas**: ocurren enteras o no ocurren, y dos jugadores que compiten por el mismo oro u objeto nunca pueden ganar los dos. Está probado en CI con peticiones simultáneas en MariaDB, PostgreSQL y SQLite.

<Drawing name="trade" />

## Tienda (vende el juego)

Los precios están en la configuración del hub, así que un cliente modificado no puede cambiarlos.

```php
// config.php del hub PHP
'catalog' => [
  ['sku' => 'potion', 'kind' => 'consumable.potion', 'price' => ['currency' => 'gold', 'amount' => 25]],
  ['sku' => 'plot-7', 'kind' => 'house.plot', 'price' => ['currency' => 'gold', 'amount' => 5000], 'unique' => true, 'attrs' => ['street' => 'Roble']],
],
```

```ts
const { entries } = await hub.shop();            // [{ sku, kind, price, attrs, unique, available }]
const pocion = await hub.buy('potion');          // se cobra el oro y se crea el objeto en un solo paso
// errores: 'insufficient' (falta oro), 'sold_out' (el objeto único ya es de alguien)
```

## Intercambio directo (jugador ↔ jugador)

```ts
// Ana ofrece su espada + 4 gemas por 200 de oro
const offer = await hub.offerTrade({ to: benId, give: { items: [swordUid], currency: { gems: 4 } }, get: { currency: { gold: 200 } } });
// La espada queda bloqueada y las gemas en depósito: Ana no puede venderlas en otro sitio mientras tanto.

const { trades } = await benHub.trades();        // Ben ve las ofertas abiertas
await benHub.acceptTrade(offer.id);              // todo cambia de manos a la vez, o nada
// o: cancelTrade(id) desde cualquiera de los dos; las ofertas caducan a los 10 min (con devolución automática)
```

Errores: `insufficient`, `item_locked` (el objeto está en otro intercambio, en el mercado o colocado en una casa), `expired`, `conflict` (ya aceptada o cancelada), `forbidden` (no es tu oferta).

## Mercado (casa de subastas)

```ts
const listing = await hub.sell(itemUid, { currency: 'gold', amount: 400 });   // el objeto queda bloqueado mientras está a la venta
const { listings, next } = await hub.market({ kind: 'weapon.sword', limit: 50 }); // las más antiguas primero
const mas = next ? await hub.market({ kind: 'weapon.sword', limit: 50, after: next }) : null; // la página siguiente
await buyerHub.buyListing(listing.id);   // funciona aunque el vendedor esté desconectado
await hub.cancelListing(listing.id);     // solo el vendedor; desbloquea el objeto
```

### Categorías y filtros

Las categorías son el principio del tipo de un objeto: nombra los tipos `categoría.tipo` (`weapon.sword`, `weapon.bow.long`, `mount.horse`) y la tienda y el mercado tienen categorías y subcategorías sin configurar nada más.

```ts
await hub.shop({ category: 'consumable' });                                   // pociones, pergaminos… de la tienda
await hub.market({ category: 'weapon' });                                     // todo weapon.*
await hub.market({ category: 'weapon.bow', currency: 'gold', minPrice: 100, maxPrice: 500 });
```

| Filtro | Tienda | Mercado |
|---|---|---|
| `category` (un tipo y todo lo que cuelga de él) | sí | sí |
| `kind` (exacto) | — | sí |
| `currency` | sí | sí |
| `minPrice` · `maxPrice` | — | sí |
| `market` · `type` (`fixed` / `auction`) | — | sí |
| páginas (`after` / `next`) | — (el catálogo es pequeño) | sí |

### Subastas

```ts
const a = await hub.sell(swordUid, { currency: 'gold', amount: 100 }, {
  auction: { ms: 24 * 3_600_000, buyout: 900 },   // un día; precio de compra inmediata opcional
  note: 'Sin usar, +3',                            // el texto del vendedor (200 caracteres, limpiado como el chat)
});
await bidderHub.bid(a.id, 120);                    // el dinero queda retenido al momento
(await hub.listing(a.id)).auction;                 // { endsAt, bid: 120, bidder, buyout: 900, minBid: 126 }
await otherHub.buyListing(a.id);                   // paga la compra inmediata y gana ya
```

La siguiente puja debe superar la anterior en al menos un 5 % (y en 1). Quién va ganando solo lo ven ese pujador y el vendedor (los demás ven la puja, no la cuenta). A quien le superan la puja recupera el dinero al momento; subir tu propia puja solo paga la diferencia. Al acabar el tiempo gana la puja más alta (aunque nadie esté conectado entonces); sin pujas, el objeto vuelve al vendedor (`expired`). Un vendedor no puede cancelar una subasta con pujas, y cada puja respeta el límite de objetos. `hub.market({ type: 'auction' })` lista solo subastas; los filtros de precio comparan el precio de salida de una subasta.

### Varios mercados

Un mercado `global` por defecto. Un juego puede tener los que quiera, cada uno con las monedas que acepta, su comisión y con subastas o sin ellas:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  markets: {
    global: {},                                                    // cualquier moneda, subastas, la comisión por defecto
    desert: { currencies: ['sand_coin'], feeBp: 1000, auctions: false }, // el mercado del pueblo del desierto: 10 %
    guild_red: { currencies: ['gold'], feeBp: 0 },
  },
});
await hub.sell(uid, { currency: 'sand_coin', amount: 50 }, { market: 'desert' });
await hub.market({ market: 'desert', category: 'weapon' });
```

Qué mercados ve un jugador y dónde (solo en el pueblo del desierto, desde cualquier sitio, solo los miembros del gremio) es la interfaz de tu juego: el hub guarda las reglas de cada mercado. El id de un mercado puede ser como `desert`, `zone:3` o `eu1.capital`.

Cada regla de un mercado es opcional:

| Regla | Por defecto |
|---|---|
| `currencies` | cualquier moneda intercambiable |
| `feeBp` | `marketFeeBp` |
| `auctions` | `true` |
| `bidStepBp` (cuánto debe superar la siguiente puja a la anterior) | `500` (5 %, y siempre al menos 1) |
| `auctionMinMs` · `auctionMaxMs` | 1 segundo · 14 días |
| `noteMax` (caracteres de la nota del vendedor; `0` = sin notas) | `200` |

### Tus propias reglas

Lo que el hub no puede saber lo decide tu juego con una función, que se llama antes de que una compra en la tienda, un anuncio, una puja, una compra en el mercado, una oferta o aceptación de intercambio o un cambio de moneda cambie nada:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  economyPolicy: (e) => {
    if (e.kind?.startsWith('quest.') || e.kinds?.some((k) => k.startsWith('quest.'))) return 'quest_item'; // nunca se vende ni se intercambia
    if (e.action === 'exchange' && e.amount! > 1_000_000) return 'exchange_cap';
    if (e.market === 'guild_red' && !redGuild.has(e.account)) return 'not_a_member';
    return null;                                                    // permitido
  },
});
```

El código que devuelves es el error que recibe el juego del jugador (409). En PHP es `'economy_policy' => fn (array $e) => …` en `config.php`. Que sea rápida y sin efectos secundarios: se ejecuta dentro de la petición.

## Monedas

El hub no tiene monedas fijas: vale cualquier nombre (`gold`, `gems`, `sand_coin`, `event_tokens`). Cada una es un número entero en su unidad más pequeña, así que las cantidades son siempre exactas. Tú decides qué puede hacer cada una:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  currencies: {
    gems: { earnable: false, tradeable: false },   // solo se compran con dinero real (o las da el staff)
    honor: { tradeable: false },                   // se gana en PvP, nunca se intercambia
  },
  exchange: [
    { from: 'gems', to: 'gold', give: 1, get: 100 },     // el cambio fijo del hub
    { from: 'silver', to: 'gold', give: 100, get: 1 },   // monedas separadas que se convierten
    { from: 'gold', to: 'silver', give: 1, get: 100 },
  ],
});
await hub.exchange('gems', 'gold', 5);   // 500 de oro; la cantidad debe ser múltiplo de `give`
await hub.economyConfig();               // público: monedas, cambios y mercados (para la interfaz)
```

| Regla | Lo que impide |
|---|---|
| `earnable: false` | que un recibo la añada (unos tramposos que se firman entre ellos no pueden crear gemas); la tienda, las concesiones del staff y los cambios sí pueden |
| `tradeable: false` | intercambios, precios del mercado y pujas en ella (`not_accepted`) |
| `currencies` de un mercado | precios en otras monedas en ese mercado (`not_accepted`) |

El dinero por regiones es la misma idea: una moneda por región (`eu_coin`, `us_coin`), entradas de tienda con precio en cada una (`hub.shop({ currency: 'eu_coin' })`) y un mercado por región que solo acepta la suya.

### Mostrar el dinero

Bronce, plata y oro pueden ser tres monedas con cambios, o una sola moneda mostrada en tres unidades, que es más sencillo (sin cambios, y nunca "no tienes plata suficiente" teniendo oro). Guarda la unidad más pequeña y muéstrala como quieras:

```ts
import { formatMoney, parseMoney, type MoneyFormat } from './game-kit';

const coins: MoneyFormat = { units: [{ size: 10_000, short: 'o' }, { size: 100, short: 'p' }, { size: 1, short: 'b' }] };
formatMoney(1_234_567, coins);           // "123o 45p 67b"
parseMoney('2o 5p', coins);              // 20500, lo que escribió el jugador en la casilla del precio

const gamecoins: MoneyFormat = { decimals: 2, symbol: 'GC', symbolAfter: true, thousands: '.', decimal: ',' };
formatMoney(123_456, gamecoins);         // "1.234,56 GC" (guardado como 123456 centésimas)
```

### Un tablón de anuncios

Los anuncios del tipo "Compro 20 de mineral de hierro, pago 5 de plata cada uno" los construye tu juego. Lo más sencillo: un canal público de chat (`chatChannels: ['global', 'board']`), así los anuncios se limpian, tienen límite de frecuencia, se guardan para quien los lee y respetan los silencios; o tu propia ruta con `extraRoutes` si quieres anuncios que caduquen o que se puedan responder con una oferta de intercambio.

Configura `market_fee_bp` (PHP) / `marketFeeBp` (TS) para cobrar una comisión en cada venta: un **sumidero de oro** contra la inflación. Con 500 (5 %), una venta de 400 de oro le paga 380 al vendedor.

## Hazla tuya

La librería no fija nada de la tienda:

- **Tus propios campos.** Las entradas del catálogo y los objetos llevan los `attrs` que definas (`rarity`, `icon`, `level`, `featured`, `season`…); filtra u ordena por ellos en tu interfaz, o muestra una fila de "destacados".
- **Tu propio catálogo.** Es configuración del hub: cambia precios, añade entradas de temporada o parcelas únicas sin actualizar el cliente.
- **Tus propias rutas.** `extraRoutes` (Node) / `extra_routes` (PHP) añaden rutas bajo `/v1` con la cuenta que ha iniciado sesión y la base de datos: ofertas del día, lotes, una búsqueda por `attrs`, una tienda solo para un gremio.
- **Tus propias reglas.** Lo que puede conceder un recibo, lo que consume y produce un paso de fabricación y lo que se puede intercambiar son reglas de tu juego, no del hub.
- **Dinero real.** Productos, membresías y desbloqueos vendidos con Stripe, App Store, Google Play o cualquier proveedor firmado: mira [Tienda con dinero real](/es/guide/store).

## Buenas prácticas

- Enseña los dos lados del intercambio antes de aceptar (`hub.assets(otroId)` para previsualizar).
- Usa un `ttlMs` corto para intercambios en persona (por ejemplo 60 000), para que las ofertas abandonadas se liberen rápido.
- Si tu diseño necesita objetos ligados al alma, márcalos con un atributo (`attrs: { bound: true }`) y recházalos en tu interfaz y en las reglas de tu juego.
- Vigila `GET /v1/admin/flags` por si aparecen entradas `economy_*` (recibos inválidos o fallidos).

## Pruébalo

<Demo src="/demos/concepts/trade.html" title="Un intercambio, entero o nada" code="examples/concepts/trade/main.ts" />

## Si algo falla, y qué sigue

- `item_locked`: está en otro intercambio, en el mercado o colocado en algún sitio. `expired`: repite la oferta.
- Sigue con [la tienda con dinero real](/es/guide/store).
