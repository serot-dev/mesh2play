# @mesh2play/world

Tile maps, terrain generation, directions, area of interest, pathfinding and sectors.

```bash
npm i @mesh2play/world
```

## Directions

8 directions clockwise from north: `0=N 1=NE 2=E 3=SE 4=S 5=SW 6=W 7=NW`.

```ts
import { DIRS, dirTo, stepDir, tileDist, opposite } from '@mesh2play/world';
stepDir(5, 5, 2);        // [6, 5]
dirTo(0, 0, 3, 3);       // 3 (SE)
tileDist(0, 0, 3, 1);    // 3 (diagonals count as 1)
```

## TileMap

```ts
import { TileMap } from '@mesh2play/world';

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

## generateTerrain

Deterministic outdoor terrain (grass, dirt, groves, rocks, ponds, border and towns):

```ts
const map = generateTerrain({ width: 160, height: 160, seed: 1337, towns: [{ x: 70, y: 70, w: 21, h: 21 }] });
```

For hand-made maps, build a `TileMap` from your editor's export (e.g. Tiled).

## AOIGrid: area of interest

```ts
const aoi = new AOIGrid({ cellSize: 16, radius: 1 });   // sees 3x3 cells = 48x48 tiles
aoi.set(id, x, y, 'player');                            // insert or move
aoi.delete(id);
[...aoi.near(x, y)];                                    // ids in nearby cells
[...aoi.within(x, y, 6, 'player')];                     // within exactly 6 tiles
aoi.anyNear(x, y, 'player');                            // any player around? (sleep AI)
const { enter, leave, stay } = aoi.diff(known, x, y);   // visibility changes
```

**Choosing the vision distance.** More vision means more players in view, so more bandwidth (about 117 kbit/s per player with 14 tiles in the world boss example). Less vision has a floor: two players walking towards each other must still see each other before they meet. If players move at `speed` tiles per second and you refresh what each one sees (or which sectors it listens to) every `refresh` seconds, use at least `2 × 2 × speed × refresh` tiles. At 4 tiles/s with a refresh every 0.5 s, that is 8 tiles.

## Pathfinding

```ts
findPath(sx, sy, tx, ty, (x, y) => map.isBlocked(x, y), { maxNodes: 4000 });
greedyStep(x, y, tx, ty, blocked);   // one cheap step towards a target (AI)
```

`findPath` is A* with a binary heap; it does not cut corners between two blocked tiles unless `cutCorners` is set.

## SectorGrid

Splits the world into sectors (simulation units) and regions (coordinators). See [Architecture](/guide/architecture#sectors-and-regions).

```ts
const grid = new SectorGrid({ width: 1024, height: 1024, sectorSize: 64, regionSize: 4 });
grid.sectorOf(x, y); grid.bounds(s); grid.neighbors(s);
grid.ownerOf(current, x, y, 2); grid.ghostSectors(x, y, 8);
grid.regionOf(s); grid.sectorsInRegion(r);
```

[Full API →](/api/)

## SectorHandoff

Moves authority over an entity to the next sector host with no gap and no double simulation (retries, duplicates and dead neighbours handled). See [Sectors in practice](/guide/sectors#crossing-a-border-sticky-ownership-plus-ghosts).

```ts
const handoff = new SectorHandoff<State, Input>({ send, accept });
handoff.release(id, toHost, tick, state, pendingInputs);
handoff.receive(from, msg);   // → [{ type: 'adopt', … }] or [{ type: 'released', … }]
handoff.tick(tick); handoff.abandon(deadHost); handoff.isLeaving(id); handoff.forget(id);
```

## Fixed-point physics

Deterministic circles with tile collisions and mass-weighted separation, integers only (1 tile = `FX` = 256 units).

```ts
const physics = new FixedPhysics({ solid: (tx, ty) => map.isBlocked(tx, ty) });
physics.add({ id: 1, x: toFx(3.5), y: toFx(2), vx: 40, vy: 0, r: FX / 2, mass: 1 });
const contacts = physics.step();   // [[idA, idB], …]
```

## RemoteActions

Actions on entities another sector host owns (a hit across a border): retried, forwarded after a handoff, applied exactly once, no impersonation. See [Sectors in practice](/guide/sectors#acting-across-a-border).

## VoxelWorld

Block worlds in chunks of 16³: `get`, `set`, `takeDirty()` (what changed), `encode()` / `decode()` (compact, validated), `chunkKey`, `chunksAround`. See [A persistent shared world](/recipes/shared-world).

`AOIGrid({ layerHeight })` makes the area of interest 3D: height is the last argument of `set`, `near`, `within`, `anyNear` and `diff`. See [3D games](/guide/3d).

## Other helpers

| Export | What it is for |
|---|---|
| `CHUNK` | Chunk edge of `VoxelWorld`, in blocks (16). |
| `DEFAULT_LEGEND` | Tile legend used by `generateTerrain`; copy and extend it for your own tiles. |
| `fromFx(v)` | Fixed-point to tiles, for rendering only (the inverse of `toFx`). |
| `inRect(r, x, y)` | Is a point inside a rectangle (rooms of `generateTerrain`)? |
