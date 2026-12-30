---
description: "Install the Mesh2Play hub on ordinary PHP hosting in five minutes, or run the Node one."
---
# Install the hub

**You will have** a hub on the internet, with its panel, that your app reaches by an address of yours. It takes about five minutes on ordinary hosting.

<Drawing name="hub" />

## Which hub

The **hub** is Mesh2Play's only server — the anchor hub of [Anchored Mesh](/guide/anchored-mesh) — and it is small on purpose. It never runs the game: players do. It keeps what needs one trusted place — accounts, device keys, cloud saves, receipts, sealed loot seeds, reputation, leaderboards, friends and guilds — and introduces players to each other.

It speaks a versioned HTTP+JSON API (`/v1`). Two implementations pass the **same conformance suite**:

| | PHP hub (`hub-php/`) | TypeScript hub (`@mesh2play/hub`) |
|---|---|---|
| Runs on | Any shared hosting with 64-bit PHP ≥ 8.3 (cPanel, Plesk, DirectAdmin) | Node 20+, Bun, Deno, Cloudflare Workers (in one Durable Object) |
| Database | MySQL/MariaDB, PostgreSQL or SQLite (PDO) — conformance-tested on all three | In memory, saved to a file ([Keeping data](/guide/hub-settings#keeping-data-node-persistence-and-ledger-archiving)) |
| Long-poll | Opt-in, on a VPS (`signal_wait_max`) | Built in |
| Signatures | libsodium (native) | OpenSSL on Node, @noble in browsers/edge |
| Best for | Cheap, zero-ops deployments | Tests, local dev, edge hubs, small games on a VPS |

**Which set-up.** Each one runs everything (accounts, saves, rooms, [Weave](/guide/connection)):

- **PHP alone**, on shared hosting: the cheapest. Without long-poll, players in rooms poll every 2 s, so it holds a few hundred players at once in rooms; the hub cannot carry live play (keep a TURN for the last resort).
- **Node alone**, on a VPS or a web host that runs Node: long-poll, so thousands of players. Its state lives in memory and is saved to a file every few seconds: a crash loses at most those seconds, and it is one process. For small and medium games.
- **PHP + Node edge hubs**: accounts and saves in PHP's database, signalling (rooms, bridges, the hub as live relay) on [edge hubs](/guide/scaling#hubs-that-only-signal-edgeonly) with long-poll. For large games.

::: tip Why HTTP polling and not WebSockets?
Shared hosting cannot keep thousands of WebSockets open. The hub only handles **signalling** (a few messages per handshake) and **low-frequency** requests; real-time game traffic goes player-to-player over WebRTC. An idle player costs about 2.4 requests per minute.
:::

## Install it on PHP hosting

1. **Requirements**: 64-bit PHP 8.3 or newer, tested on 8.3, 8.4 and 8.5 (choose 8.4+ in *Select PHP Version* — 8.2 reaches end of life on 31 Dec 2026), extensions `sodium`, `pdo_mysql` (or `pdo_sqlite`), `openssl`, `mbstring` and `curl` (or `allow_url_fopen`) for payments, store purchases and Google login. With MySQL or MariaDB, a binary log in `STATEMENT` format (not the default in either) does not work: use `ROW` or `MIXED`.
2. Create a MySQL database and user in *MySQL® Databases*.
3. Upload the `hub-php` folder (e.g. to `api.mygame.com`). Point the subdomain's document root at `hub-php/public` if you can; otherwise the root `.htaccess` routes everything and blocks `src/`, `data/` and `config.php`.
4. Open `https://api.mygame.com/install.php` **right after uploading** (until then anyone who finds it could install it; if it says *Already installed* and that was not you, delete `config.php` and install again). For SQLite, use a file in `data/` such as `sqlite:/home/you/hub-php/data/hub.db` (a `.php` file or one inside `public/` is refused). Enter the DSN, e.g. `mysql:host=localhost;dbname=cpuser_game;charset=utf8mb4`, the DB user/password, your game's origin (for CORS) and, optionally, your Google client ID.
5. Write down the **admin token** it shows, then **delete `install.php`**.
6. Check: `https://api.mygame.com/v1/health` → `{"ok":true,...,"version":"v1"}`.
7. Players on different networks connect through STUN servers: `config.php` already lists free public ones. Change them, or add your own TURN, as [Connecting players over the internet](/guide/turn#what-each-one-does-and-how-to-set-it) explains.

From the command line (VPS, CI):

```bash
php public/install.php --dsn="sqlite:/var/data/hub.db" --origin=https://mygame.com
```

**nginx + PHP-FPM** (a VPS or a Raspberry Pi; tested with the conformance, hostile-input and storm suites, no PHP warning):

```nginx
server {
  listen 443 ssl;
  server_name api.mygame.com;
  root /srv/hub-php/public;        # only public/ is served: config.php, data/ and src/ stay outside
  location / { try_files $uri /index.php$is_args$args; }
  location = /index.php {
    include fastcgi_params;
    fastcgi_param SCRIPT_FILENAME $document_root/index.php;
    fastcgi_pass unix:/run/php/php8.3-fpm.sock;
  }
  location ~ \.php$ { return 404; } # install.php too: install from the command line
}
```

**Devices and tabs.** An account plays online from at most `maxDevices` devices at once (default 3), and at most `maxTabsPerDevice` tabs or windows on each (default 3). A device is a device key: a browser or an app install. Two different browsers on one computer count as two devices, since telling that they share a computer would mean fingerprinting the player. The limit is checked when a game joins a room, and every signalling poll keeps the seat; a closed tab frees it 60 s after its last poll. Past the limit, `announce` answers 409 `device_limit` or `tab_limit` and `HubSignaler` calls `onLimit`: show "close the game on another device". With edge hubs, each edge counts the seats of its own rooms.

**Upgrading:** upload the new files over the old ones (keep `config.php`). The first request after an upgrade creates the new tables and columns; workers and servers that start at once take turns. Schema 16 (characters) also converts every MySQL/MariaDB table to byte-by-byte comparison (`utf8mb4_bin`), which rewrites each table once: on a large database, upgrade at a quiet hour.

![The installer of the PHP hub, on a phone](/captures/install.png)

## Install the Node hub

On a VPS, or a host that runs Node 20 or later:

```bash
npm i @mesh2play/hub
```

`examples/server/dev-hub.ts` is a whole one to start from: it listens over HTTP, saves its state to a file every 10 s and on shutdown, and loads it back. Put it behind a proxy with TLS, and give it the `secret` in an environment variable, never in the repository.

## Try it from your app

```ts
import { Mesh2Play } from 'mesh2play';

const game = await Mesh2Play.create({ hubUrl: 'https://api.mygame.com', store: localStorage });
await game.login('ana@mail.com', 'a-good-password'); // also registers this device's key
const { version, data } = await game.load();
await game.save(version, { ...data, level: 7 });     // 409 'conflict' if another device saved first
```

::: warning Cloud saves are written by the client
`PUT /v1/save` stores whatever the game sends, so treat it like local storage that follows the player: settings, cosmetics, quest flags. Anything with value (gold, items, ranking) must come from **final receipts** ([who signs them](/guide/proof-of-play)), never from the save — see [Economy you can trust](/guide/economy).
:::

Or the typed client directly: `new HubClient({ url })` — every endpoint has a method.

## If something fails, and what next

- `/v1/health` does not answer, `Already installed`, or a CORS error in the browser: [When something fails](/guide/troubleshooting).
- Next: [its settings](/guide/hub-settings) and [STUN and TURN](/guide/turn). Every endpoint is in [the HTTP API](/packages/hub-api).
