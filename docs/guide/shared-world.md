---
description: "What lasts and is shared with Mesh2Play: a map built by everybody, a document, a house with its furniture, upgrades."
---
# Keep and share a space

What the world keeps between sessions and shares between players: the blocks of a voxel map, a town's buildings, the properties of an open-world city, the state of a siege. The hub stores it as **shared data**: small values (≤ 64 KB) by `space` and `key`, each with a version.

<Drawing name="kept" />

For an app it is where the document, the board or the room's layout is kept: [the task board](/guide/board#keeping-it) does it in ten lines.

## Who may write

| Space | Who writes | Example |
|---|---|---|
| `player:<your account id>` (and `player:<id>:…`) | that player, and servers you trust (`/admin/trust`); never another player, however much standing it has | your plot, your base, your house's layout |
| anything else | accounts with standing: your own servers, judges | the town, the overworld, a dungeon's state |

Anyone signed in can read. Every write carries the version it replaces, so two writers never overwrite each other: on `409 conflict`, read again and retry. A player's own spaces hold at most 1,000 keys and 4 MiB in all (`409 limit_reached` beyond), whoever writes them; other spaces hold up to 100,000 keys of 64 KB each, and only accounts with standing write them, so choose `judgeMinReputation` with that in mind and ban anyone who abuses it.

```ts
const cur = await game.hub!.sharedGet('town:oakvale', 'gate');            // { version: 0, data: null } if new
await game.hub!.sharedPut('town:oakvale', 'gate', cur.version, { open: true });

let after = '';                                                           // load a whole space, 100 keys at a time
for (;;) {
  const page = await game.hub!.sharedList('town:oakvale', after);
  for (const e of page.entries) apply(e.key, (await game.hub!.sharedGet('town:oakvale', e.key)).data);
  if (page.entries.length < 100) break;
  after = page.cursor;
}
```

Keys are ordered byte by byte in both hubs (`A` before `a`), so the same listing comes back everywhere.

## Blocks: VoxelWorld

For a block world, `VoxelWorld` (of the [game kit](/examples/game-kit)) keeps blocks in chunks of 16³, tells you which chunks changed, and packs a chunk into a few hundred bytes for shared data:

```ts
import { VoxelWorld, chunksAround } from './game-kit';

const world = new VoxelWorld();
world.set(10, 64, -3, STONE);                         // blocks are numbers 0–65535 (0 = air)
for (const key of world.takeDirty()) {                // only what changed
  const cur = await game.hub!.sharedGet('world:overworld', key);
  await game.hub!.sharedPut('world:overworld', key, cur.version, world.encode(key));
}
for (const key of chunksAround(me.x, me.y, me.z, 4)) { /* load the nearest chunks first */ }
```

`decode()` refuses a chunk that does not fill exactly 4096 valid blocks. While players are together, keep each area's changes as a [shared thing](/guide/things#shared-things-everybody-s) (its rules check who may place what); shared data is what stays when everyone has left.

`examples/voxels` builds a small town: a player builds a house on her own plot, your server places the town wall, and a player who arrives later loads both and sees exactly the same. The player without standing is refused when it tries to write the town or her plot:

<Shot src="/frames/voxels-build.png" alt="Top view of each screen: the house (roof in red) on ana's plot and the town wall (grey). What ben loads later is identical">

**What you see:** a small voxel town seen from above, on three screens.

**Legend:** red blocks, the roof of the house ana built on her own plot; grey blocks, the town wall placed by the server.

**Notice:** the third panel, what ben loads when he arrives later, is identical to what was built: the shared data kept the town after everyone left.

</Shot>

## Building, housing and upgrades

One generic model covers every "put things into/onto other things" mechanic: an **item can contain other items**. Mesh2Play does not decide what a house, a car or a base is — your game does. The hub only guarantees ownership, locking and atomicity.

| Your game | Container | Entries |
|---|---|---|
| Housing / decoration | `house.plot` | furniture with `x`, `y`, `rot` |
| Base building, tunnels, voxel builds | `base.claim` | blocks/segments with `x`, `y`, `z` |
| Car tuning / mount gear / weapon mods | `vehicle.car`, `mount.horse` | parts in named `slot`s (`engine`, `saddle`) |
| Storage | `chest` | items, no coordinates |
| Shop window, trophy wall, aquarium… | anything | anything |

### Put items in a container

```ts
const v = await hub.contents(carUid);                       // { version: 0, entries: [] }
await hub.setContents(carUid, v.version, [
  { uid: engineUid, slot: 'engine' },
  { uid: wheelsUid, slot: 'wheels' },
]);
await hub.setContents(houseUid, 0, [{ uid: sofaUid, x: 2, y: 3, rot: 90 }]);
await hub.setContents(baseUid, 0, [{ uid: tunnel1, x: 10, y: -2, z: -1 }, { uid: tunnel2, x: 11, y: -2, z: -1 }]);
```

Rules enforced by the hub:

- Only the owner changes a container, and only with items they own; `version` stops two devices overwriting each other.
- Contained items are locked (`in:<container>`): they cannot be sold or traded while installed. Remove them to free them.
- A container with contents cannot be sold or traded until emptied (no "selling a house with someone's sofa inside").
- `slot` names are unique per container; which slots exist (`engine`, `wheels`…) is your game's rule.
- Up to 500 entries; coordinates are integers in your units; `rot` 0–359.

Anyone can read a container (`hub.contents(uid)`), so visiting a house or inspecting a rival's car needs nothing else.

### Upgrades: change an item's attributes

Levelling a mount, tuning an engine, repairing a weapon or enchanting armour is a `modify` receipt signed by a machine of yours (a [judge](/guide/proof-of-play#judges)): it changes what a player has, so the players themselves cannot sign it.

```ts
{ kind: 'modify', player: accountId, data: { items: [{ uid: engineUid, attrs: { level: 3, tuned: true, broken: null } }] }, … }
// merge: new keys added, existing replaced, null removes a key; all-or-nothing
```

Installed parts (`in:<container>`) can be upgraded; items in a trade or on the market cannot (the other side agreed to what they saw). Pay for the upgrade in the same batch with a `consume` receipt (`remove: { gold: 300 }`).

### Visiting and building together

Each container can be its own room in the mesh (`house:<uid>`, `base:<uid>`). To build together, keep the house as a [shared thing](/guide/things#shared-things-everybody-s) that everybody's placements go to (`act`), and let its owner save it with `setContents`.

## Try it

<Demo src="/demos/concepts/space.html" title="A space everybody builds" code="examples/concepts/space/main.ts" />

## If something fails, and what next

- `409 conflict`: somebody wrote first. Read again and repeat your change.
- Next: [economy](/guide/economy), [offline](/guide/offline).
