---
description: "Comercio entre jugadores con Mesh2Play: un intercambio directo con garantía, un mercado de precio fijo donde dos compradores a la vez se llevan una sola venta, y una subasta, todo guardado por el hub; el oro inicial es un recibo juzgado."
---

# Comercio entre jugadores

Un intercambio directo con garantía, un mercado de precio fijo y una subasta corta, todo guardado por el hub para que nadie pueda hacer trampas. Va después de [Proof-of-Play](/es/examples/concepts/proof): allí el valor se crea con recibos juzgados; aquí pasa de un jugador a otro.

<Demo src="/demos/concepts/trade.html" code="examples/concepts/trade/main.ts" title="Comercio entre jugadores" :height="1120" />

## Qué enseña

- **De dónde sale el oro**: la bolsa inicial de cada jugador (100 de oro y los objetos de su clase) es un recibo `grant`. Los otros dos la juzgan: solo firman lo que dan las reglas, y una sola vez (su checkpoint es `starter:<cuenta>`). *Pedir una segunda bolsa inicial* no consigue firmas y el hub la rechaza.
- **Un intercambio directo** (`offerTrade`, `acceptTrade`, `cancelTrade`): lo que ofreces queda en garantía (🔒) hasta que el otro jugador acepta, tú cancelas o caduca (60 s aquí); entonces las dos partes cambian de manos a la vez, o vuelve. Los intercambios se dirigen a cuentas.
- **Un mercado de precio fijo** (`sell`, `market`, `buyListing`): un objeto a la venta queda bloqueado; cuando dos jugadores pulsan *Comprar* a la vez, uno se lo lleva y al otro se le dice que ya se vendió.
- **Una subasta** (`sell` con `auction`, `bid`): cada puja retiene el oro de quien puja hasta que alguien puja más (entonces vuelve); al terminar, gana la puja más alta.
- **Trampas que el hub rechaza**: vender un objeto retenido en un intercambio (`item_locked`), pujar oro que no tienes (`insufficient`), comprar tu propia venta, una segunda bolsa. Cada rechazo es un código que el juego convierte en un mensaje (`WHY`).

## El código

`START` y `purseFor` son las reglas de la bolsa inicial; `askPurse` pide a los otros dos que la juzguen y envía el recibo al hub. `refresh` lee cada segundo lo que tiene el jugador, los intercambios y el mercado, y los dibuja. Los botones llaman al hub; un rechazo se muestra a partir de su código.

<<< @/../examples/concepts/trade/main.ts

Los paneles, las cuentas y el hub dentro de la página salen de `examples/concepts/kit.ts`, un escenario para estos ejemplos que tu juego no necesita. Para ejecutarlo en tu ordenador: `npm ci && npm run build && node examples/browser/build.mjs` y abre `docs/public/demos/concepts/trade.html`.

## Pruébalo tú

- Deja que una oferta caduque: cambia `ttlMs: 60_000` por `10_000` y no la aceptes. El objeto vuelve solo.
- Pide oro y un objeto a cambio: `get: { currency: { gold }, items: [uidDeSuObjeto] }`.
- Pon una comisión de mercado en el hub (`marketFeeBp: 500`, un 5%) y mira lo que recibe el vendedor.

## En tu juego

Lee [Una economía de fiar](/es/guide/economy): recibos, lo que tiene cada jugador, mercados por zona con su propia moneda y comisión, y por qué los jugadores leen lo que tienen del hub en vez de guardarlo ellos.
