# Economy you can trust

**Rule:** anything with value (gold, items, XP, houses) changes only through **final receipts** signed by a tribunal, or through atomic hub operations (shop, trades, market). Never through what the client saves.

## Two layers, like a bank

| | Like | What it holds | How you read it |
|---|---|---|---|
| **Holdings** (`m2p_balances`, `m2p_items`) | the account balance | current balances and items, who owns what, what is locked | `hub.assets()` — an indexed lookup |
| **Ledger** (`m2p_ledger`) | the bank statement | every final receipt, in order, forever | `hub.ledger()` — for audits, history, custom state |

Reading an inventory never scans the ledger. Measured on PostgreSQL with **2 million items and 200,000 accounts**: the query takes **0.24 ms** (index scan) and the whole `GET /v1/assets` request ~9 ms. Old ledger rows can be archived: the current state is already in the holdings tables.

## 1. Tribunals create value with receipts

Two receipt kinds update holdings automatically when they become final:

```ts
// grant: currencies and/or new items
{ kind: 'grant', player: accountId, data: { add: { gold: 120, xp: 300 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }, … }
// consume: all-or-nothing (if the player lacks anything, nothing changes and an admin flag is raised)
{ kind: 'consume', player: accountId, data: { remove: { gold: 50 }, items: ['<uid>'] }, … }
// modify: change item attributes (upgrades, repairs, levels); null removes a key
{ kind: 'modify', player: accountId, data: { items: [{ uid: '<uid>', attrs: { level: 2 } }] }, … }
// grant can also give memberships/unlocks: data.entitle { vip: 30 } (days, 0 = permanent)
```

Item uids default to `<receiptId>:<index>`, so the same receipt can never create an item twice; prefixes `shop:`, `order:` and `admin:` are reserved for the hub. When a mechanic pays for what it creates (crafting, paid upgrades), use one **`transact`** receipt (`remove`, `destroy`, `modify`, `add`, `items`, `entitle`) so nothing is created unless everything is paid — see [Adding new mechanics](/guide/extending). Any other `kind` (e.g. `quest_done`) only goes to the ledger.

`player` is an account id or one of its device keys (a player as the mesh knows it): either goes to the account. Who may judge: distinct accounts with reputation or operator-trusted keys, never the beneficiary (nor one of its keys); with `committeeValuePerHour`, also players without standing, as a shared thing's committee gives its loot (`gives`): two accounts at least, each within what it may vouch for an hour, and only `grant` or a note (a quest step): never what takes or moves a player's things, nor a `score`. Receipts that fail economy rules change nothing and raise an `economy_*` admin flag (`economy_insufficient`, `economy_item_unavailable`, `economy_duplicate_item`, `economy_bad_receipt`, `economy_overflow`, `economy_not_earnable`).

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

Receipts worth `auditAboveValue` or more — counting what they really move, not only the declared `value` — wait for an independent audit before they count.

## 2. Players read their holdings

```ts
const { balances, items } = await game.hub!.assets();       // { gold: 900, xp: 300 }, [{ uid, kind, attrs, locked }]
const theirs = await game.hub!.assets(otherAccountId);      // inspect another player (trade UI): their items; balances and memberships stay private (publicHoldings)
```

Large inventories are paged: `hub.assets(undefined, { limit: 500, after: page.next })`. One operation moves at most 10¹² units and balances stay below 2⁵³; anything beyond is refused (`economy_overflow`), never rounded. `locked` tells why an item cannot move: `trade:<id>`, `market:<id>` or `in:<container>`. `entitlements` lists active memberships and unlocks.

## 3. Custom state from the ledger

For things the hub does not model (quest progress, achievements, reputation with factions), rebuild from the ledger:

```ts
const quests = await game.rebuild(new Set<string>(), (s, r) => (r.kind === 'quest_done' ? new Set([...s, r.data.quest as string]) : s));
```

## Spending value

Shop purchases, trades and market sales are atomic hub operations — see [Trading and market](/recipes/trading) and [Building, housing and upgrades](/recipes/composition); real-money products in [Real-money store](/recipes/store).

## What the cloud save is for

Settings, key bindings, tutorial flags, cached snapshots. Never trust it for value.
