# Rollback duel (playable)

A tiny 2-player arena that shows **predict/rollback** netcode. You are blue; red is a bot on the other side of a simulated laggy network. Move with **WASD / arrows** or click on your screen to walk there (hold and drag to steer), attack with **Space** (on a phone: the left half of the screen is a joystick, plus the HIT button). Blue is 25% faster than red, so you can get away.

By default red is drawn **only as it really was**: from the inputs that have arrived, never guessed, so it never has to be corrected. It runs behind by the latency, which at a normal latency goes unnoticed; untick the box to see the guessed present instead. Your own fighter is always in the present.

<Demo src="/demos/duel.html" code="examples/browser/duel.ts" title="Rollback duel" :height="640" eager />

It starts at 40 ms one way, a typical link within the same continent; the label says what each value means (another continent is about 80–150 ms). The rules run at 60 ticks per second, like a fighting game, and each fighter is drawn between its last two positions; when a rollback corrects the opponent, its circle glides to the right place instead of jumping.

Three netcodes to compare at the same latency (the label says how long your own input waits):

| Netcode | Your input waits | What you see |
|---|---|---|
| Rollback | nothing | You move at once; the opponent is guessed until its input arrives, and corrected when the guess was wrong. |
| **Rollback + small delay** (default) | about the one-way latency, at most 50 ms (3 ticks) | What fighting games do (GGPO, Street Fighter 6): a delay too short to feel removes most guesses, and rollback hides the rest. It adapts to the latency. |
| Delay only | a full round trip | Nothing is guessed, so nothing is corrected, but at 300 ms your own character answers more than half a second late. |

**Try this:** at 40 ms the three look alike, and "delay only" already feels slightly heavy. Set 300 ms: with rollback blue still reacts at once on your screen; with "delay only" you feel the wait.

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
