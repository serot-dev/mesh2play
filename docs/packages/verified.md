# @mesh2play/verified

Verified P2P: every player runs what it controls and sees it at once; nobody waits for anybody. The others are predicted exactly between their input changes, corrections are smoothed, and a player who drops keeps moving as an Echo. Part of the 0.5 architecture ([design](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.md)); this release has the `own` and `presence` kinds, and `shared`, `turns`, `doc` and `secret` follow.

```bash
npm i @mesh2play/verified
```

```ts
import { VerifiedWorld, own, presence } from '@mesh2play/verified';

type Runner = { x: number; v: number };
const runner = own<Runner, number>({
  idle: 0,
  spawn: () => ({ x: 0, v: 0 }),
  step: (r, dir) => ({ v: dir * 4, x: r.x + r.v }),       // pure and deterministic
  isInput: (v): v is number => v === -1 || v === 0 || v === 1,
});
const world = new VerifiedWorld({ me, links, things: { runner, cursor: presence<{ x: number }>() } });

world.move(1);        // mine: applied from the next tick
world.frame();        // from the game loop: runs the ticks due, never waits
for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
```

`links` is any of the library's links (`PeerLinks`, `Weave`): something with `broadcast` and `onMessage`, and `send` to reach one player (an action, an answer). Each update says whether it is `urgent` (a hit's result, a thing appearing) and which thing it updates (`key`): links that know who looks at whom may send the others less often (the open world does). `start` puts tick 0 at a time of a shared clock (the hub's), so every player's ticks line up; `spawn: false` is a spectator. `mesh2play`'s `joinWorld` sets all this up.

## How it works

- **Mine at once.** Each tick runs this player's `step` with its input; nothing waits for anyone.
- **The others, exact.** A player sends its state and input when the input changes (twice, a few ticks apart) and a full state every `keepalive` ticks. The others run the same `step` with that input, so between changes they see it exactly where it is, not a guess. Each screen estimates the others' clocks from what arrives, so devices need no shared clock.
- **Smoothed corrections.** When an input change arrives late, the difference between what was drawn and the new prediction fades out over `smooth` milliseconds (120 by default, on every number of the state) instead of jumping. `snap(from, to)` marks a jump to draw at once, such as a respawn.
- **Echoes.** A player not heard from for `silence` ms (600) keeps its last input for `hold` ticks, then `idle` (or what `echo()` decides from its `guide`). Its view says `echo: true`. Nobody else stops. After `dropAfter` (10 s) it is gone; `leave()` removes a player at once.
- **Actions on others.** `affect(player, name, data)` sends an action to another player's thing, to that player alone; its owner applies it with `affect` in its spec, and everyone sees the result in its next state. An action whose id was not made by its sender is ignored.
- **Shots fair to both.** The action carries the target's tick as the actor's screen showed it (`action.seen`), and its owner keeps the last `rewind` ms of its states (250): `ctx.at(action.seen)` is where it was when the shooter saw it, `undefined` if older than that. A hit is checked against that place, not against where the target is when the shot arrives.
- **Areas, and actions carried by others.** `affectArea(center, radius, name, data)` reaches every thing inside at this tick: each owner checks its own (`action.seen` is that tick), the caster's too. With `sign` and `verify` (this device's key; `mesh2play` passes them) an action carries its author and signature, so another player may carry it and nobody can forge it; one carried without a valid signature is ignored, and one carried twice is applied once.
- **Drawn in the past, if preferred.** `display: 'interpolate'` sends a state every 3 ticks and draws the others slightly behind, along a Catmull-Rom curve, the delay following the network's jitter (four standard deviations).

| `own` spec | |
|---|---|
| `spawn(owner, ctx)`, `step(state, input, ctx)`, `idle` | The thing, one tick of it, and "nothing pressed" |
| `affect(state, action, ctx)` | What another player did to it, applied by its owner; `ctx.at(tick)` is the thing a moment ago (`rewind`) |
| `position(state)` | Where it is: with it, a player out of any room is in the open world (`mesh2play`) |
| `far(state)` | What players far away in a crowd see of it: a few bytes, told by the neighbours |
| `eyes(state)` | What it sees with, for the others' `visibleTo`: a scope, a team; small, never its exact place |
| `visibleTo(state, viewer)` | Who may see it: `true`; `false` (nothing sent, gone from that screen at once); `'far'` (only `far`, at a rough place). `viewer`: `place` (rough), `spread`, `eyes`. See [What each player may see](/guide/open-world#what-each-player-may-see) |
| `echo(state, last, guide, ctx)` | A smarter Echo (optional) |
| `isState`, `isInput` | Checks for what arrives (recommended; anything else is ignored) |
| `display`, `smooth`, `snap` | How the others are drawn |

`ctx` has the `tick`, `dt` (seconds), the thing's `owner`, `random()` (the same numbers on every device) and the match's `config`.

| `VerifiedWorld` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value, kind?, name?)` | This player's input, and its aim for Echoes |
| `affect(player, action, data, kind?, thing?)` | An action on a player's thing; to this player's own, applied here at the next tick |
| `spawn(kind, name, state?)`, `despawn(kind, name)` | Other things this player runs for everybody (a bot), seen as `me/name` |
| `remove(player)` | Forgets a kicked player: its things go and nothing more from it is read |
| `forget(player)` | Stops showing a player out of sight: its things go, and come back with its next state |
| `mine(kind, name?)` | This player's own thing as it is now |
| `frame(now?)` | Runs the ticks due (at most `maxCatchUp`) and returns `{ ran, alpha }` |
| `view(kind)` | What to draw, by owner: `state`, `echo`, `tick`; and `last`, `lastTick`: the last state its owner sent, exact, to decide what every screen must agree on (who won) |
| `presence(kind)` | `set(value)` and `others` (latest value wins, `rate` per second at most) |
| `on('join' \| 'leave' \| 'affected' \| 'tick', fn)` | Players arriving and leaving; actions applied to this player's things; each tick it ran (to look at the others and react) |
| `stats()` | Players, Echoes, corrections, messages, round trips, and `waits: 0` |
| `leave()`, `dispose()` | Leave telling the others, or just stop |

## committeeSize

How many players compute a shared thing, from its importance: none for `ambient` (every screen computes it alike), one owner for `low`, and otherwise the smallest number with cheaters^k at or under the accepted risk (1 in 100 for `normal`, 1 in 1,000 for `high`, 1 in 100,000 for `critical`), at least 2 and at most the candidates.

```ts
import { committeeSize } from '@mesh2play/verified';
committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

[Full API →](/api/)
