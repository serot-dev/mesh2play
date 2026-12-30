# Deployment and scaling

Start small; every step keeps the same game code and the same API. Numbers come from [the benchmarks](/guide/scaling).

## Step 1 — one shared hosting account (up to ~5,000 players)

- Upload `hub-php/` to `api.mygame.com`, run the installer, use MySQL.
- Host the game's static files on the same account or any static host.
- Put Cloudflare (free plan) in front and set `trusted_ip_headers => ['CF-Connecting-IP']`.
- STUN for the players comes ready in `config.php` (free public servers). A TURN needs UDP, so it goes on a small VPS when you want one ([STUN and TURN](/guide/hub#connecting-players-over-the-internet-stun-and-turn)).

## Step 2 — a VPS (up to ~50,000)

- PHP-FPM with 8–16 workers, MariaDB or PostgreSQL on the same machine or a managed database.
- Install APCu (rate limiting in memory).
- Serve assets from a CDN with `buildManifest` (immutable, content-addressed files).

## Step 3 — edge hubs per region (hundreds of thousands)

Move idle signalling polls off the anchor hub:

```bash
# on each edge machine (any cheap VPS, no database)
HUB_SECRET=<same secret as config.php> HOME_URL=https://api.mygame.com PORT=8081 ORIGINS=https://mygame.com npx tsx examples/server/edge-hub.ts
# or the PHP hub with 'edge_only' => true, 'home_url' => 'https://api.mygame.com' and SQLite
```

```ts
const edgesByRegion = { eu: ['https://edge-eu1.mygame.com', 'https://edge-eu2.mygame.com'], na: ['https://edge-na1.mygame.com'] };
const edge = await game.edge(pickEdge(room, edgesByRegion[world.region]));
const signaler = new HubSignaler({ hub: edge, room, peer });
```

## Step 4 — a million players

- 3–4 anchor hub servers (PHP) behind a load balancer; they are stateless.
- A managed MySQL/PostgreSQL with replicas, or distributed SQL (TiDB, Vitess/PlanetScale, CockroachDB).
- ~16 edge processes across regions.
- Your judges send receipts in batches (`ReceiptBatcher`): ~17,000 receipts/s fit in a few hub servers.

## Checklist before launch

- Same `secret` on home and edges; keep it out of the repository.
- `allowed_origins` set to your game's domain.
- STUN servers in the hub (`ice_servers`, ready by default) and, for players on networks that allow no direct connection, a TURN (`turn`). Test two players on different networks: a phone on mobile data and a computer at home.
- Backups of the database; the `secret` is needed to verify old tokens and loot seeds.
- A staged load test with real devices.
