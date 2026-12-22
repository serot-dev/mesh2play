# Drops and loot

Building blocks, combined as your design needs:

| Piece | Gives you |
|---|---|
| `DropTableSchema` + `rollDrops` (`@mesh2play/rules`) | loot tables as data, rolled deterministically |
| `Rng` / `sealedRng` | the same roll on every device, or a roll nobody can repeat |
| `grant` receipts | the drop becomes a real, owned item |
| `distributeLoot` + `lootGrants` (`@mesh2play/rules`) | who gets what in a group: personal, shared or both |

## 1. Loot tables as data

```ts
import { DropTableSchema, rollDrops } from '@mesh2play/rules';

const wolf = DropTableSchema.parse([
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { item: 'wolf_pelt', chance: 3500 },
  { chance: 200, oneOf: [{ item: 'jade_ring', weight: 3 }, { item: 'bone_necklace', weight: 1 }] },
]);
```

## 2. Roll it

**In a shared world (tribunal):** use the world's `Rng`, so every judge rolls the same thing and the result can be audited.

```ts
const drops = rollDrops(wolf, world.rng, player.luckBp);   // [{ item: 'gold', qty: 23 }, …]
```

**Personal loot (solo, boss chests):** use a sealed seed, so reloading or retrying gives the same result.

```ts
game.loot(`boss:${bossId}`);                                   // on pull: fetch the sealed seed early
// ... fight ...
const drops = rollDrops(bossTable, await game.loot(`boss:${bossId}`)); // on kill: answered from memory
void game.claimLoot(`boss:${bossId}`); // in the background: the next kill rolls again
```

The seed does not change until it is claimed, so fetching it at the pull costs nothing and keeps the network out of the kill.

## 3. Ground drops: who gets it?

The drop lives in the simulation (an entity on the floor). Picking it up is an input like any other; the tribunal decides who reached it first, deterministically. Then it emits one receipt:

```ts
const uid = `drop:${sector}:${tick}:${n}`;   // deterministic: the same drop can never be granted twice
batcher.add({ kind: 'grant', player: picker, data: { add: { gold: 23 }, items: [{ uid, kind: 'ring.jade', attrs: { quality: 2 } }] }, sector, tick, checkpoint, value: 50 }, now);
```

Valuable drops (`value ≥ auditAboveValue`) wait for an audit before they count.

## 4. Group loot: personal, shared or both

`distributeLoot` decides who gets what after a kill. Give it a `personal` table (each player rolls their own), a `shared` table (one roll for the group, each item to one player), or both.

```ts
import { DropTableSchema, distributeLoot, lootGrants } from '@mesh2play/rules';
import { seedFrom } from '@mesh2play/core';

const result = distributeLoot({
  id: `boss:${bossInstance}:${killTick}`,                   // unique forever (the boss instance, not just its type): item uids come from it
  seed: seedFrom(beaconValue, bossId, killTick),            // nobody knew it before the kill
  participants: raid.map((p) => ({ id: p.account, contribution: p.damage + p.healing, need: p.needs })),
  personal: DropTableSchema.parse([{ item: 'gold', chance: 10000, min: 200, max: 400 }]),          // everyone
  shared: DropTableSchema.parse([{ chance: 3000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }]), // one for the raid
  assign: 'contribution',  // or 'random', 'round-robin', 'need-greed', 'leader', 'last-hit', 'top', 'free'
  minShareBp: 300,         // at least 3% of the total contribution to get anything
});
for (const g of lootGrants(result, { currencies: ['gold'] }))
  batcher.add({ kind: 'grant', player: g.player, data: g.data, sector, tick: killTick, checkpoint, value: 50 }, now);
```

| You want | Use |
|---|---|
| Each player their own loot | `personal` |
| One object for the whole group | `shared` with one entry (`chance: 10000`) |
| Both (gold for all, one rare item for one) | `personal` + `shared` |
| Random owner | `assign: 'random'` (default) |
| More damage, better odds | `assign: 'contribution'` |
| Take turns between kills | `assign: 'round-robin'`, keep `result.cursor` for the next kill |
| Need before greed | `assign: 'need-greed'` and `need: ['crown']` per player |
| Raid leader hands it out | `assign: 'leader'`, `leader` |
| Only the killing blow | `assign: 'last-hit'`, `lastHit` (random if that player is not eligible) |
| Only the top contributor | `assign: 'top'` |
| Any condition of your game | `assign: (item, eligible, rng) => id`, `personal: (player) => table` |
| On the ground, reserved for its owner | `onGround: true` (personal items are also private) |
| First to pick it up | `assign: 'free'`: items in `result.ground`, your simulation decides |
| Split a pot of gold | `split: ['gold']` (equal parts, the remainder by lot) |
| No loot for players who did nothing | `minShareBp` |
| A roll nobody can repeat, per player | each participant's `seed` from `game.loot(boxId)` |

