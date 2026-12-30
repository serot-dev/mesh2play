---
description: "Loot with Mesh2Play: tables as data, rolls nobody can repeat, a boss for a group, personal or shared, and what lies on the ground."
---
# Loot

Building blocks, combined as your design needs:

| Piece | Gives you |
|---|---|
| `DropTable` + `rollDrops` (`@mesh2play/core`) | loot tables as data, rolled deterministically |
| `Rng` / `sealedRng` | the same roll on every device, or a roll nobody can repeat |
| `distributeLoot` + `lootGrants` ([game kit](/examples/game-kit)) | who gets what in a group: personal, shared or both |
| `gives`, on a `shared` thing | the drop becomes a real item of its player, [signed by those that saw it](/guide/proof-of-play) and kept by the hub |

<Drawing name="loot" />

## 1. Loot tables as data

```ts
import { rollDrops, type DropTable } from '@mesh2play/core';

const wolf: DropTable = [
  { item: 'gold', chance: 7000, min: 10, max: 40 },
  { item: 'wolf_pelt', chance: 3500 },
  { chance: 200, oneOf: [{ item: 'jade_ring', weight: 3 }, { item: 'bone_necklace', weight: 1 }] },
];
```

## 2. Roll it

**Playing alone (a chest, a boss of your own):** with a seed the hub seals, so reloading or trying again gives the same.

```ts
game.loot(`boss:${bossId}`);                                   // on pull: fetch the sealed seed early
// ... fight ...
const drops = rollDrops(bossTable, await game.loot(`boss:${bossId}`)); // on kill: answered from memory
void game.claimLoot(`boss:${bossId}`); // in the background: the next kill rolls again
```

The seed does not change until it is claimed, so fetching it at the pull costs nothing and keeps the network out of the kill.

**Playing together:** inside the thing's rules, with numbers that are the same on every screen: `ctx.random()`, or `new Rng(seedFrom(…))`.

```ts
const drops = rollDrops(wolf, new Rng(seedFrom('wolf', wolfId, fight)));   // [{ item: 'gold', qty: 23 }, …]
```

Everybody could work that roll out, so a modified client can know it a moment before. For a prize where that matters, give each player its sealed seed (`seed` of each participant, below).

## 3. Give it: a boss for a group

