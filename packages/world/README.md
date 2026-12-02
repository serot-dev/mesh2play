# @mesh2play/world

Tile maps, terrain generation, area of interest (AOI), A* pathfinding and sectors for Mesh2Play.

```bash
npm i @mesh2play/world
```

```ts
import { generateTerrain, AOIGrid, findPath, SectorGrid } from '@mesh2play/world';

const map = generateTerrain({ width: 160, height: 160, seed: 1 });
const path = findPath(10, 10, 40, 22, (x, y) => map.isBlocked(x, y));
const aoi = new AOIGrid({ cellSize: 16 });
const sectors = new SectorGrid({ width: 160, height: 160, sectorSize: 64 });
```

Docs: [English](https://serot-dev.github.io/mesh2play/packages/world) · [Español](https://serot-dev.github.io/mesh2play/es/packages/world) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
