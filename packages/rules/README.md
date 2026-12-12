# @mesh2play/rules

Deterministic RPG rules for Mesh2Play: stats, Zod-validated content, all-or-nothing inventory, equipment, classic MMORPG combat, loot, skills, timed effects and experience.

```bash
npm i @mesh2play/rules
```

```ts
import { attack, rollDrops, DropTableSchema, SkillBook, EffectBook } from '@mesh2play/rules';

const r = attack(rng, { dcMin: 3, dcMax: 8, acc: 8 }, { acMin: 0, acMax: 2, agi: 5 });
const loot = rollDrops(DropTableSchema.parse([{ item: 'gold', chance: 7000, min: 5, max: 20 }]), rng);
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/rules) · [Español](https://serot-dev.github.io/mesh2play/es/packages/rules) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
