# @mesh2play/game

Optional helpers for games, deterministic and with no network inside, so a game for one player can use them too. Rules driven by data (stats, items, inventory, equipment, combat, loot, skills, effects, quests), maps (terrain, who is near, paths, voxels, fixed-point physics), and entities, components and systems. A game carries only what it uses.

```bash
npm i @mesh2play/game
```

```ts
import { DropTableSchema, World, attack, defineComponent, findPath, generateTerrain, rollDrops } from '@mesh2play/game';

const Health = defineComponent('health', { hp: 45 });
const world = new World({ seed: 1 });
const wolf = world.spawn();
world.add(wolf, Health);

const hit = attack(world.rng, { dcMin: 3, dcMax: 8, acc: 8 }, { acMin: 0, acMax: 2, agi: 5 });
if (hit.hit) world.require(wolf, Health).hp -= hit.damage;   // the same on every machine
const loot = rollDrops(DropTableSchema.parse([{ item: 'gold', chance: 7000, min: 5, max: 20 }]), world.rng);

const map = generateTerrain({ width: 160, height: 160, seed: 1 });
const path = findPath(10, 10, 40, 22, (x, y) => map.isBlocked(x, y));
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/game) · [Español](https://serot-dev.github.io/mesh2play/es/packages/game) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
