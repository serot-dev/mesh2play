---
description: "Rules, maps, and entities, components and systems for games in TypeScript: deterministic code to copy into yours and change."
---
# Game kit

Rules, maps, and entities, components and systems for games, deterministic and with no network inside, so a game for one player can use them too. It is not a package: it is code to copy into your game and change as you like.

Copy the folder [`examples/game-kit`](https://github.com/serot-dev/mesh2play/tree/main/examples/game-kit) into your source, or only the files you need, and install what it stands on:

```bash
npm i @mesh2play/core zod
```

## Rules

Driven by data: stats, validated content, inventory, equipment, combat, loot, skills, timed effects and experience. More in [Items, quests, events and crafting](/guide/gameplay) and [Loot](/guide/drops).

### Stats

A `Stats` object maps names to integers — you pick the names. Built-in attack kinds use classic MMORPG names: `dcMin/dcMax` (physical), `mcMin/mcMax` (magic), `scMin/scMax` (spirit), `acMin/acMax`, `macMin/macMax`, `acc`, `agi`.

```ts
statsAtLevel({ hp: 40 }, { hp: 950 }, 10);   // +9.5/level in hundredths → { hp: 125 }
sumStats(base, gear, buffs);
applyModifiers(stats, [{ stat: 'hp', flat: 50 }, { stat: 'hp', bp: 1000 }]); // flat first, then %
```

### Validated content

```ts
import { createItemRegistry, Registry } from './game-kit';
import { z } from 'zod';

const items = createItemRegistry().load(itemsJson);   // throws a clear error if anything is wrong
items.get('bronze_sword').stats;

const Monster = z.object({ hp: z.number().int().min(1), exp: z.number().int(), drops: z.array(z.string()) });
const monsters = new Registry('monster', Monster).load(monstersJson);
```

Item fields (`ItemSchema`): `type`, `slot?`, `stack` (1), `price` (0), `reqLevel?`, `reqClass?`, `stats?`, `heal?`, `meta?`. Extend with `ItemSchema.extend({...})`.

### Inventory

```ts
const inv = new Inventory(createInventory(40), items, counterUid('p1-'));
inv.add('potion', 25);    // stacks; false if it does not fit (and nothing changes)
inv.count('potion');
inv.remove('potion', 3);
inv.takeAt(slot, 2);
inv.move(a, b);           // swap or merge
```

Every operation is **all or nothing**. Each stack carries a `uid` to trace duplicates; use a deterministic `UidSource` when nodes simulate.

### Equipment

```ts
const err = equipFromInventory(items, { level, cls }, inv, equipment, slot);
// null | 'req_level' | 'req_class' | 'not_equippable' | 'no_item'
unequipToInventory(inv, equipment, 'weapon');
equipmentStats(items, equipment);
```

### Combat

```ts
import { attack, PHYSICAL, MAGIC, SPIRIT } from './game-kit';

const r = attack(world.rng, attacker, defender);                               // physical
const m = attack(world.rng, wizard, target, { kind: MAGIC, powerBp: 15000 });  // x1.5 fireball
if (r.hit) hp -= r.damage;                                                     // r.critical
```

Damage = `random(min..max) × power − random(defMin..defMax)`, at least 0. Hit chance (`hitChanceBp`): 75% ± 3% per point of accuracy − agility, clamped to 20–98%. Everything is tunable (`tuning`) and you can define your own `AttackKind`.

### Loot

```ts
const table: DropTable = [
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { chance: 200, oneOf: [{ item: 'ring', weight: 3 }, { item: 'necklace', weight: 1 }] },
];
rollDrops(table, rng, luckBp);   // [{ item, qty }]
```

`distributeLoot` also leaves loot on the ground reserved for its owner (`onGround`; personal drops are private), takes your own assignment rule (`assign: (item, eligible, rng) => id`) and per-player tables (`personal: (player) => table`), and the authority checks pick-ups with `canSee`, `canPickUp` and `pickUpError`. See [Loot](/guide/drops).

### Skills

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

### Timed effects (buffs, debuffs, DoTs)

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

### Experience

```ts
const exp = new ExpTable(tableFromJson);   // or ExpTable.curve(60) once, then store it
exp.gain(level, currentExp, 350);          // { level, exp, gained }
```

## Maps

Tiles, terrain, who is near, paths, physics and blocks.

### Directions

8 directions clockwise from north: `0=N 1=NE 2=E 3=SE 4=S 5=SW 6=W 7=NW`.

```ts
import { DIRS, dirTo, stepDir, tileDist, opposite } from './game-kit';
stepDir(5, 5, 2);        // [6, 5]
dirTo(0, 0, 3, 3);       // 3 (SE)
tileDist(0, 0, 3, 1);    // 3 (diagonals count as 1)
```

### TileMap

```ts
import { TileMap } from './game-kit';

const map = TileMap.fromRows([
  '#######',
  '#..=..#',
  '#..T..#',
  '#######',
], {
  '.': {}, '=': { safe: true }, T: { blocking: true }, '#': { blocking: true },
  '^': { slow: 2 },                       // any custom property
});
map.isBlocked(3, 2); // true
map.isSafe(3, 1);    // true
map.def(x, y).slow;  // your data
map.toString();      // compact string to send to clients
```

### generateTerrain

Deterministic outdoor terrain (grass, dirt, groves, rocks, ponds, border and towns):

```ts
const map = generateTerrain({ width: 160, height: 160, seed: 1337, towns: [{ x: 70, y: 70, w: 21, h: 21 }] });
```

For hand-made maps, build a `TileMap` from your editor's export (e.g. Tiled).

### AOIGrid: area of interest

```ts
const aoi = new AOIGrid({ cellSize: 16, radius: 1 });   // sees 3x3 cells = 48x48 tiles
aoi.set(id, x, y, 'player');                            // insert or move
aoi.delete(id);
[...aoi.near(x, y)];                                    // ids in nearby cells
[...aoi.within(x, y, 6, 'player')];                     // within exactly 6 tiles
aoi.anyNear(x, y, 'player');                            // any player around? (sleep AI)
const { enter, leave, stay } = aoi.diff(known, x, y);   // visibility changes
```

**Choosing the vision distance.** More vision means more players in view, so more bandwidth. Less vision has a floor: two players walking towards each other must still see each other before they meet. If players move at `speed` tiles per second and you refresh what each one sees every `refresh` seconds, use at least `2 × 2 × speed × refresh` tiles. At 4 tiles/s with a refresh every 0.5 s, that is 8 tiles.

### Pathfinding

```ts
findPath(sx, sy, tx, ty, (x, y) => map.isBlocked(x, y), { maxNodes: 4000 });
greedyStep(x, y, tx, ty, blocked);   // one cheap step towards a target (AI)
```

`findPath` is A* with a binary heap; it does not cut corners between two blocked tiles unless `cutCorners` is set.

### Fixed-point physics

Deterministic circles with tile collisions and mass-weighted separation, integers only (1 tile = `FX` = 256 units).

```ts
const physics = new FixedPhysics({ solid: (tx, ty) => map.isBlocked(tx, ty) });
physics.add({ id: 1, x: toFx(3.5), y: toFx(2), vx: 40, vy: 0, r: FX / 2, mass: 1 });
const contacts = physics.step();   // [[idA, idB], …]
```

### VoxelWorld

Block worlds in chunks of 16³: `get`, `set`, `takeDirty()` (what changed), `encode()` / `decode()` (compact, validated), `chunkKey`, `chunksAround`. See [Keep and share a space](/guide/shared-world).

`AOIGrid({ layerHeight })` makes the area of interest 3D: height is the last argument of `set`, `near`, `within`, `anyNear` and `diff`. See [3D and engines](/guide/3d).

## Entities, components and systems

A deterministic world that can be saved and restored exactly.

### Concepts

- **Entity**: a number. No data, no behaviour.
- **Component**: a named block of plain data (`position`, `health`…).
- **System**: a function that runs every tick over entities with certain components.

A wolf is an entity with `Position + Health + Fighter + Mob`. To make it fly, add `Flying` — no class hierarchy to rewrite.

### Usage

```ts
import { World, defineComponent } from './game-kit';

const Position = defineComponent('position', { x: 0, y: 0 });
const Health = defineComponent('health', { hp: 10, max: 10 });

const world = new World({ seed: 7 });
const wolf = world.spawn();
world.add(wolf, Position, { x: 5, y: 5 });
world.add(wolf, Health, { hp: 45, max: 45 });

world.addSystem({
  name: 'regeneration',
  order: 10,
  run: (w, tick) => {
    if (tick % 100) return;
    for (const [e, h] of w.query(Health)) h.hp = Math.min(h.max, h.hp + 1);
  },
});

world.step(); // runs the systems and advances the tick
```

### Main API

| Method | Description |
|---|---|
| `spawn()` / `despawn(e)` / `exists(e)` / `entities()` | entity lifecycle |
| `add(e, C, values?)` | adds or replaces a component |
| `get(e, C)` / `require(e, C)` | read (`require` throws if missing) |
| `has(e, C)` / `remove(e, C)` | check and remove |
| `query(A, B, …)` | iterates `[entity, a, b, …]` having all components |
| `first(A, …)` | first match |
| `addSystem(s)` / `removeSystem(name)` | systems sorted by `order` |
| `step()` | one tick |
| `rng` / `events` / `tick` | world randomness, events and tick |
| `snapshot()` / `restore(s)` / `hash()` | full state and its fingerprint |

### Snapshots

```ts
import { World } from './game-kit';

const snap = world.snapshot();      // serializable (includes the RNG state)
const other = new World().register(Position, Health);
other.restore(snap);                // continues EXACTLY the same
other.hash() === world.hash();      // true
```

Snapshots power [rollback](/packages/verified#rollback), audits and Merkle checkpoints ([`@mesh2play/proof`](/packages/proof)). Register component types before `restore`. Component names are part of the saved format: do not rename them once shipped.

### Good practices

- Component data: integers, strings, booleans, arrays and plain objects only.
- One system, one responsibility (`movement`, `combat`, `loot`…).
- Let systems talk through `world.events` instead of calling each other.

## Other helpers

| Export | What it is for |
|---|---|
| `canEquip(items, who, stack)` | Why an item cannot be equipped (`req_level`, `req_class`, `not_equippable`…) or `null`; check before showing the button. |
| `slotsOf(items, id)` | Slots an item may go into, its main slot first. |
| `splitMoney(amount, units)` | Splits an amount into denominations (gold, silver, bronze…) to draw coins. |
| `CHUNK` | Chunk edge of `VoxelWorld`, in blocks (16). |
| `DEFAULT_LEGEND` | Tile legend used by `generateTerrain`; copy and extend it for your own tiles. |
| `fromFx(v)` | Fixed-point to tiles, for rendering only (the inverse of `toFx`). |
| `inRect(r, x, y)` | Is a point inside a rectangle (rooms of `generateTerrain`)? |

[Full API →](/api/)
