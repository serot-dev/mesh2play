# @mesh2play/world

Tile maps, terrain generation, area of interest (AOI), A* pathfinding, voxels and fixed-point physics for Mesh2Play.

```bash
npm i @mesh2play/world
```

```ts
import { generateTerrain, AOIGrid, findPath } from '@mesh2play/world';

const map = generateTerrain({ width: 160, height: 160, seed: 1 });
const path = findPath(10, 10, 40, 22, (x, y) => map.isBlocked(x, y));
const aoi = new AOIGrid({ cellSize: 16 });
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/world) · [Español](https://serot-dev.github.io/mesh2play/es/packages/world) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
