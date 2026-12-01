---
description: "A room each player decorates, kept by the hub in a space only its owner can write: anyone can visit it, nobody else can move a thing, and versions keep two devices from overwriting each other."
---

# Decorate your own space

Each player has a room the hub keeps in a space only its owner can write. Anyone can visit and look; nobody else can move a thing, and two devices of the same player never overwrite each other.

<Demo src="/demos/concepts/space.html" code="examples/concepts/space/main.ts" title="Decorate your own space" :height="720" />

## What it shows

- **A player space** (`player:<account id>`): the hub lets only its owner (and servers you trust) write it, whatever standing another player has. Anyone signed in can read it.
- **Versions** (`sharedPut(space, key, version, data)`): each write says which version it replaces; if another device wrote first the hub answers `conflict`, and the room is read again and the change made on top.
- **Visiting**: Ben reads Ana's room with `sharedGet`. When Ana changes it, she tells her visitors over the direct connection, and they read it again from the hub: the message is only a hint, what is drawn always comes from the hub.
- **Checking what you read**: the data was written by a client, so `asRoom` keeps only known furniture in a grid of the right size.
- **The cheat is refused by the hub**: Ben writing into Ana's room gets `forbidden`.

## The code

`ITEMS` and `asRoom` define and check a room. `load` reads a player's room; `place` changes one cell and saves it, retrying on `conflict`. Players tell each other their account id (it names their space) when a connection opens, and `room-changed` asks visitors to read again.

<<< @/../examples/concepts/space/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/space.html`.

## Try it yourself

- Open the room to friends only: keep a list of allowed visitors in the space, and have your game show the room only to them (reading stays public: put private things elsewhere).
- Add a second key: `sharedPut(space, 'garden', …)`. A player space holds up to 1,000 keys and 4 MiB.
- Let two devices of Ana decorate at once (`sameAccount: true` in `playground`) and watch the versions resolve the conflict.

## In your game

Read [A persistent shared world](/recipes/shared-world): who may write each space, size limits, and blocks for Minecraft-like worlds with `VoxelWorld`. A house, a base, a plot, a guild hall: the same pattern.
