---
description: "Rooms and matchmaking with Mesh2Play: the hub's queue puts players close in skill in a room of their own, a private room is a six-letter code, and the game then runs between the players."
---

# Rooms and matchmaking

The hub's queue puts players close in skill together, in a room for them alone; a private room is a code you give to your friends. The hub gives the seats; the game then runs between the players.

<Demo src="/demos/concepts/rooms.html" code="examples/concepts/rooms/main.ts" title="Rooms and matchmaking" :height="880" />

## What it shows

- **Matchmaking** (`world.rooms.match`): each player looks for a match with its skill; the hub pairs Ana (1000) with Ben (1040) and Cai (1500) with Dan (1560), and each pair ends in a room nobody else can enter. `waiting` is how many are in the queue, and `cancel()` leaves it.
- **The window widens with time**: a player meets others within 100 of its skill, and 10 more per second it waits, so nobody waits forever. Queue only Ana and Cai and they meet after about 40 seconds.
- **A private room** (`world.rooms.create`, `join`): six letters to type or say.
- **Room types are the hub's** (`roomTypes`): how many places, who may see them. A player cannot make a room of ten thousand.
- **The hub only introduces players**: once in the room they talk directly (the wave goes from player to player).

## The code

`SKILL` is each player's rating (your game decides it: Elo, level, gear). `world` starts in no room; entering one leaves the one before. The hub's room types for this page are at the end.

<<< @/../examples/concepts/rooms/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/rooms.html`.

## Try it yourself

- Make it 2v2: `size: 4`, and a room type with four places. The four meet in one room.
- Give Cai a skill of 1100: now Ana, Ben and Cai are close, and who meets whom depends on who queued first.
- Add `queue: 'duel-1v1:eu'`: players only meet those in the same queue.

## In your game

Read [Rooms and matchmaking](/guide/rooms) (links, invites between friends) and [Rooms and matchmaking](/guide/rooms) (parties that go in together, blocks respected). In the room, [`lockstep`](/guide/netplay) for fighting games, [`turns`](/guide/turns) for chess or cards.
