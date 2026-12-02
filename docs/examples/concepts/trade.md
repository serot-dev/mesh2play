---
description: "Player trading with Mesh2Play: a direct trade with escrow, a fixed-price market where two buyers at once get one sale, and an auction, all kept by the hub; the starting gold is a judged receipt."
---

# Trading between players

A direct trade with escrow, a fixed-price market and a short auction, all kept by the hub so nobody can cheat. It follows [Proof-of-Play](/examples/concepts/proof): there value is created by judged receipts; here it moves between players.

<Demo src="/demos/concepts/trade.html" code="examples/concepts/trade/main.ts" title="Trading between players" :height="1120" />

## What it shows

- **Where the gold comes from**: each player's starting purse (100 gold and the items of its class) is a `grant` receipt. The other two judge it: they sign only what the rules give, and only once (its checkpoint is `starter:<account>`). *Ask for a second starting purse* gets no signatures and the hub rejects it.
- **A direct trade** (`offerTrade`, `acceptTrade`, `cancelTrade`): what you offer is held in escrow (🔒) until the other player accepts, you cancel, or it expires (60 s here); then both sides change hands at once, or it comes back. Trades are addressed to accounts.
- **A fixed-price market** (`sell`, `market`, `buyListing`): a listed item is locked; when two players press *Buy* at the same moment, one gets it and the other is told it was already sold.
- **An auction** (`sell` with `auction`, `bid`): each bid holds the bidder's gold until someone bids more (then it comes back); when it ends, the highest bid wins.
- **Cheats the hub refuses**: selling an item held in a trade (`item_locked`), bidding gold you do not have (`insufficient`), buying your own listing, a second purse. Each refusal is a code the game turns into a message (`WHY`).

## The code

`START` and `purseFor` are the rules for the starting purse; `askPurse` asks the other two to judge it and sends the receipt to the hub. `refresh` reads holdings, trades and the market every second and draws them. The buttons call the hub; a refusal is shown from its code.

<<< @/../examples/concepts/trade/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/trade.html`.

## Try it yourself

- Let an offer expire: change `ttlMs: 60_000` to `10_000` and do not accept it. The item comes back by itself.
- Ask for gold and an item back: `get: { currency: { gold }, items: [theirItemUid] }`.
- Set a market fee on the hub (`marketFeeBp: 500`, 5%) and watch what the seller receives.

## In your game

Read [Economy you can trust](/recipes/economy): receipts, holdings, markets per zone with their own currency and fee, and why players read their holdings from the hub instead of keeping them.
