# @mesh2play/rules

Deterministic, data-driven RPG rules: stats, validated content, inventory, equipment, combat, loot, skills, timed effects and experience.

```bash
npm i @mesh2play/rules
```

## Stats

A `Stats` object maps names to integers — you pick the names. Built-in attack kinds use classic MMORPG names: `dcMin/dcMax` (physical), `mcMin/mcMax` (magic), `scMin/scMax` (spirit), `acMin/acMax`, `macMin/macMax`, `acc`, `agi`.

```ts
statsAtLevel({ hp: 40 }, { hp: 950 }, 10);   // +9.5/level in hundredths → { hp: 125 }
sumStats(base, gear, buffs);
applyModifiers(stats, [{ stat: 'hp', flat: 50 }, { stat: 'hp', bp: 1000 }]); // flat first, then %
```

## Validated content

```ts
import { createItemRegistry, Registry, DropTableSchema } from '@mesh2play/rules';
import { z } from 'zod';

const items = createItemRegistry().load(itemsJson);   // throws a clear error if anything is wrong
items.get('bronze_sword').stats;

const Monster = z.object({ hp: z.number().int().min(1), exp: z.number().int(), drops: DropTableSchema });
const monsters = new Registry('monster', Monster).load(monstersJson);
```

Item fields (`ItemSchema`): `type`, `slot?`, `stack` (1), `price` (0), `reqLevel?`, `reqClass?`, `stats?`, `heal?`, `meta?`. Extend with `ItemSchema.extend({...})`.

## Inventory

```ts
const inv = new Inventory(createInventory(40), items, counterUid('p1-'));
inv.add('potion', 25);    // stacks; false if it does not fit (and nothing changes)
inv.count('potion');
inv.remove('potion', 3);
inv.takeAt(slot, 2);
inv.move(a, b);           // swap or merge
```

Every operation is **all or nothing**. Each stack carries a `uid` to trace duplicates; use a deterministic `UidSource` when nodes simulate.

## Equipment

```ts
const err = equipFromInventory(items, { level, cls }, inv, equipment, slot);
// null | 'req_level' | 'req_class' | 'not_equippable' | 'no_item'
unequipToInventory(inv, equipment, 'weapon');
equipmentStats(items, equipment);
```

## Combat

```ts
import { attack, PHYSICAL, MAGIC, SPIRIT } from '@mesh2play/rules';

const r = attack(world.rng, attacker, defender);                               // physical
const m = attack(world.rng, wizard, target, { kind: MAGIC, powerBp: 15000 });  // x1.5 fireball
if (r.hit) hp -= r.damage;                                                     // r.critical
```

Damage = `random(min..max) × power − random(defMin..defMax)`, at least 0. Hit chance (`hitChanceBp`): 75% ± 3% per point of accuracy − agility, clamped to 20–98%. Everything is tunable (`tuning`) and you can define your own `AttackKind`.

## Loot

```ts
const table = DropTableSchema.parse([
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { chance: 200, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] },
]);
rollDrops(table, rng, luckBp);   // [{ item, qty }]
```

## Skills

```ts
const skills = new SkillBook<Ctx>().define({
  id: 'power_strike', classes: ['warrior'], reqLevel: 7, cost: 5, cooldown: 40, globalCooldown: 10,
  range: 1, target: 'enemy', trainingTable: [50, 150, 400],     // classic MMORPG training levels
  cast: (ctx, level) => hit(ctx, 15000 + level * 2000),
});

skills.learn(state, { cls, level }, 'power_strike');
const err = skills.cast(state, { cls, level, resource: mp, targetDistance: 1 }, 'power_strike', ctx, tick);
// null | 'cooldown' | 'no_resource' | 'out_of_range' | 'invalid_target' | 'not_learned' | ...
skills.train(state, 'power_strike', 3);
```

Data (costs, cooldowns, requirements) and behaviour (`cast`) live together; every check runs on the authority. State (`SkillState`) is serializable.

## Timed effects (buffs, debuffs, DoTs)

```ts
const effects = new EffectBook<Ctx>()
  .define({ id: 'poison', duration: 100, period: 20, stacking: 'stack', maxStacks: 5, tags: ['dot'],
    onPeriodic: (ctx, e) => (ctx.hp -= 2 * e.stacks) })
  .define({ id: 'haste', duration: 200, modifiers: [{ stat: 'speed', bp: 3000 }] });

effects.apply(list, 'poison', tick, casterId);
effects.update(list, tick, ctx);                // every tick: periodic + expiry
applyModifiers(stats, effects.modifiers(list)); // final stats
effects.remove(list, { tag: 'dot' });           // cleanse
```

Stacking modes: `refresh`, `stack`, `replace`, `ignore`.

## Experience

```ts
const exp = new ExpTable(tableFromJson);   // or ExpTable.curve(60) once, then store it
exp.gain(level, currentExp, 350);          // { level, exp, gained }
```

[Full API →](/api/)

`distributeLoot` also leaves loot on the ground reserved for its owner (`onGround`; personal drops are private), takes your own assignment rule (`assign: (item, eligible, rng) => id`) and per-player tables (`personal: (player) => table`), and the authority checks pick-ups with `canSee`, `canPickUp` and `pickUpError`. See [Drops and loot](/recipes/drops).

## Other helpers

| Export | What it is for |
|---|---|
| `canEquip(items, who, stack)` | Why an item cannot be equipped (`req_level`, `req_class`, `not_equippable`…) or `null`; check before showing the button. |
| `slotsOf(items, id)` | Slots an item may go into, its main slot first. |
| `splitMoney(amount, units)` | Splits an amount into denominations (gold, silver, bronze…) to draw coins. |
