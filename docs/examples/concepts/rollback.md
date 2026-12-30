---
description: "Rollback netcode with Netplay: instant controls, predicted opponents, both screens always equal. With a simulated lag slider."
---

# Rollback: online that feels local

For action games the best feeling comes from rollback: your moves apply at once, the other player's are predicted, and when the real ones arrive late the game rewinds and replays the frames that changed.

<Demo src="/demos/concepts/rollback.html" code="examples/concepts/rollback/main.ts" title="Rollback: online that feels local" :height="660" />

## What it shows

- **A deterministic game** (`Game`): integers, no clock, no `Math.random`, with `snapshot`, `restore` and `step`. Given the same inputs it gives the same result on every device.
- **`Netplay`** does the netcode: it sends your input, predicts the other's, rolls back on a wrong prediction and pauses if a player stops answering.
- **Only inputs travel** (`{ dx, dy }`), never positions: there is nothing for a cheater to edit.
- **`play.stats`**: rollbacks, frames replayed and waits, shown under each panel.
- **Four ways to show the other player while its input travels**, to compare with the selector (below, when each suits). Your own square is always in the present.
- **Click or tap to walk there** (hold and drag to steer), or hold the arrow keys. The game's input is a direction, so a click becomes the closest of 8 directions until the square arrives, with no zigzag. Your input counts 2 ticks late (the input delay), so the walk is planned from where the inputs already sent will put the square, not from where it is drawn: otherwise it runs past the point, turns back and trembles there. It stops on the point, within 2 px.

## Which mode, when

How the other square moves while its input is still on the way. Measured with 200 ms of lag: how far it ran past the point where the other player stopped.

| Mode | What you see | Ran past a stop | When it suits |
|---|---|---|---|
| **Show only what really happened** (default) | The other player from the settled state (`session.settledState`), built only from inputs that arrived: never wrong, so never corrected; late by the lag. | 0 | Most games: movement, co-op, racing, anything where a smooth picture matters more than exact contact. What shooters and MMOs do with the other players ([entity interpolation](/guide/latency)). At a normal latency the delay goes unnoticed. |
| Guess a little, then assume a stop | `predict` keeps the last input for a few ticks (`ahead`), then assumes the player stopped. | 12 px | Fighting and action games, where you need the opponent near the present to time your moves, and players do not hold a direction for long. |
| Assume a stop | `predict` always returns "no input". | 0 | Games where players mostly stand still and move in short taps (tactics, platform puzzles); starting late looks better than running past. |
| Guess: keep doing the same | The default of `Netplay` with no `predict`. | 44 px | Games where players hold a direction for long (racing, flying): the guess is usually right. Wrong guesses run past by the whole lag. |

**Smoothing on screen** (the tick box) makes a corrected square glide to its place instead of jumping; only the picture changes, never the game state. Keep it on with the three guessing modes; with *only what really happened* there is nothing to correct.

## The code

`Game` is the whole game. `p.join()` links the players; with `joinWorld` a room does it, and [`lockstep`](/guide/netplay) is all of this in one call: here `Netplay`, underneath, shows how it works. Both players start with the same sorted list of players, and every 1/60 s each one calls `play.tick(input)` and draws. The `slow` object only adds the lag of the slider; `predict` and `settled` are the selector, `draw(…, shown)` the smoothing.

<<< @/../examples/concepts/rollback/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/rollback.html`.

## Try it yourself

- Raise the lag to 250 ms and move both squares at once: more rollbacks, still the same screens.
- Add `inputDelay: 4` to `new Netplay(...)`: fewer rollbacks, a little more delay on your own moves.
- Break determinism on purpose: use `Math.random()` in `step`. With `onDesync` you will see the screens notice and fix it.

## In your game

Your game class only needs `snapshot`, `restore` and `step`. Call `lockstep(world, { … })` in a room: read [Rollback: online as easy as local](/guide/netplay) for the options (`inputDelay`, `dropAfter`, `onDesync`…) and what happens when a player leaves.
