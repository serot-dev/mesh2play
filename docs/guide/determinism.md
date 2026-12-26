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
| `Math.pow`, `Math.sin`, `Math.atan2`… | `dmath` ([below](#the-same-digits-in-every-browser)); in rules with whole numbers, tables (`ExpTable`), `isqrt`, `ipow` |
| Iterating unordered external data | ECS components (stable insertion order) or sorted keys |
| Network or disk calls inside a system | inputs that arrive as actions |
| Changing the state your `step` gets, or keeping a `Map`, a `Date`, `NaN` in it | a new state of plain values (`{ ...s, hp: s.hp - 5 }`) |

The project's lint forbids `Math.random` in simulation packages.

## The same digits in every browser

`+ − × ÷` and `Math.sqrt` give the same digits everywhere. `Math.sin`, `cos`, `tan`, `atan2`, `exp`, `log`, `pow` and `hypot` do not have to: JavaScript leaves the last digits to each browser, so two honest players running the same step can end with two different states. `dmath` has the same functions, the same on every device:

```ts
import { dmath } from '@mesh2play/core';

const at = { x: s.x + dmath.cos(s.dir) * s.speed, y: s.y + dmath.sin(s.dir) * s.speed };
const dir = dmath.atan2(target.y - s.y, target.x - s.x);
```

Use it in every `step` (an own thing's, a shared one's). If a shared thing's step uses `Math.sin` all the same, players on different engines will not agree on it now and then: the committee takes the state of most of them and goes on, and nobody is blamed (each member says which engine it has, `engineMark()`).

## The state is plain, and nobody changes it

What a shared thing's `spawn` and `step` give goes through `plain`: plain JSON values, frozen. So a slip that would make two screens differ in silence is said at once, in the developer's console, with where it is: `state.boss.hp is NaN`, `Cannot assign to read only property 'hp'`. The tick it happens in changes nothing, on every screen alike, and the thing goes on. An action that makes the step throw runs for nobody, and the others' run: nobody can stop a boss by sending it nonsense.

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
