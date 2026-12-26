---
description: "Quick start: two players connected peer-to-peer with Mesh2Play in about 15 minutes, in TypeScript."
---
# Quick start

From zero to two players talking peer-to-peer in about 15 minutes. Everything on this page runs in CI as `examples/quick-start/run.ts`.

## Choose your path

| You want… | Path |
|---|---|
| An online game with accounts, worlds and anti-cheat | **This page** (hub + SDK) |
| Two players and no infrastructure at all | [Games without a server](/recipes/serverless) |
| A classic authoritative server you run yourself | [Your first game](/guide/first-game) |

## 1. Install

```bash
npm i @mesh2play/sdk @mesh2play/mesh @mesh2play/net @mesh2play/core
```

Only what you import ends up in your bundle; examples and docs are **not** part of the npm packages ([sizes](/guide/installation#what-gets-installed)).

## 2. Run a hub

**Locally** (for development; add `restore` and `snapshot()` to keep data between restarts):

```ts
// dev-hub.ts — run with: npx tsx dev-hub.ts
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const hub = createHub({
  secret: 'dev-only-secret-change-me-0123456789abcdef',
  allowedOrigins: ['http://localhost:5173'],
  worlds: [{ id: 'global', name: 'Global' }, { id: 'eu1', name: 'Europe 1', region: 'eu' }],
});
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

In this repository it is simply `npm run hub:dev`.

**In production**: upload `hub-php/` to any hosting with PHP ≥ 8.3, open `install.php`, done ([full guide](/guide/hub#install-on-cpanel-in-5-minutes)).

## 3. Log in and pick a world

```ts
import { Mesh2Play } from '@mesh2play/sdk';

const game = await Mesh2Play.create({ hubUrl: 'http://localhost:8080', store: localStorage });
if (!game.account) await game.login(email, password);   // or register / loginWithGoogle
const me = (await game.deviceKey()).publicKey;           // this device's signing key

const worlds = await game.worlds();                      // show a server picker
const room = `${worlds[0].id}:town`;                     // "eu1:town"
```

## 4. Meet other players and connect directly

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

const signaler = new HubSignaler({ hub: game.hub!, room, peer: me });
const { iceServers } = await game.hub!.iceServers();    // STUN/TURN from the hub, so players on different networks find each other
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());                // players already here; newcomers join automatically

links.onMessage((from, msg) => console.log(from, msg));
links.onStatus((peer, s) => s === 'open' && links.send(peer, { t: 'hello' }));

links.broadcast({ t: 'chat', text: 'hi all' });          // reliable lane
links.broadcast({ t: 'pos', x, y }, { reliable: false }); // fast, UDP-like lane
```

`PeerLinks` handles the fiddly parts: exactly one side starts each WebRTC handshake, newcomers are accepted, and dropped links reconnect.

## 5. Write the game deterministically

```ts
import { Rng, seedFrom } from '@mesh2play/core';

const rng = new Rng(seedFrom(matchId, tick));            // every peer computes the same rolls
const loot = await game.loot(`chest:${chestId}`);        // sealed by the hub: no rerolls
```

For real-time action wrap the links in `Netplay` ([Online as easy as local](/recipes/netplay)); for MMO-style worlds, `joinWorld` with the open world: each player runs its own things and committees keep the shared ones ([The open world](/guide/open-world)). Not sure which? See [Which pieces for which game](/guide/game-types).

## 6. Keep value safe

Gold, items and XP come from signed receipts, rebuilt with `game.rebuild(…)` — never from the cloud save. See [Economy you can trust](/recipes/economy).

## 7. Before going live

- Real `secret` (64 random hex chars), `allowed_origins` set, HTTPS everywhere.
- Cloudflare (or similar) in front of the hub — see [DDoS and abuse](/guide/security#ddos-and-abuse).
- STUN (and, if you want, TURN) set up in the hub: free public STUN servers come by default; see [Connecting players over the internet](/guide/hub#connecting-players-over-the-internet-stun-and-turn).
- Read [Good practices](/guide/best-practices).
