# @mesh2play/hub

The minimal, optional server: HTTP contract (`/v1`), typed client, reference implementation and conformance suite. A game imports the client from `@mesh2play/hub`; whoever runs a hub, the hub itself and its tools from `@mesh2play/hub/server` (so no player downloads it). The PHP edition for shared hosting lives in `hub-php/`. Read The hub for installation and the full endpoint list.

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

## Worlds and ledger

```ts
await hub.worlds();                              // { worlds: [{ id, name, region, capacity, online, full }] }
await hub.ledger({ player, after, limit });      // { entries: [{ seq, id, receipt }], cursor }
createHub({ secret, worlds: [{ id: 'eu1', name: 'Europe 1', region: 'eu', capacity: 5000 }] });
```

## Economy

```ts
await hub.assets(account?);                       // { balances, items }
await hub.shop(); await hub.buy(sku);
await hub.offerTrade({ to, give, get, ttlMs }); await hub.acceptTrade(id); await hub.cancelTrade(id); await hub.trades();
await hub.sell(uid, { currency, amount }); await hub.market({ kind }); await hub.buyListing(id); await hub.cancelListing(id);
await hub.contents(containerUid); await hub.setContents(containerUid, version, entries);   // houses, cars, bases, chests…
await hub.store(); await hub.checkout(productId, 'stripe'); await hub.orders();          // real-money store
await hub.adminGrant(adminToken, accountId, { add, items, entitle });
createHub({ secret, catalog: [...], marketFeeBp: 500, tradeTtlMs: 600_000, store: { products, stripe, webhookSecret } });
```

Final `grant` / `consume` / `modify` receipts update balances, items, attributes and entitlements automatically. See the recipes Trading and market, Building, housing and upgrades, and Real-money store.

## License

MIT

Docs: [English](https://serot-dev.github.io/mesh2play/packages/hub) · [Español](https://serot-dev.github.io/mesh2play/es/packages/hub) · [GitHub](https://github.com/serot-dev/mesh2play)

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
