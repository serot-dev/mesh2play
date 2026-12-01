---
description: "The hello world of online games with Mesh2Play: two players connect peer to peer through the hub and see each other move."
---

# Move a player and see it on another screen

The hello world of an online game: each player moves its own character and sees the other one move. The hub only introduces the players; positions go straight from one to the other.

<Demo src="/demos/concepts/move.html" code="examples/concepts/move/main.ts" title="Move a player and see it on another screen" :height="470" />

## What it shows

- **Connecting** in three lines: join a room on the hub, get who is in it, connect directly to them (`HubSignaler` + `PeerLinks`).
- **Sending** your position to everyone 15 times a second with `reliable: false`: like UDP, a lost packet is not resent, the next one replaces it.
- **Checking** what arrives (`isPos`) before using it: another player can send anything.
- **Showing the others the way shooters and MMOs do** (`InterpolationBuffer`): each one is drawn 130 ms in the past, between two positions that really arrived, so it never jumps and never guesses; if an update is late or lost it keeps moving for up to 150 ms (`extrapolateMs`) instead of freezing. Try it with the packet loss slider.
- **Input like a game**: keys are tracked while held (no waiting for key repeat), two at once go diagonally; click, or hold and drag, to walk somewhere.

## The code

The top of the file is the connection. `links.onMessage` puts each position that arrives in that player's `InterpolationBuffer`, `links.broadcast` sends ours, and `draw` paints everything 60 times a second, the others where their buffer says.

<<< @/../examples/concepts/move/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/move.html`.

## Try it yourself

- Change `1000 / 15` to `1000 / 5`: five updates a second. Raise the delay to about two of them (`400`) and it is smooth again, only later.
- Set `extrapolateMs: 0` and raise the packet loss to 60%: the other player freezes for a moment now and then. Then set the delay to `0` (`new InterpolationBuffer(0, …)`): every lost packet shows.
- Send `{ reliable: true }`: on a bad network a lost position would now hold back the ones after it.

## In your game

Replace `p.game` with your own `Mesh2Play` instance and `p.room` with your match or room name: the rest is the same. This is enough for casual games where players trust each other; for competitive games use [rollback](/examples/concepts/rollback) (only inputs travel and every screen computes the same result) or a host that validates.
