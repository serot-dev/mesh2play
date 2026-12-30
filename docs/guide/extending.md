---
description: "Every place where your code goes in Mesh2Play: rules, receipts, hooks and routes of the hub, messages and transports."
---
# Adding your own

Mesh2Play is built so that new mechanics are **your code plus existing pieces**, never a fork. This page lists every extension point, from the most common to the most advanced.

<Drawing name="extend" />

## 0. Every piece takes your shape

The ready-made pieces assume nothing about your genre: names, sizes and rules come from you, and each has a place for your own condition.

| Piece | What you decide | Your own rule |
|---|---|---|
| `Inventory` | slots (fixed, or growing up to `maxSlots`), stacks per item | `accept(id, qty, inv)`: weight, unique items, tabs |
| Items | type, `tags`, `stack`, `slot`/`slots`/`blocks`, `stats`, `meta`; more fields with `ItemSchema.extend` | your code reads `tags` and `meta` |
| Equipment | slot names (`weapon`, `ring1`… or `driver`, `wheels`…), from a bag (`equipFromInventory`) or not (`equipItem`) | `checkLoadout(…, { required, owns })` |
| Skills | class, level and resource only if you have them; costs, cooldowns, range, passives | `canLearn`, `canCast` |
| Effects | tags, stacking, periods, modifiers, which actions they stop | callbacks on apply, tick and expiry; immunities |
| Combat | stat names for damage, defence, resistance, hit and dodge; hit tuning | `damageType`, or skip `attack` and write yours |
| Quests, events, crafting | objectives, calendar, recipes: all data | `canAccept`; `craft` options |
| PvP | zones, wars, duels, flags, protection | write your own instead of `canHarm`: it only has to be deterministic |
| Hub | catalog, currencies (earnable, tradeable, exchanges), markets and their rules, item kinds and categories, limits (items, devices, tabs, characters, chat), roles | `economyPolicy`, hooks, `extraRoutes` |

If a piece does not fit, leave it out: nothing else depends on it.

## 1. Rules in your simulation (most mechanics)

Spells, crafting recipes, quests, AI, weather, vehicles, physics: deterministic code in your systems. Validate content with `Registry` + Zod so designers can add items without code.

```ts
const Recipes = new Registry('recipe', z.object({ needs: z.record(z.string(), z.number().int()), gives: z.string() }));
Recipes.load(recipesJson); // { "iron_sword": { "needs": { "iron": 3 }, "gives": "weapon.sword" } }
```

## 2. Custom receipt kinds (persistent progress)

What a [shared thing](/guide/things#what-it-gives) gives can be a note with your own `kind`, signed by those that keep it. The hub stores it in the player's ledger and you rebuild state from it:

```ts
const dragon = shared<Dragon, null>({
  spawn, step,
  gives: (before, after) => (before.hp > 0 && after.hp === 0
    ? [{ id: `dragon-${after.fight}`, player: after.killer, kind: 'achievement', data: { id: 'dragon_slayer' } }]
    : []),
});
// anywhere, later:
const achievements = await game.rebuild(new Set<string>(), (s, r) => (r.kind === 'achievement' ? new Set([...s, r.data.id as string]) : s));
```

## 3. Value-moving mechanics: `transact`

When a mechanic spends something to produce something (crafting, paid upgrades, NPC trades, repairs, rerolls), use **one** `transact` receipt so nothing is created unless everything is paid. It takes something from a player, so it is signed by a machine of yours marked as trusted ([judges](/guide/proof-of-play#judges)), which checks the recipe; buying with a price in the game's currencies needs no more than the [shop](/guide/trading#shop-the-game-sells):

```ts
{ kind: 'transact', player, data: {
  remove: { iron: 3, gold: 20 },                 // currencies
  destroy: [oldSwordUid],                         // items consumed
  modify: [{ uid: hammerUid, attrs: { durability: 41 } }],
  add: { xp: 15 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 9 } }], entitle: { smith_title: 0 },
} }
```

## 4. Items, attributes and containers

`kind` and `attrs` are free-form: mounts with stamina, pets with moods, cards with editions. Use [Keep and share a space](/guide/shared-world) for anything that holds or wears other items, and `modify` receipts to change attributes.

## 5. Hub hooks (server-side reactions)

Run your own code when a receipt becomes final (send a mail, unlock a season reward, update an external analytics store):

```ts
createHub({ secret, hooks: { onReceiptFinal: (receipt, id) => { if (receipt.kind === 'boss_kill') announce(receipt) } } });
```

```php
// hub-php config.php
'on_receipt_final' => function ($receipt, $id, $db) { /* … */ },
```

Errors in hooks never break the hub; they raise a `hook_error` admin flag.

In PHP the hook runs inside the receipt's database transaction, so its writes through `$db` are atomic with the receipt. If the database aborts the transaction to break a deadlock, the hub retries it, and the hook can run again. Keep it to database work, and do anything external (emails, webhooks) from a queue you write to there.

## 6. Your own endpoints next to the hub's

```ts
const hub = createHub({ secret });
export default {
  async fetch(req: Request) {
    if (new URL(req.url).pathname === '/game/daily') {
      const me = await hub.authenticate(req);            // null if not logged in
      return me ? Response.json(await dailyReward(me.id)) : new Response(null, { status: 401 });
    }
    return hub.fetch(req);
  },
};
```

```php
// hub-php config.php — served under /v1/…
'extra_routes' => [
  ['GET', '/game/daily', fn ($ctx, $db, $app) => dailyReward($db, $app->requireAccount($ctx)['id'])],
],
```

## 7. Your own messages between players

Any JSON over `PeerLinks`; validate with Zod on arrival because peers are untrusted:

```ts
const Emote = z.object({ t: z.literal('emote'), id: z.enum(['wave', 'dance']) });
links.onMessage((from, msg) => { const e = Emote.safeParse(msg); if (e.success) showEmote(from, e.data.id); });
```

## 8. Your own transports, signalers and stores

`Signaler`, `ClientChannel`, `GameLinks` (`joinWorld({ connect })`), `KeyValueStore` and `RollbackSim` are small interfaces: plug a game store's relay, a LAN broadcast, a custom storage or a different engine.

## What needs a contribution instead

Changing how the hub validates receipts or adding new atomic hub operations (e.g. a reverse auction or a lottery with a shared pot) requires changing both hubs and the conformance suite — open an issue first. Keep the two hubs identical: a change is only done when `runConformance` passes on both.

## If something fails, and what next

- `hook_error` in the panel: your hook failed, and the hub went on.
- Next: [install the hub](/guide/hub).
