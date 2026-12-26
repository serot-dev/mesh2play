---
description: "Crafting with Mesh2Play when nobody is in charge of the others: a workshop the players keep together, and why editing your own screen changes nothing."
---

# Crafting together, with nobody in charge

The workshop is a shared thing: the players here keep it together, each running the same rules on what everyone asks for. A player says what it wants to do, never what it has.

<Demo src="/demos/concepts/craft.html" code="examples/concepts/craft/main.ts" title="Crafting together, with nobody in charge" :height="540" />

## What it shows

- **A shared thing** (`shared`): its state is everybody's bags. One of the players leads and the others run every tick too, so one that lies is found out, and if one leaves the workshop goes on.
- **Asking, not telling** (`act`): a player sends `gather` or `craft`, never a result. Its own screen shows it at once.
- **Recipes as data** (`CraftRecipe`): materials, tools that are not used up, and a success chance in basis points (7000 = 70%).
- **`craft`** is all or nothing: missing materials, no tool or a full bag change nothing; a failed roll uses the materials, as the recipe says. **`craftable`** says how many each recipe could make now, shown on the buttons.
- **Luck that everybody rolls the same** (`ctx.random()`): the same number for that tick on every screen.

## The code

`items` and `RECIPES` are the game's data. `workshop` is the shared thing: `step` runs each action (`run`) on a copy of that player's bag. The rest draws the bag when it changes (`onState`) and sends what is clicked.

<<< @/../examples/concepts/craft/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/craft.html`.

## Try it yourself

- Make the sword need a level: `reqLevel: 5`, and pass `{ level }` to `craft`. It is refused with `req_level`.
- Raise the fire sword's chance to `10000` (always) or lower it to `1000` (10%).
- Give the bag 3 slots (`createInventory(3)`) and see the craft refused with `no_room`, with nothing lost.

## In your game

These bags last as long as the room. For items that are the player's for good, the hub keeps them: what a shared thing gives (`gives`) goes to the player's holdings, and a craft that uses them up is a receipt a machine of yours signs. See [crafting](/recipes/gameplay#crafting) and [Economy you can trust](/recipes/economy).
