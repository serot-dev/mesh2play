# Worlds and server picker

In Mesh2Play a **world** is just a prefix for signalling rooms. Accounts, friends, guilds, leaderboards and the ledger are global; only *who meets whom* depends on the world. Players in different worlds never see each other in game, but can still be friends, chat through the hub and share a guild.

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

## One world for everyone

Use a single world and name rooms `global:<sector>`. Everyone in a sector meets, wherever they live. Tribunals still prefer nearby nodes (`latencyWeight`), so ping stays as low as the players' locations allow.

```ts
const room = `global:sector-${sectorId}`;
```

## One world per region

Classic MMO servers: lower ping, separate economies or shared economy — your choice (the ledger is global unless you filter by world in your receipts' `data`).

```ts
const room = `${worldId}:sector-${sectorId}`;   // eu1:sector-12
```

## Server picker

```ts
const worlds = await game.worlds(edgeUrls);       // [{ id, name, region, online, capacity, full }]
renderList(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} online${w.full ? ' · FULL' : ''}`));
const chosen = await waitForPlayerChoice(worlds);
localStorage.setItem('world', chosen.id);
```

`online` counts players announced in the world's rooms; with edge hubs, pass their URLs and the SDK adds up their counts.

## Moving between worlds

A character belongs to an account, not a world: switching is just using another prefix. If your design needs separate characters per world, keep them in the save under `characters[worldId]` and credit receipts with `data.world`.
