# Building, housing and upgrades

One generic model covers every "put things into/onto other things" mechanic: an **item can contain other items**. Mesh2Play does not decide what a house, a car or a base is — your game does. The hub only guarantees ownership, locking and atomicity.

| Your game | Container | Entries |
|---|---|---|
| Housing / decoration | `house.plot` | furniture with `x`, `y`, `rot` |
| Base building, tunnels, voxel builds | `base.claim` | blocks/segments with `x`, `y`, `z` |
| Car tuning / mount gear / weapon mods | `vehicle.car`, `mount.horse` | parts in named `slot`s (`engine`, `saddle`) |
| Storage | `chest` | items, no coordinates |
| Shop window, trophy wall, aquarium… | anything | anything |

## Put items in a container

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

## Upgrades: change an item's attributes

Levelling a mount, tuning an engine, repairing a weapon or enchanting armour is a `modify` receipt signed by a machine of yours (a [judge](/guide/proof-of-play#judges)): it changes what a player has, so the players themselves cannot sign it.

```ts
{ kind: 'modify', player: accountId, data: { items: [{ uid: engineUid, attrs: { level: 3, tuned: true, broken: null } }] }, … }
// merge: new keys added, existing replaced, null removes a key; all-or-nothing
```

Installed parts (`in:<container>`) can be upgraded; items in a trade or on the market cannot (the other side agreed to what they saw). Pay for the upgrade in the same batch with a `consume` receipt (`remove: { gold: 300 }`).

## Visiting and building together

Each container can be its own room in the mesh (`house:<uid>`, `base:<uid>`). To build together, keep the house as a [shared thing](/guide/how-it-works#_4-shared-things-a-committee) that everybody's placements go to (`act`), and let its owner save it with `setContents`.
