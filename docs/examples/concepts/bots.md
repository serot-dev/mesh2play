---
description: "Bots with no server in Mesh2Play: two players keep six bots between them, and the bots go on when whoever leads them closes the page."
---

# Bots the players move

Six bots chase whoever is nearest. No server moves them: the two players keep them between them, and when one leaves they go on where they were.

<Demo src="/demos/concepts/bots.html" code="examples/concepts/bots/main.ts" title="Bots the players move" :height="560" />

## What it shows

- **A bot belongs to nobody** (`shared`): one player leads the six, the other runs them too and checks. The log says who leads.
- **They go on** when the leader's page is closed: the other takes them over at the same tick.
- **They know where the players are** (`near`), and what is done to them (`act`): a bot you hit falls on both screens.
- **Smooth, though they change ten times a second** (`InterpolationBuffer`).

## The code

`pack` is their rules; `world.shared('pack', …)`, on every screen, is all it takes to have them.

<<< @/../examples/concepts/bots/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/bots.html`.

## Try it yourself

- Make them faster: the `5` in `step` is how far a bot walks in a tick.
- Make them flee: walk towards the other side of the nearest player.
- Give them a health of three, and leave them down for good at zero.

## In your game

How to fill a match of 40, what it costs and what to watch in a big room: [Bots the players move](/guide/bots).
