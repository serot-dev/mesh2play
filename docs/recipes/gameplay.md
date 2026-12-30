# Gameplay: items, effects, crafting, quests, events and PvP

Small pieces of the [game kit](/examples/game-kit), code to copy into your game, for the rules most games end up writing. They are plain functions and JSON state: deterministic, so every device runs them the same way, and optional, so you use one, several or none, and replace any of them with your own.

Nothing here assumes an RPG. Slots are names you choose (`weapon` and `ring1`, or `driver`, `body`, `wheels` and `wing`), stats are any numbers you name (`speed`, `accel`, `handling`), an inventory has as many slots as you say (40, or 2), and requirements such as level or class only apply if your items use them. [A kart racer](#example-a-kart-racer) below is built from the same pieces as the RPG examples.

| You need | Piece |
|---|---|
| Bags of any size, stacks, two ring slots, two-handed weapons | `Inventory`, `equipFromInventory` (`slots`, `blocks`) |
| A loadout picked from what you own (a kart, a ship, a skin), checked when a peer announces it | `equipItem`, `checkLoadout` |
| Stuns, silences, roots, poison, immunities, cleanses | `EffectBook` (`prevents`, `immune`, `remove`) |
| Crafting: materials, tools, success chance | `craft`, `craftable` |
| Missions: kill 5 wolves, bring 3 iron, talk to the smith; chains, dailies, timed | `QuestBook` |
| World events: double experience weekends, a boss every two hours, a festival | `EventCalendar` |
| Potions, scrolls, food | `useItem` + items with `heal` / `effect` |
| Active and passive skills | `SkillBook` (`cast` or `passive`) |
| Damage types: fire, ice, poison, with resistances and weaknesses | `damageType` + `attack` |
| Safe towns, PvE fields, PvP zones, guild wars, duels, arenas | `canHarm` |

## Inventory and equipment

```ts
import { Inventory, counterUid, createInventory, createItemRegistry, equipFromInventory, equipmentStats, unequipToInventory, type EquipmentData } from './game-kit';

const items = createItemRegistry().load({
  ring: { type: 'ring', slot: 'ring1', slots: ['ring2'], stats: { luck: 2 } },   // two ring slots
  greatsword: { type: 'weapon', slot: 'weapon', blocks: ['offhand'], stats: { dcMax: 20 } }, // two-handed
  shield: { type: 'shield', slot: 'offhand', stats: { acMax: 6 } },
});
const bag = new Inventory(createInventory(30), items, counterUid('p1-'));
const worn: EquipmentData = {};
bag.add('ring', 2); bag.add('greatsword'); bag.add('shield');

equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'ring'));          // ring1
equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'ring'), 'ring2'); // pick the slot
equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, worn, bag.slots.findIndex((s) => s?.id === 'greatsword'));    // the shield goes back to the bag
const gearStats = equipmentStats(items, worn);
unequipToInventory(bag, worn, 'weapon');
```

Every operation is all or nothing: a full bag returns `'inventory_full'` and changes nothing, items are never duplicated or lost halfway, and stacks, swaps and merges are built in. Requirements (`reqLevel`, `reqClass`) are checked on equip. In a shared world, items with value are hub items (ownership, trading, the market), and the bag is how your game lays them out.

### Your own bag

An inventory is what your game says it is:

| Your game wants | How |
|---|---|
| A fixed grid (40 slots, 2 kart slots) | `createInventory(40)` |
| "No limit" (really a large one) | `new Inventory(createInventory(0), items, uid, { maxSlots: 5000 })`: it grows a slot at a time |
| A weight limit, one of each unique item, a quest-items-only tab | `accept: (id, qty, inv) => …` with `inv.sum(…)` and `inv.count(…)` |
| Gold that stacks to millions, potions to 20, swords not at all | `stack` on each item |
| Consumables, materials, items with no use, quest items, keys | `consumable`, `heal`, `effect`, `slot`, and free `tags` (`'quest'`, `'junk'`, `'unique'`, `'bound'`) that your rules read |
| Tabs and a "sort" button | `inv.list((stack, def) => def.tags?.includes('quest'))`, `inv.sort()` (deterministic, merges stacks) |

```ts
import { Inventory, counterUid, createInventory, createItemRegistry } from './game-kit';

const items = createItemRegistry().load({
  gold: { type: 'currency', stack: 9_999_999 },
  herb: { type: 'material', stack: 50, meta: { weight: 1 } },
  old_letter: { type: 'paper', tags: ['quest'] },             // no use, cannot be sold: your shop reads the tag
  crown: { type: 'treasure', tags: ['unique'], meta: { weight: 8 } },
});
const weight = (inv: Inventory) => inv.sum((d) => Number(d.meta?.weight) || 0);
const bag = new Inventory(createInventory(0), items, counterUid('p1-'), {
  maxSlots: 2000,
  accept: (id, qty, inv) => {
    const d = items.get(id);
    if (d.tags?.includes('unique') && inv.count(id) + qty > 1) return false;
    return weight(inv) + (Number(d.meta?.weight) || 0) * qty <= 300;
  },
});
const questTab = bag.list((_, d) => !!d.tags?.includes('quest'));
```

The hub has its own, much larger cap per account for items it keeps (`maxItems`, 100,000 by default): buying and trading past it fail with `limit_reached`, while what a player earned, was given or paid for with real money is never refused.

## Status effects

```ts
import { EffectBook, type ActiveEffect } from './game-kit';

const fx = new EffectBook<{ hp: number }>()
  .define({ id: 'stun', duration: 40, tags: ['cc'], prevents: ['act'] })            // nothing at all
  .define({ id: 'silence', duration: 100, tags: ['cc', 'magic'], prevents: ['cast'] })
  .define({ id: 'root', duration: 60, tags: ['cc'], prevents: ['move'] })
  .define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 5, tags: ['poison'], onPeriodic: (ctx, e) => { ctx.hp -= 2 * e.stacks; } })
  .define({ id: 'slow', duration: 80, modifiers: [{ stat: 'speed', bp: -3000 }] });

const on: ActiveEffect[] = [];
fx.apply(on, 'stun', tick, casterId, { immune: ['cc'] });   // a boss immune to control: ignored
fx.apply(on, 'poison', tick, casterId);
if (fx.prevents(on, 'cast')) ui.toast('Silenced');
fx.remove(on, { tag: 'poison' });                           // an antidote cleanses by tag
fx.update(on, tick, { hp: 100 });                           // every tick: damage over time, expiry
```

Buffs, debuffs, damage and healing over time, shields, stacks, refresh or replace, immunities, cleanses and the actions an effect stops: all data plus small callbacks, serializable with the character.

## Crafting

```ts
import { craft, craftable, type CraftRecipe } from './game-kit';

const ironSword: CraftRecipe = { needs: { iron: 3, wood: 1 }, gives: { iron_sword: 1 }, tools: ['hammer'], reqLevel: 5 };
const enchant: CraftRecipe = { needs: { iron_sword: 1, rune: 1 }, gives: { fire_sword: 1 }, chanceBp: 7000 }; // 70%

const max = craftable(bag, ironSword);                    // how many you could make
const err = craft(bag, ironSword, { level: hero.level }); // null, or 'missing', 'no_tool', 'req_level', 'no_room'
const r = craft(bag, enchant, { rng: world.rng });        // 'failed' uses the materials and makes nothing
```

`craft` is all or nothing: if the result does not fit, the bag is exactly as before. Recipes are data (load them with `Registry` so designers add them without code). When the materials and the result are items the hub keeps, the craft is one `transact` receipt (remove the materials, add the result) signed by a machine of yours, so it cannot be faked or done twice ([Adding new mechanics](/guide/extending#_3-value-moving-mechanics-transact)).

## Quests

```ts
import { QuestBook, createQuestState } from './game-kit';

const quests = new QuestBook()
  .define({ id: 'wolves', objectives: [{ event: 'kill', target: 'wolf', count: 5 }, { event: 'talk', target: 'smith' }], meta: { gold: 50 } })
  .define({ id: 'cave', requires: ['wolves'], reqLevel: 5, objectives: [{ event: 'reach', target: 'cave' }] })
  .define({ id: 'daily_arena', repeatable: true, timeLimit: 72_000, objectives: [{ event: 'win', count: 3 }] });

const state = createQuestState();                       // save it with the character
quests.accept(state, 'wolves', { level: 3 }, tick);
const finished = quests.record(state, 'kill', 'wolf', 1, tick); // from your combat system
if (finished.length) ui.toast('Quest ready to hand in');
if (!quests.complete(state, 'wolves', tick)) ui.toast('Reward on its way');
```

Events are yours (`kill`, `collect`, `craft`, `win`…), so a quest can count anything your game does; `canAccept` adds your own conditions (a faction, the time of day). When the reward has value, each step is a note its committee signs (`gives` with `kind: 'quest'`) and the reward is a gift of its own when the last one is confirmed: it does not depend on what a screen says, and cannot be claimed twice ([what a thing gives](/guide/how-it-works#what-it-gives)).

## World events

```ts
import { EventCalendar } from './game-kit';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const calendar = new EventCalendar([
  { id: 'double_xp', start: Date.UTC(2026, 11, 5), duration: 2 * DAY, every: 7 * DAY, meta: { expBp: 20000 } },
  { id: 'world_boss', start: Date.UTC(2026, 0, 1), duration: HOUR / 2, every: 2 * HOUR },
  { id: 'winter_fest', start: Date.UTC(2026, 11, 20), duration: 14 * DAY },
]);

const now = matchStartMs + tick * 50;                  // a time every machine agrees on
const exp = calendar.isOn('double_xp', now) ? 2 * baseExp : baseExp;
const nextBoss = calendar.next('world_boss', now);     // for the countdown
```

The calendar is data: ship it with the game, or keep it in hub shared data to change it without an update. Use the match's time (its start plus the tick), not each player's clock, so every screen sees the same events in the same tick. Outside a match, use the hub's time (`HubClock`): a player's clock can be set wrong. Try it in [World events on the hub's time](/examples/concepts/events).

## Consumables

```ts
import { Inventory, counterUid, createInventory, createItemRegistry, useItem } from './game-kit';

const items = createItemRegistry().load({
  potion: { type: 'potion', stack: 20, heal: { hp: 50 } },
  haste_scroll: { type: 'scroll', stack: 10, effect: 'haste' },
});
const bag = new Inventory(createInventory(20), items, counterUid('p1-'));
bag.add('potion', 5);
const hero = { hp: 40, maxHp: 120 };

const r = useItem(bag, items.get('potion'), hero);     // removes one, heals up to the maximum
if (r.ok && r.effect) ui.toast(`apply ${r.effect}`);   // effects.apply(list, r.effect, tick)
```

When the potion is a hub item (bought in the shop, traded), using it is a `destroy` receipt, so it cannot be drunk twice on two devices.

## Active and passive skills

```ts
import { SkillBook, applyModifiers, createSkillState } from './game-kit';

const skills = new SkillBook<{ target: { hp: number } }>()
  .define({ id: 'fireball', cost: 10, cooldown: 40, range: 6, target: 'enemy', cast: (ctx, lvl) => { ctx.target.hp -= 30 + lvl * 5; } })
  .define({ id: 'toughness', passive: (lvl) => [{ stat: 'hp', bp: 500 + lvl * 250 }], trainingTable: [100, 300] }); // +5%, +7.5%, +10%

const known = createSkillState();
skills.learn(known, { cls: 'mage', level: 10 }, 'toughness');
const stats = applyModifiers({ hp: 120 }, skills.passives(known)); // add effects.modifiers(list) too
```

A passive skill cannot be cast (`'passive'`); it simply counts while known, and its level can scale it.

Class, level and a resource only count if your game has them: `learn(state, {}, 'dash')` works for a game with none. Your own conditions go in `canLearn` (a quest done, a faction) and `canCast` (a weapon type, a stance, standing on water); both fail with `'requirement'`.

## Damage types

```ts
import { Rng } from '@mesh2play/core';
import { attack, damageType } from './game-kit';

const FIRE = damageType('fire');                        // fireMin, fireMax against fireRes
const ICE = damageType('ice', { canMiss: true });
const rng = new Rng(7);
const r = attack(rng, { fireMin: 20, fireMax: 30 }, { fireRes: 2500 }, { kind: FIRE }); // 25% less
```

Resistance is in basis points (2500 = 25%), capped at 100%; a negative value is a weakness, at most double damage. Resistances come from equipment, passives and effects like any other stat. The built-in `PHYSICAL`, `MAGIC` and `SPIRIT` keep flat defence (classic MMORPG style); any `AttackKind` can have both, and names its own stats, including which ones decide a miss (`hit: 'aim', dodge: 'evasion'`).

## PvP zones

```ts
import { canHarm, type ZoneRule } from './game-kit';

const zoneAt = (x: number, y: number): ZoneRule => (map.isSafe(x, y) ? 'safe' : pvpAreas.has(areaOf(x, y)) ? 'pvp' : 'pve');
const ok = canHarm(
  { id: 'a', kind: 'player', guild: 'red', level: 30 },
  { id: 'b', kind: 'player', guild: 'blue', level: 28 },
  zoneAt(10, 4),
  { wars: [['red', 'blue']], duels: [], protectBelow: 10 },
);
```

| Zone | Players vs monsters | Players vs players |
|---|---|---|
| `safe` (towns) | no | no |
| `pve` (fields) | yes | only duels and guilds at war |
| `pvp` | yes | yes (or only flagged players, with `pvpNeedsFlag`) |
| `arena` | yes | yes, low-level protection off |

Party and guild members never hurt each other unless `friendlyFire` (or a duel). Every screen runs the same `canHarm`, so a hit in a town is just dropped, and a kill in a PvP zone that follows the rules is never taken for cheating.

## Example: a kart racer

The same pieces, shaped differently: the "equipment" is the kart, chosen once before the race, and the "inventory" is two always-visible item slots.

```ts
import { Rng } from '@mesh2play/core';
import { rollDrops, type DropTable } from '@mesh2play/core';
import { Inventory, checkLoadout, counterUid, createInventory, createItemRegistry, equipItem, equipmentStats, useItem, type EquipmentData } from './game-kit';

// Parts: each with its own stats; the slot names are yours.
const parts = createItemRegistry().load({
  rookie: { type: 'driver', slot: 'driver', stats: { speed: 3, accel: 3, weight: 3 } },
  tube_frame: { type: 'body', slot: 'body', stats: { speed: 1, accel: 3, handling: 2 } },
  slick: { type: 'wheels', slot: 'wheels', stats: { speed: 2, handling: -1 } },
  sail: { type: 'wing', slot: 'wing', stats: { air: 2 } },
});

// Before the race: pick the parts (from what the player owns or unlocked), then lock them.
const kart: EquipmentData = {};
for (const id of ['rookie', 'tube_frame', 'slick', 'sail']) equipItem(parts, {}, kart, { uid: `me-${id}`, id, qty: 1 });
const stats = equipmentStats(parts, kart);                 // { speed: 6, accel: 6, handling: 1, weight: 3, air: 2 }

// Every peer checks the kart each racer announces: right slots, nothing missing, really theirs.
const problems = checkLoadout(parts, {}, kart, { required: ['driver', 'body', 'wheels', 'wing'], owns: (id) => unlocked.has(id) });

// During the race: two item slots, filled from item boxes that depend on your place.
const pickups = createItemRegistry().load({
  oil: { type: 'pickup', consumable: true },
  turbo: { type: 'pickup', consumable: true, effect: 'boost' },
  triple_bolt: { type: 'pickup', consumable: true, stack: 3 },   // three uses in one slot
});
const box = (place: number): DropTable => [{ chance: 10000, oneOf: place <= 2
  ? [{ item: 'oil', weight: 5 }, { item: 'triple_bolt', weight: 1, qty: 3 }]
  : [{ item: 'turbo', weight: 4 }, { item: 'triple_bolt', weight: 2, qty: 3 }] }];

const rng = new Rng(raceSeed);                                     // the match's shared seed
const held = new Inventory(createInventory(2), pickups, counterUid('me-'));
function onItemBox(place: number) {
  if (held.free === 0) return;                                     // both slots full: drive through
  const [got] = rollDrops(box(place), rng);
  if (got) held.add(got.item, got.qty);
}
function onUseButton() {
  const front = held.slots[0];
  if (!front) return;
  const r = useItem(held, pickups.get(front.id), undefined, { slot: 0 });
  if (r.ok && r.effect) ui.toast(`apply ${r.effect}`);             // a boost; the oil you spill yourself
  held.compact();                                                  // the second item moves to the front
}
```

What you decide, not the library: how many slots, which parts exist and their stats, whether parts can change mid-race (here: no, so you simply stop calling `equipItem` once it starts), what each pickup does, and how the item odds depend on the place. A race result is a `score` receipt (signed by [judges](/guide/proof-of-play#judges)), and unlocking a part is an item on the hub, as in any other game.

## Make it yours

Every piece is optional and small. Add fields with `meta`, count your own quest events, store your calendar where you like, extend the item schema with `ItemSchema.extend`, or write your own rule instead of `canHarm` (karma, bounties, territory): it only has to be deterministic. See [Adding new mechanics](/guide/extending).
