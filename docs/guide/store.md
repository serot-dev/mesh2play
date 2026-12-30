---
description: "Sell with Mesh2Play: products, memberships and passes, delivered once by the hub when the payment provider confirms."
---
# Real-money store

Sell your own products — premium currency, packs, cosmetics, a season pass, a VIP membership — and deliver them safely. The hub creates the order, the payment provider takes the money, and the hub **fulfils the order exactly once** when the provider confirms it with a signed webhook. A modified client cannot fake a purchase.

<Drawing name="store" />

## 1. Define products

```php
// hub-php config.php
'store' => [
  'products' => [
    ['id' => 'gems_500', 'name' => '500 gems', 'price' => ['amount' => 499, 'currency' => 'eur'], 'grants' => ['add' => ['gems' => 500]]],
    ['id' => 'vip_30', 'name' => 'VIP · 30 days', 'price' => ['amount' => 799, 'currency' => 'eur'], 'grants' => ['entitle' => ['vip' => 30], 'add' => ['gems' => 100]]],
    ['id' => 'founder', 'name' => 'Founder pack', 'price' => ['amount' => 1999, 'currency' => 'eur'], 'limit' => 1,
     'grants' => ['entitle' => ['founder' => 0], 'items' => [['kind' => 'mount.golden_horse']]]],
  ],
  'success_url' => 'https://mygame.com/shop?paid={order}',
  'cancel_url' => 'https://mygame.com/shop?cancelled={order}',
  'stripe' => ['secret_key' => 'sk_live_…', 'webhook_secret' => 'whsec_…'],
  'webhook_secret' => '<random 64 hex chars>',   // generic provider (optional)
],
```

TypeScript hub: `createHub({ secret, store: { products, stripe: { secretKey, webhookSecret }, webhookSecret } })`.

- `price.amount` is in cents; `currency` an ISO code (`eur`, `usd`).
- `grants` uses the same format as receipts: `add` (currencies), `items`, `entitle` (`days`, `0` = permanent).
- `limit` caps purchases per account (starter packs, founder editions). It is checked at checkout **and again when the payment arrives**: if a player paid two parallel checkouts, the second order becomes `over_limit` (admin flag) — refund it.

## 2. Buy (client)

```ts
const { products } = await hub.store();
const { order, url } = await hub.checkout('vip_30', 'stripe');
location.href = url!;                         // Stripe's payment page (cards, Apple Pay, Google Pay…)
// back on success_url: poll until fulfilled
const { orders } = await hub.orders();        // pending → fulfilled
```

## 3. Confirm (provider → hub)

**Stripe:** in the Stripe dashboard add a webhook to `https://api.mygame.com/v1/store/webhook/stripe` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded`. The hub verifies the `Stripe-Signature` header (5-minute tolerance) before doing anything.

**Any other provider** (your own payment server, a mobile-store relay, a reseller): send

```http
POST /v1/store/webhook/custom
X-Mesh2Play-Signature: hex(HMAC-SHA256(webhook_secret, rawBody))

{"order":"<order id>","status":"paid"}      // or "refunded"
```

Replayed webhooks are harmless: an order is fulfilled once.

### In-app purchases (App Store and Google Play)

Native apps must use Apple's and Google's own purchase systems. The hub verifies those purchases itself, so you need no extra server.

1. Map each product to its store ids and configure the stores:

```php
'store' => [
  'products' => [
    ['id' => 'gems_500', 'name' => '500 gems', 'price' => ['amount' => 499, 'currency' => 'eur'], 'grants' => ['add' => ['gems' => 500]],
     'apple' => 'com.mygame.gems500', 'google' => 'gems_500'],
    ['id' => 'vip', 'name' => 'VIP', 'price' => ['amount' => 799, 'currency' => 'eur'], 'grants' => ['entitle' => ['vip' => 30]],
     'apple' => 'com.mygame.vip', 'google' => 'vip_monthly', 'google_type' => 'subscription'],
  ],
  'iap' => [
    'apple' => ['bundle_id' => 'com.mygame', 'environment' => 'Production'],   // 'Sandbox' while testing
    'google' => ['package_name' => 'com.mygame', 'service_account' => json_decode(file_get_contents('/secure/play-sa.json'), true)],
  ],
],
```

In Node, use the same fields in camelCase: `store: { products, iap: { apple: { bundleId }, google: { packageName, serviceAccount } } }`, and `googleType` on products.

2. When the player buys, link the purchase to their account: set `appAccountToken` (iOS) or `obfuscatedAccountId` (Android) to `game.account.id`. Then send it to the hub:

```ts
await game.hub!.redeemPurchase({ provider: 'apple', transaction: transaction.jwsRepresentation }); // iOS, StoreKit 2
await game.hub!.redeemPurchase({ provider: 'google', product: 'gems_500', token: purchase.purchaseToken }); // Android
```

What the hub checks:
- **Apple.** The signature and the certificate chain up to Apple's root (pinned), Apple's certificate extensions, your bundle id and the environment.
- **Google.** It asks the Play Developer API and acknowledges the purchase (unacknowledged purchases are refunded by Google after 3 days).
- **Exactly once.** Every purchase grants once, however many times it is sent.
- **Only for its buyer.** It is only redeemed for the account it was linked to.
- **Refunds.** Point App Store Server Notifications V2 to `POST /v1/store/webhook/apple` and refunds mark the order `refunded` (admin flag).

## 4. Use what was bought

```ts
const { balances, entitlements } = await hub.assets();
const isVip = 'vip' in entitlements;               // active only; value = expiry (ms) or null (permanent)
const until = entitlements.vip && new Date(entitlements.vip);
```

Spend premium currency in the in-game shop by pricing catalog entries in it (`price: { currency: 'gems', amount: 50 }`), see [Trading](/guide/trading). Buying a membership again **extends** it from the current expiry.

Your game logic can read anyone's entitlements (`hub.assets(accountId)`) to unlock content, bonuses or cosmetics.

## Refunds and support

- A refund marks the order `refunded` and raises an `order_refunded` admin flag (a partial Stripe refund only raises `order_partial_refund`). Value is **not** taken back automatically — decide your policy (remove the gems with a `consume` receipt, suspend the account…).
- Compensate players or fix mistakes with an admin grant: `hub.adminGrant(adminToken, accountId, { add: { gems: 100 }, entitle: { vip: 7 } })` (logged as an `admin_grant` flag).

## Before selling

- Test with Stripe test keys (`sk_test_…`) and the Stripe CLI to forward webhooks locally.
- Taxes, invoices and consumer rules (withdrawal rights for digital content, purchases by minors, loot-box regulations in some countries) depend on where you sell. Stripe Tax can compute VAT; check the rules for your markets — this is not legal advice.

## If something fails, and what next

- Paid and not delivered: the webhook does not arrive or its secret is another. The provider's panel shows each attempt.
- Next: [the panel and day to day](/guide/operations).
