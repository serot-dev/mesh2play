# Randomness

Pick the right source for each job:

| Need | Use | Why |
|---|---|---|
| Combat rolls, AI, procedural maps | `Rng` + `seedFrom` | The same sequence on every device, so they all agree |
| Loot that cannot be rerolled | `game.loot(boxId)` / `sealedRng` | Seed sealed by the hub per account and box |
| Who judges, drawn in private | `sortitionTicket` / `resolveSortition` (VRF) | Nobody knows who until they show their tickets |
| Public randomness nobody controls | `DrandVerifier` | League of Entropy beacon, verified offline |
| Cryptographic keys | `generateKeyPair` | OS randomness, never `Rng` |

## Deterministic dice

Inside a thing's rules, `ctx.random()` is already that: the same numbers for that thing and tick on every screen. For your own:

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, 'tick', tick));   // same seed → same rolls everywhere
const damage = rng.int(10, 20);
if (rng.chance(1500)) crit();                            // 15% (basis points)
const enemy = rng.pick(enemies);
```

`Math.random` is forbidden by the lint rules in simulation packages: one call would make two devices disagree. Keep the `Rng` state in your snapshot (`rng.getState()`), so rollback plays the same numbers again.

## Loot without rerolls

```ts
const rng = await game.loot(`boss:${bossId}`);   // same roll on every retry until claimed
const drop = rng.pick(dropTable);
await game.claimLoot(`boss:${bossId}`);           // taken: the next kill of this boss rolls again
```

Use **stable box ids** (`boss:7`, `chest:forest:17`, `daily:2026-11-25`), never something the client controls such as a tick or a timestamp: the hub seals one roll per box and only moves on after `claimLoot`, so renaming, reloading or refusing a bad roll gains nothing. Offline, the roll is chained into the attempt log; replaying the fight from a backup is detected on sync ([details](/guide/offline)).

## Drawing judges

```ts
const draw = { beacon: beaconValue, match: matchId, epoch };
const ticket = sortitionTicket(mySecretKey, myPublicKey, draw, myWeight);
// everyone shows its ticket; every device works out the same three:
const judges = resolveSortition(tickets, draw, 3, weightOf);
```

## Public randomness

```ts
const drand = new DrandVerifier();                 // quicknet: one value every 3 s
const res = await fetch(`https://api.drand.sh/${DRAND_QUICKNET.hash}/public/${drand.roundAt(Date.now())}`);
const randomness = drand.verify(await res.json()); // null if anyone tampered with it
```
