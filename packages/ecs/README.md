# @mesh2play/ecs

Deterministic, serializable entity-component-system for Mesh2Play.

```bash
npm i @mesh2play/ecs
```

```ts
import { World, defineComponent } from '@mesh2play/ecs';

const Position = defineComponent('position', { x: 0, y: 0 });
const world = new World({ seed: 7 });
world.add(world.spawn(), Position, { x: 5 });
world.addSystem({ name: 'drift', run: (w) => { for (const [, p] of w.query(Position)) p.x++; } });
world.step();
world.snapshot(); // full state, restorable with world.restore()
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/ecs) · [Español](https://serot-dev.github.io/mesh2play/es/packages/ecs) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.3.0 · developed by Serot.Dev · MIT License
