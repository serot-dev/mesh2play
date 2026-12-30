---
description: "Shops, trades and markets with Mesh2Play: each happens whole or not at all. Auctions, currencies and rules of your own."
---
# Trading

All three ways of moving value are **atomic**: they either happen completely or not at all, and two players racing for the same gold or item can never both win. This is tested in CI with simultaneous requests on MariaDB, PostgreSQL and SQLite.

<Drawing name="trade" />

## Shop (the game sells)

Prices live in the hub configuration, so a modified client cannot change them.

```php
// hub-php config.php
'catalog' => [
  ['sku' => 'potion', 'kind' => 'consumable.potion', 'price' => ['currency' => 'gold', 'amount' => 25]],
  ['sku' => 'plot-7', 'kind' => 'house.plot', 'price' => ['currency' => 'gold', 'amount' => 5000], 'unique' => true, 'attrs' => ['street' => 'Oak']],
],
```

```ts
const { entries } = await hub.shop();            // [{ sku, kind, price, attrs, unique, available }]
const potion = await hub.buy('potion');          // gold debited and item created in one step
// errors: 'insufficient' (not enough gold), 'sold_out' (unique item already owned by someone)
```

## Direct trade (player ↔ player)

```ts
// Ana offers her sword + 4 gems for 200 gold
const offer = await hub.offerTrade({ to: benId, give: { items: [swordUid], currency: { gems: 4 } }, get: { currency: { gold: 200 } } });
// The sword is locked and the gems held in escrow: Ana cannot sell them elsewhere meanwhile.

const { trades } = await benHub.trades();        // Ben sees open offers
await benHub.acceptTrade(offer.id);              // everything swaps at once, or nothing does
// or: cancelTrade(id) by either side; offers expire after 10 min (refunded automatically)
```

Errors: `insufficient`, `item_locked` (the item is in another trade, on the market or placed in a house), `expired`, `conflict` (already accepted/cancelled), `forbidden` (not your offer).

## Market (auction house)

```ts
const listing = await hub.sell(itemUid, { currency: 'gold', amount: 400 });   // item locked while listed
const { listings, next } = await hub.market({ kind: 'weapon.sword', limit: 50 }); // oldest first
const more = next ? await hub.market({ kind: 'weapon.sword', limit: 50, after: next }) : null; // the next page
await buyerHub.buyListing(listing.id);   // works even if the seller is offline
await hub.cancelListing(listing.id);     // seller only, unlocks the item
```

### Categories and filters

Categories are the start of an item's kind: name kinds `category.type` (`weapon.sword`, `weapon.bow.long`, `mount.horse`) and the shop and the market get categories and subcategories with no extra setup.

```ts
await hub.shop({ category: 'consumable' });                                   // the shop's potions, scrolls…
await hub.market({ category: 'weapon' });                                     // every weapon.*
await hub.market({ category: 'weapon.bow', currency: 'gold', minPrice: 100, maxPrice: 500 });
```

| Filter | Shop | Market |
|---|---|---|
| `category` (a kind and everything under it) | yes | yes |
| `kind` (exactly) | — | yes |
| `currency` | yes | yes |
| `minPrice` · `maxPrice` | — | yes |
| `market` · `type` (`fixed` / `auction`) | — | yes |
| pages (`after` / `next`) | — (the catalog is small) | yes |

### Auctions

```ts
const a = await hub.sell(swordUid, { currency: 'gold', amount: 100 }, {
  auction: { ms: 24 * 3_600_000, buyout: 900 },   // a day; optional buyout price
  note: 'Never used, +3',                          // the seller's text (200 characters, cleaned like chat)
});
await bidderHub.bid(a.id, 120);                    // the money is held at once
(await hub.listing(a.id)).auction;                 // { endsAt, bid: 120, bidder, buyout: 900, minBid: 126 }
await otherHub.buyListing(a.id);                   // pays the buyout and wins now
```

The next bid must be at least 5% (and 1) above the last. Who leads is shown only to that bidder and the seller (others see the bid, not the account). A player who is outbid gets the money back at once; raising your own bid pays only the difference. When time runs out the highest bid wins (even if nobody is online then); with no bids the item goes back to the seller (`expired`). A seller cannot cancel an auction that has bids, and every bid respects the item cap. `hub.market({ type: 'auction' })` lists only auctions; price filters compare an auction's start price.

### Several markets

One `global` market by default. A game can have as many as it wants, each with the currencies it accepts, its own fee, and auctions or not:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  markets: {
    global: {},                                                    // any currency, auctions, the default fee
    desert: { currencies: ['sand_coin'], feeBp: 1000, auctions: false }, // the desert town's market: 10%
    guild_red: { currencies: ['gold'], feeBp: 0 },
  },
});
await hub.sell(uid, { currency: 'sand_coin', amount: 50 }, { market: 'desert' });
await hub.market({ market: 'desert', category: 'weapon' });
```

Which markets a player sees, and where (only in the desert town, from anywhere, only for guild members), is your game's UI: the hub keeps each market's rules. A market's id can be anything like `desert`, `zone:3` or `eu1.capital`.

Every market rule is optional:

| Rule | Default |
|---|---|
| `currencies` | any tradeable currency |
| `feeBp` | `marketFeeBp` |
| `auctions` | `true` |
| `bidStepBp` (how much the next bid must beat the last) | `500` (5%, and always at least 1) |
| `auctionMinMs` · `auctionMaxMs` | 1 second · 14 days |
| `noteMax` (characters of the seller's note; `0` = no notes) | `200` |

### Your own rules

Anything the hub cannot know, your game decides with one function, called before any shop purchase, listing, bid, market purchase, trade offer, accepted trade or exchange changes anything:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  economyPolicy: (e) => {
    if (e.kind?.startsWith('quest.') || e.kinds?.some((k) => k.startsWith('quest.'))) return 'quest_item'; // never sold or traded
    if (e.action === 'exchange' && e.amount! > 1_000_000) return 'exchange_cap';
    if (e.market === 'guild_red' && !redGuild.has(e.account)) return 'not_a_member';
    return null;                                                    // allowed
  },
});
```

