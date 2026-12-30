---
description: "Vende con Mesh2Play: productos, membresías y pases, entregados una sola vez por el hub cuando lo confirma el proveedor de pago."
---
# Tienda con dinero real

Vende tus propios productos (moneda premium, packs, cosméticos, un pase de temporada, una membresía VIP) y entrégalos con seguridad. El hub crea el pedido, el proveedor de pagos cobra, y el hub **entrega el pedido exactamente una vez** cuando el proveedor lo confirma con un webhook firmado. Un cliente modificado no puede fingir una compra.

<Drawing name="store" />

## 1. Definir productos

```php
// config.php del hub PHP
'store' => [
  'products' => [
    ['id' => 'gems_500', 'name' => '500 gemas', 'price' => ['amount' => 499, 'currency' => 'eur'], 'grants' => ['add' => ['gems' => 500]]],
    ['id' => 'vip_30', 'name' => 'VIP · 30 días', 'price' => ['amount' => 799, 'currency' => 'eur'], 'grants' => ['entitle' => ['vip' => 30], 'add' => ['gems' => 100]]],
    ['id' => 'founder', 'name' => 'Pack fundador', 'price' => ['amount' => 1999, 'currency' => 'eur'], 'limit' => 1,
     'grants' => ['entitle' => ['founder' => 0], 'items' => [['kind' => 'mount.golden_horse']]]],
  ],
  'success_url' => 'https://mijuego.com/tienda?pagado={order}',
  'cancel_url' => 'https://mijuego.com/tienda?cancelado={order}',
  'stripe' => ['secret_key' => 'sk_live_…', 'webhook_secret' => 'whsec_…'],
  'webhook_secret' => '<64 caracteres hex aleatorios>',   // proveedor genérico (opcional)
],
```

Hub TypeScript: `createHub({ secret, store: { products, stripe: { secretKey, webhookSecret }, webhookSecret } })`.

- `price.amount` va en céntimos; `currency` es un código ISO (`eur`, `usd`).
- `grants` usa el mismo formato que los recibos: `add` (monedas), `items`, `entitle` (días; `0` = permanente).
- `limit` limita las compras por cuenta (packs de inicio, ediciones de fundador). Se comprueba al iniciar el pago **y otra vez cuando llega**: si un jugador pagó dos pagos abiertos a la vez, el segundo pedido queda como `over_limit` (marca para el administrador): reembólsalo.

## 2. Comprar (cliente)

```ts
const { products } = await hub.store();
const { order, url } = await hub.checkout('vip_30', 'stripe');
location.href = url!;                         // página de pago de Stripe (tarjeta, Apple Pay, Google Pay…)
// al volver a success_url: consulta hasta que esté entregado
const { orders } = await hub.orders();        // pending → fulfilled
```

## 3. Confirmar (proveedor → hub)

**Stripe:** en el panel de Stripe añade un webhook a `https://api.mijuego.com/v1/store/webhook/stripe` con los eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded` y `charge.refunded`. El hub verifica la cabecera `Stripe-Signature` (con 5 minutos de margen) antes de hacer nada.

**Cualquier otro proveedor** (tu propio servidor de pagos, un puente con las tiendas móviles, un revendedor): envía

```http
POST /v1/store/webhook/custom
X-Mesh2Play-Signature: hex(HMAC-SHA256(webhook_secret, cuerpoSinModificar))

