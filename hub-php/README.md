# Mesh2Play hub — PHP edition

The Mesh2Play anchor hub (the anchor of Anchored Mesh) for any low-cost web hosting (cPanel, Plesk, DirectAdmin…). Same HTTP API v1 as `@mesh2play/hub` and verified by the same conformance suite. No Composer, no build step.

Tested with the conformance suite on **MariaDB 10/11, PostgreSQL 16 and SQLite**.

**Requirements**: PHP ≥ 8.3 (8.4+ recommended), extensions `sodium`, `pdo` + a driver (`pdo_mysql`, `pdo_pgsql` or `pdo_sqlite`), `openssl`, `mbstring`. APCu is used for rate limiting when available. With MySQL or MariaDB, a binary log in `STATEMENT` format (not the default in either) does not work: use `ROW` or `MIXED`.

## Install

1. Upload this folder (e.g. as the root of `api.mygame.com`). Prefer pointing the document root at `public/`; otherwise the root `.htaccess` routes requests and blocks `src/`, `data/` and `config.php`.
2. Open `/install.php` (or run `php public/install.php --dsn="mysql:host=localhost;dbname=game;charset=utf8mb4" --db-user=u --db-pass=p --origin=https://mygame.com`).
3. Keep the admin token it prints and **delete `public/install.php`**.
4. `GET /v1/health` must answer `{"ok":true,...}`.

Tested under Apache 2.4 with `mod_php` and the root `.htaccess` (the whole conformance suite and the hostile-input suites pass; `config.php`, `data/`, `src/` and `.htaccess` answer 403). Apache refuses an encoded slash (`%2F`) or broken percent-encoding in a path with its own 404/400 page before PHP runs; `HubClient` reads such pages by their status (`not_found`, `bad_request`). On nginx + PHP-FPM, point the root at `public/` and send every request to `index.php` (a tested server block is in the hub guide); nginx refuses headers over 8 KiB with its own 400 page, which `HubClient` reads as `bad_request`.

To upgrade, upload the new files over the old ones and keep `config.php`: the first request migrates the database (workers take turns). Schema 16 converts MySQL/MariaDB tables to `utf8mb4_bin` once; on a large database, do it at a quiet hour.

## Configuration (`config.php`)

