---
description: "The HTTP API of the Mesh2Play hub, version 1: every endpoint, every error, receipt batches and the conformance suite."
---
# HTTP API of the hub

The same in the PHP hub and the Node one. From TypeScript, `HubClient` ([@mesh2play/hub](/packages/hub)) has a method for each.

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
| `POST /v1/auth/edge` | An [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) of `edges` comes in by its key: an account of its own, with no email or password |
| `GET /v1/ice` | The game's edge hubs, if it has any, and the STUN/TURN servers for the players' direct connections (signed in), TURN with a password of its own that expires: see [Connecting players over the internet](/guide/turn#what-each-one-does-and-how-to-set-it) |
| `GET /v1/key` | The hub's Ed25519 public key: seats and kicks are signed with it |
| `POST /v1/rooms` · `POST /v1/rooms/join` · `POST /v1/rooms/quick` (`type`) · `POST /v1/rooms/match` (`type`) · `GET /v1/rooms?type=` | Rooms with seats: create, enter by code or link (or wait), quick play, the room of the match this account is in, list public ones (`s.<setting>=` filters); see [Rooms with seats](/guide/rooms#what-the-hub-guarantees) |
| `GET /v1/rooms/:id` · `POST /v1/rooms/:id/seat`, `/leave`, `/kick`, `/lock`, `/transfer`, `/settings`, `/invite`, `/link` | A room for its members: renew the seat, leave; the owner's actions; invite links |
| `GET /v1/admin/rooms` · `POST /v1/admin/rooms/close` | Staff: every room, close one (permission `rooms`) |
| `POST /v1/signal/attacked` | A player reports a flood on one of its keys (needs standing); see [Security](/guide/security#players-ip-addresses-at-no-cost) |
| `POST /v1/signal/witness` | Witnesses for a shared thing, drawn among the computers present in a room and signed (`World` asks; [how](/guide/proof-of-play#who-watches-the-committee)) |
| `GET`/`PUT /v1/save` | Cloud save with optimistic versioning |
| `GET`/`POST /v1/characters` · `POST /v1/characters/:id/rename` · `DELETE /v1/characters/:id` · `GET`/`PUT /v1/characters/:id/save` | Characters of the account (cap `maxCharacters`), each with a unique name and its own save; see [Accounts and characters](/guide/accounts) |
| `POST /v1/receipts` · `POST /v1/receipts/batch` · `GET /v1/receipts/:id` · `POST /v1/audits` | Proof-of-Play receipts (single or aggregated) and audits |
| `POST /v1/edge/relay` | What an [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) asks for all its players in one request: who comes into a room, stays or leaves, the signals they send and those that wait for them, and who is in each room. Each player is spoken for with the `pass` that `GET /v1/ice` gave it (15 minutes) |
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
| `GET /v1/admin/accounts?q=&is=&after=&limit=` | The accounts, the newest first, 100 a page at most: those whose email, id or character's name starts with `q` (or with that device key); `is`: `roles`, `banned` or `muted` (permission `accounts`; `is=roles`, `roles` too) |
| `GET /v1/admin/roles` | The staff roles of this hub, and what each may do (permission `roles`) |
| `GET /v1/admin/edges` | Each edge hub of `edges`: whether it is in the game (`up`), when it last asked (`seen`), since when it runs, the players and rooms through it, and how many run at once with its key (`copies`) (permission `flags`) |
| `POST /v1/admin/grant` | Support / compensation grants (admin token or staff with `grant`) |
| `POST /v1/admin/trust` | Mark a node key as operator-trusted judge/auditor (admin token or staff with `trust`) |
| `POST /v1/admin/resolve` | Settle a disputed/pending receipt by hand (admin token or staff with `resolve`) |
| `POST /v1/admin/undo` | Undo receipts with all they caused: `{ receipts: [ids] }` (100 at most) or `{ account, since }` (100 at a time, `more` says there are more), with `preview` and `take` (admin token or staff with `undo`; see [Undoing what a cheat caused](/guide/operations#undoing-what-a-cheat-caused)) |
| `GET /v1/me/export` · `DELETE /v1/me` | Data export and account erasure (GDPR) |
| `GET /v1/nodes/:key` · `POST /v1/reports` | Node reputation; what a player says of another ([a hint, never a sentence](/guide/operations#reports-verdicts-and-appeals)) |
| `POST /v1/appeals` · `GET /v1/bans` | A player's verdicts, and its appeal, signed with its device key (banned too); who may not play, signed by the hub |
| `POST /v1/admin/restore` | Gives back undone receipts: `{ receipts: [ids] }`, 100 at most (permission `undo`) |
| `GET /v1/admin/reports` · `/verdicts` · `POST /v1/admin/verdict` · `/appeal` | What is said of whom, what was decided, and the answers to appeals (permission `judge`) |
| `GET /v1/beacon` | Hash-chain beacon: a value a minute, `epoch` 1 to 10,080, and a new chain with its own `commitment` each week (`season`) (use drand for public randomness) |
| `POST /v1/loot/reveal` · `POST /v1/loot/claim` | Sealed loot seed (same until claimed) |
| `POST /v1/offline/sync` | Offline session head (replay detection) |
| `GET /v1/leaderboards/:id` | Leaderboards (fed by final `score` receipts; each player's highest, or lowest on boards in `lowerIsBetter`, e.g. lap times, or the sum on boards in `sumBoards`, e.g. kills): one row a player, whichever of its devices it played on, with the `name` of its first character; `mine` is the score and place of who asks, on the list or not |
| `GET`/`POST`/`DELETE /v1/friends[/:id]` · `POST /v1/friends/:id/block` | Friends (≤ 100 pending requests sent, ≤ 500 received, ≤ 1000 friends); a block looks like an unknown account to the blocked player |
| `POST`/`GET /v1/party` · `POST /v1/party/invite`, `/join`, `/leave`, `/kick`, `/lead` | Parties: a leader, its own room, queues together; see [Matchmaking](/guide/rooms#parties) |
| `POST`/`GET /v1/messages` | Messages to friends, your guild, your party and public channels (`?channels=global`), kept for the reader; see [Chat](/guide/chat) |
| `GET`/`PUT /v1/shared/:space/:key` · `GET /v1/shared/:space` | Shared data with versions (a persistent world); see [Keep and share a space](/guide/shared-world). In a `committeeSpaces` space, a `PUT` with `signed` (two accounts' signatures) from a player without standing |
| `POST`/`GET`/`DELETE /v1/match` | Matchmaking: one ticket per account, close in skill, blocks respected; full, or with `min` players after `waitSeconds`; see [Rooms and matchmaking](/guide/rooms) |
| `GET`/`POST /v1/invites` · `DELETE /v1/invites/:id` | Room invites between friends (one per friend, 10 minutes); see [Rooms and matchmaking](/guide/rooms) |
| `POST /v1/guilds`, `/guilds/:id/join`, `/leave` · `GET /v1/guilds/:id` | Guilds |
| `POST /v1/admin/ban` (`until` for a temporary ban) · `/mute` · `/kick` · `GET /v1/admin/flags` · `/log` · `/online` | Moderation and who is online (also the `/admin` page): the admin token or a staff session with the permission; see [The panel and day to day](/guide/operations) |
| `POST /v1/admin/roles` · `POST /v1/admin/status` · `GET /v1/status` | Staff roles; maintenance, the newest client version, when something was last published or somebody banned, and how a player may sign in (`signIn`: `guests`, and `google` with the client id) (public `GET /v1/status`; polls and `/health` carry its revision as `st`) |
| `GET /v1/publications[?have=]` · `POST /v1/publications/claim` · `GET /v1/publications/claimed` | [News, events and settings](/guide/operations#news-events-and-settings), signed by the hub (`have`: the time of the document you have; the list is left out while it is the same); claim a gift, once per account |
| `GET`/`POST /v1/admin/publications` · `DELETE /v1/admin/publications/:id` | What is published, waits or ended; publish; end one (permission `announce`; settings, `config`; a gift, `grant` too) |

Errors are always `{"error": "<code>"}` with a meaningful status (`400`, `401`, `403`, `404`, `409`, `413`, `429`).

## Errors

| Code | Status | Meaning |
|---|---|---|
| `bad_request` | 400 | Invalid body or parameters (a query number that is not an integer, a path parameter with invalid percent-encoding or UTF-8) |
| `unauthorized` | 401 | Missing/invalid/expired token or signature |
| `forbidden` · `banned` · `muted` | 403 | Not allowed (wrong owner, self-auditing) · the account is banned (`account`: which one, `HubError.more`; it may [appeal](/guide/operations#reports-verdicts-and-appeals)) · muted by a moderator (messages only) |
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

## Receipt batches

Judges that sign many receipts sign **one Merkle root** for hundreds of them instead of signing each one. The hub checks `members` signatures once and only hashes each receipt, so aggregated receipts are ~10× cheaper.

```ts
import { signBatch } from '@mesh2play/proof';
const signatures = members.map((m) => signBatch(m.secretKey, m.publicKey, receipts));
const { root, results } = await hub.submitBatch({ receipts, signatures, members: memberKeys });
```

`ReceiptBatcher` queues receipts, seals batches and collects signatures until there is a quorum.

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
