---
description: "How many players fit in one Mesh2Play room or world, and how to build races, arenas and battle royales with dozens or hundreds of players: rollback, rooms, the open world, shared things kept by committees, and room limits."
---
# Big matches: many players in one race or arena

How many players can play together depends on **who runs what**, not on the hub. This page says where each model stops, and how to build a game past those limits (a race with 64 runners, a battle royale with 100 players) with pieces Mesh2Play already has and tests. Nothing here needs a new package: it is a way of putting them together.

## How many players, with each model

| Model | Players in one match | Why it stops there |
|---|---|---|
| **Rollback** ([`Netplay`](/recipes/netplay)): every screen runs the whole match from everyone's inputs | up to **~8** | Every player sends inputs to every other one, and a late input makes every screen re-run every player. Fighting games, small races, party games |
| **A room** ([`joinWorld`](/packages/mesh2play) with a room): each player runs what it controls and sends it to the others; what they share is kept by a committee of them | **up to 16** linked with everyone | Every player sends its state to every other one |
| **The open world, or a room of more than 16** (by areas): each player links with those near it | **hundreds to thousands** in one world | Nothing grows with the crowd: in a crowd each player sees its nearest 16 closely and the rest through its neighbours, and its work is the same with 80 or 1,000 around it |
| **A shared thing a crowd follows** (a world boss, the storm of a battle royale) | **1,000 round one thing** (measured) | Its state goes down two trees from its committee's leader, and each player's hits go up them |

The browser sets one more limit: it keeps a few tens of WebRTC connections at most, so "everyone linked with everyone" stops working past about 20–30 players. By areas, each player keeps 40 to 50 links whatever the crowd.

## The hub's limit per room

Whatever the model, the hub itself caps every signalling room: the open world and the game's mesh hold 1,000 players, a room as many as the biggest of your `roomTypes`, and `roomLimits` sets other numbers by room-name prefix. A newcomer to a full room gets `409 room_full`; those inside are never refused, and on PHP parallel requests never overfill a room. Set your game's real sizes there, so a modified client cannot squeeze more players in:

```ts
const hub = createHub({
  secret,
  roomTypes: { race: { max: 8, visibility: ['public', 'private'] } }, // a room: 8
  roomLimits: { 'm:': 5000, 'w:': 5000 }, // a bigger open world, and its mesh
});
```

See [Signalling rooms](/guide/hub#signalling-rooms).

## A race with 64 runners

1. **Each runner is its own player's** (`own`): it runs on its screen at once, with no delay when you press jump, and goes to the runners that see it. The leaders and the last ones are far apart and never link; the pack in the middle sees one another.
2. **The others are drawn a little in the past** from what their owners send, smoothed, and predicted exactly between their input changes.
3. **A push or an item hit** goes to the runner hit (`affect`), with the tick the pusher saw; its owner applies it with the game's rules, checked against where it was then ([shots fair to both](/guide/open-world#shots-fair-to-both)).
4. **What the whole race shares** (the boxes, a shortcut that opens) is a shared thing kept by a committee of the runners near it (`world.shared`).
5. **Results** that have value (a ranking, a reward) go to the hub as receipts, checked as Proof-of-Play will.

```ts
const runner = own<Runner, Input>({ idle, spawn, step: stepRunner, position: (r) => r, affect: pushed });
const world = await joinWorld({ hub: session, game, things: { runner }, sight: 200, room: { join: code } });
world.move(input); // every frame
world.affect(target, 'push', { dx: 1 }); // reaches its owner, which decides
```

Rollback stays the best choice for up to 8: everyone sees everyone exactly, with no committee at all. Past that, the model above is what scales.

## A battle royale with 100 players

1. **A room of 100 seats plays by areas** (it has `position` and `sight`): each seated player links only with the players near it, and `players` follows sight ([rooms on top](/guide/open-world#rooms-on-top)).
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

What the hub pays for does not grow with the fighting: accounts, saves, receipts and signalling (an idle player polls about every 25 s). A million players need about twenty small servers plus a database, with the game still on the players' machines ([scaling](/guide/scaling)). What does cost money as you grow: a TURN relay if you hide players' addresses, and moderation and operations.

## Before launch: prove it

Test it the way the library tests itself, not with a promise:

- `SimNet` with your game's things and 100+ players, with crashes, players whose network goes without a word, splits, slow players and liars: every hit applied once, nobody waiting for a slow one.
- A leader leaving in the middle of a fight, a fight in the last circle with every player in it, a player that lies about its own state.
- Then real devices: the [load test](/guide/scaling#load-test-with-real-processes) from several machines against your staging hub.
