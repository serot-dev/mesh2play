---
description: "How many people fit in one Mesh2Play room or world, and how to build races, arenas, battle royales and events with dozens or hundreds."
---
# Big matches

How many players can play together depends on **who runs what**, not on the hub. This page says where each model stops, and how to build a game past those limits (a race with 64 runners, a battle royale with 100 players) with pieces Mesh2Play already has and tests. Nothing here needs a new package: it is a way of putting them together.

<Drawing name="models" />

## How many players, with each model

| Model | Players in one match | Why it stops there |
|---|---|---|
| **Rollback** ([`Netplay`](/guide/netplay)): every screen runs the whole match from everyone's inputs | up to **~8** | Every player sends inputs to every other one, and a late input makes every screen re-run every player. Fighting games, small races, party games |
| **A room** ([`joinWorld`](/packages/mesh2play) with a room): each player runs what it controls and sends it to the others; what they share is kept by a committee of them | **up to 16** linked with everyone | Every player sends its state to every other one |
| **The open world, or a room of more than 16** (by areas): each player links with those near it | **hundreds to thousands** in one world | Nothing grows with the crowd: in a crowd each player sees its nearest 16 closely and the rest through its neighbours, and its work is the same with 80 or 3,000 around it |
| **A shared thing a crowd follows** (a world boss, the storm of a battle royale) | **3,000 round one thing** (measured in simulation) | Its state goes down two trees from its committee's leader, and each player's hits go up them |

The browser sets one more limit: it keeps a few tens of WebRTC connections at most, so "everyone linked with everyone" stops working past about 20–30 players. By areas, each player keeps 40 to 50 links whatever the crowd.

## Everybody sees everything

A raid, a show, a battle people come to watch: what each one sees comes from who owns it, so it is what happened, a moment later.

