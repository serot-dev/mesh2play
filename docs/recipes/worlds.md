# Worlds and server picker

In Mesh2Play a **world** is just a prefix for signalling rooms: `joinWorld({ world })` gives its players their own mesh and open world (the hub's rooms `m:<world>:<game>` and `w:<world>:<game>`). Accounts, friends, guilds, leaderboards and the ledger are global; only *who meets whom* depends on the world. Players in different worlds never see each other in game, but can still be friends, chat through the hub and share a guild.

## Configure the worlds

PHP hub (`config.php`):

```php
'worlds' => [
  ['id' => 'global', 'name' => 'Global', 'region' => 'global'],
  ['id' => 'eu1', 'name' => 'Europe 1', 'region' => 'eu', 'capacity' => 5000],
  ['id' => 'na1', 'name' => 'America 1', 'region' => 'na', 'capacity' => 5000],
],
```

TypeScript hub: `createHub({ secret, worlds: [...] })`.

`capacity` is what the picker shows as full. What the hub lets in is `roomLimits`: 1,000 players a world unless you say otherwise (`'room_limits' => ['m:' => 5000, 'w:' => 5000]` for these).

## One world for everyone

No `world`: every player of the game shares one mesh and one open world, wherever they live. Each one links with the players near it in the game and on the [Netmap](/guide/mesh-network), so ping stays as low as the players' locations allow.

```ts
const world = await joinWorld({ hub, game: { id: 'my-game', version: '1' }, things });
```

## One world per region

Classic MMO servers: lower ping, separate economies or shared economy, as you choose (the ledger is global unless you filter by world in your receipts' `data`).

```ts
const world = await joinWorld({ hub, game: { id: 'my-game', version: '1' }, things, world: 'eu1' }); // m:eu1:my-game
```

## Server picker

```ts
const worlds = await game.worlds(edgeUrls);       // [{ id, name, region, online, capacity, full }]
renderList(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} online${w.full ? ' · FULL' : ''}`));
const chosen = await waitForPlayerChoice(worlds);
localStorage.setItem('world', chosen.id);
```

`online` counts the players in the world's rooms (`<world>:…`, and `joinWorld`'s `m:<world>:…` and `w:<world>:…`), each once; with edge hubs, pass their URLs and the SDK adds up their counts. A world's id: letters, digits, `_`, `.` or `-`, 24 at most.

## Moving between worlds

A character belongs to an account, not a world: switching is leaving and joining with another `world`. If your design needs separate characters per world, keep them in the save under `characters[worldId]` and credit receipts with `data.world`.
