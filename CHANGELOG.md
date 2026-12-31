# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Breaking
- **One edge hub instead of two programs.** `@mesh2play/edge` now does what a hub in `edgeOnly` mode did, and that mode is gone, with `edgeTicketTtl`, `homeUrl` and `revocationPollMs` (PHP: `edge_only`, `edge_ticket_ttl`, `home_url`, `revocation_poll_seconds`), `POST /v1/edge/ticket`, `GET /v1/edge/revocations`, `pickEdge`, `HubClient.edge`, `HubClient.edgeTicket`, `Mesh2Play.edge` and the argument of `Mesh2Play.worlds`. Instead: run [`@mesh2play/edge`](packages/edge) and list it in the hub's `edges`; `joinWorld` uses it by itself, and no machine but the hub's needs its `secret`.

### Added
- **An edge hub asks the hub for all its players at once** (`POST /v1/edge/relay`, `HubClient.edgeRelay`), over the link each one already has with it. With 2,000 players in one open world and four edge hubs, the hub gets 22 requests a second instead of 718. The players of a room can be on different edge hubs, or on none; when one goes, they take the next or ask the hub themselves. A stolen edge key opens no player's session and reads no signal, and signals are signed, so an edge hub cannot change them. `GET /v1/ice` gives each player its `pass` for it.
- **The staff page (`/admin`) lists the accounts**, with a search by the start of an email, a character's name or an id, and shows only those with a role, banned or muted; a tab for the staff, with who has each role, what it may do, and giving one; what is published on a calendar; and how each edge hub is doing. In code, `adminAccounts`, `adminRoleList` and `adminEdges` (`GET /v1/admin/accounts`, `/admin/roles`, `/admin/edges`).
- **A match can start without everybody** (`rooms.match({ …, min, waitSeconds })`, `HubClient.findMatch`): full at once, or with `min` players at least when the first of them has waited `waitSeconds`. Matches of up to 100 players, where it was 64. [When there are not enough people](docs/guide/rooms.md#2-when-there-are-not-enough-people).
- **[Bots the players move](docs/guide/bots.md)**: a guide, with its code in `examples/bots` and a demo. No server moves them, and they go on when anybody leaves. One person with 39 bots spends 0.4 ms a tick and sends nothing; with more people, at most 365 KB/s each.
- A staff permission, `accounts`: the list of accounts shows emails. Of the default roles, `admin` and `gm` have it. If you set your own `staffRoles` (`staff_roles`), add it to whoever should see the list.
- `examples/bench/hub-players.ts`: how many players one hub holds, over real HTTP. [What it measured](docs/guide/scaling.md#how-many-players-one-hub-holds).
- `EdgeLink.ask`, `EdgeDoorOptions.answer` and `EdgeSignals` in `@mesh2play/weave`; `examples/bench/edge-world.ts`.

### Fixed
- `world.shared` in a room of more than 16 seats: players who did not see each other kept a copy each of every shared thing. There is one of each in the whole room.
- Node hub: after a restart, players that were already polling got no signals until the hub had sent as many as before it.
- Both hubs did work that grew with how many were in the room, and the PHP hub with how many accounts it had. A Node hub with 5,000 players in one open world goes from 79 % of a core to 31 %; on the PHP hub with 6,000, 99 % of the short requests are answered within 0.3 s, where half took 2.5 s.

### Changed
- PHP hub: looking for a match asks for the blocks of a queue once, not once for each pair of tickets.
- PHP hub: schema 37 (`m2p_tickets.min_size` and `wait_s`, `m2p_presence.edge`, `m2p_edges` and three indexes of `m2p_accounts`; `m2p_revocations` is gone), done by itself on the first request.
- Both hubs are split by topic, with the same parts by the same names: `packages/hub/src/parts` and `hub-php/src/Parts`; the conformance suite too, in `packages/hub/src/conformance`. They do the same as before. **To update a PHP hub, upload the whole folder**, `public/` and the new `src/Parts/` included, and keep `config.php`.
- Dependencies up to date. The native core, built from source, needs Rust 1.88 or newer (its cryptography crates do).

## [0.5.0] - 2026-12-30

One entry point, `joinWorld`, on top of everything: it signs in, links the game's players with each other, puts them in rooms or in the open world, and keeps what they share, with nobody waiting for anybody and no game server. [ARCHITECTURE.md](ARCHITECTURE.md) goes through every system; [From 0.4 to 0.5](#from-04-to-05) says what to change.

### Breaking
- **Fewer packages, and a game carries only what it imports.** `mesh2play` (was `sdk` and `client`), `@mesh2play/weave` (`net` and `mesh`), `@mesh2play/verified` (`sync` and `Netplay`), `@mesh2play/proof` (`trust`), `@mesh2play/hub` for the game and `@mesh2play/hub/server` for whoever runs a hub (with `auth`), `@mesh2play/core`.
- **Rules and maps are code to copy, not a package.** What was in `rules`, `world` and `ecs` is the [game kit](docs/examples/game-kit.md) (`examples/game-kit`). `rollDrops` and `DropTable` are in `@mesh2play/core`: a table is plain data, with no `DropTableSchema`, and a chance that is not a whole number of basis points is an error.
- **Only what is for you is public.** Pieces the packages use inside are no longer exported: password hashes and session tokens (use `AuthService`), the checks of Stripe, Apple and Google payments (the hub does them; `@mesh2play/hub/iap` is gone), limits (`ECONOMY_RULES`…), framing, `Probe`, `SealKeys`, `vrfProve`… `lerpBp`, `evasionProbability` and `HUB_API_VERSION`, which nothing used, are deleted.
- **The draw of judges says what it draws**: `sortitionTicket(sk, pk, { beacon, match, epoch }, weight)`, and `verifyTicket` and `resolveSortition` take the same draw. Gone, as nothing used them: `selectTribunal` (use `sortitionTicket`), `shadowMembership`, `shouldAudit`, `commitAudit` and `verifyReveal` (use `blindAuditTask`), `CheckpointChain` (`prev: hashValue(theOneBefore)`), `ipow`.
- **Players on 0.4 and 0.5 do not play together**: `PeerLinks` sends the messages of one turn as one. Update the hub first: it serves both.
- Removed, with what replaces it in the guide: the host model (`TribunalSession`, `FailoverEvent`, `ElasticSectors`, `CrowdShards`, `TimeDilation`, `SectorGrid`, `SectorHandoff`, `RemoteActions`, the native `m2p_sector_*`), the gossip overlay (`MeshNode`, `MeshWire`…), the mode ladder (`ModeController`, `chooseMode`, `game.observe`, `game.mode`), `SimNetwork` and `buildSimMesh` (`SimNet`), `InputRelay.confirmNext()` (`confirmDue()`), `Replicator.reset(client)` (`welcome()`, `ready()`), and the status's `notice` and `noticeUntil` (publish a `notice`).
- **`trustedIpHeaders`** in the Node hub instead of `trustProxyHeaders`: the headers your proxy writes the player's address in (`['cf-connecting-ip']` behind Cloudflare, `['x-forwarded-for']` behind your own), as in the PHP hub.
- `GET /v1/beacon` has a new chain each week: `season` says which, and `commitment` is that week's.
- A receipt the hub rejected by itself is not kept: asking for it answers `not_found`.
- What a player says of another takes nothing from anybody any more, reputation included: only a verdict does.
- Nobody hosts for the others any more, and the names say so: the hub's `minReputationToHost` is gone (`judgeMinReputation` is the one that counts, 100 by default), `canHost` is `canJudge` (a key the operator trusts included), `minToHost` is `minToJudge` and `rankHosts` is `rankByRtt`.
- `RollbackSession` takes late inputs as far back as its `history`; `BeaconVerifier` refuses a value more than `maxGap` epochs ahead (100,000), and `InputLedger` one that is not a whole number (`'malformed'`).

### Added: playing together
- **`joinWorld({ hub, app, things })`**: a stored session or a guest, the hub's clock, and the game's players linked at once. `world.rooms`: rooms with seats (a six-letter code, invite links with an expiry and uses, public lists, quick play, matches with players close in skill, waiting lists, spectators, kicks), a seat kept while a player reconnects, the way back into it after the page was closed or reloaded (`resume`), and one place in a room for each account, on the device where it entered last. `world.net()` tells how it is doing.
- **Your own things, at once** (`own`): each player runs what it controls and the others predict it exactly between its changes of input. A player that goes quiet goes on as an Echo for a moment; nobody stops. One that leaves its screen (a locked phone, a page in the background) stops at once on every screen, with nothing left pressed (`away` in the view), and is where the others saw it when it is back; the bots it runs go on. A shot is checked against where its target was when the shooter saw it (`ctx.at(action.seen)`).
- **Shared things** (`world.shared`): a boss, the ball, a door, a chest, a board, kept by a small committee of the players near it. One leads and the others run every tick too; its substitute shows what comes next while it is late, so nobody sees the thing stop when it goes, and no action is lost or run twice. The lead goes to the member nearest the others (a computer before a phone), or to whom the state says (`lead`: the player with the ball). `attempt` says how an action went (`confirmed`, `conflict`, `undone`), `add` counts points exactly, `fair` puts who was first first, `sleep` keeps the thing on the hub while nobody is there.
- **In turns** (`turns`, `world.turns`): chess, cards, a quiz, a vote. Moves run one by one, each checked with your rules on what the one before left; yours shows at once and is taken back if it is refused; a time per turn, and chess clocks. [In turns](docs/guide/turns.md).
- **Matches every screen runs whole** (`lockstep`): rollback over a room's players (fighting games, sports), or orders only (`maxPrediction: 0`: strategy with thousands of units).
- **Things nobody keeps** (`world.ambient`): the weather, a patrol's route, worked out on every screen from the shared clock, with no message.
- **The open world**: no rooms and no sectors. Each player links with those near it (Voronoi areas), sees its nearest 16 one by one and the rest of the crowd through its neighbours, and leaves one place for another with no pause. Rooms with more than 16 seats (a battle royale) play the same way.
- **What many follow** (`world.topic`, and `crowd` in a shared thing): two trees, each player passing things on in one of them only, so nobody waits while one mends; totals exact and signed. A world boss with 1,000 players in one place shows every change within half a second.
- **What each player may see** (`visibleTo`): fog, walls, stealth, a hand of cards. What a player may not see is not sent to it.
- `dmath` (`sin`, `pow`… with the same digits in every browser), `plain` (says where a state is not plain JSON), `HyperLogLog`, `rendezvous`.

### Added: the network
- **Weave**: a pair that cannot link, or links badly, is carried by a player linked to both, sealed end to end; TURN goes last. The nearest neighbours by round trip (the Netmap), links signalled through the players in a few round trips and not through the hub, players that are gone found in about two seconds, links that recover by themselves.
- **When a player's upload is full**, only the newest of each thing goes, what waited longest first: on a line that takes a third of what is sent, states are 0.1 s old instead of 9 s and growing.
- **Edge hubs** (`@mesh2play/edge`, optional): a player that is always there, on a small server of yours, for those whose networks block UDP. The hub lists them (`edges`). [When to use one](packages/edge/README.md).
- STUN and TURN from the hub (`GET /v1/ice`): free public STUN by default, a TURN of your own or from a provider with credentials per player.
- `SimNet`: players on a simulated network, the same run for the same seed, with the faults a real game meets. `examples/storm` runs a whole world on a bad night: leaders that crash, a split, slow screens, cheats.

### Added: trust
- **What a shared thing gives, kept by the hub** (`gives`): the committee signs it, and the hub gives each gift once, within what a player may be given an hour, which is higher when a player far from it, drawn by the hub, watched it. What players without standing give is on hold for a minute.
- **Nobody is taken for a cheat because somebody says so.** A leader at fault is replaced by its committee, and nothing else happens to it; reports are hints for your staff; a verdict can be appealed, a ban reaches the game in seconds, and undoing what a cheat caused follows it wherever it went.
- Every action on a shared thing is signed by its player and checked away from the page's thread.

### Added: running the game, in both hubs
- **The staff page** (`/admin`, English and Spanish, on a phone too): who is online and how they are connected, reports, appeals, players, what is published, the record of what staff did. Accounts with roles.
- **News, events and settings without a new version** (`adminPublish`): with a schedule, a text per language and an audience, signed by the hub and passed on by the players; every screen turns each on at the same tick.
- Guests (who become full accounts with an email or with Google), room types and limits (1,000 players in a game's mesh and in its open world, and a room as big as its type says, with nothing to set), leaderboards that add up (`sumBoards`), that give each player's name and where you are, and that those who played may sign (`committeeBoards`), several worlds of one game, long-poll on both hubs, about 3 requests a minute for each player of a big world.
- **Platform Race** (`projects/platformer`), a complete game, also as a zip: races of up to eight with rooms, bots, five circuits, a shop, sign in with Google, and rankings that hold against modified games (the others run each race again before they sign its time), on a phone or a computer.
- `ActionInput` (`mesh2play`): keyboard, gamepad and touch by action, with bindings the player can change.

### Fixed
Bugs of 0.4, each with its number in [AUDIT.md](AUDIT.md):
- **Links.** Signals could be lost on the PHP hub with MySQL or PostgreSQL (#397), delivered twice (#398), taken for its own by a page just loaded again, which then did not link with the others (#452), or left waiting for up to 25 s (#399); a lost offer or answer took 20 s to be tried again (#440); a link that gave up, or that the other side had started over, stayed open for one of them (#420, #421); a message over 256 KiB broke the link (#442); WebTransport that failed could stop a Node process (#441), and did not reconnect after a drop (#430); `HubSignaler` did not start again after a limit (#434).
- **Rollback.** `Netplay`: two players that dropped each other both stopped (#400); a screen that slept stayed frozen (#422); a player leaving could freeze the match (#436) and took seconds to be let go (#437).
- **Hubs.** The contents of hidden holdings were shown (#417); signals could be sent from outside a room (#418); no limit of players in a room (#392); an account's rate limit was too low for playing (#404), and shared by a school's players (#439); a judge could sign for its own device key (#443), and what was given to a device key was lost (#444); a report took reputation with no proof (#446); three connections down at once flagged a whole crowd (#445); an erased account still counted as one (#447); a failure in the Node hub was not logged (#449); a player with two devices was twice on a leaderboard (#450); on the PHP hub with MariaDB 11.6 or later, several requests at once on one row could answer `500` (#451): its transactions now read at `READ COMMITTED`, which needs a binary log in `ROW` or `MIXED` format (the default).
- **Rules.** `ipow` rounded past 2^53 (#429); `History.at` could go back further than `maxRewind` (#431); a beacon value from far ahead froze its verifier (#432); `InputLedger` took a sequence that was not a number (#433); a judge listed twice counted twice (#435); a signature could be good on one machine and not on another (#453); the private draw of judges could be won by trying (#454), and a beacon value written in capitals gave another draw (#455).
- **Attacks on a hub.** The password brake let attempts sent at once through (#456); rejected receipts (#457), names a player makes up (#458) and unpaid orders (#459) were kept without end; behind your own proxy a player could make up its address (#460); the PHP hub's limit of requests with APCu let requests at once through (#461); the beacon repeated its values every week (#463). And an account's 106th device (#462), and waiting on others without a deadline (#464).
- **Links and chat.** A `TicketIssuer` ticket for a subject with a dot (an email) never worked (#465); the chat between players broke family emoji and Persian (#466); a WebTransport session with no ticket stayed open (#467).
- **Rollback and replication, read again.** A relay with nobody in it froze its server (#468); a match took the state that repairs it from anyone (#471); letting go of a player could part the screens (#469); a long silence could leave a field wrong for good (#470); comparisons never finished stopped the checks (#472).
- **The client.** Actions recorded during a `sync` were lost (#473); opening the chat left the player walking (#474); a mirror that did not answer left the game loading (#475).
- **Native.** C# could free an object still in use, and C could not tell a 0 from an error (#476).
- **Docs.** The recipes linked players with no STUN server, so most could not play over the internet (#393).

### Documentation
- Written again, in English and Spanish, in one order: start, understand, build, run your hub, security, reference. Each thing is explained in one place, with a drawing (32, that also read on a phone and in the dark), and with uses that are not games beside those that are.
- New: [When something fails](docs/guide/troubleshooting.md), [Your first online experience](docs/guide/virtual-room.md) (a virtual room, `examples/virtual-room`), [ARCHITECTURE.md](ARCHITECTURE.md), and the Spanish `CONTRIBUTING` and READMEs of the PHP hub and the native core. Old addresses lead to the new pages.
- [Your first game](docs/guide/quick-start.md), the virtual room and the board are whole now: three files to copy, and it works. A test follows the three pages to the letter in two browsers (`examples/browser/e2e/start.mjs`).
- The pictures of the installer and of the staff page are taken by their tests (`npm run docs:captures`). The installer fits a phone's screen.

### From 0.4 to 0.5

#### 1. The hub first

Update the hub before the game: a 0.4 game works with a 0.5 hub, but a 0.5 game needs a 0.5 hub (`joinWorld` says `hub_outdated` otherwise).

- **PHP:** upload the new files over the old ones and keep `config.php`. The first request updates the database.
- **Node:** the hub is imported from `@mesh2play/hub/server` now: `import { createHub, toNodeHandler } from '@mesh2play/hub/server'`.
- **Edge hubs**, if you have any: the same, after the anchor hub.
- **Check it:** `https://<your hub>/v1/status` has `signIn` in its answer (a 0.4 hub has none).

What the game's owner should look at, in `createHub` (Node) or `config.php` (PHP):

| | What changes |
|---|---|
| `roomLimits` / `room_limits` | A game's mesh (`m:`) and its open world (`w:`) hold 1,000 players and a room with seats as many as the biggest type has; before, 64 each. What you set goes first |
| `roomTypes` / `room_types` | New. Rooms with seats: how many players, who gets in, how long a seat is kept. `joinWorld` needs them to create rooms |
| `notice`, `noticeUntil` in the status | Gone: publish a `notice` ([News, events and settings](https://serot-dev.github.io/mesh2play/guide/operations#news-events-and-settings)) |
| `ratePerMinute` | A signed-in account gets three times as much |
| `minReputationToHost` / `min_reputation_to_host` | Gone. `judgeMinReputation` / `judge_min_reputation` (100 by default) is what a key needs to sign as a judge: if you had raised the old one, set this one |
| Reports | What a player says of another is a hint for your staff and takes nothing from anybody; only a verdict does ([Reports, verdicts and appeals](https://serot-dev.github.io/mesh2play/guide/operations#reports-verdicts-and-appeals)) |

#### 2. The packages

| 0.4 | 0.5 |
|---|---|
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` (`createI18n` in `mesh2play/i18n`) |
| `@mesh2play/net` | `@mesh2play/weave` (`msgpackCodec` in `@mesh2play/weave/msgpack`) |
| `@mesh2play/mesh` | `@mesh2play/weave`; `Netplay` in `@mesh2play/verified`; `ReceiptBatcher` in `@mesh2play/proof` |
| `@mesh2play/sync` | `@mesh2play/verified` |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub` | `@mesh2play/hub` for the game; `@mesh2play/hub/server` for whoever runs a hub |
| `@mesh2play/auth` | `@mesh2play/hub/server` |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | the [game kit](https://serot-dev.github.io/mesh2play/examples/game-kit), to copy into your game; `rollDrops` is in `@mesh2play/core` |
| `@mesh2play/core` | the same |

```bash
npm uninstall @mesh2play/sdk @mesh2play/client @mesh2play/net @mesh2play/mesh @mesh2play/sync @mesh2play/trust @mesh2play/auth @mesh2play/rules @mesh2play/world @mesh2play/ecs
npm install mesh2play          # and, if you use them on their own: @mesh2play/weave @mesh2play/verified @mesh2play/proof @mesh2play/core
```

A game now carries only what it imports: one that used the inventory alone goes from 97 KB to 9.

Players on 0.4 and 0.5 do not play together: `PeerLinks` packs messages in a way 0.4 cannot read. Set `clientVersion` in the hub so that open pages reload.

#### 3. What is gone, and what does its work

| 0.4 | 0.5 |
|---|---|
| `TribunalSession`, `FailoverEvent` (a host and its standby) | [`world.shared`](https://serot-dev.github.io/mesh2play/guide/things#shared-things-everybody-s): a committee, with a substitute ready to lead |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | [The open world](https://serot-dev.github.io/mesh2play/guide/open-world): each player links with those near it |
| `CrowdShards`, `CrowdLayout` | Trees: `world.topic`, or `crowd` in a shared thing |
| `TimeDilation` | Nobody slows down: a slow player stops leading instead |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` | `Weave`, `GameMesh` |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | [`SimNet`](https://serot-dev.github.io/mesh2play/packages/weave#simnet-a-simulated-network-the-same-every-time) |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy`, `game.observe`, `game.mode` | The game runs the same with any number of players; a shared thing with few of them is `provisional` |
| `SectorGrid`, `SectorHandoff`, `RemoteActions`, `m2p_sector_*` | `own` for what a player controls, `act` for what many do to one thing |
| `InputRelay.confirmNext()` | `confirmDue()` |
| `Replicator.reset(client)` | `welcome()` and `ready()` |
| `rankHosts()`; `canHost`, `minToHost` in `ReputationBook`; `canHost` in `hub.node()` | `rankByRtt()`; `canJudge`, `minToJudge`; `canJudge` |

#### 4. Then, `joinWorld`

What a game wired by hand in 0.4, and what does it now:

| In 0.4 you wrote | In 0.5 |
|---|---|
| `Mesh2Play.create`, `HubSignaler`, `iceServers`, `PeerLinks`, `connectAll` | `joinWorld({ hub, app, things })` |
| Rooms from a signalling room's presence | `world.rooms`: a code or an invite link, public rooms, quick play, waiting lists |
| Your own position messages and an `InterpolationBuffer` | An `own` kind: its owner runs it, the others predict it exactly |
| A host that runs the monster, and what to do when it leaves | `world.shared` |
| Moves sent over `links` and checked by hand | [`turns`](https://serot-dev.github.io/mesh2play/guide/turns) |
| `Netplay` over a room's links | [`lockstep`](https://serot-dev.github.io/mesh2play/guide/netplay) |
| Who is typing, cursors | `presence` |

Start with the [quick start](https://serot-dev.github.io/mesh2play/guide/quick-start), and read [Committees and trees](https://serot-dev.github.io/mesh2play/guide/committees) for what goes on underneath.

## [0.4.0] - 2026-12-02

### Added
- `@mesh2play/hub`: `HubClock`, the hub's time on every device (measured with `/health`, then moved by the monotonic clock), for world events, daily resets and countdowns that must agree whatever each device's clock says.
- `@mesh2play/sdk`: `game.close()` lets go of the offline log (see Fixed).
- Seven concept examples, each with a page in English and Spanish and a check in Chrome: rooms and matchmaking, world events on the hub's time, decorating your own space, fair loot, playing offline, Proof-of-Play and proximity voice. The examples' kit can join any room, leave it, cut a player's connection to the hub and pass options to the in-page hub.
- `@mesh2play/sync`: `InputRelay.confirmDue()` confirms every tick that is ready, once per server tick. `confirmNext()` is deprecated (see Fixed).
- `@mesh2play/client`: `InterpolationBuffer` takes **`extrapolateMs`**: when the next position is late or lost, the entity keeps moving at its last speed for that long instead of freezing (default 0). The old `(delayMs, maxSamples)` form still works.
- `@mesh2play/mesh`: `Netplay` takes **`predict`**, what to assume while a player's input has not arrived, and `@mesh2play/sync`'s `predict` gets **`ahead`** (ticks since that player's last real input): guess for a few ticks and then assume a stop, so a character runs past where its player let go by those ticks at most instead of by the whole lag (44 px → 12 px at 200 ms in the rollback example). The default still repeats the last input.
- **Concept examples** (`examples/concepts/`): one idea each, running in the docs with its code beside it, two players side by side over real WebRTC through a hub inside the page (or one player per device with `?hub=`): moving and seeing each other, rollback with a lag slider, chat, cloud saves with a conflict between two devices, crafting and skills decided by a host. Played in Chrome by `npm run e2e:browser`.

### Changed
- Releasing: pushing the version's tag (`git tag v0.4.0`, `git push origin v0.4.0`) publishes on npm and creates the GitHub release with its notes from `CHANGELOG.md` and the PHP hub attached; there is no release to create by hand on GitHub any more.
- `@mesh2play/net`: **`proximityVolume` fades as sound does** (`curve: 'inverse'`, the new default): about 6 dB quieter each time the distance doubles, down to silence at `far`. The straight line it used before sounded loud most of the way and then dropped suddenly; it is still there as `'linear'`.
- Concept examples, after testing them by hand: moving with held keys (two at once diagonally) and by dragging, the other players shown with `InterpolationBuffer` and a packet-loss slider; rollback with four ways to show the other player (guess, guess a little then stop, assume a stop, only what really happened) and on-screen smoothing; chat mutes a player automatically after three offensive lines and tells them.
- World boss frames draw each watched player's area of interest in its own panel, and the page explains why a hero shows on one screen and not on another.
- The browser test prints a timeline of each link when it fails; that timeline is what found the WebRTC fix below.
- Docs: every screenshot has a visible explanation under it (what you see, a legend, what to notice) and opens full size on click; five world-boss pictures had a transparent background that hid their titles in the light theme.
- Docs: the live demos have a toolbar: full screen and back, open in a new tab, view the code on GitHub, restart.
- Docs: new page **Where each piece runs** (the hub on PHP hosting, a Node server, Cloudflare Workers or none; the game in browsers, apps and engines, and what Unity, Godot and Unreal can use today), and the menu grouped by purpose.

### Fixed
- Tests: the WebTransport (HTTP/3) test hung for 30 s and failed when its native add-on had not been installed (it is downloaded by an install script); it is now skipped then. The release workflow keeps npm on 11, as the checks on every push.
- PHP hub on SQLite: **the occasional clean-up dropped every closed market listing, even one sold a second before**, so a second buyer got `not_found` instead of `sold_out`, and an auction's page could vanish. The cutoff (sent as text) was compared with an expression, which SQLite sorts after every number; it is now compared with the columns. The clean-up is `Economy::purgeClosed()`, with a test on every database in CI.
- Voice example: with the microphone the voice cut out now and then. Measured in Chrome, the call itself was clean (no packets lost, no gaps), so the cuts came from the browser's microphone filters: the example now lets you switch echo cancellation, noise suppression and automatic gain off, stop and start the voice to compare, and warns that two players on one computer share the microphone. The voice is placed in 3D (HRTF) instead of only left or right. The voice recipe explains sound in 3D in each engine and what to do if the voice cuts out.
- Voice example: it did not sound real with distance. Besides the new fade, the other player's voice now comes from their side (left or right speaker), the circles fit the map, volume and side glide instead of jumping every frame (which clicks), and the meter is in decibels.
- Docs: **the demos on the English pages opened in the browser's language** (Spanish for a Spanish browser): they now always open in the page's language. The note under the concept demos says what the panels are (one player, two devices of one player, or N players) instead of always "both players"; the offline example is a guided list of steps that says what should happen and ticks each one; the Proof-of-Play race lasts 10 s and its messages read as system notices.
- `@mesh2play/sdk`: **a loot roll taken on one device was offered forever on another device of the same account**. The second device kept the old roll in memory, so every `loot()` there returned it and every `claimLoot()` failed with `conflict` until the game was reloaded. `claimLoot` now forgets it on `conflict`, so the next `loot()` gets the current roll.
- `@mesh2play/sdk`: **the game opened again right after closing it could not play offline for up to 15 s** ("being played offline in another tab"): the closed instance kept its hold on the offline log. It is now released when the page is closed or reloaded, and by `game.close()`.
- `@mesh2play/net`: **a message sent the moment a WebRTC link turned `open` could be lost** when the other side was still opening (rare; seen on CI). `RtcPeer` now turns `open` only when both sides are: each announces it on its reliable channel. A 0.3.0 peer, which does not, is taken as open after 1.5 s.
- `@mesh2play/auth` test "rejects tampered tokens" failed 1 run in 256 (it changed only base64 padding bits); it now changes real bytes of each part.
- `@mesh2play/sync`: **after one late tick, `InputRelay` stayed behind for the rest of the match**: `confirmNext()` confirms at most one tick per call, so the wait was never made up and every player guessed `lateTicks` longer than needed. `confirmDue()` confirms the backlog at once; the examples and docs use it.
- Examples, after testing them by hand again: **a click walks the character to that point** (hold and drag to steer) in the move, rollback and duel examples, in a straight line or in the closest of 8 directions without zigzag; before, rollback and the duel needed the button held, the move example walked in an "L", and a gesture the browser cancelled could leave the character walking. The rollback example and the duel now show the other player **only as it really was** by default (never corrected, late by the latency), and in the duel blue is 25% faster than red so the player can get away.
- Click-to-walk in the rollback example and the duel trembled around the point and stopped up to a step away: it steered from where the character was drawn, ignoring the inputs already sent and not yet applied (the input delay). It now plans from where those inputs will put it, and stops on the point within half a step.
- Docs: the rollback example and the duel explain **when each mode suits** (a table per page), and the duel opens in *delay only*: in the same region it is the cleanest picture and its wait is hard to feel; raising the latency shows where rollback pays off.
- The browser checks also play the duel page (a click walks blue there, blue's speed, the three netcodes in both languages, no jumps in the real view) and click in the rollback example.
- Rollback duel demo, second pass: rules at 60 ticks per second instead of 20, and three netcodes to compare (rollback, rollback with a small delay that adapts to the latency as fighting games do, delay only).
- Rollback duel demo: it moved in visible 50 ms steps and got slower the longer it ran (each frame replayed the whole match to check the confirmed state). The fighters are now drawn between their last two positions, rollback corrections glide, the check steps only the new ticks, the latency slider goes 0–300 ms (default 40 ms, "same continent") and says what each value means, and the demo speaks Spanish on the Spanish pages.
- The browser outage test failed now and then with every check passing: the hub request cut when the hub stopped can show up as an empty response, which is now expected like a refused or reset one.
- Docs: with a long title, the demo buttons wrapped under it; now the title is cut with "…" and the buttons stay on the right.
- Docs: the world-boss example said the dashed squares were sector borders; they are each watched player's area of interest.

## [0.3.0] - 2026-11-25

### Added
- `VERSION` in `@mesh2play/core` and the SDK, `App::VERSION` in the PHP hub and `Mesh2PlayInfo.Version` in C# (the Rust crate already had `VERSION`); each bundle starts with its release number.
- Shop and market **categories and filters**: `category` (a kind and every `kind.*`) and `currency` on both, `minPrice` / `maxPrice` on the market, in both hubs, with a conformance check.
- `@mesh2play/sync`: **`History`**, lag compensation for host-authoritative shooters (shots checked against the world the shooter saw, rewind capped).
- Hub (both editions, schema 18): **staff roles** with permissions (`staffRoles` / `staff_roles`), **maintenance mode** with a message and an allow-list, a **notice** for everyone and the newest **client version** (`POST /v1/admin/status`, public `GET /v1/status`, `st` in polls and `/health`), **mute**, **kick**, **temporary bans** (`until`), a **staff log** (`GET /v1/admin/log`); errors `maintenance` and `muted`; `AccountView.roles`. `HubSignaler` `onStatus`; `needsUpdate` in the SDK. Guide **Running the game**.
- Hub: **`economyPolicy`** / `economy_policy` (your rule before every purchase, listing, bid, trade and exchange), per-market `bidStepBp`, `auctionMinMs`, `auctionMaxMs`, `noteMax`, and **`chatLimits`** / `chat_limits`.
- Hub (both editions, schema 19): **auctions** (bids, buyout, refunds, settlement), **several markets** with their own currencies, fee and auctions, seller **notes**, currency rules **`earnable` / `tradeable`**, fixed-rate **`exchange`**, public `GET /v1/economy`; errors `not_accepted` and `too_low`. `@mesh2play/rules`: **`formatMoney` / `parseMoney` / `splitMoney`**.
- `@mesh2play/rules`: `InventoryOptions` (`maxSlots` to grow, `accept` for your own rule), `Inventory.sum` / `list` / `sort`, item `tags`; skills `canLearn` / `canCast` and optional class, level and resource; quest `canAccept`; `AttackKind.hit` / `dodge`. Hub: `maxItems` / `max_items` (100,000 by default).
- `@mesh2play/rules`: **`equipItem`** and **`checkLoadout`** (loadouts without a bag, checked when a peer announces them), `Wearer` level and class optional, `useItem` without a target and from one slot, `Inventory.compact`; a kart racer example.
- `@mesh2play/rules`: equipment `slots` / `blocks` (two rings, two-handed weapons), effect immunities and `prevents`, **`craft`** / `craftable`.
- `@mesh2play/rules`: **`QuestBook`** (quests, chains, dailies, timed), **`EventCalendar`** (world events), passive skills (`SkillBook` `passive` / `passives`), **`useItem`** (consumables), **`damageType`** and `resist` (elemental damage with resistances and weaknesses), **`canHarm`** (safe, PvE, PvP and arena zones, guild wars, duels). Recipe **Quests, events, items and PvP**.
- Recipe **Mounts, pets and skills**; "Make it yours" in the trading recipe; racing, sports and quiz rows in "Which pieces for which game"; a comparison with Nakama, Colyseus, Photon, PlayFab, SpacetimeDB and Trystero in "Why".

### Changed
- PHP: the archive file is owner-only, with a test (`hub-php/tests/archive.php`, in CI); the installer cannot be framed or cached.
- Sync: a stalled `RollbackSession` keeps the input it already sent for a tick (screens drifted under jitter). Hubs: signed-in requests are rate-limited per account (64× per address); chat keeps ZWJ/ZWNJ and left/right marks. PHP: schema 23 (expiry indexes); atomic rate buckets, PostgreSQL commits of ephemeral state without waiting for the disk, `signal_wait_slots`. Client: `<html dir>` for right-to-left languages; `translateDom` fills `aria-label`, `title` and `alt`.
- Hubs: names accept up to 3 combining marks per letter (Hindi, Bengali, Tamil, Arabic), not after Latin, Greek or Cyrillic; `HubClient` sends names in NFC. Edge hubs sign with the home hub's time and keep polling after a clock is set back; revocations are kept 5 min longer. SDK: a tab lock from before the clock was set back is stale. New `examples/server/cloudflare-worker.ts` (the hub in one Durable Object).
- Hub: `toNodeHandler` is typed by shape (`NodeRequestLike`, `NodeResponseLike`), so browser builds importing `@mesh2play/hub` need no `@types/node`, and it keeps several `Set-Cookie` headers apart. PHP: a 32-bit PHP is refused (`php_64bit_required`). Docs: a tested nginx + PHP-FPM block. Build: `scripts/check-overrides.mjs` says when each dependency override can go; `check:packages` type-checks a browser app without `@types/node`.
- SDK: the offline log is stored in pieces of 64 entries (a `record()` rewrites one piece); `game.storageFailed` says when the store refused a write, and unsaved entries are written again. Dev: `typedoc` gets `minimatch` 11 through an override and `scripts/minimatch-for-typedoc` (`npm audit`: 0).
- Hubs: erasing an account removes its leaderboard scores. PHP: schema 22 (SQLite `-wal`/`-shm` owner-only); no `curl_close()` (deprecated in 8.5); the installer refuses a SQLite file named `.php` or inside `public/`. SDK: a second game with another hub on the same origin keeps its data under `m2p@<hub host>`. CI: PHP 8.5, Node 24, and the PHP jobs fail on any PHP warning or deprecation.
- Net: `WebSocketClient` says to pass `WebSocketImpl` on Node 20; the `ws` server side is typed by shape (`UpgradeRequest`), so browser builds need no `@types/node`. Hub (Node): leaderboard reads keep the best 100 (0.9 ms instead of 16 ms at 50,000 players). Packages ship `LICENSE` and `engines: node >=20`. `npm run e2e:browser` also covers a hub outage and a TURN relay (`TURN=`).
- Hubs answer HEAD as GET. PHP: schema 21; the SQLite file and the beacon chain are owner-only; the installer puts `data_dir` in `data/`. Net: `WsServerTransport` sets its limit on the `ws` server (no 100 MiB messages). `HubClient` reads a non-JSON 4xx by its status. New `npm run e2e:browser`: two real Chrome pages, data and voice over WebRTC.
- Hub (Node): `toNodeHandler` can no longer be stopped by a malformed request (bad Host header, TRACE, a body cut off). Names may not mix Latin, Greek and Cyrillic. PHP answers 400 to a signed Stripe body that is not JSON. Net: WebSocket/WebTransport clients stay closed after `close()`; `Negotiator.offer()` never rejects. SDK: a throwing Web Storage or asset cache no longer breaks login or loading. Examples: request timeouts on the Node servers; `examples/bench/soak.ts`. `docs:check` also requires every hub option to be documented.
- Core: `applyBp`/`lerpBp` exact past 2^53; `ipow`/`isqrt` refuse what has no whole answer. Mesh: `PeerLinks` frees a link that does not open in `openTimeoutMs` (20 s). Hub: `verifyGoogle` option. Rules: events refuse NaN times. World: `TileMap` reads the tile a fractional position is in. TypeScript: `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters` on. The load test explains a one-machine setup.
- Hubs: a block also stops trade offers; `dissent` and `offline_branch` flags only for new, meaningful events; Node applies a receipt naming an item twice all or nothing; every error code typed and documented (`internal`, `not_installed`, `php_8.3_required`; `economy_overflow` is a flag, not an HTTP error). Trust: `selectTribunal` gives one seat per node and per account (a tribunal drawn with repeated accounts may differ from before); `BondLedger` refuses totals past 2^53 − 1. Mesh: `Netplay` `isInput`. Client: `<html lang>` set at start.
- Hubs: partial Stripe refunds no longer refund the order (`order_partial_refund`); bids past an auction's end are refused (`expired`); rate limits survive a clock set back, and PHP's is race-free without APCu; edges catch up on bans made while the home hub was down; Google sign-in applies the one email rule in both hubs; `nosniff` in Node, no `X-Powered-By` in PHP. Net: a bad early WebRTC candidate no longer blocks the answer. Client: the joystick lets go on `blur`. Rules: recipes with NaN or negative amounts are `invalid`; `formatMoney` never prints "-0" or "NaN".
- Hubs: `guildMaxMembers` / `guild_max_members` (500); `player:` spaces are their owner's (and trusted servers') only; the last `x-forwarded-for` address is used; the login dummy hash has the configured cost; erasing the account is under the password brake. PHP: guild and party changes are locked against races; `bin/archive.php` reads its file back before deleting anything; the installer requires its form token. Node: `withClientIp` (Bun, Deno), snapshots keep tag-like player data, exact minimum bids. `HubClient`: `timeoutMs`. Net: `FrameReader` stays refused after an oversized frame; no phantom WebSocket connections. Trust: never a receipt without a valid signature. Native: checked grid sizes and null handles; C# binding guards. CI runs every gated conformance check against PHP.
- SDK: offline `loot()` after `record()` no longer throws; damaged stored device keys are ignored. `AttemptChain.lastTick`. Native core: `Rng::int` and `m2p_rng_int` no longer overflow with extreme bounds.
- `MessageRouter` and `MeshNode` strikes fade (a minute / 10 minutes), so long-lived honest clients and relays are not disconnected or banned in the end.
- `Rng.int` rounds fractional bounds down; `AttemptChain` never stores an entry it cannot hash; `selectTribunal` handles fractional weights and huge pools; leaderboards with `lowerIsBetter` / `lower_is_better` (lap times).
- Part-by-part review: `Rng.int` refuses ranges over 2^32 and non-integers (it could loop for ever); `canonicalJson` writes holes as `null`; `FixedLoop` ignores `NaN`; ECS snapshots keep entities without components; `findPath` is real A* (long paths were not found); `FixedPhysics` no longer tunnels through walls; input maps accept any player id; `TokenBucket` survives a clock set back; edge hubs answer `/status`; `clearCookie(name, secure, path)`; `AuthService.changePassword` is throttled and emails are ASCII only.
- Hub (both, schema 20): `maxOpenTrades` (50) / `maxOpenListings` (500) per account; exchange rates that create money in a circle are refused at start; closed trades and listings are dropped after 30 days; an auction's leader is shown only to the bidder and the seller.
- Node `hub.fetch` stops reading a body at 512 KiB; `ExpTable`, `QuestBook` and `History` ignore `NaN`; `DEFAULT_STAFF_ROLES` and `HubStatus` exported.
- Removed the error code `too_many_keys` (nothing returns it since a sixth device key retires the oldest).
- `equipFromInventory` never loses an item a bag with its own rule refuses; `Inventory.put(stack, at?)`.
- Staff cannot hand out roles with permissions they lack; full admins are never locked out by maintenance.
- PHP hub: maintenance status cached in APCu; bids and exchanges validate the body first, as Node does.
- PHP hub: a receipt submitted by several judges at once no longer answers one of them with a `null` status on MariaDB.
- Node hub: open auctions and chat rate limits no longer scan everything on each request.
- Dev dependencies: `vitest` 5.1.2.
- Project renamed from Forja to **Mesh2Play** (`@mesh2play/*`). "Verified Mesh" is now **Mesh mode**; the protocol keeps the name **Proof-of-Play**. The optional server is called the **hub**.
- `@mesh2play/net`: `SignalingHub` renamed to **`SignalingRelay`** (the word "hub" now means the HTTP server).
- Runtime dependencies moved to their current majors: `@noble/curves` and `@noble/hashes` 2, `zod` 4, `jose` 6, `bcryptjs` 3, `i18next` 27, `msgpackr` 2. `npm audit --omit=dev` reports 0 vulnerabilities.
- `@mesh2play/trust`: `verifyValue` enforces strict RFC 8032 Ed25519 rules everywhere and uses native OpenSSL on Node ≥ 22.3 (~3–10× faster receipt verification).

### Added and fixed (thirty-second pass: honest players, devices, economy)
- Hubs: device and tab limits per account (`maxDevices`/`max_devices`, `maxTabsPerDevice`/`max_tabs_per_device`, default 3 and 3; errors `device_limit`, `tab_limit`); `HubClient.tab`; `HubSignaler` `onLimit`.
- Hubs: a sixth device key retires the oldest instead of refusing (`too_many_keys` no longer locks players out); offline syncs can prove they extend the previous one (`from`, `entries`); the market pages (`?after=`, `next`). PHP schema 17; every PHP pattern is anchored strictly at the end.
- `@mesh2play/sdk`: new offline logs start from a unique point; lost sync answers are proven on the next sync; a retired device key is registered again; ids use `getRandomValues` (no HTTPS needed).
- Node hub: an erased account's offline heads are deleted.
- Economy invariant test on both hubs.

### Fixed
- PHP hub on MariaDB 11.6+: a row changed by a parallel request (error 1020, `innodb_snapshot_isolation` is on by default there) answered `500`; the transaction is now retried like a deadlock.
- PHP hub on PostgreSQL with a linguistic locale (`en_US.UTF-8`, the default of many hosts): shared-data listings came back empty and the per-space key limit was not counted, because text was compared ignoring punctuation and case. Text columns now use `COLLATE "C"` (byte by byte, as MySQL, SQLite and the Node hub); existing installs are converted on upgrade (schema 24).
- CI: the documentation coverage check runs after the build it reads.
- PHP hub on PHP 8.5 with MySQL/MariaDB: a deprecation notice (`PDO::MYSQL_ATTR_FOUND_ROWS`) on every request; it now uses `Pdo\Mysql::ATTR_FOUND_ROWS` where it exists.
- CI: one failing combination no longer cancels the others.
- CI: PHP is set up without Xdebug, whose startup warning (JIT disabled) failed the PHP-warning check; GitHub actions updated to their Node 24 versions.

### Fixed (thirty-first pass: real life breaks things)
- `@mesh2play/sdk`: the offline log is read from the store before every write and sync, and one tab records at a time (lock lapsing 15 s after its last action), so two tabs no longer flag an honest player.
- `@mesh2play/mesh` `Netplay`: `onLeftBehind()` and `leftBehind` when this player dropped out and the match went on without it; it stops instead of playing on alone.

### Added (thirtieth pass: gaps of the first week)
- Hubs: `POST /v1/auth/renew` (rolling sessions). `HubClient.renewSession()`.
- `@mesh2play/sdk`: the session is renewed at every start and once a day while the game is open; `game.reconnect()` goes back online after starting offline (`sync()` calls it).

### Fixed (twenty-ninth pass: very few players)
- `@mesh2play/mesh` `ModeController`: going down is immediate when fewer hosts are left than the current quorum. `chooseMode`: `mixed` with a single host is provisional, with the attempt chain.
- Example `examples/few` (1 to 6 players, together and apart, with a frame) and the section "How many players does it take?" in the guide.

### Fixed (twenty-eighth pass: breaking it piece by piece)
- `@mesh2play/sync` `RollbackSession`: with an `inputDelay`, the first delayed ticks are recorded as empty for everybody (the session used to freeze after `maxPrediction` frames); `inputDelay` must be a whole number ≥ 0.
- `@mesh2play/world` `AOIGrid`: huge ranges scan the items instead of every cell; results are checked against the real cell (keys repeat every 65,536 cells); NaN or negative ranges find nothing.
- `@mesh2play/rules`: equipment slots, stats and skill state use own keys only; `"__proto__"` is refused as an item or skill id.
- `@mesh2play/ecs` `World.restore()` validates the whole snapshot before changing anything; `@mesh2play/core` `Rng.setState` refuses bad states.
- `@mesh2play/mesh`: `TimeDilation` ignores broken costs and requires a positive `budgetMs`; `CrowdShards.update` computes the shard count. `@mesh2play/client` `InterpolationBuffer` ignores non-finite samples.
- Fuzzers `examples/fuzz/library.ts` and `examples/fuzz/edges.ts`, described in the contributing guide.

### Added (twenty-seventh pass: thousands in one spot)
- `@mesh2play/mesh`: `CrowdShards` gives a hot spot one host per `perShard` players, growing and shrinking with the crowd (slots by rendezvous hashing, hysteresis, anchor for shared entities, `moves()` for handoffs). Example `examples/crowd` (3,150 players around one boss, frames) and guide section "Thousands in one spot".
- Docs: cost chart (`examples/compare/costs.ts`, EN/ES) and a scorecard in "Why Mesh2Play".

### Fixed (twenty-seventh pass)
- `@mesh2play/world` `RemoteActions`: the owner remembers every action a sender may still retry, not only the last 256 per entity (a boss hit by thousands applied late retries twice); actions sent before the first `tick()` no longer give up at once.

### Fixed (twenty-sixth pass: when things around the hub fail)
- PHP hub: migrations take a database lock, so workers and servers starting on a new schema take turns. Upgrade notes in the hub guide.
- `@mesh2play/hub` `HubClient`: one shared token refresh for concurrent 401s; refresh only on `unauthorized`; non-JSON answers become `HubError` (`unavailable`, `unknown`, `bad_response`).
- `@mesh2play/mesh` `HubSignaler`: failed polls back off (1 s doubling up to `slowPoll`) with jitter.
- Login brake (`LoginThrottle` and the PHP hub): pruning forgets every never-locked key and locks that ended a day ago, so memory and the table stay bounded.

### Added (docs)
- Guide page **Why Mesh2Play** (EN/ES): against client-server and other P2P libraries, costs, where each model wins, and what can be built.

### Added (twenty-fifth pass: characters)
- Hubs: several characters per account (`maxCharacters` / `max_characters`, default 3, up to 100), each with a hub-wide unique name and its own versioned save: `GET`/`POST /v1/characters`, `POST /v1/characters/:id/rename`, `DELETE /v1/characters/:id`, `GET`/`PUT /v1/characters/:id/save`. In the data export, erased with the account, kept in Node snapshots. PHP schema 16. New error code `name_taken`.
- `HubClient`: `characters`, `createCharacter`, `renameCharacter`, `deleteCharacter`, `loadCharacter`, `saveCharacter`; type `CharacterView`. Recipe: [Accounts and characters](docs/guide/accounts.md).

### Fixed (twenty-fifth pass)
- PHP hub on MySQL/MariaDB: every table uses `utf8mb4_bin`, so text compares byte by byte as in the other databases (existing tables are converted on upgrade).
- Both hubs share one rule for guild and character names (3–24 code points after PHP-style trimming) and lower only A–Z in emails; a save without `data` is `null` in both.

### Fixed (twenty-fourth pass: odd requests and races)
- Node hub: concurrent sign-ups with one email no longer create several accounts; a session token must be exactly two parts; request bodies with invalid UTF-8 or lone surrogates are refused.
- PHP hub: a unique-index violation from a lost race answers 409 `conflict`, not 500; the query string is parsed like `URLSearchParams` (literal names, first wins); a leading byte-order mark in a body is skipped.
- Fuzzers in `examples/fuzz` (`query.ts`, `body.ts`, `auth.ts`) and regression tests in `packages/hub/test/edges.test.ts`.

### Added (twenty-third pass: a chat that does not weigh)
- `@mesh2play/mesh`: `ChatInbox` reads hub messages only when there is news (nothing while closed, 3–30 s with backoff while open); `HubSignaler` option `mailHints` and `onMail`.
- Hubs: the signalling poll returns `mail` (newest message id for the player, its guild or party) when asked with `mail=1`; not on edge hubs. `HubClient.poll` takes `{ mail }`.

### Fixed (twenty-third pass)
- `ChatInbox` acts on each mail hint once (a line from a blocked sender no longer makes it refetch on every poll) and backs off while the hub is down.

### Fixed (twenty-second pass: trying to break it)
- Hubs: a player's own shared spaces have a quota (1,000 keys, 4 MiB; PHP schema 15); PHP counts messages per minute with the sender locked.
- `@mesh2play/mesh`: `Netplay` takes a resync state only from the peer it asked; resends inputs at most every 10 frames per peer and a state once per peer and tick. `@mesh2play/net`: `VoiceChat` makes at most one new offer per player every 2 s.

### Fixed (twenty-first pass: coherence)
- Hubs: a player's own shared spaces are exported and erased with the account. Node hub: expired party invites, tickets and old messages are cleaned periodically.
- `@mesh2play/mesh`: `PeerLinks` ignores signals of other connections (voice). `HubClient.adminTrust`.
- Differential test covers messages, parties, matchmaking and shared data; package reference pages list every new piece.

### Added (twentieth pass: every kind of chat, and 3D)
- Hubs: party and public-channel messages (`sendPartyMessage`, `sendChannelMessage`, `messages(cursor, channels)`; `chatChannels` / `chat_channels`); lines from blocked players are left out. PHP schema 14.
- `@mesh2play/world`: `AOIGrid({ layerHeight })` for 3D. `@mesh2play/client`: `InterpolationBuffer` with z, `lerpAngle`.
- New example `examples/sky`; guide: 3D games.

### Added and fixed (nineteenth pass: parties, messages, shared world, blocks, voice)
- Hubs: parties (`/v1/party…`; `createParty`, `inviteToParty`, `joinParty`, `leaveParty`, `kickFromParty`, `promoteInParty`; `findMatch(…, { party: true })`), messages to friends and guilds (`/v1/messages`; `sendMessage`, `sendGuildMessage`, `messages`), shared data with versions (`/v1/shared/…`; `sharedGet`, `sharedPut`, `sharedList`). PHP schema 13. The Node hub's snapshot now keeps shared data and messages.
- `@mesh2play/world`: `VoxelWorld`, `chunkKey`, `chunksAround`. `@mesh2play/net`: `VoiceChat`, `proximityVolume`, `Negotiator` (shared WebRTC signalling; signals carry an optional channel).
- New example `examples/voxels`; recipes: A persistent shared world, Voice; parties and messages in Matchmaking and Chat.
- Fixed: client path segments keep `:`; PHP party join locks the party before reading it (MySQL snapshot).

### Added (eighteenth pass: matchmaking and chat)
- Hubs: matchmaking (`POST`/`GET`/`DELETE /v1/match`; `HubClient.findMatch`, `matchStatus`, `cancelMatch`). PHP schema 10.
- `@mesh2play/mesh`: `Chat` (channels, whispers, mutes; length, flood, control-character, block and filter checks on every receiver).
- Recipes: Matchmaking, Chat.

### Added (seventeenth pass: across sector borders)
- `@mesh2play/mesh`: `Netplay` resyncs a drifted screen from the largest group of equal states (`onResync`). `@mesh2play/sync`: `RollbackSession.resync()`, `history` option.
- `@mesh2play/world`: `RemoteActions` — actions on entities another host owns (hits, heals, requests across a border): retried, forwarded after a handoff, applied exactly once, no impersonation.

### Added and fixed (sixteenth pass: extending without changing the library)
- Node hub: `extraRoutes` (your own endpoints, like PHP `extra_routes`). Both hubs: your endpoints come after the built-in ones and cannot shadow them.
- `@mesh2play/mesh`: `Netplay` desync detection (`checkEvery`, `onDesync`). `@mesh2play/sync`: `RollbackSession.settledState()`.

### Added (fifteenth pass: drops of every kind)
- `@mesh2play/rules`: `assign: 'last-hit'` / `'top'`, `onGround` (items reserved for their owner, personal ones private), `canSee`, `canPickUp`, `pickUpError` (another player's private drop answers `not_found`), `pickedUp`, `GroundDrop`.
- `@mesh2play/rules`: your own conditions: `assign` takes a deterministic function (`LootRule`), `personal` a per-player function; `distributeLoot` is generic over your participant type.
- New example `examples/loot`: four clients, one cheating, every screen rendered; frame in the drops recipe.

### Added and fixed (fourteenth pass: a player goes away)
- `@mesh2play/mesh`: `Netplay` drops a player who left (`dropAfter`, `onDrop`, agreed tick), asks again for inputs lost in an outage, and ignores a drop vote for a player it still hears. `@mesh2play/sync`: `RollbackSession.retire()` and `knownUntil()`.
- New example `examples/party` (4 clients, every screen rendered) with `leave.ts` and `hiccup.ts`; frames in the Netplay recipe.

### Added and fixed (thirteenth pass: frames before, during and after)
- World boss example: `moments.ts` replays a border crossing and a death/respawn with frames; `focus`, `crossings`, `deathLog`; budget split by where heroes stand; retired sectors keep showing handed-over heroes for 1 s (no flicker after a re-cut); frames have their own background.

### Added and fixed (twelfth pass: rooms with friends, borders)
- Hubs: room invites between friends (`POST`/`GET /v1/invites`, `DELETE /v1/invites/:id`; `HubClient.invite`, `invites`, `dismissInvite`). PHP schema 9. New recipe: Rooms with friends.
- World boss example: one vision radius per player for every host around it (players near a border no longer miss each other); `aoi` option, refused if too small for the speed; `near` metric.
- Node hub: refuses to start with an unknown route parameter. Both hubs: attack-attribution state is cleaned periodically.

### Added and fixed (eleventh pass: a 5 € hosting, free IP protection)
- Hubs: polling keeps a player present (idle players vanished after 60 s and nobody could connect to them); both hubs list the most recently active peers first.
- Hubs: `POST /v1/signal/attacked` (`HubClient.reportAttacked`). The hub remembers who signalled whom for 10 minutes (no addresses) and flags an account that signalled three attacked hosts as `ddos_suspect`; reports from accounts without standing are ignored. PHP schema 8.
- `@mesh2play/net`: `FloodWatch` tells a host its line is being flooded (most peers losing half their packets for two seconds), so it hands over before it falls.
- `@mesh2play/mesh`: `HubSignaler` polls every 25 s when idle (2.4 requests per minute; was 10 s) and every 5 s with `greeter: true`. Docs: what fits in a 5 € hosting or a Raspberry Pi.

### Added and fixed (tenth pass: nothing leaks, nothing hangs)
- Hubs: other players see items, not balances or memberships (`publicHoldings` / `public_holdings`); ledgers are private to their owner, judges and auditors (`publicLedger` / `public_ledger`). PHP logs no longer quote database values.
- `@mesh2play/net`: `privacy: 'relay'` hides players' IP addresses (relay-only, filtered candidates).
- `@mesh2play/world`: `SectorHandoff.save()` / `load()` for sector host failover.
- Examples: failover after 500 ms (freeze ~0.5 s), sector host crashes in the world boss, frames in the docs.

### Added and fixed (ninth pass: a world boss with 2,000 players)
- `@mesh2play/sync`: `Replicator.build(…, maxUpdates)` per-client budget; spawns share the budget (closest first); a session never builds or acknowledges ticks older than its start (fixes entities that could vanish for good after a reconnect); faster `ack` and diff; `ReplicaStore.changedAt`.
- `@mesh2play/world`: `AOIGrid` uses numeric cell keys (faster).
- `examples/worldboss` and `packages/mesh/test/worldboss.test.ts`: frames of the truth next to what players see.

### Added (eighth pass: a real game, end to end)
- `@mesh2play/rules`: `distributeLoot` and `lootGrants`: personal, shared or mixed loot with seven assignment rules, split pots, minimum contribution and deterministic uids.
- `@mesh2play/sync`: `ReplicaStore.reset(fromTick)`, `Replicator.welcome()` / `ready()` for reconnects and host changes.
- `@mesh2play/trust`: `rankHosts()`.
- `examples/raid` and `packages/mesh/test/raid.test.ts`: a boss fought to the end by six players on realistic connections, with a host crash, a rejoin, a cheater and loot through the hub.

### Fixed (seventh pass: limits, decoders, hub differences)
- `@mesh2play/sync`: `DeltaCodec` (TypeScript and Rust) refuses NaN/Infinity, `__proto__` fields, ticks and ids beyond 2^53 and `f32` overflow; the Rust decoder cannot panic on crafted keys or overflow on 32-bit targets. `ReplicaStore.apply` validates packets. `RollbackSession.addRemoteInput` / `addConfirmedFrame` return `false` for ticks outside the window a real peer can be in.
- `@mesh2play/net`: `FrameReader` runs in linear time.
- Hubs: rate limits per IPv6 /64; bounded rooms, inboxes, flags (10,000), offline branches (16), rate-limit and login-throttle state; the same body limits (512 KiB / 64 KiB / 80 KiB) and password rules in both; expired trade offers can never be accepted; PHP upgrades add missing columns.
- Docs: every error code, every option in both hubs.

### Added (seventh pass)
- `native/test.sh`: differential fuzzing of the binary codec, TypeScript against Rust. `HubErrorCode` `unavailable`.

### Added (sixth pass)
- Hubs: `POST /v1/auth/logout-all` and `POST /v1/auth/password` (`HubClient.logoutEverywhere()`, `changePassword()`; same in the SDK).
- `@mesh2play/sync`: `Replicator` `acks` mode for unreliable channels (`rep.ack(client, tick)`).
- `@mesh2play/mesh`: gossip repair (`ihave`/`iwant`, `repairMs`), `isMeshWire()`, `stats.repaired`.
- Test suites in CI: concurrency storms, lifecycle, hostile path and query parameters, PHP canonical JSON, packed-package and browser-bundle check.

### Fixed (sixth pass: questions from seven angles)
- Browser bundles no longer pull in `node:crypto` (IAP verification on WebCrypto).
- PHP canonical JSON writes numbers exactly like JavaScript (signatures matched only for some values).
- Both hubs refuse `__proto__` keys, nesting deeper than 31 and NUL-leading keys.
- PHP: row locks and automatic retries under concurrency (no more 500s on deadlocks, duplicate saves or lost races).
- One email rule, one trade order, one rule for path and query parameters (invalid encoding is `bad_request`, never 500).
- SDK `rebuild()` cannot loop when the cursor does not advance.

### Fixed (fifth pass: Node ↔ PHP coherence, production readiness)
- Differential test (`packages/hub/test/differential.test.ts`, in CI): Node and PHP give identical answers to random operation sequences.
- Aligned between hubs:
  - Negative save version is `bad_request`.
  - Friends are sorted by account id.
  - Empty trades are refused.
  - A malformed node id is `404`.
  - Body sizes are counted in bytes; saves are limited to 64 KiB.
- SDK: offline logs, loot seeds and device keys are per account. A second account on the same device no longer inherits the first one's data and can log in (no 409).
- PHP: a single outbound HTTP client (cURL, with streams as fallback); the installer checks for outbound HTTPS.
- `ElasticSectors.load` validates pinned areas.

### Added (fourth pass: everything that was open)
- `npm run docs:check`: every TypeScript doc snippet is compiled against the packages and PHP snippets are linted, in CI.
- `@mesh2play/sync`: `DeltaCodec`, a stateless binary format for `DeltaPacket`s (3.5× smaller than JSON on siege packets); `Replicator` sends removed fields as `null`.
- `@mesh2play/world`: `SectorHandoff`, the packaged handoff protocol.
- Hubs:
  - Revocation feed for edges (`GET /v1/edge/revocations`, `homeUrl` / `home_url`).
  - Long-poll signalling (`?wait=`, `HubSignaler({ longPoll })`).
  - Friend limits and `POST /v1/friends/:id/block`.
  - In-app purchases: `POST /v1/store/iap` and `POST /v1/store/webhook/apple`; products gain `apple`, `google` and `googleType`; Node helpers live in `@mesh2play/hub/iap`.
- Node hub: `hub.snapshot()`, `createHub({ restore })` and `hub.archive()`. The ledger is indexed per player.
- PHP hub: `bin/archive.php`, schema 7 (`m2p_revocations`).
- `@mesh2play/trust`: `blindAuditTask`, `commitAudit` and `verifyReveal`. `AuditTask.claimed` is optional, because auditors never receive it.
- SDK: `store` accepts `localStorage` (any Web Storage); `load<T>()` is typed.
- Native core: `DeltaCodec` and `SectorGrid` (`m2p_delta_*`, `m2p_sector_*`, C# `DeltaCodec`, `SectorGrid`).
- `npm run load`: multi-process load test with real HTTP and WebRTC.
- `docs/guide/threat-model.md`, `AUDIT-SCOPE.md`, `SECURITY.md`.

### Real-time robustness (third pass: sectors, fights, latency)
- **Sticky ownership**: `SectorGrid.ownerOf` / `ElasticSectors.ownerOf(current, x, y, margin)` keep an entity with its sector until it is clearly inside another (border strafing: 603 → 0 handoffs per minute). Replaces `SectorGrid.crossing`, which caused ping-pong handoffs (removed).
- **Encounters are never cut**: `ElasticSectors.pin/unpin`; cut lines move around pinned areas (a boss fight on a quadrant line: 4 sectors → 1). Several levels can split in one update.
- **One layout for everyone**: `ElasticSectors.toJSON()` / `load()` (the region's authority publishes, everyone loads; validated and bounded).
- **Time dilation ignores spikes**: median of the last `window` ticks (default 5) replaces the `smoothing` average; a single GC pause no longer slows a fight. `record(cost, capBp)` lets neighbours sharing a fight keep the same pace.
- **Crowd replication ~2.3× cheaper**: `Replicator` detects changes once per tick for all clients, computes field deltas only for what is sent and picks the top `maxUpdates` in O(n). Removed fields are sent as `null`. New `forget(id)`.
- **RTT cannot be faked**: pongs are timed against the ping actually sent (the wire no longer carries a timestamp). New `measuredRtt(samples)`: median of what others measured, for `latencyWeight`.
- **Peer penalties (gossipsub-style)**: handlers can reject a message by returning `false`; invalid messages are not forwarded; 3 strikes disconnect and ban a neighbour for 10 minutes (`maxStrikes`, `banMs`, `stats.banned`, `penalize`).
- **Eclipse resistance**: `PeerLinks({ reserveOutbound })` keeps a quarter of the slots for links you open.
- **`TribunalSession.isLegitimate`** now accepts only current members and warm standbys (it accepted any candidate).
- **Loot without a round trip in the fight**: `Mesh2Play.loot()` caches the sealed seed (and de-duplicates in-flight requests), so it can be fetched at the pull and answered from memory at the kill.
- New guide: *Sectors in practice* (sizes, handoffs, layouts, sieges, validator latency) and `npm run bench:sectors`.

### Security (second audit pass)
- Rejected receipts are no longer remembered: front-running a receipt with bad signatures cannot block it (race-safe in PHP: only the winning submission finalizes).
- Audits are votes: every dissent must be outvoted (`confirmations − dissents ≥ requiredAudits`); disputes need a clear majority; `POST /v1/admin/resolve` settles them.
- Reputation is conferred only by accounts with standing (fresh accounts can neither pump nor tank a node).
- Exact arithmetic: ≤ 10¹² per operation, balances ≤ 2⁵³−1, entitlements ≤ 100 years, exact market fees; overflows are refused (`economy_overflow`), never rounded.
- Purchase limits are re-checked when payment arrives (`over_limit` orders, admin flag).
- Sealed loot: one roll per stable box id until `POST /v1/loot/claim` — renaming, reloading or not claiming no longer re-rolls.
- Signed gossip: `MeshNode` `identity` + `requireSigned` (verified before de-duplication, so forged copies cannot suppress real messages).

### Added (second audit pass)
- Privacy: `GET /v1/me/export` and `DELETE /v1/me` (GDPR export and erasure) in both hubs.
- Inventory pagination (`after`, `limit`, `next`).
- `Mesh2Play.claimLoot`, `HubClient.claimLoot`, `exportMe`, `deleteMe`, `adminResolve`.

### Security (audit of 2026-11-25)
- **Sybil minting closed**: judges need reputation or operator trust (`judgeMinReputation`, `POST /v1/admin/trust`), must be distinct accounts and never the beneficiary.
- **Value floor**: economy receipts are worth at least what they move (`economyValues`); a small declared `value` no longer skips audits.
- **Audits**: auditors need standing (or must be operator-trusted with `trustedAuditorsOnly`), count once each, and cannot audit receipts that benefit them.
- **Reputation**: one report per account and node.
- Reserved uid prefixes (`shop:`, `order:`, `admin:`); unique shop items use `shop:<sku>`.
- Consuming a container with contents is refused (no stranded items).
- Constant-time comparison of session tokens, edge tickets and admin tokens (TS hub).
- TS hub: client IP no longer taken from spoofable headers unless `trustProxyHeaders`; `toNodeHandler` caps bodies at 1 MB; rate-limit buckets bounded; open trades/listings indexed.
- Stripe webhooks check the paid amount and currency against the order.
- `MeshNode` per-neighbour message budget (flooders are dropped, then disconnected); `PeerLinks` `maxPeers`/`accept`; `Netplay` ignores inputs outside a ±120-tick window.

### Added
- **`transact` receipts**: remove, destroy, modify, add, items and entitle in one atomic step (crafting, paid upgrades).
- Extension points: `hooks.onReceiptFinal` / `on_receipt_final`, `hub.authenticate(req)` / `extra_routes` for custom endpoints; guide "Adding new mechanics".
- `HubSignaler` polls every 300 ms during handshakes (faster connections).

- **`@mesh2play/hub`** (new): versioned HTTP API v1, typed `HubClient`, in-memory reference hub (`createHub`, `toNodeHandler`) and `runConformance` suite.
- **PHP hub** (`hub-php/`): same API for any shared hosting (PHP ≥ 8.3, MySQL/MariaDB, PostgreSQL or SQLite), web/CLI installer, `.htaccess` routing, libsodium signatures, Google sign-in without Composer. Passes the conformance suite.
- **`@mesh2play/mesh`** (new): `MeshNode` overlay (gossip, relays, RTT, pause-aware liveness), `HubSignaler` (WebRTC signalling over HTTP polling), mode ladder (`chooseMode`, `ModeController`), `TribunalSession` failover with verifiable standbys, `ElasticSectors`, `TimeDilation`, `SimNetwork` and `buildSimMesh`.
- **`@mesh2play/sdk`** (new): `Mesh2Play.create` facade (accounts, device keys, saves, sealed loot, attempt chains, modes) and asset integrity (`buildManifest`, `verifyAsset`, `AssetLoader` with mirrors).
- `@mesh2play/trust`: `DrandVerifier` (League of Entropy quicknet, BLS), `sealedRng`, `AttemptChain`.
- `@mesh2play/world`: `FixedPhysics` (integer-only circles, tile collisions, mass separation).
- **Receipt aggregation**: `batchHeader`, `signBatch`, `evaluateBatch` (trust), `POST /v1/receipts/batch` (both hubs), `HubClient.submitBatch`, `ReceiptBatcher` (mesh). ~10× cheaper receipts on the hub.
- **Edge hubs**: `POST /v1/edge/ticket`, stateless edge tickets accepted for signalling, `edgeOnly` / `edge_only` mode, `pickEdge` rendezvous routing, `HubClient.edge()` with automatic renewal (`refreshToken`), `Mesh2Play.edge()`, `examples/server/edge-hub.ts`.
- PHP hub: concurrency-safe upserts on MySQL/MariaDB, PostgreSQL and SQLite; conformance-tested on all three.
- **Ledger**: `GET /v1/ledger` (both hubs), `HubClient.ledger`, `Mesh2Play.rebuild` — valuable state rebuilt from final receipts.
- **Worlds**: `GET /v1/worlds` with online counts (configured worlds, or room prefixes discovered on edge hubs), `HubClient.worlds`, `Mesh2Play.worlds(edgeUrls)` for server pickers.
- **`ManualSignaler`** (`@mesh2play/net`): WebRTC with no server at all, by exchanging copy/paste codes (tested with real WebRTC).
- **Real-money store** (both hubs): products with grants and purchase limits, Stripe Checkout + verified `Stripe-Signature` webhooks, generic HMAC-signed webhook for any provider, order history, refunds flagged, admin grants; **entitlements** (memberships, permanent unlocks) that extend on repurchase.
- **Composition** replaces house layouts: `GET/PUT /v1/assets/:uid/contents` with named `slot`s and `x/y/z/rot` for houses, bases, tunnels, vehicle parts or chests; **`modify` receipts** for upgrades.
- **`Netplay`** (`@mesh2play/mesh`): rollback netcode over `PeerLinks` with redundant inputs; tested under latency and 20% loss.
- Docs: recipes for composition, real-money store, drops and loot, online-as-local; guide "Which pieces for which game".
- **Economy** (both hubs, same conformance checks): holdings tables updated by final `grant`/`consume` receipts (`GET /v1/assets`), shop with server-side catalog and unique items, player-to-player trades with escrow and expiry, market with optional fee, house/container layouts that lock placed furniture. Every operation is atomic and race-safe (conditional updates), verified with simultaneous requests on MariaDB, PostgreSQL and SQLite. Inventory lookups measured at 0.24 ms with 2M items.
- **`PeerLinks`** (`@mesh2play/mesh`): all direct connections of a player in a room (who starts each handshake, newcomers, reconnection, broadcast).
- Docs: Quick start (EN/ES) backed by the runnable `examples/quick-start/run.ts` (real HTTP hub + real WebRTC), Good practices, DDoS and abuse hardening, package sizes; `npm run hub:dev`.
- **Native core** (`native/`): Rust crate `mesh2play-core` with C ABI and C# bindings (Unity, Godot .NET), tested bit for bit against vectors generated from the TypeScript packages.
- PHP hub: automatic schema migrations on upgrade, safe `503 unavailable` when the database is down (no credential leaks).
- Docs: Recipes section (randomness, games without a server, worlds and server picker, economy, deployment and scaling, native engines) with a runnable `examples/recipes/run.ts`.
- CI: native job (Rust, C, C#) and PHP hub job (PHP 8.3/8.4 × SQLite/MariaDB/PostgreSQL).
- Benchmarks: `examples/bench/mesh-scale.ts` (up to 50,000 simulated nodes) and `examples/bench/hub-load.ts` (single vs aggregated receipts).
- Docs (EN/ES): the hub on cPanel, the player mesh, few players/solo/offline, scaling to millions, SDK quick start, new package pages.

## [0.2.0] - 2026-11-25

### Added
- **`@mesh2play/sync`** (new): `RollbackSession` (predict/rollback), `InputRelay`, `Reconciler`, `Replicator` + `ReplicaStore` (delta replication with bandwidth budget), `quantize`.
- **`@mesh2play/net`**: reliable/unreliable lanes (`send(msg, { reliable })`); `WebTransportServerTransport` and `WebTransportClient` (HTTP/3, datagrams); `RtcPeer` and `SignalingHub` (WebRTC, P2P); `connectBest` with automatic fallback; `TicketIssuer`; length-prefixed framing; simulated packet loss in `MemoryTransport`; `now` clock option in `MessageRouter`; `ClientChannel` interface.
- **`@mesh2play/trust`**: ECVRF-EDWARDS25519-SHA512-TAI (RFC 9381) VRF; private sortition (`sortitionTicket`, `verifyTicket`, `resolveSortition`); `latencyWeight`; `shadowMembership`; `MerkleTree`, `verifyMerkleProof`, `snapshotLeaves`, `snapshotMerkleRoot`; bisection disputes (`findDivergence`, `arbitrateStep`); `BondLedger`.
- **`@mesh2play/rules`**: `SkillBook` (learning, costs, cooldowns, global cooldown, range, targets, training levels) and `EffectBook` (buffs, debuffs, DoTs, stacking, tags, modifiers).
- Examples: playable browser rollback duel, Dungeon MMO slice with bots, collaborative whiteboard, full Mesh mode flow, minimal real server, load benchmark.
- Bilingual documentation (English default, Spanish under `/es/`).

### Changed
- Everything (code, comments, errors, API docs) is now in English.
- `GameClient` renamed to `WebSocketClient` and implements `ClientChannel`.
- `Connection` gained `kind`; transports implement `rawSend(msg, reliable)`.
- `CheckpointChain.append` accepts a precomputed state root.

## [0.1.0] - 2026-11-25

### Added
- First release: `core`, `ecs`, `world`, `rules`, `net`, `trust`, `auth`, `client`.