| How many together | What to do | What each one sees |
|---|---|---|
| Up to 16 | A room of up to 16 seats; those who only watch enter with `as: 'spectator'` | Everybody, one by one |
| Up to about 30 | `crowd: 30` in `joinWorld`, and a `sight` that covers the place | Everybody, one by one. In the simulated arena, 30 players saw the other 29, for 269 messages per player per second instead of 209 |
| Hundreds | The boss, or whatever everybody looks at, shared with [`crowd: true`](/guide/open-world#followed-by-a-crowd-a-world-boss) | It, exact, wherever they stand. Of the people, the nearest one by one, a few tens more from [`world.crowd()`](/guide/open-world#seeing-the-whole-crowd), and the rest as a map of how many stand where |

A phone does better with fewer: give it a smaller `crowd`. What one person changes in a shared thing (a door, the boss's health) changes for everybody who follows it, in that world or room and in no other.

## The hub's limit per room

Whatever the model, the hub itself caps every signalling room: the open world and the game's mesh hold 1,000 players, a room as many as the biggest of your `roomTypes`, and `roomLimits` sets other numbers by room-name prefix. A newcomer to a full room gets `409 room_full`; those inside are never refused, and on PHP parallel requests never overfill a room. Set your game's real sizes there, so a modified client cannot squeeze more players in:

```ts
const hub = createHub({
  secret,
  roomTypes: { race: { max: 8, visibility: ['public', 'private'] } }, // a room: 8
  roomLimits: { 'm:': 5000, 'w:': 5000 }, // a bigger open world, and its mesh
});
```

See [Signalling rooms](/guide/rooms#signalling-rooms).

## A race with 64 runners

1. **Each runner is its own player's** (`own`): it runs on its screen at once, with no delay when you press jump, and goes to the runners that see it. The leaders and the last ones are far apart and never link; the pack in the middle sees one another.
2. **The others are drawn a little in the past** from what their owners send, smoothed, and predicted exactly between their input changes.
3. **A push or an item hit** goes to the runner hit (`affect`), with the tick the pusher saw; its owner applies it with the game's rules, checked against where it was then ([shots fair to both](/guide/open-world#shots-fair-to-both)).
4. **What the whole race shares** (the boxes, a shortcut that opens) is a shared thing kept by a committee of the runners near it (`world.shared`).
5. **Results** that have value (a ranking, a reward) go to the hub as receipts, signed by those that saw them ([Proof-of-Play](/guide/proof-of-play)).

```ts
const runner = own<Runner, Input>({ idle, spawn, step: stepRunner, position: (r) => r, affect: pushed });
const world = await joinWorld({ hub: session, app, things: { runner }, sight: 200, room: { join: code } });
world.move(input); // every frame
world.affect(target, 'push', { dx: 1 }); // reaches its owner, which decides
```

Rollback stays the best choice for up to 8: everyone sees everyone exactly, with no committee at all. Past that, the model above is what scales.

## A battle royale with 100 players

1. **A room of 100 seats plays by areas** (it has `position` and `sight`): each seated player links only with the players near it, and `players` follows sight ([rooms on top](/guide/open-world#rooms-on-top)). To fill it, `rooms.match` with a `min`: it starts even [when there are not enough people](/guide/rooms#_2-when-there-are-not-enough-people), and [bots the players move](/guide/bots) take the empty places.
2. **Shots** are judged by the target at the tick the shooter saw, with a capped rewind ([shots fair to both](/guide/open-world#shots-fair-to-both)).
3. **The storm and the supply drops** are shared things: each kept by a committee of the players near it, and, with `crowd`, followed by everyone through two trees. A leader leaving pauses nobody for long, and every hit counts once.
4. **The last circle** brings everyone to one spot: each player still sees its nearest closely and the rest through its neighbours, and a tree's `map` shows the whole crowd's shape.
5. **What each player receives** stays bounded: the nearest at full rate, those it looks at too, the rest less often.

```ts
const storm = world.shared('storm', { importance: 'high', crowd: { map: 50 }, spawn, step: shrink });
storm.onState((s) => drawStorm(s)); // every screen
```

## An MMO: more players without more hub

In an MMO the world is open, and dungeons, arenas and matches are rooms ([which pieces for which game](/guide/game-types)). No player runs anyone else's things, so the world grows with its players: each one pays for itself and the few things it helps keep. Measured: 1,000 players packed in one square, each sending about 200 messages a second whatever the crowd; a world boss with 300 players around it, its committee's leader receiving about 80 messages a second.

What the hub pays for does not grow with the fighting: accounts, saves, receipts and signalling (an idle player polls about every 25 s). A million players would need about a hundred edge hubs, and 250 cores for the hub and its database, with the game still on the players' machines ([scaling](/guide/scaling)). What does cost money as you grow: a TURN relay if you hide players' addresses, and moderation and operations.

## Thousands in one place: a world boss

[`examples/worldboss`](/examples/worldboss) fights one boss in an open world with hundreds of players: each owns its hero, a committee of three of the players guarding the lair keeps the boss, its state reaches everyone down two trees, one rooted at the committee's leader and one at its substitute, and every hit and chest pick-up goes up them. Halfway through, the leader crashes.

<Shot src="/examples/worldboss-fight.png" alt="300 players fighting the boss: the truth on the left, next to what three of them see">

**What you see:** 300 players, 12 s into the fight: the truth on the left, next to what three of them see. Green rings: the committee; gold: its leader. Grey dots: the players a screen sees through its neighbours; grey squares: the whole crowd's map.

**Notice:** each screen draws the players near it where they are, and the boss the same everywhere.

</Shot>

With 60 to 300 players, no screen waited more than 0.20 to 0.23 s for the boss after the crash (each ran it on by itself meanwhile, and the substitute sent what it predicted; before the substitute, every screen waited about 3 s), the whole crowd showed the next leader's state 1.3 to 1.5 s after it; every hit counted once (but the last one the crashed leader had not yet sent), no chest went to two players, and the trees' root received 38 to 46 messages a second. In the arena, 1,000 players packed round a boss gave the same: the crowd on the next leader 2.8 s after the crash, every hit counted ([numbers](/guide/open-world#followed-by-a-crowd-a-world-boss)).

What it does not show yet: real players on real networks.

## Latency in practice: a raid fought to the end

`examples/raid` (`npx tsx examples/raid/run.ts`, and a test in CI) fights a boss with six players on different connections. The fight is kept by a committee of two players ([`Committee`](/packages/verified#committee-a-shared-thing-kept-by-a-few)): it is led by the player the others measured closest (`rankByRtt`, given as each candidate's `rank`), the other runs every tick too and confirms it, and three operator judges audit it from outside. The fight runs at 20 Hz, and the state travels from the leader with `Replicator` (acks) and `DeltaCodec` on the unreliable channel.

| Player | RTT to the leader | Press → seen (median) | Down |
|---|---|---|---|
| fibre (the leader) | 0 ms | 64 ms (a tick or two) | — |
| cable (the other member) | 28 ms | 50 ms | 3 kbit/s |
| Wi-Fi, 1.5% loss | 36 ms | 78 ms | 8 kbit/s |
| DSL | 52 ms | 84 ms | 8 kbit/s |
| 4G, 5% loss, 4.5 s outage | 78 ms | 155 ms | 10 kbit/s |
| another continent | 158 ms | 188 ms | 10 kbit/s |

Press → seen is the round trip to the leader, plus waiting for the next tick, plus the connection's jitter; the library adds nothing else (the other member confirms apart, without delaying anyone), and a slow, lossy or cheating player does not change anyone else's numbers (tested). The cable player's numbers are after the leader crashed: it led from then on. To go lower:

- **Your own actions:** predict them on the client (`Reconciler`), so the player sees them at once; the leader's answer only corrects.
- **The tick wait:** run the fight at 30 or 60 Hz (the wait averages half a tick).
- **The leader:** `rankByRtt` puts the closest player first; the other member takes over when it crashes, and shows what comes next until it does, so a crash costs neither a freeze nor an action ([how](/guide/committees#when-the-leader-goes); `examples/raid` measures it).

## Before launch: prove it

Test it the way the library tests itself, not with a promise:

- `SimNet` with your game's things and 100+ players, with crashes, players whose network goes without a word, splits, slow players and liars: every hit applied once, nobody waiting for a slow one.
- A leader leaving in the middle of a fight, a fight in the last circle with every player in it, a player that lies about its own state.
- Then real devices: the [load test](/guide/scaling#load-test-with-real-processes) from several machines against your staging hub.

## If something fails, and what next

- Somebody is refused with `room_full`: raise the room type or `roomLimits`.
- Next: [growing](/guide/scaling), [the world boss, run](/examples/worldboss).
