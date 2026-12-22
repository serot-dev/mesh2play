# Determinism

A simulation is **deterministic** when, from the same state and the same inputs, it produces exactly the same result on any machine.

It is the foundation of everything advanced in Mesh2Play:

- **Rollback** — re-simulate a few ticks with corrected inputs and land on the right state.
- **Audits** — a third party replays a chunk and checks the result.
- **Committees and tribunals** — several players run the same shared thing and compare a 32-byte fingerprint.
- **Replays and debugging** — with the initial state and the inputs, any bug reproduces every time.

## The rules

| ❌ Do not use | ✅ Use |
|---|---|
| `Math.random()` | `world.rng` / `Rng` from `@mesh2play/core` |
| `Date.now()` inside the simulation | the `tick` number |
| Floats in rules (`hp * 1.15`) | integers and basis points: `applyBp(hp, 11500)` |
| `Math.pow`, `Math.sin`… in rules | precomputed tables (`ExpTable`), `isqrt`, `ipow` |
| Iterating unordered external data | ECS components (stable insertion order) or sorted keys |
| Network or disk calls inside a system | inputs that arrive as actions |

The project's lint forbids `Math.random` in simulation packages.

## Basis points

Percentages are expressed in **basis points** (bp): `10000 = 100%`.

```ts
import { applyBp } from '@mesh2play/core';
applyBp(250, 1500);   // 15% of 250 = 37 (rounded down)
rng.chance(250);      // 2.5% chance
```

## Seeded and sealed randomness

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(1234);
rng.int(1, 6);                                              // unbiased integer
const lootRng = new Rng(seedFrom(beaconValue, monsterId, tick)); // "sealed" randomness
```

If one of the parts is a [beacon](/packages/trust#sealed-randomness-beacon) value that was not published yet, nobody can predict the outcome.

## Test it

```ts
const a = createSim(seed), b = createSim(seed);
for (let i = 0; i < 1000; i++) { a.step(); b.step(); }
expect(a.hash()).toBe(b.hash());
```

Add a test like this to your game. If it ever fails, something non-deterministic slipped in.

In a live match, `Netplay` checks it for you: every 60 ticks the peers compare a hash of the settled state, and `onDesync(tick, player)` fires if a screen has drifted. The drifted screen then takes the state of the largest group of equal screens and rolls forward from it (`onResync`), so play goes on; still log it and fix the cause, since it will drift again.
