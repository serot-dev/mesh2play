---
description: "Rooms and matchmaking with Mesh2Play: the hub's queue pairs players close in skill, a private room is a code you share, and the game then runs between the players."
---

# Rooms and matchmaking

A room is only a name: everyone who joins the same name connects to each other. The hub's queue puts players close in skill in the same match room; a private room is a code you give to your friends.

<Demo src="/demos/concepts/rooms.html" code="examples/concepts/rooms/main.ts" title="Rooms and matchmaking" :height="880" />

## What it shows

- **Matchmaking** (`findMatch`, `matchStatus`, `cancelMatch`): each player queues with a skill; the hub pairs Ana (1000) with Ben (1040) and Cai (1500) with Dan (1560), and gives each pair its own room. Polling the status also keeps the ticket alive.
- **The window widens with time**: a ticket takes others within 100 of its skill, and 10 more per second it waits, so nobody waits forever. Queue only Ana and Cai and they meet after about 40 seconds.
- **A private room**: 8 random hexadecimal characters nobody can guess. Whoever has the code joins with `p.join(room)`, the same 3 connection steps as every example.
- **The hub only introduces players**: once in the room they talk directly (the wave goes player to player).

## The code

`SKILL` is each player's rating (your game decides it: Elo, level, gear). `enter` joins a room and lists who is in it. The matchmaking part queues, polls once a second and joins the room the hub gives; the private part makes a code or reads one.

<<< @/../examples/concepts/rooms/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/rooms.html`.

## Try it yourself

- Make it 2v2: `findMatch('duel-2v2', 4, skill)`. The four meet in one room.
- Give Cai a skill of 1100: now Ana, Ben and Cai are close, and who meets whom depends on who queued first.
- Use the queue name for the region or the map: `'duel-1v1:eu'`. Players only meet those in the same queue.

## In your game

Read [Rooms with friends](/recipes/rooms) (invites between friends, which only friends can send) and [Matchmaking](/recipes/matchmaking) (parties that queue together, blocks respected). In the match room, use [`Netplay`](/recipes/netplay) for action games or messages for turn-based ones.
