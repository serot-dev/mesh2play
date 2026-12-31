---
description: "Bots with no server in Mesh2Play: the players move them, they go on when somebody leaves, and what it costs to play alone against 39."
---
# Bots the players move

**You will have** a match that is full even when there are few people: bots that chase, shoot and die the same on every screen, with no server to move them, and that go on whoever leaves.

A bot belongs to nobody, so it is a [shared thing](/guide/things#shared-things-everybody-s): two of those present keep it (one leads, the other checks and takes over), and the rest see it. If you play alone, your device moves them all.

<Demo src="/demos/concepts/bots.html" title="Bots the players move" code="examples/concepts/bots/main.ts" />

## 1. Fill the empty places

```ts
const search = await world.rooms.match({ type: 'royale', size: 40, min: 1, waitSeconds: 30, party: true });
const room = await search.ready;
setTimeout(() => fillWithBots(world, 40 - room.players.length, (squads) => start(squads)), 5000);
```

Each player may count another number, if somebody is still coming in. So the number is a small shared thing too: the first one said is right for everybody.

<<< @/../examples/bots/bots.ts#fill

## 2. The rules of a bot

They are the `step` of any shared thing: from its state, what players did to it and who is near, the next state. Chance comes from `ctx.random()`, and nothing from outside: two devices have to get the same ([Determinism](/guide/determinism)).

<<< @/../examples/bots/bots.ts#rules

- **Four bots in one thing**, a squad, and not one thing each: what a thing sends to say who keeps it and at which tick is the same with one bot or four.
- **A bot shoots at a place, not at a person**, and the shot lands half a second later: whoever gets out of the way is not hit.
- **Each takes its own time to react.** If they all shot at once, all the work would fall in one frame. When they did, a frame in Chrome took up to 32 ms; now, 7.
- **The rules say what a hit takes.** A modified game can say that it hit, not how much. If the pace matters to you, keep in the state when each player last hit and pass over what comes too soon.

## 3. Play them

`playBots`, that `fillWithBots` calls on every screen with that number:

<<< @/../examples/bots/bots.ts#play

- **`near`** tells the bots where everyone is. Give only those a bot could see: the list goes with every tick.
- **Who is hit** is said by each one for itself, as with [any other shot](/guide/open-world#shots-fair-to-both); for a bot, by whoever leads it.
- **Draw them smoothly.** They change ten times a second: put each state in an `InterpolationBuffer` and draw from it, as the demo does.

## In a big room, see the whole map

In a room of more than 16 seats each player links only with those in its `sight`. While there are bots, **make `sight` cover the whole map**:

```ts
const world = await joinWorld({ hub, app, things: { hero }, sight: 600 }); // the map is 400 × 400
```

Whoever leads a bot may be far from it, and the bot knows only of the people its leader sees. With four people and a `sight` smaller than the map, a bot did not notice somebody right beside it more than half of the time; with the whole map, it always did. Past 16 people each one sees closely only the nearest, so `near` also takes the others from `world.crowd()`.

`sight` is what the device knows, not what you draw. So that a modified game does not see through walls, say who may see each one with [`visibleTo`](/guide/open-world).

**Do not use `keep` to give each bot to whoever is nearest.** We tried it: the bots change hands all the time, and the processor works from four to nine times as much.

## What it costs

A match of 40 places, with bots in squads of four, everybody fighting. Simulated network and a real hub, on a cloud machine at 2.1 GHz:

| People | Bots | Work per frame | Each one sends | Whoever sends most |
|---|---|---|---|---|
| 1 | 39 | 0.4 ms | nothing | nothing |
| 2 | 38 | 0.4 ms | 39 KB/s | 63 KB/s |
| 4 | 36 | 0.3 ms | 66 KB/s | 178 KB/s |
| 8 | 32 | 0.3 ms | 96 KB/s | 241 KB/s |
| 20 | 20 | 0.3 ms | 120 KB/s | 365 KB/s |
| 40 | 0 | 0.2 ms | 97 KB/s | 130 KB/s |

- **Alone against 39 bots, in Chrome:** 0.8 ms a frame on average and 7 at most, of the 16 a frame has. On a device four times slower (Chrome's own brake, not a real phone), 3.5 and 24: now and then a frame is late.
- **What limits is the upload of whoever leads most bots**, not the processor: with 20 people, 365 KB/s are 2.9 Mbit/s. On a map of a kilometre, with 20 people, one thing for each bot took 919 KB/s, and squads 399.
- **To send less:** bigger squads, or `tickMs: 200`.
- **When somebody leaves:** whoever led most squads (all of them, with two or four people) closed the page, and no bot stood still for more than 133 ms on any screen.

These are only the bots' rules and the network: what your game draws and its path-finding are apart. Measure it with your numbers:

```bash
npx tsx examples/bots/run.ts 4 36
```

## What they do not do

- **They do not play with nobody there.** If everyone leaves, the match is over.
- **Alone, what they give is worth nothing.** A committee of one can say anything, so the hub does not take loot or scores from it ([what a thing gives](/guide/things#what-it-gives)).
- **They are not hidden from whoever moves them.** That device has to know where they all are. If that is not acceptable, move them on a machine of yours.

## If something fails, and what next

- **The bots are not the same on two screens:** the rules use something from outside (`Math.random`, the time, a variable).
- **They ignore somebody beside them:** `sight` does not cover the map, or `near` leaves that person out.
- Next: [rooms and matchmaking](/guide/rooms), [big matches](/guide/big-matches), [committees](/guide/committees).