The code you return is the error the player's game receives (409). In PHP it is `'economy_policy' => fn (array $e) => …` in `config.php`. Keep it quick and side-effect free: it runs inside the request.

## Currencies

The hub has no fixed currencies: any name works (`gold`, `gems`, `sand_coin`, `event_tokens`). Each is a whole number in its smallest unit, so amounts are always exact. You decide what each one may do:

```ts
createHub({
  secret: process.env.HUB_SECRET!,
  currencies: {
    gems: { earnable: false, tradeable: false },   // only bought with real money (or given by staff)
    honor: { tradeable: false },                   // earned in PvP, never traded
  },
  exchange: [
    { from: 'gems', to: 'gold', give: 1, get: 100 },     // the hub's fixed rate
    { from: 'silver', to: 'gold', give: 100, get: 1 },   // separate currencies that convert
    { from: 'gold', to: 'silver', give: 1, get: 100 },
  ],
});
await hub.exchange('gems', 'gold', 5);   // 500 gold; amounts must be a multiple of `give`
await hub.economyConfig();               // public: currencies, exchanges, markets (for the UI)
```

| Rule | What it stops |
|---|---|
| `earnable: false` | receipts never add it (cheats that sign for each other cannot mint gems); the store, staff grants and exchanges still can |
| `tradeable: false` | trades, market prices and bids in it (`not_accepted`) |
| a market's `currencies` | prices in other currencies on that market (`not_accepted`) |

Regional money is the same idea: a currency per region (`eu_coin`, `us_coin`), shop entries priced in each (`hub.shop({ currency: 'eu_coin' })`), and a market per region that only accepts its own.

### Showing money

Bronze, silver and gold can be three currencies with exchanges, or one currency shown in three units, which is simpler (no exchange needed, never "not enough silver" while holding gold). Store the smallest unit and show it as you like:

```ts
import { formatMoney, parseMoney, type MoneyFormat } from './game-kit';

const coins: MoneyFormat = { units: [{ size: 10_000, short: 'g' }, { size: 100, short: 's' }, { size: 1, short: 'b' }] };
formatMoney(1_234_567, coins);           // "123g 45s 67b"
parseMoney('2g 5s', coins);              // 20500, what the player typed in the price box

const gamecoins: MoneyFormat = { decimals: 2, symbol: 'GC', symbolAfter: true, thousands: ',' };
formatMoney(123_456, gamecoins);         // "1,234.56 GC" (stored as 123456 hundredths)
```

### A notice board

"Buying 20 iron ore, paying 5 silver each" posts are your game's to build. The simplest: a public chat channel (`chatChannels: ['global', 'board']`), so posts are cleaned, rate-limited, kept for readers and covered by mutes; or your own route with `extraRoutes` if you want posts that expire or can be answered with a trade offer.

Set `market_fee_bp` (PHP) / `marketFeeBp` (TS) to take a fee from every sale — a **gold sink** that fights inflation. With 500 (5%), a 400-gold sale pays the seller 380.

## Make it yours

Nothing about the shop is fixed in the library:

- **Your own fields.** Catalog entries and items carry `attrs` you define (`rarity`, `icon`, `level`, `featured`, `season`…); filter or sort by them in your UI, or show a "featured" row.
- **Your own catalog.** It is hub configuration: change prices, add seasonal entries or unique house plots without a client update.
- **Your own endpoints.** `extraRoutes` (Node) / `extra_routes` (PHP) add routes under `/v1` with the signed-in account and the database: daily deals, bundles, a search over `attrs`, a store for one guild.
- **Your own rules.** What a receipt may grant, what a crafting step consumes and produces, and what is tradeable are your game's rules, not the hub's.
- **Real money.** Products, memberships and unlocks sold through Stripe, the App Store, Google Play or any signed provider: see [Real-money store](/guide/store).

## Good practices

- Show both sides of a trade before accepting (`hub.assets(otherId)` to preview).
- Use short `ttlMs` for in-person trades (e.g. 60 000) so abandoned offers release quickly.
- Keep valuable items **non-tradeable** with an attribute (`attrs: { bound: true }`) and refuse them in your UI and your game's rules if your design needs soulbound items.
- Watch `GET /v1/admin/flags` for `economy_*` entries (invalid or failed receipts).

## Try it

<Demo src="/demos/concepts/trade.html" title="A trade, whole or nothing" code="examples/concepts/trade/main.ts" />

## If something fails, and what next

- `item_locked`: it is in another trade, on the market or placed somewhere. `expired`: make the offer again.
- Next: [the shop with real money](/guide/store).
