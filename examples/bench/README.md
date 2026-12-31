**English** · [Español](README.es.md)

# Load benchmark

`examples/bench/load.ts` runs the [Dungeon server](https://serot-dev.github.io/mesh2play/examples/dungeon) with N simulated players in **one Node process** and measures the full server cost per tick: simulation, monster AI, combat, AOI, delta replication and MessagePack encoding of every packet. Players spawn scattered over a map sized for them (and 2 wolves per player), and change direction from time to time.

Needs Node 20 or newer and a copy of the repository with `npm ci && npm run build` run once.

```bash
npm run bench                 # 250, 1000 and 2000 players
npx tsx examples/bench/load.ts 500 4000
```

Reference run (cloud sandbox with 2 vCPU Xeon @ 2.3 GHz, Node 22; the server loop uses one core):

```
  250 players · map 380x380   · tick avg 1.75 ms  · p99 14.15 ms (budget 50 ms) · 0.8 KiB/s per player
 1000 players · map 759x759   · tick avg 9.15 ms  · p99 27.72 ms (budget 50 ms) · 0.8 KiB/s per player
 2000 players · map 1074x1074 · tick avg 21.37 ms · p99 44.26 ms (budget 50 ms) · 0.8 KiB/s per player
```

## How many players a hub holds

`examples/bench/hub-players.ts` starts a hub of its own and plays N simulated players against it over real HTTP, each asking for what a `joinWorld` player asks for: polls, who is there, seats, saves, receipts and signing in. It prints the hub's processor time and how long a short request waits. The results are in [Growing](https://serot-dev.github.io/mesh2play/guide/scaling#how-many-players-one-hub-holds).

```bash
npx tsx examples/bench/hub-players.ts world 1000 5000   # one open world
npx tsx examples/bench/hub-players.ts rooms 1000        # rooms of 8
npx tsx examples/bench/hub-players.ts edge 5000         # polls gathered by edge hubs
```

Never aim it (`M2P_HUB`) at a hub that people play on: it creates accounts and fills it with work.

## Reading the numbers

- At 20 ticks per second the budget is **50 ms per tick**. Around 2000 active players the p99 approaches it, so that is where a server split its world into more processes. Played over Verified P2P, no process runs the world: each player runs its own things.
- Bandwidth is low because only changed fields of nearby entities travel. Real players act more than these bots, so expect several times more.
- The benchmark does not include real sockets or a database. Measure your own game: run it on your hardware with your logic.
