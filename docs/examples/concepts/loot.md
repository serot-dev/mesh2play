---
description: "Sealed loot with game.loot and claimLoot: the hub seals one seed per account and chest, so opening again, reloading or switching device shows the same drop, and a drop is taken only once."
---

# Fair loot nobody can reroll

The hub seals one random seed per account and chest, and only rolls a new one when the drop is taken. Opening again, reloading or switching device shows the same drop, and a drop is taken only once. The two panels are two devices of the same player.

<Demo src="/demos/concepts/loot.html" code="examples/concepts/loot/main.ts" title="Fair loot nobody can reroll" :height="535" />

## What it shows

- **A loot table as data** (`DropTableSchema`, `rollDrops`): chances in basis points, amounts, and one-of choices with weights.
- **`game.loot(boxId)`**: the hub's sealed seed for this account and chest, derived from a secret only the hub knows. Asked once, then answered from memory: fetch it early (when the chest comes into view) and the kill has no network wait.
- **`claimLoot(boxId)`**: the drop is taken, and the next opening of the same chest rolls again. Until then every retry gives the same drop, so there is nothing to gain by not taking a bad one.
- **Two devices, one drop**: Ana's computer sees the same drop as her phone, and once the phone takes it the computer is refused (`conflict`) and gets the next roll instead of the old one.
- **Stable box ids**: `chest:forest:1`, never something the player controls such as the time.

## The code

`CHEST` is the loot table. *Open* asks for the sealed seed and rolls the table with it; *Take it* claims it, and if it was already taken on the other device, says so and grants nothing.

<<< @/../examples/concepts/loot/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/loot.html`.

## Try it yourself

- Change the chances: the ring at `weight: 1` and the sword at `weight: 3`.
- Use a box per day: `daily:${new Date().toISOString().slice(0, 10)}` (the date from the hub's time, with `HubClock`).
- Give a player luck: `rollDrops(CHEST, rng, 2000)` (+20% to every chance).

## In your game

Read [Drops and loot](/recipes/drops) (group loot: personal, shared or both) and [Randomness](/recipes/randomness). In a game the drop becomes an owned item with a `grant` receipt, so it cannot be granted twice.
