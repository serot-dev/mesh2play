---
description: "A playable fight for two with rollback: how prediction hides the latency, and what the other player sees, at the delay you choose."
---
# Rollback duel (playable)

A tiny 2-player arena that shows **predict/rollback** netcode. You are blue; red is a bot on the other side of a simulated laggy network. Move with **WASD / arrows** or click on your screen to walk there (hold and drag to steer), attack with **Space** (on a phone: the left half of the screen is a joystick, plus the HIT button). Blue is 25% faster than red, so you can get away.

By default red is drawn **only as it really was**: from the inputs that have arrived, never guessed, so it never has to be corrected. It runs behind by the latency, which at a normal latency goes unnoticed; untick the box to see the guessed present instead. Your own fighter is always in the present.

<Demo src="/demos/duel.html" code="examples/browser/duel.ts" title="Rollback duel" :height="640" eager />

It starts at 40 ms one way, a typical link within the same continent; the label says what each value means (another continent is about 80–150 ms). The rules run at 60 ticks per second, like a fighting game, and each fighter is drawn between its last two positions; when a rollback corrects the opponent, its circle glides to the right place instead of jumping.

Three netcodes to compare at the same latency (the label says how long your own input waits), and when each one suits:

| Netcode | Your input waits | What you see | When it suits |
|---|---|---|---|
| **Delay only** (default) | a full round trip | Nothing is guessed, so nothing is corrected: both screens show the same thing, and a hit always matches what you saw. | Players in the same region (up to about 60 ms one way, where the wait stays under about 120 ms), and games where a little input lag does not matter: strategy, turns, cards, cooperative games. Classic lockstep, as in real-time strategy games. |
| Rollback + small delay | about the one-way latency, at most 50 ms (3 ticks) | You barely feel the wait; the opponent is guessed for less time, and rollback hides the rest. It adapts to the latency. | Fast games between distant players: fighting, sports, action. What modern fighting games do. |
| Rollback | nothing | You move at once; the opponent is guessed until its input arrives, and corrected when the guess was wrong. | When every frame of your own control counts and players are close; it corrects the most. |

**Show the opponent only as it really was** (on by default) draws the opponent from the inputs that have arrived, never guessed. With *delay only* it changes nothing, because nothing is guessed. With the two rollback modes it removes the corrections, but the opponent is drawn a little late while your fighter is in the present: a hit can come from an opponent that still looked out of range. Leave it on for games where a smooth picture matters more than exact contact (movement, racing ghosts, co-op); untick it for fighting games, where the guessed present is closer to the truth.

**Try this:** at 40 ms "delay only" looks the cleanest and the wait is hard to feel. Set 120 ms and then 300 ms: with "delay only" your own moves get heavy, while with the rollback modes blue still reacts at once. That is the point where rollback pays off.

Red is a bot that changes direction often, the hardest case to guess. In the [rollback concept example](/examples/concepts/rollback) two people play directly, player to player, and a real person changes direction less. Here every input goes through a relay (to it and back), so the guesses last a full round trip.

## How it is built

The game is a deterministic `RollbackSim` with integer positions (`examples/duel/game.ts`):

```ts
export class DuelSim implements RollbackSim<DuelState, number> {
  state = initialDuel();
  snapshot() { return structuredClone(this.state); }
  restore(s: DuelState) { this.state = structuredClone(s); }
  step(inputs: Readonly<Record<string, number>>) { /* move, attack, damage — integers only */ }
}
```

Each peer runs a `RollbackSession`; a tiny `InputRelay` confirms ticks:

```ts
const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
const sent = session.addLocalInput(buttons);       // instant on your screen
send(sent);                                        // to the relay
session.addConfirmedFrame(frame.tick, frame.inputs);
session.advance();                                 // rolls back + re-simulates when a guess was wrong
```

## Headless run

`npx tsx examples/duel/run.ts` plays a full match between two bots with 150 ms and 300 ms one-way latency and checks that both screens end bit-identical to the authoritative replay:

```
a: latency 150 ms · rollbacks 58 · re-simulated ticks 522 · stalls 0
b: latency 300 ms · rollbacks 54 · re-simulated ticks 648 · stalls 0
HP a=2 b=0 winner=a
Both screens identical to the authoritative replay: true
```

Build the browser page yourself with `npm run demo:build` (single self-contained HTML file).
