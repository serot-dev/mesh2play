---
description: "Crafting with Mesh2Play's rules and a host that decides: materials, tools, success chance, and why editing your own screen changes nothing."
---

# Crafting, decided by an authority

One player's device is the host: it keeps every bag and checks every craft with the same rules. The other player only asks, and what it sees is what the host says.

<Demo src="/demos/concepts/craft.html" code="examples/concepts/craft/main.ts" title="Crafting, decided by an authority" :height="540" />

## What it shows

- **Recipes as data** (`CraftRecipe`): materials, tools that are not used up, and a success chance in basis points (7000 = 70%).
- **`craft`** is all or nothing: missing materials, no tool or a full bag change nothing; a failed roll uses the materials, as the recipe says.
- **`craftable`**: how many each recipe could make right now, shown on the buttons.
- **An authority**: the host is the lowest id, so both players agree without talking. Players send intents (`gather`, `craft`), never results; anything else is ignored.
- **Asking until answered** (`sync`): a message that arrives before the other side listens is lost, so a screen asks for its bag once it listens, and again every second until the answer comes.

## The code

`items` and `RECIPES` are the game's data. The host part keeps a bag per player, checks each intent with `craft` and answers with the bag as data (`BagView`): each screen words the result in its own language. The other part only sends intents and draws what arrives.

<<< @/../examples/concepts/craft/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/craft.html`.

## Try it yourself

- Make the sword need a level: `reqLevel: 5`, and pass `{ level }` to `craft`. The host refuses it with `req_level`.
- Raise the fire sword's chance to `10000` (always) or lower it to `1000` (10%).
- Give the bag 3 slots (`createInventory(3)`) and see the craft refused with `no_room`, with nothing lost.

## In your game

In a shared world the player crafts on its own screen as here, and a craft with value becomes a signed receipt (remove the materials, add the result), so it cannot be faked or done twice: see [Items, effects, crafting, quests and PvP](/recipes/gameplay#crafting) and [Economy you can trust](/recipes/economy).
