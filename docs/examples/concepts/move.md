---
description: "The hello world of online games with Mesh2Play: two players in a room see each other move, with no game server."
---

# Move a player and see it on another screen

The hello world of an online game: each player moves its own hero and sees the other one move. The hub only introduces the players; from there they talk directly.

<Demo src="/demos/concepts/move.html" code="examples/concepts/move/main.ts" title="Move a player and see it on another screen" :height="470" />

## What it shows

- **Your own thing, at once** (`own`): your hero moves on your screen the moment you press, without asking anybody.
- **The others, where they are**: a player sends its input when it changes, not its position all the time, and the other screens run the same `step` with it. Nothing is guessed between two messages, and a change that comes late is smoothed in.
- **The rules are a function** (`step`): what comes in, what goes out, and nothing from outside. That is what lets every screen run them.
- **Checking what arrives** (`isInput`, `isState`): another player can send anything.
- **Input like a game**: keys are tracked while held (no waiting for key repeat), two at once go diagonally; click, or hold and drag, to walk somewhere.

## The code

`hero` says what a player controls and its rules. `joinWorld` (here, `p.world`) puts everyone in a room; `world.move` says what this player wants now, and `world.view('hero')` gives everybody's hero to draw.

<<< @/../examples/concepts/move/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/move.html`.

## Try it yourself

- Make one of them faster: add `speed` to `Hero` and use it in `step`. Both screens agree, because both run it.
- Add a wall: do not let `step` leave the hero inside it. A modified client that walks through it is put back on every other screen.
- Set `smooth: 0` in `hero`: a change of direction that arrives late jumps instead of gliding.

## In your game

`joinWorld({ hub, game, things, room })` with your hub's address is all there is. For a world with no rooms, say where a hero is (`position`) and how far a player sees (`sight`): [The open world](/guide/open-world). For something everybody shares, the next step is [crafting together](/examples/concepts/craft).
