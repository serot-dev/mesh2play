# @mesh2play/core

Deterministic core of Mesh2Play: seeded RNG, integer math, fixed-step loop, typed events and state hashing. No dependencies.

```bash
npm i @mesh2play/core
```

```ts
import { Rng, FixedLoop, runLoop, applyBp } from '@mesh2play/core';

const rng = new Rng(1234);
rng.int(1, 6);          // same seed → same sequence on every device
applyBp(200, 1500);     // 15% of 200 = 30, no floats

runLoop(new FixedLoop((tick) => world.step(), { tickRate: 20 }));
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/core) · [Español](https://serot-dev.github.io/mesh2play/es/packages/core) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
