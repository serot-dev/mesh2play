# Architecture & scaling

## Recommended model: authoritative server

```
 Browser / phone                     Game server                          Data
┌──────────────────┐   intents    ┌───────────────────────────┐        ┌──────────┐
│ @mesh2play/client    │ ───────────▶ │ @mesh2play/net (validation)   │        │ Postgres │
│ render + input   │              │ @mesh2play/ecs + rules        │ ─────▶ │ accounts │
│ @mesh2play/sync      │ ◀─────────── │ @mesh2play/world (AOI)        │        │ items    │
└──────────────────┘ deltas, only │ @mesh2play/sync (replicator)  │        └──────────┘
                     what is near └───────────────────────────┘
```

The client never decides anything important: speed hacks, item duplication and memory editing are ruled out by construction.

## Virtual servers per region

A **virtual server** groups players from one geographic area (EU, NA, ASIA…) to keep ping low. Technically it is the same server deployed in another region, with its own world or sharing the accounts database.

## Sectors and regions

When one process is not enough, `SectorGrid` splits the map:

```ts
import { SectorGrid } from '@mesh2play/world';
const grid = new SectorGrid({ width: 1024, height: 1024, sectorSize: 64, regionSize: 4 });

grid.sectorOf(x, y);               // which sector simulates this tile
grid.ownerOf(owner, x, y, 2);      // new owner only once clearly inside → hand the entity over
grid.ghostSectors(x, y, 8);        // neighbours that must "see" this entity
grid.regionOf(sector);             // region = group of sectors (coordinator)
```

- **Sector**: unit of simulation; assign it to a process, a machine or a Mesh mode tribunal.
- **Ghosts**: entities within `margin` tiles of a border are replicated read-only into the neighbour sector so they can be seen and fought across it.
- **Region** ("host of hosts"): coordinates hand-overs between its sectors and moves hot sectors to other machines.

### Hand-over protocol

1. Sector A detects the crossing (`crossing`).
2. A sends the entity's state to B and stops simulating it.
3. B confirms; if it does not in time, A takes it back.
4. Nearby clients notice nothing: the entity already existed in B as a ghost.

Mesh2Play provides the building blocks (`crossing`, `ghostSectors`, snapshots, transports). In Mesh mode, [`ElasticSectors`](/packages/mesh#elastic-sectors) splits and merges sectors by load and [`TribunalSession`](/packages/mesh#failover) moves them between player nodes. See [Scaling to millions](/guide/scaling) for the full picture.

## Measured capacity

The [load benchmark](/examples/benchmark) runs the Dungeon server (movement, monster AI, combat, AOI, delta replication and MessagePack encoding) in **one Node process**:

| Players | Avg tick | p99 tick | Budget |
|---|---|---|---|
| 250 | ~1.8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

So a single process handles roughly 1000–2000 concurrent players at 20 Hz on that workload; beyond that, split sectors across processes. Numbers depend on your game logic and hardware — run `npm run bench` on yours.

Tips:

- Network at 10 Hz even if the simulation runs at 20 Hz.
- `msgpackCodec()` in production; unreliable lane for positions.
- Put monsters to sleep when no player is near (`aoi.anyNear(x, y, 'player')`).
- Use `Replicator({ maxUpdates })` to cap bandwidth per client.

## Persistence

Save characters on disconnect and every 30–60 s. Value operations (trades, auctions) must be **database transactions**, never two separate writes.
