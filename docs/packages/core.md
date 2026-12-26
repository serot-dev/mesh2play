# @mesh2play/core

Deterministic building blocks used by every other package. No dependencies.

```bash
npm i @mesh2play/core
```

`VERSION` is the release these packages belong to (`'0.5.0'`); `mesh2play` exports it too, and the PHP hub has it as `App::VERSION`. Show it in a settings screen or send it with a bug report.

```ts
import { VERSION } from '@mesh2play/core';
console.log(`Mesh2Play ${VERSION}`);
```

## Rng: seeded randomness

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(1234);
rng.int(1, 6);            // integer in [1, 6], unbiased
rng.chance(2500);         // 25% (basis points)
rng.pick(['a', 'b']);     // random element
rng.shuffle(list);        // shuffled copy
const child = rng.fork('monster', 42);   // independent stream

const state = rng.getState();            // save
const copy = Rng.fromState(state);       // restore
```

| Method | Returns |
|---|---|
| `next()` | unsigned 32-bit integer |
| `int(min, max)` | uniform integer, both ends included |
| `chance(bp)` | `true` with probability `bp/10000` |
| `float()` | number in [0,1) — avoid in rules |
| `fork(...label)` | child generator; the parent is not advanced |

`seedFrom(...parts)` mixes numbers and strings into a 32-bit seed. Type and order matter.

## Integer math

```ts
import { BP, applyBp, clamp, floorDiv, isqrt, ipow, lerpBp } from '@mesh2play/core';
applyBp(200, 1500);   // 30 (15% of 200)
isqrt(99);            // 9
lerpBp(0, 100, 2500); // 25
```

## FixedLoop: fixed-step loop

```ts
import { FixedLoop, runLoop } from '@mesh2play/core';

const loop = new FixedLoop((tick) => world.step(), { tickRate: 20, maxCatchUp: 10 });
const stop = runLoop(loop);                     // server (setTimeout)
runLoop(loop, requestAnimationFrame);           // browser
loop.alpha;                                     // 0..1 towards the next tick (interpolation)
```

`advance(ms)` can also be called by hand — handy in tests.

## EventBus

```ts
type Events = { death: { victim: number; killer: number } };
const bus = new EventBus<Events>();
const off = bus.on('death', (e) => log(e.killer));
bus.once('death', ...);
bus.emit('death', { victim: 2, killer: 1 });
off();
```

## State hashing

```ts
import { canonicalJson, hashState } from '@mesh2play/core';
canonicalJson({ b: 1, a: 2 }); // '{"a":2,"b":1}' (sorted keys)
hashState(world.snapshot());   // 32-bit FNV-1a fingerprint
```

For cryptographic fingerprints use `hashValue` from [`@mesh2play/proof`](/packages/proof).

## What several devices run together

`plain(value)` gives a value as every device gets it (as after a trip through JSON), frozen all the way down, and throws saying where for what JSON cannot carry (`NaN`, a `Map`, an object inside itself). `dmath` has `sin`, `cos`, `tan`, `asin`, `acos`, `atan`, `atan2`, `exp`, `log`, `pow` and `hypot` with the same digits in every browser, which `Math` does not promise. See [Determinism](/guide/determinism#the-same-digits-in-every-browser).

```ts
import { dmath, plain } from '@mesh2play/core';

const s = plain({ hp: 100, at: { x: 0, y: -0 }, target: undefined }); // { hp: 100, at: { x: 0, y: 0 } }, frozen
plain({ hp: 0 / 0 });                                                 // TypeError: state.hp is NaN
dmath.sin(0.5);                                                       // the same on every device
```

## Choosing without asking: rendezvous and two choices

Every device gets the same answer from the same list, without asking anyone. `rendezvous(key, candidates, k, id, weight?)` gives the `k` best candidates for a key; removing one only moves what it had, spread over the rest, and a candidate with twice the `weight` gets about twice the keys. `twoChoices(candidates, load, rng)` takes the less loaded of two drawn at random, which keeps the busiest one far less busy than picking one at random. `rendezvousScore(key, id)` is the 32-bit score behind them (`pickEdge` in the hub uses it).

```ts
import { Rng, rendezvous, twoChoices } from '@mesh2play/core';

const players = [{ id: 'ana', cap: 3 }, { id: 'ben', cap: 1 }];
const [owner] = rendezvous('boss-1', players, 1, (p) => p.id, (p) => p.cap);
const relay = twoChoices(players, (p) => load(p.id), new Rng(42));
```

## HybridClock: who did it first

A reading close to the wall clock that still orders events by cause, so two screens agree on which of two actions came first even when their clocks disagree. `now()` reads it for a local event, `receive(reading)` takes in another device's, and `HybridClock.compare(a, b)` orders two readings (the device breaks ties).

```ts
import { HybridClock } from '@mesh2play/core';

const clock = new HybridClock(myId);
const at = clock.now();            // send it with an action
clock.receive(theirs);             // when one arrives
HybridClock.compare(at, theirs);   // < 0: mine came first
```

## Bytes as text

`toHex` and `fromHex`, `toBase64` and `fromBase64`, and `toBase64Url` (URL-safe, without padding). `fromBase64` reads both forms, with or without padding; strings are encoded as UTF-8; large inputs are fine. Every package uses these, so there is one implementation.

```ts
import { fromBase64, toBase64Url, toHex } from '@mesh2play/core';

toHex(new Uint8Array([0, 255]));           // '00ff'
const token = toBase64Url('{"sub":"ana"}');
new TextDecoder().decode(fromBase64(token)); // '{"sub":"ana"}'
```

## Other helpers

| Export | What it is for |
|---|---|
| `assertInt(v, name?)` | Throws if a value is not a safe integer; handy in debug builds to catch floats in the simulation. |
| `fnv1a(text)` | Fast 32-bit hash of a string (not cryptographic): bucketing, cache keys. |
| `engineMark()` | Eight characters that say how this browser's `Math` rounds where engines differ: two devices with the same mark get the same from the same step, whatever it uses. Committees go by it before they find a leader at fault. |
| `VERSION` | Library version, e.g. to show it in a debug panel. |

[Full API →](/api/)
