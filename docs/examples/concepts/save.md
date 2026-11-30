---
description: "Cloud saves with Mesh2Play: load and save with versions, and resolve the conflict when two devices of the same player save at once."
---

# Save progress in the cloud, from several devices

A player's progress kept by the hub, so it follows them to any device. The two panels are two devices of the same player, and show what happens when both save.

<Demo src="/demos/concepts/save.html" code="examples/concepts/save/main.ts" title="Save progress in the cloud, from several devices" :height="380" />

## What it shows

- **`game.load()`** returns the save and its version; **`game.save(version, data)`** stores it.
- **Optimistic concurrency**: a save from an old version answers `conflict` instead of overwriting what the other device saved.
- **Resolving the conflict**: load the newer save and redo your changes on top of it, so nothing is lost.
- **Checking** the loaded data (`isSave`): it came from the network.

## The code

`changes` keeps what the player did since loading, as small functions. On `conflict` the code loads the other device's save, applies those same changes again and saves. In the playground both panels log in to one account (`sameAccount: true`).

<<< @/../examples/concepts/save/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/save.html`.

## Try it yourself

- Save on one device, then press Load on the other: it shows the new values at once.
- Instead of redoing the changes, show a dialog: "Keep this device's progress or the other one's?".
- Save automatically every 30 seconds and when the page is hidden (`visibilitychange`).

## In your game

Keep in the save what a player could keep in local storage: settings, cosmetics, quest flags. Anything with value (gold, items, ranking) must come from signed results, never from the save: see [Economy you can trust](/recipes/economy).
