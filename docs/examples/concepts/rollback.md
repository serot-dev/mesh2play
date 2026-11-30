---
description: "Rollback netcode with Netplay: instant controls, predicted opponents, both screens always equal. With a simulated lag slider."
---

# Rollback: online that feels local

For action games the best feeling comes from rollback: your moves apply at once, the other player's are predicted, and when the real ones arrive late the game rewinds and replays the frames that changed.

<Demo src="/demos/concepts/rollback.html" code="examples/concepts/rollback/main.ts" title="Rollback: online that feels local" :height="560" />

## What it shows

- **A deterministic game** (`Game`): integers, no clock, no `Math.random`, with `snapshot`, `restore` and `step`. Given the same inputs it gives the same result on every device.
- **`Netplay`** does the netcode: it sends your input, predicts the other's, rolls back on a wrong prediction and pauses if a player stops answering.
- **Only inputs travel** (`{ dx, dy }`), never positions: there is nothing for a cheater to edit.
- **`play.stats`**: rollbacks, frames replayed and waits, shown under each panel.

## The code

`Game` is the whole game. The connection is `p.join()` (the three steps of the [first example](/examples/concepts/move)). Both players start with the same sorted list of players, and every 1/60 s each one calls `play.tick(input)` and draws. The `slow` object only adds the lag of the slider.

<<< @/../examples/concepts/rollback/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/rollback.html`.

## Try it yourself

- Raise the lag to 250 ms and move both squares at once: more rollbacks, still the same screens.
- Add `inputDelay: 4` to `new Netplay(...)`: fewer rollbacks, a little more delay on your own moves.
- Break determinism on purpose: use `Math.random()` in `step`. With `onDesync` you will see the screens notice and fix it.

## In your game

Your game class only needs `snapshot`, `restore` and `step`. Read [Online as easy as local](/recipes/netplay) for the options (`inputDelay`, `dropAfter`, `onDesync`…) and what happens when a player leaves.
