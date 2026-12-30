---
description: "Every option of the Mesh2Play hub, in PHP and in Node, how its data is kept, privacy, and how to start with trust."
---
# Configure the hub

**The same options in both hubs**: `config.php` in PHP, the argument of `createHub` in Node. All have a default that is safe to start with. The first to set are these:

| Set | So that |
|---|---|
| `secret` | Nobody can sign in as somebody else. Long, random, and never in the repository. The PHP installer makes it |
| `allowedOrigins` | Only your website uses your hub from a browser |
| `roomTypes` | Your rooms have the size and the visibility you want |
| `committeeValuePerHour` | People can win something together: `0`, the default, takes nothing |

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
| `witnessedValuePerHour` (the same for a receipt a [witness](/guide/proof-of-play#who-watches-the-committee) signed too: a player the hub drew to watch the thing; it is not on hold; `0`: the hub draws none) | `witnessed_value_per_hour` | `0` |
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
| `currencies` · `exchange` · `markets` (see [Trading](/guide/trading#currencies)) | `currencies` · `exchange` · `markets` | any currency, no exchanges, one `global` market |
| `lowerIsBetter` (boards where the lowest score wins; names or `prefix*`) | `lower_is_better` | `[]` |
| `committeeSpaces` (shared spaces a committee writes, `'sleep'` for what a `World` thing nobody keeps slept with: a player without standing may write a value signed by the keys of two accounts at least, none a guest, banned or a retired device, each signing `{ t: 'm2p.shared', space, key, version, data }`; each signer account 30 writes a minute at most there; the same trust as committee loot) | `committee_spaces` | `[]` |
| `committeeKeepDays` (days a value of a committee space is kept after it was last written; then it reads as never written) | `committee_keep_days` | `90` (`0`: for good) |
| `committeeBoards` (leaderboards where a committee may put a score: a race's times signed by those who ran it, two accounts at least besides its player; only for boards that give nothing of value; a hundred an hour for each player, apart from its loot; names or `prefix*`) | `committee_boards` | `[]` |
| `sumBoards` (boards that add up, kills or a season's points: each final `score` receipt adds its score, a whole number from 1 to 10^12, once; a total never passes 2^53 − 1; names or `prefix*`) | `sum_boards` | `[]` |
| `maxOpenTrades` · `maxOpenListings` (open offers sent / listings per account) | `max_open_trades` · `max_open_listings` | `50` · `500` |
| `guildMaxMembers` (members per guild; `0` = no limit) | `guild_max_members` | `500` |
| `guests` (`ttlDays`, `perIpPerHour`, `max`; see [Guests](/guide/accounts#guests)) | `guests` (`ttl_days`, `per_ip_per_hour`, `max`) | off · when on: 7 days · 5 · `100000` |
| `roomTypes` (kinds of room: `max`, `spectators`, `visibility`, `guests`, `holdSeconds`, `reserved`, `persistent`; see [Rooms with seats](/guide/rooms#what-the-hub-guarantees)) | `room_types` (`hold_seconds`) | one type `default`: 8 players, every visibility |
| `maxRoomPeers` (players present in one room at once) · `roomLimits` (other limits by room-name prefix, the longest wins, e.g. `{ 'race-': 8 }`) | `max_room_peers` · `room_limits` | `64` · `m:` and `w:` 1,000, `r:` the biggest of `roomTypes` |
| `edges` (your [edge hubs](https://github.com/serot-dev/mesh2play/tree/main/packages/edge), optional: `url`, `key` and `region` of each; handed to the players with the STUN servers) | `edges` | none |
| `iceServers` (STUN/TURN for the players, `GET /v1/ice`) · `turn` (`urls`, `secret`, `ttl`: your TURN with passwords that expire, added as a plan B) · `turnProvider` (`cloudflareTurn({ keyId, apiToken, ttl })`: TURN from a provider's API, per player) | `ice_servers` · `turn` · `turn_provider` (`provider`, `key_id`, `api_token`, `ttl`) | free public STUN (Cloudflare, Google) · none (12 h when set) · none (4 h when set) |
| `economyPolicy` (your rule for purchases, listings, bids, trades and exchanges; see [Trading](/guide/trading#your-own-rules)) | `economy_policy` | — |
| `chatLimits` (`maxLength`, `perMinute`, `keep`, `keepDays`) | `chat_limits` | 500 characters · 30 a minute · 200 kept · 30 days |
| `maxItems` (items one account may hold; buying and trading past it fail, earned and paid items never do; `0` = no limit) | `max_items` | `100000` |
| `staffRoles` (role → permissions) | `staff_roles` | `admin: *` · `gm` · `moderator` (see [Running the game](/guide/operations#staff-roles)) |
| — | `data_dir`, `google_jwks` | — |

Fixed limits, the same in both: request bodies 512 KiB (JSON routes 64 KiB, saves and purchases 80 KiB), 10,000 admin flags kept, 16 offline branches per checkpoint.

## Bootstrapping trust

A new game has no reputation yet. Start with a low `committeeValuePerHour`: what a normal hour of play gives. For more, let the hub draw witnesses (`witnessedValuePerHour`), run an [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge), or mark a few machines of yours as trusted judges ([Proof-of-Play](/guide/proof-of-play)). For real-money value, keep `trusted_auditors_only` on.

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

## Privacy (GDPR)

- `GET /v1/me/export` returns everything stored about the player: account, save, holdings, orders, trades, friends, guild, ledger, its verdicts and what it reported.
- `DELETE /v1/me` (body `{ "confirm": "DELETE", "password": "…" }`) erases personal data (email, password hash, Google id, keys, save, friends, guild membership, holdings, open offers, and its scores on leaderboards when the game scores by account id or key) and revokes every session. The pseudonymous account id remains only inside receipts and orders, which are kept as fraud and accounting records — mention this in your privacy policy.

## If something fails, and what next

- A change does nothing: in Node, restart; in PHP, some hosts keep the old file for a minute.
- Next: [STUN and TURN](/guide/turn), [the panel](/guide/operations).
