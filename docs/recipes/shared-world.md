# A persistent shared world

What the world keeps between sessions and shares between players: the blocks of a voxel map, a town's buildings, the properties of an open-world city, the state of a siege. The hub stores it as **shared data**: small values (≤ 64 KB) by `space` and `key`, each with a version.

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

`decode()` refuses a chunk that does not fill exactly 4096 valid blocks. While players are together, keep each area's changes as a [shared thing](/guide/how-it-works#_4-shared-things-a-committee) (its rules check who may place what); shared data is what stays when everyone has left.

`examples/voxels` builds a small town: a player builds a house on her own plot, your server places the town wall, and a player who arrives later loads both and sees exactly the same. The player without standing is refused when it tries to write the town or her plot:

<Shot src="/frames/voxels-build.png" alt="Top view of each screen: the house (roof in red) on ana's plot and the town wall (grey). What ben loads later is identical">

**What you see:** a small voxel town seen from above, on three screens.

**Legend:** red blocks, the roof of the house ana built on her own plot; grey blocks, the town wall placed by the server.

**Notice:** the third panel, what ben loads when he arrives later, is identical to what was built: the shared data kept the town after everyone left.

</Shot>

## 3D games

The area of interest (`AOIGrid`, and the open world's areas) is 2D: for a 3D game, use the ground plane (x, z). That fits almost every open world; for a world with many floors or flying, give each layer its own room.
