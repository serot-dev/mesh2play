# @mesh2play/core

Deterministic building blocks used by every other package. No dependencies.

```bash
npm i @mesh2play/core
```

`VERSION` is the release these packages belong to (`'0.3.0'`); the SDK exports it too, and the PHP hub has it as `App::VERSION`. Show it in a settings screen or send it with a bug report.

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

For cryptographic fingerprints use `hashValue` from [`@mesh2play/trust`](/packages/trust).

## Other helpers

| Export | What it is for |
|---|---|
| `assertInt(v, name?)` | Throws if a value is not a safe integer; handy in debug builds to catch floats in the simulation. |
| `fnv1a(text)` | Fast 32-bit hash of a string (not cryptographic): bucketing, cache keys. |
| `VERSION` | Library version, e.g. to show it in a debug panel. |

[Full API →](/api/)