{"order":"<id del pedido>","status":"paid"}      // o "refunded"
```

Repetir un webhook no hace daño: cada pedido se entrega una sola vez.

### Compras dentro de la app (App Store y Google Play)

Las apps nativas deben usar los sistemas de compra de Apple y de Google. El hub verifica esas compras él mismo, así que no necesitas ningún servidor extra.

1. Asocia cada producto con sus ids en cada tienda y configura las tiendas:

```php
'store' => [
  'products' => [
    ['id' => 'gems_500', 'name' => '500 gemas', 'price' => ['amount' => 499, 'currency' => 'eur'], 'grants' => ['add' => ['gems' => 500]],
     'apple' => 'com.mijuego.gems500', 'google' => 'gems_500'],
    ['id' => 'vip', 'name' => 'VIP', 'price' => ['amount' => 799, 'currency' => 'eur'], 'grants' => ['entitle' => ['vip' => 30]],
     'apple' => 'com.mijuego.vip', 'google' => 'vip_mensual', 'google_type' => 'subscription'],
  ],
  'iap' => [
    'apple' => ['bundle_id' => 'com.mijuego', 'environment' => 'Production'],   // 'Sandbox' mientras pruebas
    'google' => ['package_name' => 'com.mijuego', 'service_account' => json_decode(file_get_contents('/seguro/play-sa.json'), true)],
  ],
],
```

En Node se usan los mismos campos en camelCase: `store: { products, iap: { apple: { bundleId }, google: { packageName, serviceAccount } } }`, y `googleType` en los productos.

2. Cuando el jugador compre, vincula la compra a su cuenta: pon `appAccountToken` (iOS) u `obfuscatedAccountId` (Android) con el valor de `game.account.id`. Después envíasela al hub:

```ts
await game.hub!.redeemPurchase({ provider: 'apple', transaction: transaction.jwsRepresentation }); // iOS, StoreKit 2
await game.hub!.redeemPurchase({ provider: 'google', product: 'gems_500', token: purchase.purchaseToken }); // Android
```

Lo que comprueba el hub:
- **Apple.** La firma y la cadena de certificados hasta la raíz de Apple (fijada), las extensiones de los certificados de Apple, tu bundle id y el entorno.
- **Google.** Consulta la Play Developer API y confirma la compra (Google reembolsa a los 3 días las compras sin confirmar).
- **Una sola vez.** Cada compra se concede una vez, por muchas veces que se envíe.
- **Solo para quien compró.** Solo se canjea para la cuenta a la que se vinculó.
- **Reembolsos.** Apunta las App Store Server Notifications V2 a `POST /v1/store/webhook/apple` y los reembolsos marcan el pedido como `refunded` (con aviso para el administrador).

## 4. Usar lo comprado

```ts
const { balances, entitlements } = await hub.assets();
const esVip = 'vip' in entitlements;               // solo las activas; valor = caducidad (ms) o null (permanente)
const hasta = entitlements.vip && new Date(entitlements.vip);
```

Gasta la moneda premium en la tienda del juego poniendo precios del catálogo en ella (`price: { currency: 'gems', amount: 50 }`); mira [Comercio](/es/guide/trading). Volver a comprar una membresía la **alarga** desde su caducidad actual.

La lógica de tu juego puede leer los derechos de cualquiera (`hub.assets(accountId)`) para desbloquear contenido, bonificaciones o cosméticos.

## Reembolsos y soporte

- Un reembolso marca el pedido como `refunded` y crea una marca `order_refunded` para el administrador (un reembolso parcial de Stripe solo crea `order_partial_refund`). El valor **no** se retira automáticamente: decide tu política (quitar las gemas con un recibo `consume`, suspender la cuenta…).
- Compensa a jugadores o corrige errores con una concesión de administrador: `hub.adminGrant(adminToken, accountId, { add: { gems: 100 }, entitle: { vip: 7 } })` (queda registrada como marca `admin_grant`).

## Antes de vender

- Prueba con las claves de test de Stripe (`sk_test_…`) y la Stripe CLI para reenviar webhooks en local.
- Impuestos, facturas y normas de consumo (derecho de desistimiento en contenido digital, compras de menores, regulación de cajas de botín en algunos países) dependen de dónde vendas. Stripe Tax puede calcular el IVA; revisa las normas de tus mercados. Esto no es asesoramiento legal.

## Si algo falla, y qué sigue

- Pagado y no entregado: el webhook no llega o su secreto es otro. El panel del proveedor enseña cada intento.
- Sigue con [el panel y el día a día](/es/guide/operations).
