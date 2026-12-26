# @mesh2play/hub

The minimal, optional server: HTTP contract (`/v1`), typed client, reference implementation and conformance suite. A game imports the client from `@mesh2play/hub`; whoever runs a hub, the hub itself and its tools from `@mesh2play/hub/server` (so no player downloads it). The PHP edition for shared hosting lives in `hub-php/`. Read [The hub](https://serot-dev.github.io/mesh2play/guide/hub) for installation and the full endpoint list.

```bash
npm i @mesh2play/hub
```

## Client

```ts
import { HubClient, HubError } from '@mesh2play/hub';

const hub = new HubClient({ url: 'https://api.mygame.com' });
await hub.login('ana@mail.com', 'a-good-password');   // stores the token
await hub.registerKey(device.secretKey, device.publicKey);
try {
  await hub.save(3, data);
} catch (e) {
  if (e instanceof HubError && e.code === 'conflict') reloadAndMerge();
}
```

## Reference hub

Runs anywhere `fetch`-style handlers run (Node, Bun, Deno, Workers):

```ts
import { createHub, toNodeHandler } from '@mesh2play/hub/server';
import { createServer } from 'node:http';

const hub = createHub({ secret: process.env.HUB_SECRET!, adminToken: process.env.ADMIN_TOKEN, allowedOrigins: ['https://mygame.com'] });
createServer(toNodeHandler(hub.fetch)).listen(8080);
// Cloudflare Workers: inside one Durable Object, see examples/server/cloudflare-worker.ts
```

State is in memory: use it for development, tests and small deployments, or as the specification for your own store.

## Conformance suite

```ts
import { runConformance } from '@mesh2play/hub/server';
const results = await runConformance({ client: () => new HubClient({ url }), adminToken });
```

About a hundred checks, the same for every hub (the PHP one passes them too). Each part your hub has is turned on with its option (`ConformanceOptions`).

## Receipt batches and edge hubs

```ts
await hub.submitBatch({ receipts, signatures, members });   // signatures from signBatch
const edgeUrl = pickEdge(room, edgeUrls);                    // rendezvous hashing
const edge = await hub.edge(edgeUrl);                        // ticket renewed on 401
createHub({ secret, edgeOnly: true });                       // an edge hub: health + signalling only
```

`HubClientOptions.refreshToken` lets any client renew its token once on `401` and retry.

## What else it keeps

Accounts and devices, saves, characters, rooms with seats, matchmaking, parties, guilds and friends, messages, an economy (balances, items, shop, trades, auctions, a real-money store with Stripe, App Store and Google Play), shared data, news and events published by the staff, reports, verdicts and appeals, and the page they are run from. Each has its method in `HubClient` and its page in the docs. For a server of your own with no hub, `AuthService` (in `@mesh2play/hub/server`) does the accounts.

Docs: [English](https://serot-dev.github.io/mesh2play/packages/hub) · [Español](https://serot-dev.github.io/mesh2play/es/packages/hub) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
