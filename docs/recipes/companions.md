# Mounts, pets and skills

Mounts, pets and skills differ in every game: a horse in an MMO, a hoverboard in a racer, a Pokémon that fights, a cat that only follows you. So Mesh2Play does not ship one "pet system" that would fit one game. It ships the pieces every one of them is made of, and they already work together in multiplayer:

| You need | Piece | What it already handles |
|---|---|---|
| A mount or pet that belongs to someone, can be traded and cannot be faked | a hub item (`kind: 'mount.horse'`, `'pet.wolf'`) | ownership, trading with escrow, the market (`category: 'mount'`), the ledger |
| Riding faster | an item with an equipment slot + an effect | stats from equipment, buffs that stack or refresh, removal by tag |
| A pet that follows and fights | an entity with an owner, `greedyStep`, `attack` | deterministic movement and combat, replicated like any entity |
| Taming, hatching, capture chances | sealed loot + a receipt | no rerolling the capture, the new pet confirmed by a tribunal |
| Skills, cooldowns, training | `SkillBook` | learning rules, cooldowns, global cooldown, classic MMORPG training |

## Mounts

A mount is an item with a `mount` slot. Equipping it puts the horse in that slot; riding is an effect, so getting hit can throw you off:

```ts
import { EffectBook, Inventory, applyModifiers, counterUid, createInventory, createItemRegistry, equipFromInventory, equipmentStats, type ActiveEffect } from '@mesh2play/rules';

const items = createItemRegistry().load({
  horse: { type: 'mount', slot: 'mount', meta: { icon: 'horse.png' } },
});
const effects = new EffectBook().define({ id: 'riding', duration: 1_000_000, tags: ['mounted'], modifiers: [{ stat: 'speed', bp: 4000 }] }); // +40%

const bag = new Inventory(createInventory(20), items, counterUid('p1-'));
bag.add('horse');
const gear = {};
equipFromInventory(items, { level: 10, cls: 'warrior' }, bag, gear, bag.slots.findIndex((s) => s?.id === 'horse'));

const active: ActiveEffect[] = [];
effects.apply(active, 'riding', tick);                       // mount up
const stats = applyModifiers({ speed: 100, ...equipmentStats(items, gear) }, effects.modifiers(active));
// stats.speed === 140 while riding
effects.remove(active, { tag: 'mounted' });                  // hit while riding: thrown off
```

In multiplayer the rider is the entity: its position and a `mounted` flag replicate as any other field, and the host of the sector (or of the crowd shard) checks speed against `stats.speed`, as it checks every input. Selling a horse is selling the hub item: `hub.sell(uid, { currency: 'gold', amount: 900 })`, found by others with `hub.market({ category: 'mount' })`.

## Pets

A pet is an entity with an owner. Each tick it steps toward its owner (or its target) and fights with the same combat rules as players:

```ts
import { Rng } from '@mesh2play/core';
import { attack } from '@mesh2play/rules';
import { greedyStep } from '@mesh2play/world';

const pet = { owner: 'p1', x: 4, y: 4, stats: { dcMin: 2, dcMax: 5, acc: 10 } };
const owner = { x: 9, y: 4 };
const rng = new Rng(seed);                                    // the sector's seeded RNG: every peer gets the same result

const dir = greedyStep(pet.x, pet.y, owner.x, owner.y, (x, y) => map.blocked(x, y));
if (dir >= 0) moveOneStep(pet, dir);                          // follow
const hit = attack(rng, pet.stats, wolf.stats);               // fight like a player
```

Who simulates the pet: the host that simulates its owner (`crowd.ownerOf(pet.owner)` in a crowd, the owner's sector otherwise), so the pet hands over with its owner across borders. Its level and abilities live in the item's attributes (`attrs: { level: 7, skills: ['bite'] }`), changed only by receipts, so a pet's level cannot be edited by hand.

## Taming and hatching

The chance to tame or hatch comes from sealed loot, so retrying the same egg gives the same pet:

```ts
const roll = await game.loot(`egg:${eggUid}`);   // same result on every retry until claimed
const wolf = roll.chance(2500);                  // 25%
// The tribunal of the sector signs a receipt granting `pet.wolf`; the hub creates the item.
```

## Skills

`SkillBook` holds the rules: who may learn a skill, cooldowns, a global cooldown, and training by use, as in classic MMORPGs. What a skill does is your code, run deterministically by every peer:

```ts
import { SkillBook, createSkillState } from '@mesh2play/rules';

const skills = new SkillBook<{ target: { hp: number } }>()
  .define({ id: 'firebolt', classes: ['mage'], reqLevel: 7, cooldown: 30, cost: 10, trainingTable: [100, 300, 900], cast: (ctx, level) => { ctx.target.hp -= 20 + 10 * level; } });

const state = createSkillState();
skills.learn(state, { cls: 'mage', level: 9 }, 'firebolt');
skills.cast(state, { cls: 'mage', level: 9, resource: 50 }, 'firebolt', { target: monster }, tick); // null = cast, or why not
skills.train(state, 'firebolt', 40);                         // levels up with use
```

Mounts and pets can have skills too: give the pet its own `SkillState`.

## Why not a ready-made pet system

Every game that ships one ends up fighting it. What is hard (ownership that cannot be faked, trading, deterministic combat, simulation that follows its owner across hosts) is in the library; what makes your pets yours (how they look, what they do, how they level) stays in your code, in a few dozen lines.
