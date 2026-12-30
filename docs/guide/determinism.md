---
description: "Write rules that give the same on every device: determinism, the same maths in every browser, whole numbers, and dice nobody can rig."
---
# Determinism and chance

A simulation is **deterministic** when, from the same state and the same inputs, it produces exactly the same result on any machine.

It is the foundation of everything advanced in Mesh2Play:

- **Rollback** — re-simulate a few ticks with corrected inputs and land on the right state.
- **Audits** — a third party replays a chunk and checks the result.
- **Committees and judges** — several players run the same shared thing and compare a 32-byte fingerprint.
- **Replays and debugging** — with the initial state and the inputs, any bug reproduces every time.

<Drawing name="determinism" />

## The rules

| ❌ Do not use | ✅ Use |
|---|---|
| `Math.random()` | `world.rng` / `Rng` from `@mesh2play/core` |
| `Date.now()` inside the simulation | the `tick` number |
| Floats in rules (`hp * 1.15`) | integers and basis points: `applyBp(hp, 11500)` |
| `Math.pow`, `Math.sin`, `Math.atan2`… | `dmath` ([below](#the-same-digits-in-every-browser)); in rules with whole numbers, tables (`ExpTable`), `isqrt` |
| Iterating unordered external data | a `Map` filled in the same order everywhere, or sorted keys |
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

## Chance

Pick the right source for each job:

| Need | Use | Why |
|---|---|---|
| Combat rolls, AI, procedural maps | `Rng` + `seedFrom` | The same sequence on every device, so they all agree |
| Loot that cannot be rerolled | `game.loot(boxId)` / `sealedRng` | Seed sealed by the hub per account and box |
| Who judges, drawn in private | `sortitionTicket` / `resolveSortition` (VRF) | Nobody knows who until they show their tickets |
| Public randomness nobody controls | `DrandVerifier` | League of Entropy beacon, verified offline |
| Cryptographic keys | `generateKeyPair` | OS randomness, never `Rng` |

### Deterministic dice

Inside a thing's rules, `ctx.random()` is already that: the same numbers for that thing and tick on every screen. For your own:

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, 'tick', tick));   // same seed → same rolls everywhere
const damage = rng.int(10, 20);
if (rng.chance(1500)) crit();                            // 15% (basis points)
const enemy = rng.pick(enemies);
```

`Math.random` is forbidden by the lint rules in simulation packages: one call would make two devices disagree. Keep the `Rng` state in your snapshot (`rng.getState()`), so rollback plays the same numbers again.

### Loot without rerolls

```ts
const rng = await game.loot(`boss:${bossId}`);   // same roll on every retry until claimed
const drop = rng.pick(dropTable);
await game.claimLoot(`boss:${bossId}`);           // taken: the next kill of this boss rolls again
```

Use **stable box ids** (`boss:7`, `chest:forest:17`, `daily:2026-11-25`), never something the client controls such as a tick or a timestamp: the hub seals one roll per box and only moves on after `claimLoot`, so renaming, reloading or refusing a bad roll gains nothing. Offline, the roll is chained into the attempt log; replaying the fight from a backup is detected on sync ([details](/guide/offline)).

### Drawing judges

```ts
const draw = { beacon: beaconValue, match: matchId, epoch };
const ticket = sortitionTicket(mySecretKey, myPublicKey, draw, myWeight);
// everyone shows its ticket; every device works out the same three:
const judges = resolveSortition(tickets, draw, 3, weightOf);
```

### Public randomness

```ts
const drand = new DrandVerifier();                 // quicknet: one value every 3 s
const res = await fetch(`https://api.drand.sh/${DRAND_QUICKNET.hash}/public/${drand.roundAt(Date.now())}`);
const randomness = drand.verify(await res.json()); // null if anyone tampered with it
```

## Test it

```ts
const a = createSim(seed), b = createSim(seed);
for (let i = 0; i < 1000; i++) { a.step(); b.step(); }
expect(a.hash()).toBe(b.hash());
```

Add a test like this to your game. If it ever fails, something non-deterministic slipped in.

In a live match, `Netplay` checks it for you: every 60 ticks the peers compare a hash of the settled state, and `onDesync(tick, player)` fires if a screen has drifted. The drifted screen then takes the state of the largest group of equal screens and rolls forward from it (`onResync`), so play goes on; still log it and fix the cause, since it will drift again.

## Go on

Now you know how it works. [Rooms and matchmaking](/guide/rooms) is the first piece to build with.
