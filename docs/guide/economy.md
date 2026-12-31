---
description: "An economy with Mesh2Play: gold and items that change only by signed receipts or by operations of the hub, never by what a screen says."
---
# Economy you can trust

**Rule:** anything with value (gold, items, XP, houses) changes only through **final receipts**, signed by those that saw it earned ([Proof-of-Play](/guide/proof-of-play)), or through atomic hub operations (shop, trades, market). Never through what the client saves.

<Drawing name="economy" />

In an app, the same holds for whatever counts: points of a course, credits, tickets to an event.

## Two layers, like a bank

| | Like | What it holds | How you read it |
|---|---|---|---|
| **Holdings** (`m2p_balances`, `m2p_items`) | the account balance | current balances and items, who owns what, what is locked | `hub.assets()` — an indexed lookup |
| **Ledger** (`m2p_ledger`) | the bank statement | every final receipt, in order, forever | `hub.ledger()` — for audits, history, custom state |

Reading an inventory never scans the ledger. Measured on PostgreSQL with **2 million items and 200,000 accounts**: the query takes **0.24 ms** (index scan) and the whole `GET /v1/assets` request ~9 ms. Old ledger rows can be archived: the current state is already in the holdings tables.

## 1. Players earn it: receipts

What the players win together comes from a [shared thing](/guide/things#what-it-gives): its `gives` says what a tick gives, those that keep it sign the receipt, and the hub keeps it once. There is nothing else to write:

```ts
const chest = shared<Chest, null>({
  spawn, step,
  gives: (before, after) => (!before.owner && after.owner
    ? [{ id: `cave-12:${after.opened}`, player: after.owner, add: { gold: 120 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }]
    : []),
});
```

`id` is unique for good: the same chest never gives twice, whoever sends it. A whole boss with its loot is in [Drops and loot](/guide/drops#_3-give-it-a-boss-for-a-group); who may sign and up to how much, in [Proof-of-Play](/guide/proof-of-play#who-may-sign-and-how-much).

### The receipts themselves

What `gives` says becomes a `grant`. Judges with standing (your own machine, for instance) can sign the other kinds too:

```ts
// grant: currencies and/or new items (and memberships or unlocks: data.entitle { vip: 30 }, days, 0 = permanent)
{ kind: 'grant', player: accountId, data: { add: { gold: 120, xp: 300 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] }, … }
// consume: all-or-nothing (if the player lacks anything, nothing changes and an admin flag is raised)
{ kind: 'consume', player: accountId, data: { remove: { gold: 50 }, items: ['<uid>'] }, … }
// modify: change item attributes (upgrades, repairs, levels); null removes a key
{ kind: 'modify', player: accountId, data: { items: [{ uid: '<uid>', attrs: { level: 2 } }] }, … }
// transact: all of it or nothing (remove, destroy, modify, add, items, entitle): what a player makes is paid for in the same step
{ kind: 'transact', player: accountId, data: { remove: { gold: 50 }, destroy: ['<uid>'], items: [{ kind: 'weapon.sword' }] }, … }
```

Any other `kind` (`quest_done`) is a note: it only goes to the ledger. An item's uid is `<receiptId>:<index>` unless you give one, so the same receipt can never create it twice; `shop:`, `order:` and `admin:` are reserved for the hub. `player` is an account id or one of its device keys: either goes to the account.

- **Who may sign.** Distinct accounts, never the one that gets it. Players without standing only give, up to `committeeValuePerHour` an hour for each player that gets it.
- **A receipt that breaks the economy's rules** changes nothing and raises a flag for the staff: `economy_insufficient`, `economy_item_unavailable`, `economy_duplicate_item`, `economy_bad_receipt`, `economy_overflow`, `economy_not_earnable`.
- **One worth `auditAboveValue` or more**, counting what it really moves and not only the `value` it says, waits for an independent audit before it counts.

A machine of yours that signs many sends them in batches: one signature for hundreds ([`ReceiptBatcher`](/packages/proof#receiptbatcher), [`submitBatch`](/packages/hub-api#receipt-batches)).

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

Shop purchases, trades and market sales are atomic hub operations — see [Trading](/guide/trading) and [Keep and share a space](/guide/shared-world); real-money products in [Real-money store](/guide/store).

## Leaderboards

A score reaches a leaderboard the same way as loot: in a receipt signed by others, never because its own player says so. The simplest is a shared thing that gives it when the match ends:

```ts
const race: WorldShared<Race, never> = world.shared(`race-${match}`, {
  spawn,
  step,
  gives: (before: Race, after: Race) =>
    finishedNow(before, after).map((r) => ({
      id: `time/${match}/${r.player}`, // once for each match and player
      player: r.player,
      kind: 'score',
      data: { board: 'lap-times', score: r.time }, // a whole number
    })),
});
const { entries, mine } = await game.hub!.leaderboard('lap-times', 10); // the best ten, and your place
```

Tell the hub what each board is, in its [settings](/guide/hub-settings):

| Setting | For |
|---|---|
| (none) | Each player's best score, the highest first |
| `lowerIsBetter` | The lowest wins: lap times |
| `sumBoards` | Scores add up: wins, a season's points |
| `committeeBoards` | Boards that the players of a match may sign. Without it, a score needs [judges](/examples/judges) |

With `committeeBoards`, two accounts besides the player's must sign, so a match of two puts no scores. Players who agree could sign one another's: use it only for boards that give no prize of value.

## What the cloud save is for

Settings, key bindings, tutorial flags, cached snapshots. Never trust it for value.

## Try it

What a player crafts, paid and given in one piece:

<Demo src="/demos/concepts/craft.html" title="Craft" code="examples/concepts/craft/main.ts" />

## If something fails, and what next

- `insufficient`, or an `economy_*` flag in the panel: the receipt asked for what was not there.
- Next: [trading](/guide/trading), [the shop with real money](/guide/store).
