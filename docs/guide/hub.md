---
description: "The anchor hub: accounts, saves, economy and anti-cheat verdicts for your online game, on any low-cost PHP web hosting or on Node."
---
# The hub (PHP / cPanel)

The **hub** is Mesh2Play's only server — the anchor hub of [Anchored Mesh](/guide/anchored-mesh) — and it is small on purpose. It never runs the game: players do. It keeps what needs one trusted place — accounts, device keys, cloud saves, receipts, sealed loot seeds, reputation, leaderboards, friends and guilds — and introduces players to each other.

It speaks a versioned HTTP+JSON API (`/v1`). Two implementations pass the **same conformance suite**:

| | PHP hub (`hub-php/`) | TypeScript hub (`@mesh2play/hub`) |
|---|---|---|
| Runs on | Any shared hosting with 64-bit PHP ≥ 8.3 (cPanel, Plesk, DirectAdmin) | Node 20+, Bun, Deno, Cloudflare Workers (in one Durable Object) |
| Database | MySQL/MariaDB, PostgreSQL or SQLite (PDO) — conformance-tested on all three | In memory, saved to a file ([Keeping data](#keeping-data-node-persistence-and-ledger-archiving)) |
| Long-poll | Opt-in, on a VPS (`signal_wait_max`) | Built in |
| Signatures | libsodium (native) | OpenSSL on Node, @noble in browsers/edge |
| Best for | Cheap, zero-ops deployments | Tests, local dev, edge hubs, small games on a VPS |

**Which set-up.** Each one runs everything (accounts, saves, rooms, [Weave](/guide/weave)):

- **PHP alone**, on shared hosting: the cheapest. Without long-poll, players in rooms poll every 2 s, so it holds a few hundred players at once in rooms; the hub cannot carry live play (keep a TURN for the last resort).
- **Node alone**, on a VPS or a web host that runs Node: long-poll, so thousands of players. Its state lives in memory and is saved to a file every few seconds: a crash loses at most those seconds, and it is one process. For small and medium games.
- **PHP + Node edge hubs**: accounts and saves in PHP's database, signalling (rooms, bridges, the hub as live relay) on [edge hubs](#edge-hubs-signalling-near-the-players) with long-poll. For large games.

::: tip Why HTTP polling and not WebSockets?
Shared hosting cannot keep thousands of WebSockets open. The hub only handles **signalling** (a few messages per handshake) and **low-frequency** requests; real-time game traffic goes player-to-player over WebRTC. An idle player costs about 2.4 requests per minute.
:::

## Install on cPanel in 5 minutes

1. **Requirements**: 64-bit PHP 8.3 or newer, tested on 8.3, 8.4 and 8.5 (choose 8.4+ in *Select PHP Version* — 8.2 reaches end of life on 31 Dec 2026), extensions `sodium`, `pdo_mysql` (or `pdo_sqlite`), `openssl`, `mbstring` and `curl` (or `allow_url_fopen`) for payments, store purchases and Google login. With MySQL or MariaDB, a binary log in `STATEMENT` format (not the default in either) does not work: use `ROW` or `MIXED`.
2. Create a MySQL database and user in *MySQL® Databases*.
3. Upload the `hub-php` folder (e.g. to `api.mygame.com`). Point the subdomain's document root at `hub-php/public` if you can; otherwise the root `.htaccess` routes everything and blocks `src/`, `data/` and `config.php`.
4. Open `https://api.mygame.com/install.php` **right after uploading** (until then anyone who finds it could install it; if it says *Already installed* and that was not you, delete `config.php` and install again). For SQLite, use a file in `data/` such as `sqlite:/home/you/hub-php/data/hub.db` (a `.php` file or one inside `public/` is refused). Enter the DSN, e.g. `mysql:host=localhost;dbname=cpuser_game;charset=utf8mb4`, the DB user/password, your game's origin (for CORS) and, optionally, your Google client ID.
5. Write down the **admin token** it shows, then **delete `install.php`**.
6. Check: `https://api.mygame.com/v1/health` → `{"ok":true,...,"version":"v1"}`.
7. Players on different networks connect through STUN servers: `config.php` already lists free public ones. Change them, or add your own TURN, as [Connecting players over the internet](#connecting-players-over-the-internet-stun-and-turn) explains.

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

## Use it from the game

```ts
import { Mesh2Play } from 'mesh2play';

const game = await Mesh2Play.create({ hubUrl: 'https://api.mygame.com', store: localStorage });
await game.login('ana@mail.com', 'a-good-password'); // also registers this device's key
const { version, data } = await game.load();
await game.save(version, { ...data, level: 7 });     // 409 'conflict' if another device saved first
```

::: warning Cloud saves are written by the client
`PUT /v1/save` stores whatever the game sends, so treat it like local storage that follows the player: settings, cosmetics, quest flags. Anything with value (gold, items, ranking) must come from **final receipts** ([who signs them](/guide/proof-of-play)), never from the save — see [Economy you can trust](/recipes/economy).
:::

Or the typed client directly: `new HubClient({ url })` — every endpoint has a method.

### Rooms with seats

A room is a group with a type, a visibility, an owner and settings. The game owner sets the types in the hub (`roomTypes`, `room_types` in PHP); each room's creator chooses within them. Without types, there is one, `default`: 8 players and every visibility.

```ts
const hub = new HubClient({ url: 'https://api.mygame.com' }); // signed in, with a device key `me`
const { room, seat } = await hub.createRoom(me, { type: 'race', visibility: 'private', settings: { map: 'dunes' } });
const entry = await hub.joinRoom(me, { code: 'K7MQ2D' });        // a seat, or { waiting: { position } } when full
const quick = await hub.quickPlay(me, 'race', 'ranked');         // the fullest public room with a place, or a new one
const { rooms } = await hub.rooms('race', { map: 'dunes' });     // public rooms, fullest first
```

- **Seats.** The hub hands them out one at a time, so two players taking the last one never both get it; the other goes on the waiting list. Each seat is signed with the hub's Ed25519 key (`GET /v1/key`): players accept only peers that bring one (`verifySeat`), whoever introduces them. A seat lasts 10 minutes; renew it every 20 s (`renewSeat`). A player that stops renewing shows as `away` after 30 s and keeps its seat `holdSeconds` (60), then the first one waiting gets in. **An account is in a room once**, where it entered last: entering on the phone takes the place from the computer, whose game is told (`elsewhere`).
- **Visibility.** `public`: listed and in quick play. `private`: with the code or a link. `friends` / `guild`: the owner's friends or guild. `invite`: only accounts invited by name. An invite link (`roomLink`) lets anyone in, expires (a day by default) and can have a number of uses.
- **Places.** `max` players, `spectators` apart (they watch, they do not act), `reserved` places for staff and invited players.
- **The owner** kicks (`kickFromRoom`, with a ban if asked: the answer is a signed revocation to pass on to the others), locks, hands the room over and edits its settings (a JSON object up to 4 KiB). When the owner leaves, the player there longest owns it. A room without players closes, unless its type is `persistent`.
- **Staff** with the `rooms` permission list rooms and close them (`adminRooms`, `adminCloseRoom`).
- A kick's revocation is checked with `verifyRevocation`. `DEFAULT_ROOM_TYPES` is the type used without `roomTypes`; `ROOM_RULES` holds the limits both hubs share (seat length, codes, settings size).

`mesh2play`'s `joinWorld` does all this for you: seats renewed, peers checked, waiting list and kicks.

### Signalling rooms

Players meet in **signalling rooms** to open their links: a room with seats uses `r:<id>`, the open world `w:<app>` ([The open world](/guide/open-world)), and every player of a game is also in the game's mesh room `m:<app>` ([Weave](/guide/weave)). `announce` returns who is there, the most recently active first (50 at most), with the **public part** of each one's note (`notes`: device, network and place on the Netmap; the rest of the note is for staff). The hub itself turns away with `room_full` whoever comes to a full one, whatever a modified client does: a game's mesh and its open world hold 1,000 players each, a room with seats as many as the biggest of `roomTypes` has (spectators too, 64 at least), and any other `maxRoomPeers` (64). `roomLimits` sets others by the start of the name: `{ 'w:': 5000, 'm:': 5000 }`.

### Guests

With `guests` on, a player can press "play as a guest" and go online straight away, with no email: `game.playAsGuest()`. A guest does everything online that an account does — characters with unique names, rooms, matchmaking, friends, parties, messages — but **the hub keeps nothing it earns**: cloud saves, the economy (shop, trades, market, store), shared spaces, founding a guild and audits answer `403 guest`, and receipts naming a guest (by account id or key) are rejected, so a guest never reaches a leaderboard. The game keeps a guest's progress on the device.

```ts
await game.playAsGuest();                                   // 400 'guests_disabled' when the hub has them off
// … later, from the profile screen:
await game.upgrade('ana@mail.com', 'a-good-password');      // same account, same characters
// or, with Google sign-in: await game.upgradeWithGoogle(response.credential);
await game.save(0, localProgress);                          // now the hub keeps it
```

`upgrade` turns the guest into a full account (`409 not_guest` for an account that is not a guest's; `409 google_taken` when that Google user already has an account here: sign in with it instead). A guest unused for `ttlDays` (7 by default) is deleted with everything it had, and its character names are free again; one that keeps coming back is never deleted. New guests are limited per address and hour (`perIpPerHour`, 5 by default) and in total (`max`, `503 guests_full`).

## Connecting players over the internet: STUN and TURN

Players connect to each other directly (WebRTC): the hub introduces them, and from then on the game goes player to player. Each player is behind the router of its home or its mobile network, which does not know about the others, so two more pieces take part. Both are standard WebRTC; neither runs the game.

| Piece | What it does | Needed? | Cost |
|---|---|---|---|
| **STUN** | Tells each browser its public address ("this is how I see you"), so two players on different networks can find each other. It sees nothing of the game. | **Yes**, for playing over the internet. Without it players only connect on the same network (a home Wi-Fi), and not even there on some routers. | Free: public STUN servers |
| **TURN** | Relays the traffic of networks that allow no direct connection at all (some mobile operators, companies, universities, and some home routers). | Optional: a plan B for those players, or to hide every player's address. With [Weave](/guide/weave) it goes last: other players carry them first | The relay's bandwidth: your own coturn, or a service (free plans exist, with limits) |

**The hub hands them to the game.** Every signed-in player gets the list from `GET /v1/ice`, so they are set up in one place, where the hub is set up, and the game never changes:

```ts
const { iceServers } = await game.hub!.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
```

- `iceServers` (`ice_servers` in PHP) is the list of STUN servers. **By default it holds free public ones** (Cloudflare's and Google's, `DEFAULT_ICE_SERVERS`; the PHP installer writes them into `config.php`): enough for most players. Replace them with your own, add more, or empty the list.
- `turn` adds your TURN as a **plan B**, never in place of STUN: the browser tries the direct connection first and relays only if it cannot connect. The hub gives each signed-in player its own password, valid for `ttl` seconds (12 h by default), made from a secret that never leaves the hub (coturn's `use-auth-secret`): nobody can copy it out of the page and use your TURN for free.

```php
// config.php
'ice_servers' => [['urls' => ['stun:stun.cloudflare.com:3478']], ['urls' => ['stun:stun.l.google.com:19302']]],
'turn' => ['urls' => ['turn:turn.mygame.com:3478', 'turns:turn.mygame.com:5349'], 'secret' => 'a-long-random-secret', 'ttl' => 43200],
```

**Your own TURN with coturn** (a small VPS; it needs UDP, so not shared web hosting): install `coturn` and in `/etc/turnserver.conf` set `use-auth-secret`, `static-auth-secret=` the same secret as the hub, `realm=turn.mygame.com`, `listening-port=3478` and, for `turns:`, `tls-listening-port=5349` with a certificate (`cert=`, `pkey=`). Open those ports and the relay range (`min-port`/`max-port`) in the firewall.

**TURN from a provider, without a server of your own** (`turnProvider`; `turn_provider` in PHP). Services such as Cloudflare Realtime TURN hand out short-lived passwords through an API. The hub asks for them, for each signed-in player, and hands them out in `GET /v1/ice` with the rest: **players do nothing and see nothing**, and the game does not change. The provider's key never leaves the hub, each player's passwords stop working when they expire, so nobody can copy them out of a page and spend your quota. The hub asks the provider once per player and half-life (it keeps them in memory in Node, in `data_dir` in PHP, readable only by the hub), and if the provider fails, players still get STUN and the hub tries it again 30 s later.

1. In the Cloudflare dashboard: **Realtime → TURN Server → Create**. Keep the **key id** and the **API token** it shows (the token only once).
2. Give them to the hub:

```ts
import { cloudflareTurn, createHub } from '@mesh2play/hub/server';

const hub = createHub({
  secret: process.env.HUB_SECRET!,
  turnProvider: cloudflareTurn({ keyId: process.env.CF_TURN_KEY_ID!, apiToken: process.env.CF_TURN_API_TOKEN!, ttl: 14400 }),
});
```

```php
// config.php
'turn_provider' => ['provider' => 'cloudflare', 'key_id' => 'your-key-id', 'api_token' => 'your-api-token', 'ttl' => 14400],
```

`ttl` is how long each player's passwords last, in seconds (4 h by default; 10 min to 48 h). Cloudflare's TURN listens on ports 3478, 5349, 80 and 443 (`turns:` on 443 and 5349), so it also gets through networks that only let the web through. At the time of writing its first 1,000 GB a month are free; a race sends only the players' inputs (a few bytes a message), so that is a great many races. Check the current terms before you rely on them.

**Pick a TURN close to the players.** Through TURN every message goes to the server and back: two friends side by side relayed through another continent play with that round trip. Cloudflare's TURN answers from the nearest of its locations (anycast); with a single-region TURN, choose the region of your players.

**Three ways to add TURN, from simplest to safest:** a fixed username and password in `iceServers` (any provider; every player sees them, so anyone could spend your quota); your own coturn with `turn` (passwords that expire, made by the hub); a provider's API with `turnProvider` (passwords that expire, made by the provider; no server of your own). Another provider with an API is one small adapter: in Node, any object with `name`, `ttl` and `credentials(account)` is a `TurnProvider` (pass what its API answers through `turnOnly`, which keeps only TURN servers with a username and password, checked); in PHP, one more case in `TurnProvider.php`.

**Relays without TURN.** With [Weave](/guide/weave) (rooms, the open world and big matches alike), a player who cannot connect well to another goes through another player linked with both (of the room, or a neighbour on the game's mesh) or the hub, so TURN is the last resort ([The player mesh](/guide/mesh-network)).

**Addresses.** A player's address is seen by the STUN server and by the players it connects to (its room, the players near it), as in any direct connection; [Security](/guide/security#players-ip-addresses-at-no-cost) explains how to hide it with TURN and `privacy: 'relay'`.

## API v1

| Method & path | Purpose |
|---|---|
| `GET /v1/health` | Liveness and version |
| `POST /v1/auth/register`, `/login`, `/google` | Accounts (bcrypt, login throttling, Google ID tokens) |
| `POST /v1/auth/guest` · `POST /v1/auth/upgrade` | A guest account with no email (when `guests` is on); a guest adds an email and password, or its Google account (`{ credential }`), and becomes a full account |
| `POST /v1/auth/renew` | A fresh token for a session that is still valid (rolling sessions; the SDK calls it) |
| `POST /v1/auth/logout-all` · `POST /v1/auth/password` | End every session of the account; change the password (other sessions end) |
| `GET /v1/me` | Current account |
| `POST /v1/keys` | Register a device key (proof of possession). Five are active; a sixth retires the oldest (it stays the account's, and its device registers it again when it comes back) |
| `POST /v1/signal/announce`, `/send` · `GET /v1/signal/poll[?wait=s&also=room]` | WebRTC signalling and presence (polling keeps a player present; `announce` gives the public part of each one's note); `wait` = long-poll where enabled; `also` = another room the player is in, polled in the same request (each message says its room, one cursor for both). Only a player in the room can send signals in it |
| `POST /v1/signal/leave` | Leaves a room at once (otherwise a player's place lapses 60 s after its last poll); `HubSignaler.stop()` sends it |
| `POST /v1/auth/edge` | An [edge hub](/guide/edge-hubs) of `edges` comes in by its key: an account of its own, with no email or password |
| `GET /v1/ice` | The game's edge hubs, if it has any, and the STUN/TURN servers for the players' direct connections (signed in), TURN with a password of its own that expires: see [Connecting players over the internet](#connecting-players-over-the-internet-stun-and-turn) |
| `GET /v1/key` | The hub's Ed25519 public key: seats and kicks are signed with it |
| `POST /v1/rooms` · `POST /v1/rooms/join` · `POST /v1/rooms/quick` (`type`) · `POST /v1/rooms/match` (`type`) · `GET /v1/rooms?type=` | Rooms with seats: create, enter by code or link (or wait), quick play, the room of the match this account is in, list public ones (`s.<setting>=` filters); see [Rooms with seats](#rooms-with-seats) |
| `GET /v1/rooms/:id` · `POST /v1/rooms/:id/seat`, `/leave`, `/kick`, `/lock`, `/transfer`, `/settings`, `/invite`, `/link` | A room for its members: renew the seat, leave; the owner's actions; invite links |
| `GET /v1/admin/rooms` · `POST /v1/admin/rooms/close` | Staff: every room, close one (permission `rooms`) |
| `POST /v1/signal/attacked` | A player reports a flood on one of its keys (needs standing); see [Security](/guide/security#players-ip-addresses-at-no-cost) |
| `POST /v1/signal/witness` | Witnesses for a shared thing, drawn among the computers present in a room and signed (`World` asks; [how](/guide/how-it-works#who-watches-the-committee)) |
| `GET`/`PUT /v1/save` | Cloud save with optimistic versioning |
| `GET`/`POST /v1/characters` · `POST /v1/characters/:id/rename` · `DELETE /v1/characters/:id` · `GET`/`PUT /v1/characters/:id/save` | Characters of the account (cap `maxCharacters`), each with a unique name and its own save; see [Characters](/recipes/characters) |
| `POST /v1/receipts` · `POST /v1/receipts/batch` · `GET /v1/receipts/:id` · `POST /v1/audits` | Proof-of-Play receipts (single or aggregated) and audits |
| `POST /v1/edge/ticket` | Short-lived ticket for regional edge hubs |
| `GET /v1/ledger` | Final receipts of a player, in order (source of truth for value) |
| `GET /v1/worlds` | Configured worlds with players online (server picker) |
| `GET /v1/assets[?account=]` | Balances and items (indexed holdings, not the ledger); your own with what is on hold (`held`, an item's `until`) and what you owe (`owed`) |
| `GET /v1/shop` · `POST /v1/shop/buy` | Catalog with server-side prices, atomic purchase, unique items |
| `GET`/`POST /v1/trades` · `POST /v1/trades/:id/accept`, `/cancel` | Player-to-player trades with escrow |
| `GET`/`POST /v1/market` · `GET /v1/market/:id` · `POST /v1/market/:id/buy`, `/bid`, `/cancel` | Markets (one `global`, or one per zone, with their currencies and fee): fixed prices and auctions with bids and buyout, a seller's note; `GET` pages oldest first (`?after=` the `next` of the previous page) |
| `GET /v1/economy` · `POST /v1/exchange` | Public currency rules, exchanges and markets; exchange at the hub's fixed rates |
| `GET`/`PUT /v1/assets/:uid/contents` | Items inside/attached to a container (houses, cars, bases, chests); anyone reads it |
| `GET /v1/store` · `POST /v1/store/checkout` · `GET /v1/store/orders` | Real-money products, checkout, order history |
| `POST /v1/store/webhook/stripe`, `/custom` | Signed payment confirmations (Stripe or any provider) |
| `POST /v1/store/iap` · `POST /v1/store/webhook/apple` | App Store / Google Play purchases verified by the hub; Apple refund notifications |
| `GET /v1/admin/me` · `GET /v1/admin/account?q=` | For the [staff page](/guide/operations#the-staff-page): what whoever asks may do; an account by its id, a key or its email, with its state, money, reports and verdicts |
| `POST /v1/admin/grant` | Support / compensation grants (admin token or staff with `grant`) |
| `POST /v1/admin/trust` | Mark a node key as operator-trusted judge/auditor (admin token or staff with `trust`) |
| `POST /v1/admin/resolve` | Settle a disputed/pending receipt by hand (admin token or staff with `resolve`) |
| `POST /v1/admin/undo` | Undo receipts with all they caused: `{ receipts: [ids] }` (100 at most) or `{ account, since }` (100 at a time, `more` says there are more), with `preview` and `take` (admin token or staff with `undo`; see [Undoing what a cheat caused](#undoing-what-a-cheat-caused)) |
| `GET /v1/me/export` · `DELETE /v1/me` | Data export and account erasure (GDPR) |
| `GET /v1/nodes/:key` · `POST /v1/reports` | Node reputation; what a player says of another ([a hint, never a sentence](#reports-verdicts-and-appeals)) |
| `POST /v1/appeals` · `GET /v1/bans` | A player's verdicts, and its appeal, signed with its device key (banned too); who may not play, signed by the hub |
| `POST /v1/admin/restore` | Gives back undone receipts: `{ receipts: [ids] }`, 100 at most (permission `undo`) |
| `GET /v1/admin/reports` · `/verdicts` · `POST /v1/admin/verdict` · `/appeal` | What is said of whom, what was decided, and the answers to appeals (permission `judge`) |
| `GET /v1/beacon` | Hash-chain beacon: a value a minute, `epoch` 1 to 10,080, and a new chain with its own `commitment` each week (`season`) (use drand for public randomness) |
| `POST /v1/loot/reveal` · `POST /v1/loot/claim` | Sealed loot seed (same until claimed) |
| `POST /v1/offline/sync` | Offline session head (replay detection) |
| `GET /v1/leaderboards/:id` | Leaderboards (fed by final `score` receipts; each player's highest, or lowest on boards in `lowerIsBetter`, e.g. lap times, or the sum on boards in `sumBoards`, e.g. kills): one row a player, whichever of its devices it played on, with the `name` of its first character; `mine` is the score and place of who asks, on the list or not |
| `GET`/`POST`/`DELETE /v1/friends[/:id]` · `POST /v1/friends/:id/block` | Friends (≤ 100 pending requests sent, ≤ 500 received, ≤ 1000 friends); a block looks like an unknown account to the blocked player |
| `POST`/`GET /v1/party` · `POST /v1/party/invite`, `/join`, `/leave`, `/kick`, `/lead` | Parties: a leader, its own room, queues together; see [Matchmaking](/recipes/matchmaking#parties) |
| `POST`/`GET /v1/messages` | Messages to friends, your guild, your party and public channels (`?channels=global`), kept for the reader; see [Chat](/recipes/chat) |
| `GET`/`PUT /v1/shared/:space/:key` · `GET /v1/shared/:space` | Shared data with versions (a persistent world); see [A persistent shared world](/recipes/shared-world). In a `committeeSpaces` space, a `PUT` with `signed` (two accounts' signatures) from a player without standing |
| `POST`/`GET`/`DELETE /v1/match` | Matchmaking: one ticket per account, close in skill, blocks respected; see [Matchmaking](/recipes/matchmaking) |
| `GET`/`POST /v1/invites` · `DELETE /v1/invites/:id` | Room invites between friends (one per friend, 10 minutes); see [Rooms with friends](/recipes/rooms) |
| `GET /v1/edge/revocations` | Home → edge hubs: banned and erased accounts (signed with the shared secret) |
| `POST /v1/guilds`, `/guilds/:id/join`, `/leave` · `GET /v1/guilds/:id` | Guilds |
| `POST /v1/admin/ban` (`until` for a temporary ban) · `/mute` · `/kick` · `GET /v1/admin/flags` · `/log` · `/online` | Moderation and who is online (also the `/admin` page): the admin token or a staff session with the permission; see [Running the game](/guide/operations) |
| `POST /v1/admin/roles` · `POST /v1/admin/status` · `GET /v1/status` | Staff roles; maintenance, the newest client version, when something was last published or somebody banned, and how a player may sign in (`signIn`: `guests`, and `google` with the client id) (public `GET /v1/status`; polls and `/health` carry its revision as `st`) |
| `GET /v1/publications[?have=]` · `POST /v1/publications/claim` · `GET /v1/publications/claimed` | [News, events and settings](/guide/operations#news-events-and-settings), signed by the hub (`have`: the time of the document you have; the list is left out while it is the same); claim a gift, once per account |
| `GET`/`POST /v1/admin/publications` · `DELETE /v1/admin/publications/:id` | What is published, waits or ended; publish; end one (permission `announce`; settings, `config`; a gift, `grant` too) |

Errors are always `{"error": "<code>"}` with a meaningful status (`400`, `401`, `403`, `404`, `409`, `413`, `429`).

## Security built in

- Prepared statements only; strict input validation; bodies of 64 KiB at most (512 KiB in batches of receipts and payment notices).
- Tokens are HMAC-signed and revoked instantly on ban (session version bump).
- Bcrypt passwords, constant-time login (no account enumeration), exponential lockout.
- Per-IP token bucket (APCu if available, database otherwise). Put Cloudflare (free plan) in front for volumetric DDoS and set `trusted_ip_headers => ['CF-Connecting-IP']`.
- Receipts are only accepted from **registered keys of non-banned accounts**; signatures verified with libsodium.
- Nobody can audit their own receipts or rate their own nodes.
- **Who may sign**: judges with reputation (`judge_min_reputation`, default 100) or keys the operator marked trusted (`POST /v1/admin/trust`), and, only if you allow it, players without either, up to `committee_value_per_hour` ([Proof-of-Play](/guide/proof-of-play#who-may-sign-and-how-much)). Each one is a different account and none is the beneficiary: three fresh accounts cannot mint gold.
- **Value floor**: an economy receipt is worth at least what it moves (currencies, items, entitlements, configurable with `economy_values`); declaring a tiny `value` cannot skip the audit.
- **Auditors need standing too** and count once each; with `trusted_auditors_only` only operator-run auditors can confirm valuable receipts (recommended: the hub cannot know whether an auditor really replayed the checkpoint).
- **Reputation** comes from accounts with standing only (`agree`, one opinion for each account and node, conferred from the operator's trusted nodes outward), so a crowd of fresh accounts cannot pump anyone. **Nothing said against a player takes any**: only a [verdict](#reports-verdicts-and-appeals) of the staff does.
- **Audits are votes**: every dissent must be outvoted (`confirmations − dissents ≥ requiredAudits` → final; the reverse by one more → disputed, for an admin to resolve with `POST /v1/admin/resolve`). One hostile auditor delays a receipt; it cannot kill or pass it.
- **Rejected receipts are not remembered** (only those your staff turned down): they leave nothing in the hub, and a copy submitted first with bad signatures cannot block the legitimate submission.
- **Exact arithmetic**: one operation moves at most 10¹² units, balances stay ≤ 2⁵³−1, fees are computed exactly; anything beyond is refused, never rounded.

### Undoing what a cheat caused

A cheat found today may have earned things days ago, and passed them on. `POST /v1/admin/undo` undoes receipts with all they caused, and says exactly what it did. Ask for it first with `preview: true`: the same answer, and nothing changes.

```ts
const seen = await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000, preview: true });
// { undone, items, refunds, kept, money, boards, lost, skipped, more }
await hub.adminUndo(adminToken, { account: cheatId, since: Date.now() - 2 * 86_400_000 });
await hub.adminUndo(adminToken, { receipts: [receiptId] });   // or only some receipts
```

| What the receipt did | Undone |
|---|---|
| Gave an item, given since to a friend, or dropped and picked up by another | Taken from whoever has it, out of whatever holds it (a trade, the market, a house) |
| Gave an item **sold** since, once or many times | Every sale is undone, the last first: each buyer has all its money back (the market's fee too), and the item goes |
| The same, but one of the sellers no longer has the money | The last buyer keeps the item, so nobody innocent loses both; the first seller loses what it was paid. With `take: true` the item goes all the same, and the buyers get back what there is |
| Gave an item used up to make another | What was made with it is undone too, and the other ingredients come back |
| Gave money | Taken. What was already spent the account **owes** (`owed` in `GET /v1/assets`), paid from the next it earns |
| Took money or items, changed an item | Given back, and as it was (only what nobody changed again since) |
| Memberships, scores | Its days less; the leaderboard as if that score had never been |

Look at `kept` in the preview: an item sold to a friend for almost nothing, by somebody who then spent it, is one to `take`. An item dropped by one player and picked up by another is followed if it keeps its `uid` (the receipt that uses it up, then the one that gives it again).

**Nothing is ever made from nothing.** The hub never pays a refund it does not take from somebody: otherwise a cheat could sell to a friend, pass the money to another and, once undone, both would be richer. The ledger keeps every line, and adds one that says it was undone (`kind` `undo`, `data.receipt`), which only the hub can write. If it was a mistake, `POST /v1/admin/restore` [gives it all back](#reports-verdicts-and-appeals).

**On hold.** What players without standing give each other (a shared thing's loot, `committeeValuePerHour`) is used at once, but cannot go to another player for a minute (`committeeHoldSeconds`): not traded, not sold, nor what is bought or made with it (`until` on the item, `held` in the balances; `409 on_hold`). What judges with standing sign has no such wait.

It is optional, and each game's choice:

| `committeeHoldSeconds` | For | Against |
|---|---|---|
| `0` | Loot can be sold or given the moment it is picked up | A cheat found a few seconds later has to be followed through whoever has it by then |
| `60` (default) | A little more than it takes the game to find a cheat by itself, so it is undone before it reached anybody; players hardly notice | A minute before a trade |
| Hours or days | Time for your staff to look at what was reported | Honest players wait too: worth it for few things of much value |

### Reports, verdicts and appeals

**Nobody loses anything because of what somebody says.** A slow phone, a bad network or two versions of a page can all look like a cheat for a moment, and a player may accuse another out of spite. So the hub tells apart what is *said*, what is *decided* and what is *taken back*:

| | What it is | What it does to the player |
|---|---|---|
| **Report** (`POST /v1/reports`) | What a player, or a committee that replaced its leader, says of another: `fault`, `cheating`, `abuse`, `name`, `other` | Nothing. It is a hint for the staff, one for each reporter, player and kind; those of accounts with standing come first |
| **Verdict** (`POST /v1/admin/verdict`) | What a person of the staff decided after looking, with a reason the player reads | What it says, all optional: a ban (`until`, or `0`: until lifted), what it won undone (`undo`), and, for `cheating`, the reputation of its keys |
| **Appeal** (`POST /v1/appeals`) | The player asks for the verdict to be looked at again: once, in its own words, banned too | Nothing until it is answered |
| **Answer** (`POST /v1/admin/appeal`) | Upheld, or not | Not upheld: the ban is lifted, its reputation is back, and what was undone is given back, sold items' money too |

```ts
// A player, from the game's menu (or `World` for a committee: `fault`).
await hub.report(playerId, 'cheating', 'Went through the wall at 12:40');

// The staff (permission `judge`; with `ban` and `undo` to do those too).
const { accounts } = await hub.adminReports(adminToken);         // who, how many, what was said last
await hub.adminVerdict(adminToken, { account: id, kind: 'clean' });   // nothing there: its reports go
const { verdict, undo } = await hub.adminVerdict(adminToken, {
  account: id, kind: 'cheating', reason: 'Speed hack in three races on 12 May',
  until: 0, undo: { since: Date.now() - 7 * 86_400_000 },
});
// (100 receipts at a time: while `undo.more`, go on with the same verdict.)
if (undo?.more) await hub.adminUndo(adminToken, { account: id, since: Date.now() - 7 * 86_400_000, verdict: verdict!.id });

// The player, on a device it has played on, signed in or banned.
const mine = await session.verdicts();                           // why
await session.verdicts({ verdict: mine[0]!.id, text: 'It was my brother' });

// Whoever answers it: better somebody else than who decided.
const { verdicts } = await hub.adminVerdicts(adminToken, { appealed: true });
await hub.adminAppeal(adminToken, verdicts[0]!.id, false, 'You were right, sorry');   // (`more`: call it again)
```

- **What was taken by mistake can always be given back**: `POST /v1/admin/restore` does it for any undone receipt, without a verdict too. It gives again what the receipt gave, and says so in the ledger (`kind` `restore`). What cannot be done as it was is left as it is and said in `skipped` (`unavailable`: a craft whose materials, given back when it was undone, were spent since).
- **A banned player is told so**: signing in, and any call with its old session, answer `403 banned` with its `account`, and `session.verdicts()` says why.
- **A ban reaches the game in seconds.** `GET /v1/bans` is a list signed by the hub. `World` asks for it now and then (every ten minutes, each player at another moment) and passes it on: the first player to know tells the others, so nobody listens to the banned player any more, wherever it was. The list has a mark of each key, not the key: it tells nothing to whoever does not know the player already. A ban lifted goes round the same way.
- The player sees its verdicts and what it said of others in its data export; not who decided, nor who reported it.

## Privacy (GDPR)

- `GET /v1/me/export` returns everything stored about the player: account, save, holdings, orders, trades, friends, guild, ledger, its verdicts and what it reported.
- `DELETE /v1/me` (body `{ "confirm": "DELETE", "password": "…" }`) erases personal data (email, password hash, Google id, keys, save, friends, guild membership, holdings, open offers, and its scores on leaderboards when the game scores by account id or key) and revokes every session. The pseudonymous account id remains only inside receipts and orders, which are kept as fraud and accounting records — mention this in your privacy policy.

## Bootstrapping trust

A new game has no reputation yet. Start with a low `committeeValuePerHour`: what a normal hour of play gives. For more, let the hub draw witnesses (`witnessedValuePerHour`), run an [edge hub](/guide/edge-hubs), or mark a few machines of yours as trusted judges ([Proof-of-Play](/guide/proof-of-play)). For real-money value, keep `trusted_auditors_only` on.

## Options in both hubs

The two hubs take the same options under different names. Defaults are the same except where the table says otherwise.

| Node (`createHub`) | PHP (`config.php`) | Default |
|---|---|---|
| `secret` · `adminToken` · `googleClientId` | `secret` · `admin_token` · `google_client_id` | — |
| `verifyGoogle` (your own check of a Google ID token: tests, keys you fetch yourself) | — (`google_jwks`, the URL of Google's keys) | Google's published keys |
| `hooks.onReceiptFinal` (see [Extending](/guide/extending#_5-hub-hooks-server-side-reactions)) | `on_receipt_final` | — |
| `now` · `fetch` (the clock and the `fetch` used to reach the anchor hub: tests) | — | `Date.now` · global `fetch` |
| `auditAboveValue` · `requiredAudits` | `audit_above_value` · `required_audits` | `1000` · `1` |
| `judgeMinReputation` · `trustedAuditorsOnly` | `judge_min_reputation` · `trusted_auditors_only` | `100` · `false` |
| `committeeValuePerHour` (receipts signed by players without standing, as a shared thing's committee gives its loot: how much value a player may be given with them an hour; each may sign for the others up to 20 times that, and past it the hub refuses and flags `gift_over_limit`; two signer accounts at least (a guest's or a retired device's signature counts for none, and a committee with a banned player gives nothing); each gift once, to one player, whoever signs it; only `grant` and notes such as a quest step, never what takes or moves a player's things, nor a `score`) | `committee_value_per_hour` | `0`: never (receipts need judges with standing) |
| `witnessedValuePerHour` (the same for a receipt a [witness](/guide/how-it-works#who-watches-the-committee) signed too: a player the hub drew to watch the thing; it is not on hold; `0`: the hub draws none) | `witnessed_value_per_hour` | `0` |
| `committeeHoldSeconds` (how long what such receipts give is on hold: used at once, but it goes to no other player yet) | `committee_hold_seconds` | `60` (`0`: not at all) |
| `undoDays` (days what a receipt changed is kept, so it can be undone) | `undo_days` | `30` (`0`: never) |
| `ratePerMinute` | `rate_per_minute` | `120`: per address for requests without a session (sign-up, login, health; each login costs a password hash). Signed in, each account gets three times that (a player in a room polls every 2 s, with bridges and handshakes on top), and one IPv4 address or IPv6 /64 128 times (players behind one shared address each have their own, five of them in one of its 8 shares too) |
| `trustedIpHeaders` (the headers your proxy writes the player's address in) · `ipOf` | `trusted_ip_headers` | socket address (`toNodeHandler`; Bun, Deno: `withClientIp`) |
| `allowedOrigins` · `sessionTtl` · `bcryptCost` | `allowed_origins` · `session_ttl` · `bcrypt_cost` | none · 7 days · `12` |
| `edgeOnly` · `edgeTicketTtl` · `homeUrl` · `revocationPollMs` | `edge_only` · `edge_ticket_ttl` · `home_url` · `revocation_poll_seconds` | `false` · 900 s · — · 10 s |
| `signalWaitMaxMs` | `signal_wait_max` (seconds) | 25 s in Node · 0 (off) in PHP, where a waiting poll keeps a worker busy |
| — | `signal_wait_slots` | 2: polls that may wait at once in PHP; set it a few below your PHP workers |
| `worlds` · `catalog` · `marketFeeBp` · `tradeTtlMs` · `store` · `economyValues` | `worlds` · `catalog` · `market_fee_bp` · `trade_ttl_ms` · `store` · `economy_values` | see `hub-php/README.md` |
| `publicHoldings` · `publicLedger` | `public_holdings` · `public_ledger` | `'items'` (others see items, not balances or memberships) · `false` (only your own ledger, and judges/auditors) |
| `hooks.onReceiptUndone` (a receipt was undone: take back what your own mechanics gave for it) | `on_receipt_undone` | — |
| `restore` (snapshot) | — (the database) | — |
| `extraRoutes` (your own endpoints under `/v1`, after the built-in ones) | `extra_routes` | — |
| `chatChannels` (public chat channels) | `chat_channels` | `['global']` |
| `maxCharacters` (characters per account) | `max_characters` | `3` |
| `maxDevices` · `maxTabsPerDevice` (devices and tabs playing online at once; `0` = no limit) | `max_devices` · `max_tabs_per_device` | `3` · `3` |
| `currencies` · `exchange` · `markets` (see [Trading](/recipes/trading#currencies)) | `currencies` · `exchange` · `markets` | any currency, no exchanges, one `global` market |
| `lowerIsBetter` (boards where the lowest score wins; names or `prefix*`) | `lower_is_better` | `[]` |
| `committeeSpaces` (shared spaces a committee writes, `'sleep'` for what a `World` thing nobody keeps slept with: a player without standing may write a value signed by the keys of two accounts at least, none a guest, banned or a retired device, each signing `{ t: 'm2p.shared', space, key, version, data }`; each signer account 30 writes a minute at most there; the same trust as committee loot) | `committee_spaces` | `[]` |
| `committeeKeepDays` (days a value of a committee space is kept after it was last written; then it reads as never written) | `committee_keep_days` | `90` (`0`: for good) |
| `committeeBoards` (leaderboards where a committee may put a score: a race's times signed by those who ran it, two accounts at least besides its player; only for boards that give nothing of value; a hundred an hour for each player, apart from its loot; names or `prefix*`) | `committee_boards` | `[]` |
| `sumBoards` (boards that add up, kills or a season's points: each final `score` receipt adds its score, a whole number from 1 to 10^12, once; a total never passes 2^53 − 1; names or `prefix*`) | `sum_boards` | `[]` |
| `maxOpenTrades` · `maxOpenListings` (open offers sent / listings per account) | `max_open_trades` · `max_open_listings` | `50` · `500` |
| `guildMaxMembers` (members per guild; `0` = no limit) | `guild_max_members` | `500` |
| `guests` (`ttlDays`, `perIpPerHour`, `max`; see [Guests](#guests)) | `guests` (`ttl_days`, `per_ip_per_hour`, `max`) | off · when on: 7 days · 5 · `100000` |
| `roomTypes` (kinds of room: `max`, `spectators`, `visibility`, `guests`, `holdSeconds`, `reserved`, `persistent`; see [Rooms with seats](#rooms-with-seats)) | `room_types` (`hold_seconds`) | one type `default`: 8 players, every visibility |
| `maxRoomPeers` (players present in one room at once) · `roomLimits` (other limits by room-name prefix, the longest wins, e.g. `{ 'race-': 8 }`) | `max_room_peers` · `room_limits` | `64` · `m:` and `w:` 1,000, `r:` the biggest of `roomTypes` |
| `edges` (your [edge hubs](/guide/edge-hubs), optional: `url`, `key` and `region` of each; handed to the players with the STUN servers) | `edges` | none |
| `iceServers` (STUN/TURN for the players, `GET /v1/ice`) · `turn` (`urls`, `secret`, `ttl`: your TURN with passwords that expire, added as a plan B) · `turnProvider` (`cloudflareTurn({ keyId, apiToken, ttl })`: TURN from a provider's API, per player) | `ice_servers` · `turn` · `turn_provider` (`provider`, `key_id`, `api_token`, `ttl`) | free public STUN (Cloudflare, Google) · none (12 h when set) · none (4 h when set) |
| `economyPolicy` (your rule for purchases, listings, bids, trades and exchanges; see [Trading](/recipes/trading#your-own-rules)) | `economy_policy` | — |
| `chatLimits` (`maxLength`, `perMinute`, `keep`, `keepDays`) | `chat_limits` | 500 characters · 30 a minute · 200 kept · 30 days |
| `maxItems` (items one account may hold; buying and trading past it fail, earned and paid items never do; `0` = no limit) | `max_items` | `100000` |
| `staffRoles` (role → permissions) | `staff_roles` | `admin: *` · `gm` · `moderator` (see [Running the game](/guide/operations#staff-roles)) |
| — | `data_dir`, `google_jwks` | — |

Fixed limits, the same in both: request bodies 512 KiB (JSON routes 64 KiB, saves and purchases 80 KiB), 10,000 admin flags kept, 16 offline branches per checkpoint.

## Errors

| Code | Status | Meaning |
|---|---|---|
| `bad_request` | 400 | Invalid body or parameters (a query number that is not an integer, a path parameter with invalid percent-encoding or UTF-8) |
| `unauthorized` | 401 | Missing/invalid/expired token or signature |
| `forbidden` · `banned` · `muted` | 403 | Not allowed (wrong owner, self-auditing) · the account is banned (`account`: which one, `HubError.more`; it may [appeal](#reports-verdicts-and-appeals)) · muted by a moderator (messages only) |
| `guest` | 403 | A guest cannot do that (saves, economy, shared spaces, guilds, audits): it must become a full account first |
| `not_found` | 404 | Unknown account, item, order… |
| `conflict` | 409 | Version conflict, already done, duplicate |
| `insufficient` · `item_locked` · `on_hold` · `sold_out` · `expired` · `limit_reached` · `not_accepted` · `too_low` | 409 | Economy rules (`on_hold`: given a short while ago by players without standing, it goes to no other player yet; `not_accepted`: that currency cannot be used there; `too_low`: a bid under `minBid`) |
| `invalid_email` · `too_short` · `too_long` · `too_common` | 400 | Registration or new password refused (email format; password of at least 8 characters, at most 72 bytes, and not a common one) |
| `bad_signature` | 400 | Device key: the proof is not signed by that key (a sixth device key retires the oldest instead of failing) |
| `invalid_purchase` | 400 · 409 | In-app purchase: the store does not confirm it (400), or it was refunded or revoked (409) |
| `invalid_credentials` · `google_invalid` | 401 | Wrong email or password / Google sign-in token not valid |
| `email_taken` · `google_taken` · `name_taken` | 409 | An account already uses that email / that Google account / a character already has that name |
| `room_full` | 409 | The room already holds as many players as the hub allows (`maxRoomPeers`, `roomLimits`), or has no spectator place left; those inside are never refused |
| `room_locked` · `room_banned` | 403 | The room's owner locked it · banned this account from it |
| `elsewhere` | 409 | Renewing a seat: the account is in that room on another device, or in another tab, now |
| `not_guest` | 409 | Upgrade: the account is not a guest's (or the guest expired meanwhile) |
| `device_limit` · `tab_limit` | 409 | The account already plays online on as many devices, or as many tabs of this device, as allowed |
| `too_large` | 413 | Body over the limit |
| `locked` · `rate_limited` | 429 | Login lockout / too many requests |
| `provider_unavailable` · `google_disabled` · `guests_disabled` | 400 | Feature not configured |
| `guests_full` | 503 | The hub already has `max` guests: sign up, or try later |
| `maintenance` | 503 | The server is in maintenance and this account is not allowed in (read `GET /v1/status` for the message) |
| `internal` | 500 | Something failed inside the hub: the detail is in the server's log, never in the answer |
| `not_installed` · `php_8.3_required` · `php_64bit_required` | 503 · 500 · 500 | PHP hub: `install.php` has not been run / the host's PHP is older than 8.3 / the host's PHP is 32-bit (Raspberry Pi OS 32-bit: use the 64-bit one) |
| `unavailable` | 503 · 5xx | Database down (PHP); `HubClient` also uses it for a 5xx that is not JSON, such as a proxy's 502 page |
| `bad_response` | — | `HubClient` only: a 2xx answer that is not JSON (something other than the hub answered) |
| `hub_outdated` | 404 | `HubClient` only: the hub has no `GET /v1/key` (older than 0.5, no rooms with seats): update it |
| `timeout` | — | `HubClient` only: no answer within `timeoutMs` (30 s by default) |

## Check any hub: the conformance suite

```ts
import { HubClient } from '@mesh2play/hub';
import { runConformance } from '@mesh2play/hub/server';
const results = await runConformance({ client: () => new HubClient({ url: 'https://api.mygame.com' }), adminToken });
console.table(results);
```

In this repository: `M2P_PHP_HUB=http://127.0.0.1:8787 npx vitest run packages/hub`.

The same command also runs the **differential test**. It sends identical random sequences (receipts with edge-case values, shop, trades, market, contents, loot, saves, friends) to the Node hub and to the PHP hub, and requires the same answer to every request and the same final state. It passes on SQLite, MariaDB and PostgreSQL, and CI runs it on every change.

Three fuzzers in `examples/fuzz` send odd requests to both hubs and print any 5xx or any answer that differs: `query.ts` (every GET route with odd query strings: arrays, repeats, huge numbers), `body.ts` (every write route with odd bodies: invalid UTF-8, half characters, deep nesting, a byte-order mark) and `auth.ts` (odd `Authorization` headers). Run them with `M2P_PHP_HUB=http://127.0.0.1:8789 npx tsx examples/fuzz/query.ts`. What they found is now in `packages/hub/test/edges.test.ts`.

## Receipt batches

Judges that sign many receipts sign **one Merkle root** for hundreds of them instead of signing each one. The hub checks `members` signatures once and only hashes each receipt, so aggregated receipts are ~10× cheaper.

```ts
import { signBatch } from '@mesh2play/proof';
const signatures = members.map((m) => signBatch(m.secretKey, m.publicKey, receipts));
const { root, results } = await hub.submitBatch({ receipts, signatures, members: memberKeys });
```

`ReceiptBatcher` queues receipts, seals batches and collects signatures until there is a quorum.

## Edge hubs: signalling near the players

Idle signalling polls are most of the hub's traffic. Move them to **edge hubs**: small servers with no accounts database, one or more per region, sharing the anchor hub's `secret`. They answer requests only: the one that links with the players and carries for them is [another program](/guide/edge-hubs), and both can be on the same machine.

1. The game logs in to the anchor hub and asks for an **edge ticket** (`POST /v1/edge/ticket`, valid 15 minutes, lists the account's device keys).
2. It signals through the edge hub chosen for the room with `pickEdge` (rendezvous hashing: everyone in a room meets on the same edge).
3. When the ticket expires, the client renews it from the anchor hub automatically.

```ts
import { pickEdge } from '@mesh2play/hub';
const url = pickEdge('eu-room-12', ['https://edge-eu1.mygame.com', 'https://edge-eu2.mygame.com']);
const edge = await game.edge(url);                    // HubClient with auto-renewing ticket
const signaler = new HubSignaler({ hub: edge, room: 'eu-room-12', peer: key });
```

Run an edge hub with PHP (`'edge_only' => true` in `config.php`, SQLite is enough) or Node (`examples/server/edge-hub.ts`). Give each edge the anchor hub's URL (`'home_url'` in PHP, `homeUrl` in Node) and it pulls bans and erased accounts every 10 s (`revocation_poll_seconds`): their tickets stop working there at once instead of when they expire. If the anchor hub is unreachable the edge keeps its last list, and tickets still expire (≤ 15 min, `edge_ticket_ttl`). An edge whose clock is off (a small machine without NTP) signs its requests with the anchor hub's time, read from `/v1/health`, and logs how far off it is; a clock set back does not pause the polls. Set up NTP anyway: ticket expiry is still checked against the edge's own clock.

**An `edgeOnly` hub holds the hub's key.** `secret` signs every session: whoever reads it from that server can come into your hub as any player, staff included. Run one only on a machine as well guarded as the anchor hub's. An [edge hub of `@mesh2play/edge`](/guide/edge-hubs) has a key of its own instead, and losing it gives nobody else's session.

**Signalling rooms on edges.** A signalling room lives on one edge, the same for everyone (`pickEdge(room, edges)`): the game's mesh room `m:<app>` too. Rooms with seats stay on the anchor hub, which signs the seats. Signalling room limits are set on the edges, where the rooms are.

### When it is worth it

It is **optional**: a game works on the anchor hub alone (PHP on shared hosting included). It is for clients that open their own signalling rooms, as above: `joinWorld` signals through the anchor hub.

**What it is for.** Most of a hub's work is signalling: players saying they are there (polls) and the signals that open links. Taking it off the anchor hub lets a cheap PHP hub serve many more players, and a Node edge answers at once (long-poll) instead of at the next poll.

| | Without an edge (anchor hub only) | With a Node edge |
|---|---|---|
| A link that nobody linked to both can signal (the first ones a player opens) | 1 to 2 s through a PHP hub's polls | A few hundred ms |
| Links signalled through another player (87 to 99 % of them, see [Weave](/guide/weave#links-opened-through-the-mesh)) | Unchanged: they do not touch any hub | Unchanged |
| Load on the anchor hub | Every poll of every player (on PHP, ~34 a minute each in a room, ~3 in the open world) | Logins, seats, saves only |
| Players at once, roughly | ~200 in rooms, ~3,000 in an open world, on PHP shared hosting | ~10,000 per small Node edge, several edges side by side |

**What it costs.**
- **A server to run.** A small VPS (about 5 € a month) with Node, TLS and NTP, kept up, sharing the anchor hub's `secret`. One more thing to update and watch.
- **One edge per room.** Everyone in a room meets on the same edge (`pickEdge`): a very big open world (`w:<app>`) lives on one edge, so raise its room limit there (`roomLimits: { 'w:': 5000 }`).
- **Tickets.** Each player asks the anchor hub for a ticket (15 minutes, renewed by itself); bans and erased accounts reach the edges within ~10 s with `homeUrl`.

**When you do not need one.** A game of rooms of a few players, a few hundred players at once, or one whose players link mostly through each other already (most links in a crowd do): the anchor hub is enough, and an edge only adds a server. Add one when the anchor hub's polls are what limits you, or when first links must open faster than PHP's polls allow. For players on networks that block UDP, what helps is an [edge hub](/guide/edge-hubs) or a TURN.

**Long-poll signalling.** The Node hub holds `GET /v1/signal/poll?wait=20` until a signal arrives (up to `signalWaitMaxMs`, 25 s), so WebRTC handshakes do not wait for the next poll and an idle player costs ~3 requests per minute. `HubSignaler` uses it automatically. In PHP it is opt-in (`'signal_wait_max' => 20`) because every waiting poll keeps a PHP worker busy: turn it on only on a VPS or a dedicated edge, not on shared hosting. At most `signal_wait_slots` polls wait at once (default 2; raise it to a few below your PHP-FPM `pm.max_children`); the others are answered at once and their players poll at the normal pace. Before this cap, 300 players waiting on 4 workers left none for logins, saves or `/health`.

Without long-poll (PHP on shared hosting), a player with nothing to do polls every 25 s, and one that sends a signal polls fast at once. A player already in a small room learns that a newcomer is knocking only at its next poll, and a link that is not open in 20 s gives up, so in rooms that people join (lobbies, races) make everyone a greeter: `greeter: true, greeterPoll: 2000` (30 polls a minute while waiting, within the default rate limit). Platform Race does this.

## Keeping data: Node persistence and ledger archiving

**Node hub.** It keeps everything in memory. `hub.snapshot()` returns the whole state as a string, and `createHub({ restore })` loads it back: accounts, sessions, holdings, receipts and the ledger survive a restart exactly. `examples/server/dev-hub.ts` saves it atomically every 10 s and on shutdown. The snapshot holds password hashes and personal data, so store it like a database. For large games use the PHP hub with MariaDB or PostgreSQL.

**Archiving old receipts.** Final receipts pile up forever, while holdings (balances, items) are already applied to their own tables. Archiving moves old receipts to a compressed file with a Merkle root, so any row can still be proven later, and keeps only their ids, so an archived receipt can never be credited twice. After that, `GET /v1/ledger` reports `archivedBefore`.

```bash
php hub-php/bin/archive.php --days=180 --out=/backups   # PHP: run monthly from cron
```

```ts
const { count, root, ndjson } = await hub.archive(Date.now() - 180 * 86_400_000); // Node
```

Both produce the same Merkle root as `new MerkleTree(rows).root` in `@mesh2play/proof`.

## Capacity

Measured with `examples/bench/hub-load.ts` on a 2 vCPU cloud machine (database on the same machine). Sign-ups and logins are the expensive requests on purpose: each one is a bcrypt hash, ~250 ms of one core at cost 12. The Node hub has one thread, so a burst (everyone logging in again after a restart) queues behind it; PHP spreads it over its workers. Sessions last 7 days and renew themselves, so this happens rarely.

| | Idle poll | Cloud save | Receipts, signed one by one | Receipts, aggregated |
|---|---|---|---|---|
| PHP 8.3 + SQLite, 1 process | ~530 req/s | ~285 req/s | ~970 /s | — |
| PHP 8.3 + MariaDB, 4 workers | ~1,060 req/s | ~600 req/s | ~960 /s | ~8,900 /s |
| TypeScript hub on Node 22, 1 process | ~7,000–9,900 req/s | ~6,000–8,900 req/s | ~800 /s | ~13,000 /s |

By those polls, one small PHP server (2 vCPU) holds roughly **20,000 players of an open world, or 1,800 in rooms**; with edge hubs taking the polls, the anchor hub only sees logins, saves and receipts. See [Scaling to millions](/guide/scaling) for a full plan.

### On a 5 € hosting or a Raspberry Pi

Game traffic goes between players; the hub only sees logins, saves, receipt batches and signalling polls. With the defaults, an idle player polls every 25 s (2.4 requests per minute; each poll also keeps it present in the room), and greeters poll every 2 to 5 s so newcomers connect within a few seconds: everyone in a small room, about 16 of the computers in a big one (`greets`; the hub says how many are in a room), the others being reached through the mesh. A player of `joinWorld` polls its game's mesh and its scene in one request (`also`), and reads the mesh's presence every 30 s, every 2 minutes in a mesh of more than 50: about 3 requests a minute in a big open world (3.5 on a Node hub's long-poll), 7 before 0.5.

Measured: the PHP hub with SQLite, pinned to **one CPU core**, answers about **600 polls per second** at full load. A cheap host will not let you use a whole core all the time, so budget a quarter of it, about 150 requests per second:

| Who | Requests per minute | Players in 150 req/s |
|---|---|---|
| Idle player | 2.4 | ~3,700 |
| Greeter (a computer) | 12 | — |
| Chat closed, with `ChatInbox` | 0 (the signalling poll carries a mail hint) | — |
| Chat open, with `ChatInbox` (3 s while busy, up to 30 s when quiet) | +2 to +20 | — (a short time per session) |
| Matchmaking, polling every 3 s while searching | +20 | — (a short time per match) |
| `joinWorld` player in a room (a poll every 2 s, so newcomers get in at once) | ~34 | ~260 |
| `joinWorld` player in a big open world (its two rooms in one poll) | ~3 | ~3,000 |
| 2,000 players in one open world, about 16 computers greeting in each room (saves every 5 min, a receipt batch every 5 s for each 50 players) | — | ~125 req/s: nearly all that a cheap host gives |

A Raspberry Pi 4 or 5 should land within a factor of two of one cloud core for this work (not measured here: run `examples/bench/hub-load.ts` against yours). For more, add edge hubs for the polls ([Edge hubs](#edge-hubs-signalling-near-the-players)).