| Key | Default | Meaning |
|---|---|---|
| `dsn`, `db_user`, `db_pass` | — | PDO connection |
| `secret` | generated | HMAC secret for tokens, loot seeds and beacon (keep it secret, never change it) |
| `admin_token` | generated | `X-Admin-Token` for `/v1/admin/*` |
| `google_client_id` | `''` | Enables Google sign-in |
| `allowed_origins` | `[]` | CORS origins of your game |
| `trusted_ip_headers` | `[]` | e.g. `['CF-Connecting-IP']` behind Cloudflare, `['X-Forwarded-For']` behind your own proxy (its last address is used); only when the hub is reachable through that proxy alone |
| `rate_per_minute` | `120` | Requests a minute per address without a session; signed in, three times that per account |
| `audit_above_value`, `required_audits` | `1000`, `1` | Proof-of-Play receipt policy |
| `session_ttl` | 7 days | Session lifetime (seconds) |
| `bcrypt_cost` | `12` | Password hashing cost |
| `edge_only` | `false` | Serve only health + signalling (an edge hub; it needs the anchor hub's `secret`, which signs every session: only on a machine as well guarded as that one) |
| `edge_ticket_ttl` | `900` | Edge ticket lifetime in seconds |
| `worlds` | `[]` | Worlds for the server picker (`id`, `name`, `region`, `capacity`) |
| `catalog` | `[]` | Shop entries (`sku`, `kind`, `price` => [`currency`, `amount`], `attrs`, `unique`) |
| `market_fee_bp` | `0` | Market fee in basis points (gold sink) |
| `trade_ttl_ms` | `600000` | Default lifetime of trade offers |
| `judge_min_reputation` | `100` | Reputation a key needs to judge or audit (unless trusted via `POST /v1/admin/trust`) |
| `committee_value_per_hour` | `0` | Value receipts signed by players without standing (a shared thing's committee giving its loot) a player may be given an hour (each may sign for others up to 20 times that; past it, a `gift_over_limit` flag); two signer accounts at least (a guest's or a retired device's signature counts for none, and a committee with a banned player gives nothing); each gift once, to one player; only `grant` and notes (a quest step), never `consume`, `modify`, `transact` or `score`. 0: never |
| `witnessed_value_per_hour` | `0` | The same for a receipt that a witness signed too: a player the hub drew to watch the thing from outside its committee. It is not on hold. 0: the hub draws none |
| `committee_hold_seconds` | `60` | How long, in seconds, what such receipts give is on hold: used at once, but it goes to no other player yet (trades, the market), nor does what is bought or made with it. 0: not at all |
| `undo_days` | `30` | Days what a receipt changed is kept, so it can be undone (`POST /v1/admin/undo`). 0: never |
| `trusted_auditors_only` | `false` | Only operator-trusted keys may audit (recommended with real-money value) |
| `economy_values` | currency 1, item 100, entitlement day 10, permanent 10000, modify 100 | Value floor of economy receipts (`currencies` => per-currency overrides) |
| `on_receipt_final` | `null` | Callable `fn ($receipt, $id, $db)` run after each final receipt, and when one undone by mistake is given back |
| `on_receipt_undone` | `null` | Callable `fn ($receipt, $id, $db)` run after a receipt is undone (`POST /v1/admin/undo`): take back what your own mechanics gave for it |
| `extra_routes` | `[]` | Your endpoints: `[['GET', '/game/x', fn ($ctx, $db, $app) => [...]]]` (served under `/v1`) |
| `chat_channels` | `["global"]` | Public chat channels players post to and read (`/v1/messages`); `[]` for none |
| `max_characters` | `3` | Characters per account (`/v1/characters`), 1–100 |
| `max_devices`, `max_tabs_per_device` | `3`, `3` | Devices and tabs per device an account may play online from at once; `0` = no limit |
| `max_items` | `100000` | Items one account may hold; buying and trading past it fail (`limit_reached`), earned and paid items never do; `0` = no limit |
| `max_open_trades`, `max_open_listings` | `50`, `500` | Open trade offers sent and open market listings per account (`limit_reached`); `0` = no limit |
| `guild_max_members` | `500` | Members per guild (`limit_reached` on join); `0` = no limit |
| `guests` | `null` (off) | Guest accounts with no email: `['ttl_days' => 7, 'per_ip_per_hour' => 5, 'max' => 100000]`. A guest plays online but keeps nothing on the hub (saves, economy, shared spaces, guilds and audits answer `guest`; its receipts are rejected) until `POST /v1/auth/upgrade` adds an email and password. Unused for `ttl_days`, it is deleted and its names freed |
| `max_room_peers` | `64` | Players present in one signalling room at once. A newcomer to a full room gets `409 room_full` (those inside never); written first and counted after, so parallel requests never overfill it |
| `room_limits` | `[]` | Other limits by signalling-room prefix, the longest wins: `['r:' => 8, 'm:' => 1000, 'w:' => 1000]` (`m:` is the game's mesh room, `w:` its open world) |
| `room_types` | `null` (one type `default`: 8 players, every visibility) | Kinds of room players may create: `['race' => ['max' => 8, 'spectators' => 4, 'visibility' => ['public', 'private'], 'guests' => true, 'hold_seconds' => 60, 'reserved' => 0, 'persistent' => false]]`. A mistake stops the hub with a clear message |
| `edges` | `[]` | Your [edge hubs](https://serot-dev.github.io/mesh2play/guide/edge-hubs), optional: `[['url' => 'https://edge.example.com', 'key' => '…', 'region' => 'eu']]`, handed to signed-in players with the STUN servers |
| `ice_servers` | free public STUN (Cloudflare, Google) | STUN (and fixed TURN) servers handed to signed-in players by `GET /v1/ice`, so players on different networks can connect. Change them, add your own, or `[]` for none |
| `turn` | `null` | Your TURN as a plan B, with a password per player that expires (coturn `use-auth-secret`): `['urls' => ['turn:turn.mygame.com:3478'], 'secret' => '…', 'ttl' => 43200]` |
| `lower_is_better` | `[]` | Leaderboards where the lowest score wins (lap times): names or `prefix*` |
| `sum_boards` | `[]` | Leaderboards that add up (kills): each final `score` receipt adds its score, a whole number from 1 to 10^12; names or `prefix*` |
| `committee_spaces` | `[]` | Shared spaces a committee writes (`'sleep'`: what a thing nobody keeps slept with): a player without standing may write a value signed by two accounts at least, none a guest, banned or a retired device; 30 writes a minute at most for each signer account |
| `committee_boards` | `[]` | Leaderboards where a committee may put a score (names or `prefix*`): two accounts at least besides its player, a hundred an hour for each player, apart from its loot; only for boards that give nothing of value |
| `committee_keep_days` | `90` | Days a value of a committee space is kept after it was last written; then it reads as never written. 0: for good |
| `staff_roles` | `admin` (all), `gm`, `moderator` | Role → permissions on `/v1/admin/*` with the staff member's own session (`grant`, `resolve`, `undo`, `judge`, `trust`, `ban`, `mute`, `kick`, `flags`, `announce`, `maintenance`, `roles`, `rooms`, `*`) |
| `currencies` | `[]` | Rules per currency: `['gems' => ['earnable' => false, 'tradeable' => false]]` |
| `exchange` | `[]` | Fixed-rate exchanges: `[['from' => 'silver', 'to' => 'gold', 'give' => 100, 'get' => 1]]` |
| `markets` | `['global' => []]` | Markets and their rules (`currencies`, `feeBp`, `auctions`, `bidStepBp`, `auctionMinMs`, `auctionMaxMs`, `noteMax`) |
| `economy_policy` | `null` | Callable `fn (array $e): ?string` asked before every purchase, listing, bid, trade and exchange; a returned code refuses it (409) |
| `chat_limits` | 500 chars, 30/min, 200 kept, 30 days | `['maxLength' => …, 'perMinute' => …, 'keep' => …, 'keepDays' => …]` |
| `home_url`, `revocation_poll_seconds` | `''`, `10` | Edge hubs: the anchor hub to pull bans, erasures and the maintenance status from, and how often |
| `signal_wait_max` | `0` | Longest a signalling poll may wait (long-poll, seconds; each waiting poll keeps a PHP worker busy) |
| `data_dir` | `data/` (the installer picks it; it is never served) | Where the hub keeps small files: the beacon's hash chain (it holds future beacon values: never in a served folder), schema flags, Google's keys |
| `google_jwks` | Google's URL | Where Google's sign-in keys are fetched |
| `public_holdings`, `public_ledger` | `'items'`, `false` | What a player sees of another account (`'none'`, `'items'`, `'all'`), and whether anyone may read anyone's ledger (judges and auditors always may) |
| `store` | `[]` | Real-money products and providers: `products`, `success_url`, `cancel_url`, `stripe` => [`secret_key`, `webhook_secret`], `webhook_secret` (generic provider) |

## Layout

```
public/index.php     front controller
public/install.php   installer (delete after use)
src/App.php          routes and logic
src/Canonical.php    canonical JSON + Ed25519 (compatible with @mesh2play/core)
src/Db.php           PDO wrapper, schema and automatic migrations (MySQL, PostgreSQL, SQLite)
src/Economy.php      holdings, shop, trades, market, container contents, entitlements, orders (atomic, race-safe)
src/Payments.php     Stripe Checkout + signed webhooks, generic signed webhook
src/Jwt.php          Google ID token verification (RS256)
```

## Test it

```bash
M2P_CONFIG=/tmp/hub/config.php php public/install.php --dsn="sqlite:/tmp/hub/hub.db"
M2P_CONFIG=/tmp/hub/config.php php -S 127.0.0.1:8787 public/index.php
# from the monorepo root:
M2P_PHP_HUB=http://127.0.0.1:8787 M2P_PHP_ADMIN=<token> npx vitest run packages/hub
```

Documentation: see the "The hub (PHP / cPanel)" guide in the Mesh2Play docs. License: MIT.

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