The boss is a [shared thing](/guide/things#shared-things-everybody-s): the players there keep it, whoever leaves. `gives` says what the tick that kills it gives, and the hub keeps it once.

```ts
import { seedFrom } from '@mesh2play/core';
import { type DropTable } from '@mesh2play/core';
import { distributeLoot, lootGrants } from './game-kit';
import { shared } from 'mesh2play';

type Boss = { fight: number; hp: number; damage: Record<string, number> };

const forEach: DropTable = [{ item: 'gold', chance: 10000, min: 200, max: 400 }];                                  // everyone
const forOne: DropTable = [{ chance: 3000, oneOf: [{ item: 'crown', weight: 1 }, { item: 'cape', weight: 3 }] }];  // one for the group

const boss = shared<Boss, null>({
  importance: 'high',
  spawn: () => ({ fight: 1, hp: 5000, damage: {} }),
  step: (b, _actions, _near, ctx) => {
    let hp = b.hp;
    const damage = { ...b.damage };
    for (const [player, n] of ctx.added) if (hp > 0) {      // each player's hits, exact
      hp = Math.max(0, hp - n);
      damage[player] = (damage[player] ?? 0) + n;
    }
    return { ...b, hp, damage };
  },
  gives: (before, after) => {
    if (before.hp <= 0 || after.hp > 0) return [];          // only the tick that kills it
    const loot = distributeLoot({
      id: `boss-7:${after.fight}`,                          // unique for good: nothing is given twice
      seed: seedFrom('boss-7', after.fight),
      participants: Object.entries(after.damage).map(([id, contribution]) => ({ id, contribution })),
      personal: forEach,
      shared: forOne,
      assign: 'contribution',  // or 'random', 'round-robin', 'need-greed', 'leader', 'last-hit', 'top', 'free'
      minShareBp: 300,         // at least 3% of the damage to get anything
    });
    return lootGrants(loot, { currencies: ['gold'] })
      .map((g) => ({ id: `boss-7:${after.fight}:${g.player}`, player: g.player, ...g.data }));
  },
});
```

Each player hits with `raid.add(damage)`. Every member of the committee works out the same loot whatever the order of the players, so a leader that leaves right after the kill changes nothing: the next one sends the same receipts, and the hub keeps each once. How much a committee may give an hour is yours to say ([who may sign, and how much](/guide/proof-of-play#who-may-sign-and-how-much)).

## 4. Personal, shared or both

`distributeLoot` decides who gets what. Give it a `personal` table (each player rolls their own), a `shared` table (one roll for the group, each item to one player), or both.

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
| First to pick it up | `assign: 'free'`: items in `result.ground`, the thing's rules decide |
| Split a pot of gold | `split: ['gold']` (equal parts, the remainder by lot) |
| No loot for players who did nothing | `minShareBp` |
| A roll nobody can repeat, per player | each participant's `seed` from `game.loot(boxId)` |

`examples/raid` (`npx tsx examples/raid/run.ts`) does it at the other end of the scale: a boss fought to the end by six players on different connections, its leader crashing, and three judges of yours that work out the loot and sign it.

## 5. On the ground: who may pick it up

With `onGround: true` nothing is handed over: every item lands in `result.ground` as a `GroundDrop`. A personal one is its owner's and `private`; a shared one is seen by all and reserved for its owner (the killing blow, with `assign: 'last-hit'`), or anybody's with `assign: 'free'`. Keep them in the thing's state, and let its rules say who takes what:

```ts
import { distributeLoot, lootGrants, pickUpError, pickedUp, type GroundDrop, type LootAward } from './game-kit';

type Boss = { hp: number; ground: GroundDrop[]; taken: LootAward[] /* … */ };

// step: a player asked for one with raid.attempt('pick', uid)
for (const a of actions) {
  const drop = ground.find((d) => d.uid === a.data);
  if (pickUpError(drop, a.by)) ctx.refuse(a);                // not there, already taken, or somebody else's
  else {
    taken = [...taken, pickedUp(drop!, a.by)];
    ground = ground.filter((d) => d !== drop);
  }
}

// gives: what was picked up this tick
gives: (before, after) => after.taken.slice(before.taken.length).map((t) => ({
  id: t.uid, player: t.player, ...lootGrants({ awards: [t] }, { currencies: ['gold'] })[0]!.data,
})),
```

Two players that reach for the same item at once hear `confirmed` and `conflict` ([attempts](/guide/things#what-players-do-to-it)). To free a reserved drop for everyone after a while, take its `owner` off in `step`.

`canSee(drop, player)` says which drops a screen should draw. It is only that: a shared thing's state is on every device that follows it, so a modified client can read what fell for another. It cannot take it. When not even that may be seen, a server of yours sends each player only what `canSee` says; `examples/loot` runs that with four clients, one of them modified to cheat (it walks to anything, asks for the chest from afar, guesses the others' uids, picks twice):

<Shot src="/frames/loot-ground.png" alt="Left: what the server has. Then each screen: every player sees only its own private drops (dashed) and the chest reserved for cai, who landed the killing blow. Below: everything picked up by its owner; the cheater got only its own gold">

**What you see:** a slime killed by cai. Top row, the moment after: what the server has and what each of the four players sees. Bottom row, later: everything picked up.

**Legend:** dots, players (the one with a white ring is the owner of that screen); small squares, drops; the big square, the chest; yellow fill, gold. The colour of a drop says who may pick it up; a dashed border means it is private, only its owner sees it. *eve* is a modified client that cheats.

**Notice:** each screen shows only its own private drops, and the chest is reserved for cai, who landed the killing blow. In the bottom row everything was picked up by its owner: the cheater got only its own gold.

</Shot>

## 6. Your own conditions

`'last-hit'` and `'top'` are shortcuts. Any condition of your game works the same way: put what you need on the participants, and pass a function.

```ts
type Hero = { id: string; contribution: number; team?: string; usedKey?: boolean };

const result = distributeLoot<Hero>({
  id: `vault:${vaultId}:${opened}`, seed, participants: heroes, onGround: true,
  // Shared: the relic belongs to whoever opened the vault; everyone sees it, only they can take it.
  shared: relicTable,
  assign: (item, eligible, rng) => eligible.find((p) => p.usedKey)?.id, // undefined: free for anyone
  // Personal: a badge only for players in a team, nothing for those alone.
  personal: (p) => (p.team ? teamBadgeTable : undefined),
});
```

The function gets the eligible players sorted by id and a seeded `rng` for draws. It must be deterministic (no `Math.random`, no clock) so every member of the committee gets the same answer, and it can only pick an eligible player. A shared drop that only happens under a condition ("only if the boss died in under 2 minutes") is simpler still: pass a different `shared` table.

## Variations

- **Barter afterwards**: players swap what they got with [trades](/guide/trading) (item for item, item for gold, or several of each).
- **Pity timers / bad-luck protection**: keep a counter in the ledger (`kind: 'pity'`) or in an item's attrs and raise `luckBp`.

## Try it

<Demo src="/demos/concepts/loot.html" title="Two reach for one chest" code="examples/concepts/loot/main.ts" />

## If something fails, and what next

- The console says that the hub refused a gift: [who may sign, and how much](/guide/proof-of-play#who-may-sign-and-how-much).
- Next: [economy](/guide/economy), [trading](/guide/trading).
