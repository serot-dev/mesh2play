# Rollback duel (playable)

A tiny 2-player arena that shows **predict/rollback** netcode. You are blue; red is a bot on the other side of a simulated laggy network. Move with **WASD / arrows**, attack with **Space** (on a phone: the left half of the screen is a joystick, plus the HIT button).

<Demo src="/demos/duel.html" code="examples/browser/duel.ts" title="Rollback duel" :height="640" eager />

It starts at 40 ms one way, a typical link within the same continent; the label says what each value means (another continent is about 80–150 ms). The rules run at 20 ticks per second and each fighter is drawn between its last two positions, so the motion stays smooth; when a rollback corrects the opponent, its circle glides to the right place instead of jumping.

**Try this:** set latency to 300 ms. With rollback on, blue still reacts instantly on your screen and red's screen corrects itself. Turn rollback off: you now wait a full round trip before your own character moves — that is classic delay-based netcode.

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
