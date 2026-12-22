---
description: "Offline play with Mesh2Play: actions go into an attempt chain on the device, chests roll from it, and back online the hub accepts the session or flags a replay from a restored backup."
---

# Playing offline, and replays caught

With no connection the game goes on: each action that matters goes into an attempt chain kept on the device, and chests roll from it. Back online the hub checks the chain; restoring a backup to play a stretch again is caught.

<Demo src="/demos/concepts/offline.html" code="examples/concepts/offline/main.ts" title="Playing offline, and replays caught" :height="840" />

## What it shows

- **Starting offline**: with no connection the saved session cannot be checked, so `Mesh2Play.create` starts offline (`game.account` is `null`) and everything still works.
- **`game.record(tick, action)`**: an action that matters (a fight, a hit, a drop) goes into the attempt chain, a hash chain stored on the device.
- **Chests offline**: `game.loot` rolls from the chain, so the roll is recorded and checked later.
- **`game.sync()`**: back online it reconnects with the saved session and sends the chain's head. The hub accepts one session from each starting point.
- **A replay is flagged**: restoring a backup brings back an old starting point; playing from it again makes a second, different session from the same point, and the hub flags it. Honest cases (a second device, cleared data, a lost answer, two tabs) are tested never to be flagged.
- **`game.close()`**: the game being replaced lets go of the offline log, so the new one can record at once (closing or reloading the page does it by itself).

## The code

`DeviceStore` is the device's storage, which the demo can copy to play the backup. `start` opens the game from it, as an app does. *Fight* records an action, *Open a chest* rolls from `game.loot`, *Sync* reports the session; the connection switch cuts the hub as a network that is down.

<<< @/../examples/concepts/offline/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/offline.html`.

## Try it yourself

- Turn the connection off without restarting and open a chest: the game says there is no connection (fights still record, they need no network). A real game shows that and plays offline from the next start.
- Sync twice in a row: the second time there is nothing to send.
- Record more than actions: the state's hash (`game.record(tick, action, hash)`), so a tribunal can replay the session.

## In your game

Read [Few players, solo & offline](/guide/offline): how many players it takes, sealed loot, attempt chains, and what offline cannot do (offline results stay provisional until validated).