Every judge with the same plan gets the same result, whatever the order of the players. The uids are derived from `id`, so a retry or a host failover can never grant anything twice. The whole flow runs in `examples/raid` (`npx tsx examples/raid/run.ts`): a boss fought to the end by six players on different connections, kept by a committee whose leader crashes, and the loot reaches the hub exactly once.

## 5. On the ground: who sees it, who may pick it up

With `onGround: true` nothing is handed over: every item lands in `result.ground` as a `GroundDrop` with its `owner`. Personal items are `private`: only their owner sees them, so with a 50% chance about half the players see a drop and the other half see nothing. Shared items are seen by everyone and reserved for their owner (the killing blow with `assign: 'last-hit'`); with `assign: 'free'` they have no owner.

The authority (host or tribunal) uses three functions, and never trusts the client:

```ts
import { canSee, pickUpError, pickedUp } from '@mesh2play/rules';

const visible = drops.filter((d) => canSee(d, player));     // what to send this client: nothing else ever leaves
const error = pickUpError(drops.find((d) => d.uid === uid), player); // 'not_found' | 'reserved' | null
if (!error && near(player, drop)) award(pickedUp(drop, player)); // then lootGrants → a grant receipt
```

`pickUpError` answers `'not_found'` for someone else's private drop, exactly as for one that does not exist: item uids can be guessed, and a different answer would tell a cheater who got what. To free a reserved drop for everyone after a while, drop its `owner` in your simulation.

`examples/loot` runs it with four clients, one of them modified to cheat (it walks to anything, asks for the chest from afar, guesses the others' uids, picks twice):

<Shot src="/frames/loot-ground.png" alt="Left: what the authority has. Then each screen: every player sees only its own private drops (dashed) and the chest reserved for cai, who landed the killing blow. Below: everything picked up by its owner; the cheater got only its own gold">

**What you see:** a slime killed by cai. Top row, the moment after: what the authority has and what each of the four players sees. Bottom row, later: everything picked up.

**Legend:** dots, players (the one with a white ring is the owner of that screen); small squares, drops; the big square, the chest; yellow fill, gold. The colour of a drop says who may pick it up; a dashed border means it is private, only its owner sees it. *eve* is a modified client that cheats.

**Notice:** each screen shows only its own private drops, and the chest is reserved for cai, who landed the killing blow. In the bottom row everything was picked up by its owner: the cheater got only its own gold.

</Shot>

## 6. Your own conditions

`'last-hit'` and `'top'` are shortcuts. Any condition of your game works the same way: put what you need on the participants, and pass a function.

```ts
type Hero = { id: string; contribution: number; team?: string; usedKey?: boolean };

const result = distributeLoot<Hero>({
  id: `vault:${vaultId}:${tick}`, seed, participants: heroes, onGround: true,
  // Shared: the relic belongs to whoever opened the vault; everyone sees it, only they can take it.
  shared: relicTable,
  assign: (item, eligible, rng) => eligible.find((p) => p.usedKey)?.id, // undefined: free for anyone
  // Personal: a badge only for players in a team, nothing for those alone.
  personal: (p) => (p.team ? teamBadgeTable : undefined),
});
```

The function gets the eligible players sorted by id and a seeded `rng` for draws. It must be deterministic (no `Math.random`, no clock) so every judge gets the same answer, and it can only pick an eligible player. A shared drop that only happens under a condition ("only if the boss died in under 2 minutes") is simpler still: pass a different `shared` table.

## Variations

- **Barter afterwards**: players swap what they got with [trades](/recipes/trading) (item for item, item for gold, or several of each).
- **Pity timers / bad-luck protection**: keep a counter in the ledger (`kind: 'pity'`) or in an item's attrs and raise `luckBp`.
