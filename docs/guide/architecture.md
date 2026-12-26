# A game with a server of its own

Most games need none: with [`joinWorld`](/guide/how-it-works) the players run the game, and [it scales](/guide/scaling) without one. This page is for those that want their own server all the same: one that decides everything, for a world that must go on by itself or whose rules no player may see.

## An authoritative server

```
 Browser / phone                      Game server                             Data
┌─────────────────────┐   intents    ┌─────────────────────────────┐        ┌──────────┐
│ controls, drawing   │ ───────────▶ │ @mesh2play/weave (checks)   │        │ Postgres │
│ (mesh2play)         │              │ @mesh2play/game  (rules,    │ ─────▶ │ accounts │
│ @mesh2play/verified │ ◀─────────── │   entities, who is near)    │        │ items    │
└─────────────────────┘ changes of   │ @mesh2play/verified         │        └──────────┘
                        what is near │   (Replicator)              │
                                     └─────────────────────────────┘
```

The client never decides anything important: speed hacks, item duplication and memory editing are ruled out by construction.

## Virtual servers per region

A **virtual server** groups players from one geographic area (EU, NA, ASIA…) to keep ping low. Technically it is the same server deployed in another region, with its own world or sharing the accounts database.

## When one process is not enough

Split by what does not talk to the rest, cheapest first:

- **Instances**: each dungeon, arena or match on its own process (or machine), with the players in it. Nothing crosses between them but the accounts database.
- **Regions**: a [virtual server](#virtual-servers-per-region) per area, each with its own world.
- **The world on the players' machines**: the open world of [`joinWorld`](/guide/open-world), where each player runs what it controls and a few of them keep what everyone shares. Nothing there grows with the crowd, so no process needs splitting. See [Scaling to millions](/guide/scaling).

## Measured capacity

The [load benchmark](/examples/benchmark) runs the Dungeon server (movement, monster AI, combat, AOI, delta replication and MessagePack encoding) in **one Node process**:

| Players | Avg tick | p99 tick | Budget |
|---|---|---|---|
| 250 | ~1.8 ms | ~14 ms | 50 ms |
| 1000 | ~9 ms | ~28 ms | 50 ms |
| 2000 | ~21 ms | ~44 ms | 50 ms |

So a single process handles roughly 1000–2000 concurrent players at 20 Hz on that workload; beyond that, split it as above. Numbers depend on your game logic and hardware — run `npm run bench` on yours.

Tips:

- Network at 10 Hz even if the simulation runs at 20 Hz.
- `msgpackCodec()` in production; unreliable lane for positions.
- Put monsters to sleep when no player is near (`aoi.anyNear(x, y, 'player')`).
- Use `Replicator({ maxUpdates })` to cap bandwidth per client.

## Persistence

Save characters on disconnect and every 30–60 s. Value operations (trades, auctions) must be **database transactions**, never two separate writes.
