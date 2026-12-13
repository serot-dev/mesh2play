# Changelog

Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- **`mesh2play`**, the one entry point (0.5 phase 2): `joinWorld({ hub, game, things, room })` signs in (a stored session, or a guest), syncs with the hub's clock and returns a `World`. Rooms with seats (`world.rooms`: `create`, `join` by code or invite link with a waiting list when full, `quick`, `list`; a `Room` with its code, owner, members, settings and seat, the owner's `kick`, `lock`, `transfer`, `update`, `invite`, signed `link()`s). Inside a room every player shows its seat (`SeatedLinks`): messages from anyone without a valid seat are ignored and a kick (signed by the hub) reaches every screen. Seats are renewed every 20 s; a player that drops keeps its seat for the type's `holdSeconds` while its Echo plays on, then the others drop it; back later with a place free, it gets in again by itself, otherwise it is told (`lapsed`). Closing the page leaves the room at once. The world's things move at once (`move`, `view`, `affect`, `spawn` for bots, `presence`), `match(id, { start })` starts a match at the same hub time on every screen, `send` and `on('message')` carry room messages, and `net()` is the `?net` readout (`waits: 0`). `connectWeb` (WebRTC with the hub's STUN, Weave for players without a direct link) or any other transport (`connect`). Tested with an in-memory hub and a simulated network: seats, intruders, kicks, leaving, spectators, the waiting list, matches, lapsed seats.
- `@mesh2play/verified`: several things per player (`spawn(kind, name)`, `despawn`, seen as `owner/name`: bots), a shared start (`start`: tick 0 at a time of a shared clock, so a race starts for all at once), spectators (`spawn: false`), `on('tick')` after each tick, actions on one's own things (`affect(me, …)`, applied at the next tick), `remove(player)` for a kick, and the thing's `owner` in `StepContext`. Whatever arrives from a player after it said goodbye or was removed is ignored.
- **Platform Race plays on Mesh2Play 0.5**: nobody waits for anybody. Each runner is a race of its own (`soloStart`), run on its own screen and predicted exactly by the others from its buttons; what runners do to each other is decided by the screen of whoever it happens to (`contacts`: fireballs, seekers, mines and blasts, pushes, dropped coins asked from their owner so nobody gets one twice), and items that need the others are aimed by whoever used them. Bots are runners run by the host's screen and race on if it goes. A runner whose signal drops races on as an Echo (marked "no signal"); one who leaves is out of every screen at once; a runner whose seat lapsed gets back in by itself. Rooms are the hub's rooms with seats (type `race`), with a queue when full and invite links signed by the hub (`?join=`). Tested with four screens and a bot over 100 ± 50 ms with 10 % loss (same results everywhere, every tick on time), a screen cut off for 5 s and a player leaving mid-race, and in real Chrome.
- **Rooms with seats** in both hubs (0.5 phase 2): room types set by the game owner (`roomTypes` / `room_types`: most players and spectators, visibilities, guests, how long a dropped player's seat is kept, reserved places, kept when empty); rooms with a code, a visibility (`public`, `private`, `friends`, `guild`, `invite`), an owner and settings. The hub hands out seats one at a time (two players taking the last one never both get it; the other waits on a list that lets in the first one waiting) and signs each with its Ed25519 key (`GET /v1/key`, made from the secret, so edge hubs share it), so players accept only peers with a valid seat (`verifySeat`). Seats last 10 minutes and are renewed every 20 s; a player that stops renewing shows as away and keeps its seat `holdSeconds`. The owner kicks (a signed revocation for the others, `verifyRevocation`), bans from the room, locks, hands over, edits settings and invites by name; invite links expire and can have a number of uses; when the owner leaves, the player there longest owns the room. Quick play by type and mode, public room lists filtered by settings, staff list and close rooms (permission `rooms`, added to `gm` and `moderator`). `HubClient`: `hubKey`, `createRoom`, `joinRoom`, `quickPlay`, `rooms`, `room`, `renewSeat`, `leaveRoom`, `kickFromRoom`, `lockRoom`, `transferRoom`, `updateRoom`, `inviteToRoom`, `roomLink`, `adminRooms`, `adminCloseRoom`; error codes `room_locked` and `room_banned`. PHP hub: schema 26 adds the tables by itself. Covered by the conformance suite on both hubs, Node tests with a clock and a PHP test over time (`hub-php/tests/rooms.php`).
- **`@mesh2play/verified`** (0.5 phase 2): Verified P2P. `VerifiedWorld` runs what each player controls at once and never waits for anybody; the others are predicted exactly between their input changes (a state goes when the input changes, twice, and every `keepalive` ticks; each screen estimates the others' clocks), corrections fade out over `smooth` ms, and a player not heard from moves on as an Echo (`hold` ticks of its last input, then `idle` or `echo()`). `affect()` sends an action to another player's thing, applied by its owner. `display: 'interpolate'` draws others slightly behind on a Catmull-Rom curve, the delay following the jitter. Kinds `own` and `presence`; `committeeSize()` for shared things. Tested on simulated networks with 10 % loss, 100 ± 50 ms and 5-second cuts.
- `@mesh2play/core`: `toHex`, `fromHex`, `toBase64`, `toBase64Url`, `fromBase64` (one implementation for every package, safe for large inputs); `rendezvous`, `rendezvousScore` and `twoChoices` (choosing without asking anyone); `HybridClock` (who did it first, across devices).
- **Design contract for 0.5** in `design/` (English and Spanish): the Anchored Mesh architecture rebuilt around five pieces (Anchor hub, Weave, Netmap, Verified P2P, Proof-of-Play) and one entry point, `joinWorld`, with six kinds of data, rooms with signed seats, running the game (ban lists kept by the mesh, publications, telemetry, a federated panel), robustness against cascades, a network of hubs, the package map and the phases. Its public API is written as TypeScript declarations in `design/api/`; `npm run docs:check` compiles them and every TypeScript block of the design pages against them (`scripts/check-design.mjs`).
- `PeerLinks.stats(peer)`: a direct link's path, round trip and, through TURN, whether this player reaches the server over UDP, TCP or TLS. `Netplay` options `maxPrediction`; `Netplay.advantage`, `leave()` and `suspect()`. Platform Race shows a network readout with `?net` in the address (each link's way and round trip, input delay, time ahead, waits and corrections per second).
- Platform Race: the settings (controls, sound, full screen, language, being a bridge) open from a gear in the corner of every screen, before signing in too and on phones; a crossed-out speaker there turns the sound on while the browser keeps the game silent.
- **Who is online**: `GET /v1/admin/online` (`adminOnline`, the admin token or staff with `flags`) and the `/admin` page served by both hubs list each room's players with their account, device, role and how they reach the others (direct on the local network, over the internet or through TURN; room bridge, network bridge or the hub) and what they carry as bridges (players still connecting apart from those with no way). Players send it themselves with the presence they send anyway: `describeConnections` and `HubSignaler.setInfo` (`@mesh2play/mesh`), also `PeerLinks.path`, `Weave.peers` and `Weave.carrying`. Platform Race reports it. PHP hub: schema 25 adds the column by itself.
- **`WorldLinks`** (`@mesh2play/mesh`): a player's connections in a world of sectors. It joins the rooms of its sector and of the sectors it is close to (`want()`, e.g. with `ghostSectors`), so the next host is connected before the player crosses and switching host costs no handshake; all rooms share one Weave Relays (one set of keys and bridges, a peer met in two rooms is linked once); new rooms are joined after a random wait of up to 2 s, so crowds arriving at a spawn point or a teleport destination spread their handshakes; rooms are left 10 s after they stop being wanted. Configurable (`targets`, `greeter`, `staggerMs`, `lingerMs`, `network`, `weave`). Tested in memory and over real WebRTC with a player walking from one sector to the next. The sectors guide has a section on connecting players to a world, with spawn points and choosing hosts.
- `Weave.ping` (and `WorldLinks.ping`): the round trip to a player by whichever way reaches it, to feed `rankHosts` when choosing hosts.
- **Weave Relays** (`@mesh2play/mesh`): players who cannot connect directly are carried by other players. `Weave` wraps a room's `PeerLinks` with the same surface (so `Netplay` and `Chat` work over it unchanged) and reaches every player directly, through a third player of the room, through a bridge elsewhere in the game (`WeaveNetwork`, bridges run by `WeaveBridge` on computers that allow it, `weaveCanBridge()`), or through the hub: room messages always, live play too with `hubLane: { live: true }` on a Node hub that can take it. Messages through anyone else are sealed end to end (`SealKeys`: ECDH P-256 and AES-GCM, sender and receiver bound in, replays refused). A bridge carries only between two players who both asked for each other, within a byte budget; a pair keeps a standby bridge that takes over when one goes and asks for new ones while it has no way. Bridges wait in public rooms of the queue `WEAVE_QUEUE` (`pub:w1:…`), so the hubs need nothing new, and limiting those rooms to one player turns bridges off. `onRoute` reports how every link is made. Tested with fake networks (bridging, forgery, replay, the hub lane, the network request) and end to end with real WebRTC through two bridges, one of which goes. A guide page in English and Spanish, and Mesh2Play's description presents it next to Proof-of-Play. TURN becomes the last resort; networks that block UDP can only be reached through the hub or a TURN over TLS on port 443, and the guide says so. The documentation no longer says that two devices on the same Wi-Fi always connect or that only a few networks need TURN, and Platform Race's publishing guide has a TURN section (fixed credentials from a provider such as Metered, or expiring ones from Cloudflare, which asks for a card) and a table of common problems.
- Platform Race plays over Weave Relays: a player who cannot connect to another still shares the room with it, shown as **Cannot connect** and told why, and races with everyone it can reach; on a computer the game offers itself as a bridge while in a room, which **Settings → Help others connect** turns off.
- **TURN from a provider, per player** in both hubs: `turnProvider` (Node, `cloudflareTurn({ keyId, apiToken, ttl })`, or any object with `name`, `ttl` and `credentials(account)`) and `turn_provider` (PHP, `provider: 'cloudflare'`). Each signed-in player gets its own short-lived TURN password in `GET /v1/ice`, made by the provider's API; the provider's key never leaves the hub, passwords are cached per account for half their life (one call per player and session), what the provider answers is checked (`turnOnly`), and if it fails players still get STUN and the hub waits 30 s before asking again. Players do nothing. Covered by the conformance suite on both hubs against a Cloudflare stand-in, and the game's local hub takes `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN`.
- `@mesh2play/client`: **`ActionInput`**, game controls by action instead of by key. Keyboard, gamepad (the browser's Gamepad API, standard layout, sticks with a dead zone, one pad per player if wanted) and on-screen touch buttons feed the same named actions, read as one bitmask per tick for `Netplay`. The player can rebind keys and pad controls (`capture` waits for the next one), the choice is saved, a key moved to one action leaves the others, nothing stays held when the window loses focus, keys go to the page's own controls first (typing in a text field; Enter and Space on a focused button, such as a menu over the game), and each finger on a touch button is tracked on its own.
- **STUN and TURN from the hub** in both hubs: `GET /v1/ice` hands every signed-in player the servers for its direct (WebRTC) connections, so a game is set up in one place. `iceServers` (`ice_servers`) holds free public STUN servers by default (`DEFAULT_ICE_SERVERS`; the PHP installer writes them into `config.php`), to change, extend or empty; `turn` adds a TURN as a plan B with a password per player that expires (`ttl`, 12 h by default; coturn's `use-auth-secret`), so the secret never leaves the hub. A mistake in either stops the hub at start-up. `HubClient.iceServers()`. Covered by the conformance suite (AUDIT #393).
- **Leaving a room** in both hubs: `POST /v1/signal/leave` takes a key out of a room at once (only its own account can), so its place is free and public room lists are right straight away; before, a player who left kept its place until its presence lapsed 60 s later. `HubClient.leave()` (sent with `keepalive`, so it still goes out while a page closes); `HubSignaler.stop()` sends it after a successful `start()`. Covered by the conformance suite.
- **Room limits** in both hubs: `maxRoomPeers` (64 by default) and `roomLimits` by room-name prefix (`max_room_peers`, `room_limits`). A player not yet in a full room is refused with `409 room_full` on announce and on a poll that would bring it back; those inside never are. The PHP hub writes a newcomer first and counts after, so parallel requests never overfill a room. `quickRoom` never hands out more places, and `HubSignaler` stops polling and calls `onLimit('room_full')` when its player lost its place. Before, a room had no limit (AUDIT #392).
- A guide, **Big matches**, in English and Spanish: how many players each model holds (rollback, one host per room, sectors, crowd shards), the hub's room limits, and how to build a 64-runner race and a 100-player battle royale from the existing pieces (sectors along a track, handoff, actions across borders, prediction and interpolation, elastic sectors, crowd shards for the last circle, time dilation, failover), and what it means for an MMO.
- **Public rooms** in both hubs: `GET /v1/rooms?queue=` lists a game's public rooms (rooms named `pub:<queue>:<id>`) with someone in them, fullest first, and `POST /v1/rooms/quick` gives the fullest with a place, or a new one that everyone asking in the next 15 s also gets. The hub counts players from the signalling presence and keeps nothing else. `HubClient.publicRooms()` and `quickRoom()`, covered by the conformance suite.
- **Guests** in both hubs (`guests`, off by default): `POST /v1/auth/guest` gives an account with no email that plays online like any other (characters with unique names, rooms, matchmaking, friends, parties, messages) but keeps nothing on the hub: saves, the economy, shared spaces, founding a guild and audits answer `403 guest`, and receipts naming a guest are rejected, so it never reaches a leaderboard. `POST /v1/auth/upgrade` adds an email and password and makes it a full account, with the same id and characters. A guest unused for `ttlDays` (7) is deleted and its names freed; new guests are limited per address and hour (`perIpPerHour`) and in total (`max`, `guests_full`). `HubClient.guest()` and `upgrade()`, `Mesh2Play.playAsGuest()` and `upgrade()`, `AccountView.guest`, new error codes `guests_disabled`, `guests_full`, `guest` and `not_guest`. Covered by the conformance suite (both hubs) and by expiry, abuse and honest-player tests on each.
- **Platform Race** (`projects/platformer/`), the first complete project, in progress (phases 1 to 4 of 6): a platform racing game for 1 to 8 players per room, played like any online game, one player per screen.
  - The race: deterministic at 60 ticks a second over `Netplay` with rollback (the input delay picked by the host from the measured round trip, at most 50 ms), three bodies with balanced stats (short, tall, heavy), pushes by weight, checkpoints in order and a finish with tie-breaks.
  - Accounts and rooms: sign up (runner name, unique on the hub; email; password) and sign in, with the session remembered on the device; the profile (body, colour, races, wins, coins, best time per circuit) in the cloud save, written over the version read so a change from another device is never lost. Public rooms (a quick race goes into the fullest one with a place; a list to choose one or open a new one) and private rooms with an invite link and a code; players who join during a race run in the next one, and players who leave or lose the connection are dropped on every screen. In the room each player chooses a body and one of three colours (checked when received) and presses Ready (nobody comes in ready); when the whole room (two at least) is ready, the host opens a 15-second vote on the hub's clock, cancelled if someone in it stops being ready (so a player changing runner is never left out), the circuit is drawn from the votes the same way on every screen, and the starting grid is how the last race finished (the winner in front; players new to the room behind, drawn by lot), sent by the host so every screen starts the same one.
  - Screens like a console game, all usable with a mouse, a finger, the arrow keys or a gamepad (a focused button lit in gold; Escape or B to go back): a title over a race of automatic runners, "how do you want to play" with three separate ways in, each with its own screen (sign in, create an account, play as a guest), the main menu, "choose your runner" (the three bodies big and moving, their stats and what each can do, the colours), the public rooms with how full each is, private rooms with a six-character code as well as the invite link, the waiting room (eight places, who is ready, a Ready button), the vote with a miniature of each circuit, a pause menu in the race (Escape or Start), the time trial, the results, the profile (records) and the settings (controls with readable key and button names, every key and gamepad button changeable; sound; language). The HUD frames the two item slots ("Items"), with the key that uses the first one.
  - Coins and items: coins on the track (each one once per runner) plus coins for the place (10, 8, 6, 5, 4, 3, 2, 1; only with rivals), item boxes that come back after 3 s, two items in a queue used with one action button, eight items (coins; a mine that falls to the ground and explodes when anyone comes near (its owner once it has moved away), hitting everyone in its blast, or by itself after 20 s; double jump; fireball; turbo; a seeker that flies through anything after the runner just ahead; a shield that takes the next hit, spikes included, for 5 s, mostly for the leaders and never for the last ones; and a rare comet that hits the leader after a 2 s warning) drawn by place from deterministic tables. A hit (a creature, a mine, a fireball, a seeker, a comet) stuns the runner and makes it drop 2 to 4 of its coins, which bounce on the ground for anyone to take (its owner only after a second) and vanish after 5 s.
  - Five circuits of about two minutes. The athletics track is flat, like a real one, and packed with obstacles: hurdles, the steeplechase, parkour over pits, beds of spikes with platforms over them. The castle and the jungle go up and down: slopes (walked up and down without jumping), hills, valleys, and stretches with a high way and a low way; moats and ravines crossed on stepping stones and logs. The snowy mountain climbs to a summit and comes down again, with ice (letting go or turning round, you keep sliding; running never goes past the top speed) and rope bridges with planks missing. The mushroom caves run through a hill full of caves with two passages that cross: mushrooms bounce you up into the quicker upper one, holes in its floor drop you back to the muddy lower one, and both come out at the end. What sends a runner back is always in sight: a hole (no ground; falling out of the circuit) or spikes. Coins come in groups of three at most, and each set of three item boxes is spread out in distance and height (on the track, a jump up, high up), so nobody takes them all. Also springs, speed pads, passages (land on top of the way in to come out at the way out further on; the way out never takes anyone in; drawn as a trapdoor, a well, a hollow log, an ice chimney or a hollow mushroom), moving platforms, crushers (blocks with spikes underneath going up and down; they hurt only from below, their top is safe), enemies to stomp on (some hop, some put out spikes that hurt whoever lands on them), crates only the heavy body breaks, low tunnels for the short body, walkways for the tall one, and a secret passage. Each circuit has its own scenery in three layers that stand on the ground, laid out from a seed (the same for everyone). Run by the automatic runner without items, the three bodies finish each circuit less than 3% apart and never fall.
  - Guests: only a runner name (reserved like any other) to race online, marked "Guest" in the menu. The hub keeps nothing of theirs and they never appear in the global rankings; their record stays on the device until "Save your progress" (in the menu and the profile) adds an email and a password, which turns the same runner into a full account and uploads the record, added to the cloud one. A guest unused for 7 days is deleted. On a hub without guests, a guest gets the time trial only.
  - **Playing over the internet and the published demo**: the game takes its STUN/TURN servers from the hub (before, it had none and players only connected on the same network); the published game is built with the hub in `PLATFORMER_HUB` (one repository variable per game, `<GAME>_HUB`) and plays inside the documentation's page. Publishing it is a guide for developers who want to try it on their own address: `npm start` builds the game and serves it with the hub on one server; `npm run build` makes plain files (relative paths) for GitHub Pages or any static hosting, and `.github/workflows/pages.yml` publishes the game when it is a repository of its own; the local hub takes `HOST`, `HUB_ORIGINS` (pages on another address) and `TRUST_PROXY`; and the guide says what a free host needs (always on, a disk that survives restarts, no browser check in front of the API). The local hub (`npm run hub`) takes a TURN from `TURN_URLS` and `TURN_SECRET`.
  - **After a race, the results, then the waiting room**: the results show on their own over the finished race, without the race's on-screen display, and **Continue to the room** goes to the waiting room (its **Results** button shows them again), so players can arrive, the host can add bots, anyone can change runner or colour, and the next vote opens when everyone has pressed **Ready**. The last call lasts a minute, shown small in a corner and in big letters for its last ten seconds. Runners past the finish are see-through and solid for nobody, so they never block the line. A mine falls from where it is let go (it cannot go off on the way down) and lies on the ground, a platform or a moving platform (which carries it). A jump from mud is a little over half as high. Every circuit has at least nine sets of item boxes, speed pads in several places and high roads (platforms over hurdles, spikes or mud with coins and a set of boxes, reached with a jump from firm ground), the new ones laid over existing stretches or on plain ground so the bodies stay as balanced. Two more bot levels below Easy, **Very easy** and **Beginner**. Bots of every level go for coins and boxes just above them when the landing is safe and use their items; Normal and Hard hop across mud. Five new items: the **magnet** (pulls in the coins around), **lightning** (everyone ahead at half speed for a moment; for the last ones), the **swap** (places with the runner just ahead; never for the first three), the **star** (faster, glowing and unhurt for 8 s) and the **rocket** (faster and breaking crates for 20 s; for the last ones). The coins item gives 3. The turbo's icon is two arrows and the comet's a comet, so the lightning bolt and the star are the new items'. The profile has **Delete account**: after "are you sure?" (with the password, for a full account) the account is deleted on the hub, the game says so and goes back to the title screen. The results show each runner's coins in two parts, for the place and picked up ("5 +12"). The shop opens from the waiting room, where **Add a bot** now comes after its level. Every key and gamepad control bound to an action can be changed on its own, and one more added (up to three); the controls screen is centred. Circuit cards wear a medal for the player's best finish there with the runner chosen. Panel titles, notes and buttons are centred, and so are the three ways in.
  - **Shop and colours**: each body has 15 named colours: 3 free, 9 sold for coins in the shop (100 to 800), and 3 medal colours never sold, drawn as shining metal: bronze for the top 3 on every circuit with that body, silver for the top 2, gold for winning them all. The results announce each medal colour a race unlocks (several at once if so). A purchase asks for a second press, and goes through the account's save read again, so two devices can never spend the same coins; the runner picker offers only the colours the player has; a guest keeps what it bought when it saves its progress. Colours change only the look; other players' colours are checked to be real ones, and bots wear the free ones.
  - **Bots**: the host of a room (private or public) adds them in the waiting room at three levels (easy, normal, hard), changes their level or takes them out; the list goes to everyone (checked when received: bot ids only, room left for a person) and to whoever arrives, and the last bot leaves when a person needs its place. Bots are always ready, so one person and a bot can race. The race drives them itself (their inputs come from the state and the race's seed, never from the network or `Math.random`), so every screen runs them alike, rollbacks included; the race ends when every person has finished. Hard is the automatic runner flat out; normal and easy cruise slower on open ground and use items later, and easy also pauses and sometimes misses a jump; near holes and obstacles all run at full speed, so every level finishes every circuit.
  - **Any screen**: the game fills the window of a phone held upright or sideways, a tablet, a computer or a wide monitor, and draws the race at the display's own resolution (sharp on any screen). Menus rearrange themselves for the space (container queries). In a race the picture keeps its 16:9 shape, so everyone sees the same amount of the circuit; on touch screens the on-screen buttons go under it with the phone upright, at its sides with the phone sideways, and over its corners only when there is no room; on a small picture the HUD is drawn bigger.
  - **Music and sound**: one piece of music per circuit and one for the menus, faded across when they change; sound effects made on the spot with the Web Audio API for jumps, coins, boxes, each item, hits, explosions, springs, crates, falls, checkpoints, the countdown, the finish and the menus. They only read the race, never change it. **Settings → Sound** (and the pause menu): a volume and a switch for the music and for the effects, kept on the device. The music starts with the first touch, click or key, as browsers require.
  - **How a race ends**: once the podium is complete (three runners at the finish; in a race of two or three, all but the last), a last call gives the rest 20 s, counted down on screen with beeps in its last five seconds; a minute after the first finisher it starts anyway, so players who stopped playing never hold a room. The race ends when every person has finished or the last call runs out (before, 15 s after the first finisher).
  - A time trial that needs no hub (choose a runner and a circuit, best times kept on the device); keyboard, gamepad and on-screen buttons with `ActionInput`, changed in **Settings → Controls** or the pause menu; a hub for your own network (`npm run hub`) saved to a file so accounts survive a restart.
  - Tested for determinism, physics (slopes and holes included), items, circuit elements (ice and caves included), the circuits' rules (a flat athletics track, coin groups, spread boxes), balance, the room rules and the profile (a guest's record kept on the device and uploaded when it adds an email), 8 players over 200 ms with jitter and loss, a player who drops out, bots (the same state on every screen through rollbacks, every level finishing every circuit in order of level, the race ending without waiting for them, the host's list checked), and in real Chrome (`npm run e2e:browser`): sign-up, the remembered session, choosing the runner with the keys, a friend joining through the invite link and another with the room code, a taken runner name, a guest who then saves the progress, a colour bought in the shop and then offered when choosing a runner, one player racing two bots with the circuit's music, the pause menu and the sound settings, a phone held upright and then sideways (the picture whole, the on-screen buttons under it and then beside it, menus that fit), the time trial without a hub and its pause menu, a key changed in the settings, and whole races with and without lag; also the layout for many screen sizes, the sound settings, the sounds a race makes (without ever changing it), and the last call (after the podium, or a minute after the first finisher).
- A **Demo games** section in the documentation, in English and Spanish, with Platform Race's design document: how to play it on your computer (the hub and the game in two terminals, on Windows, macOS and Linux), how a room, the bots, the bodies, the items and the circuits work, the architecture (layers, the race over the network, the room messages, what the hub keeps), the Mesh2Play systems it uses, and its phases.
- Two concept examples, with pages in English and Spanish and checks in Chrome: **trading between players** (a starting purse judged by the other players, a direct trade with escrow, a market where two buyers at once get one sale, an auction, and the cheats the hub refuses) and **friends, parties and guilds** (requests, blocking, a party with its own room and chat, a guild, messages kept for offline friends).

### Fixed
- Choppy races and freezes when someone leaves: `Netplay` keeps a drop vote that arrives before this screen finds the player silent (it was lost and the match could freeze for good, AUDIT #436); `Netplay.leave()` and `suspect(player)` drop a player who quits or whose link closed at once or after a second instead of after `dropAfter` (#437); Platform Race counts only ticks that ran, catches up the ones that waited and slows a screen that runs ahead (`Netplay.advantage`), with `maxPrediction` 16 (#438).
- Full library pass: `ipow` refuses results past 2^53 instead of rounding them, and no longer loops once per unit of the exponent (AUDIT #429); `connectBest` over WebTransport reconnects after a drop (#430); `History.at` never returns a world older than `maxRewind` (#431); `BeaconVerifier` refuses values that skip more than `maxGap` epochs at once instead of hashing for hours (#432); `InputLedger` refuses inputs whose sequence or tick is not a whole number (`'malformed'`) (#433); `HubSignaler.start()` polls again after `onLimit` (#434); tribunal quorums count a member listed twice once (#435).
- Links that recover: a WebRTC link that gives up closes its connection, so the other side sees it go (AUDIT #420); `PeerLinks` drops a link the other side started over and answers the new one (#421).
- `Netplay`: a screen that slept (a locked phone, a hidden tab) learns it was dropped and leaves the match instead of staying frozen in it; with two players the one that slept is the one that leaves (#422). New `leftInput` (and `RollbackSession.retire(player, tick, input)`): a dropped player's own input, so a game can stop waiting for it.
- Platform Race: Start on a gamepad no longer opens the pause menu behind the sound or controls, and closes it (#426); leaving a race goes back to the room not ready, so no vote opens by itself (#427); music the browser refused plays at the next touch, click or key (#428).
- Platform Race: races no longer wait for runners who left (#423); a dropped or left-behind player no longer holds the next vote (#424); only players who answer the host's pings start a race (#425). Computers host before phones and tablets.
- `Weave`: a player whose key was lost answers the other's key when it comes again, so the pair still gets the hub lane and bridges (AUDIT #419).
- Hubs, full review: with holdings hidden (`publicHoldings: 'none'`), someone else's container contents are hidden too (AUDIT #417); only a player in a room can send signals in it, and the Node hub's full queue drops the oldest signal of whoever has the most in it, so nobody can bury a player's handshake signals from outside (#418).
- Weave Relays, second review: a message given up on no longer holds back those waiting behind it, and one the receiver cannot keep is not confirmed (AUDIT #412); the list of direct links goes to neighbours when it changes, not every second (#413); only the lower id of a pair chooses its bridges (#414); a bridge tells a player when its pair is broken, so it moves to its standby (#415). Platform Race says once that a player cannot race with this one (#416). The Weave Relays page described a bridge's limit wrongly (the hub does not cap its room at 33; the bridge takes 16 pairs).
- Weave Relays, found reviewing it: reliable messages through someone else arrive in order (a resent one used to land after a newer one, AUDIT #407); a sealing key with no answer is sent again (#408); a bridge session ends when its bridge goes, and a pair that lost its standby asks for one (#409); resends through the hub wait 6 s and a room bridge has a total budget (#411).
- `WorldLinks`: one handshake with a host present in two rooms joined together, both sides choosing the same room; a room that refused the player is tried again after 10 s, not on every call (AUDIT #410).
- Weave Relays: reliable messages sent through a bridge or the hub are confirmed end to end and sent again until confirmed; when the bridge carrying a pair went, what was on its way was lost (AUDIT #406).
- Weave Relays: the player choosing bridges for a pair could pick the other player's own bridge, which it cannot reach either (that is why they need one); it now skips it, and its own (AUDIT #405).
- Edge hubs answer `publicRooms` and `quickRoom` (Node and PHP), and `pickEdge` puts every room of a public queue on the queue's edge: quick races, public room lists and Weave Relays' network bridges did not work with edge hubs. The CI now also runs the conformance suite against a PHP edge (AUDIT #402).
- PHP hub: a wrong `ice_servers`, `turn` or `turn_provider` in `config.php` is left out and written once to the error log instead of failing every request (AUDIT #403).
- Rate limit: signed in, each account gets three times `rate_per_minute` (360 a minute by default), since a player in a room, with handshakes and bridges, reached 120; requests without a session keep the rate itself (AUDIT #404).
- `Netplay`: in a two-player match, after an outage both players dropped each other and both stopped (`onLeftBehind` on both screens), each one back in the room seeing the other still playing. Now the player with the lower id plays on and only the other one rejoins. Platform Race drops a silent runner after 5 s instead of 3 (AUDIT #400).
- `HubSignaler`: sending a signal now brings a waiting slow poll forward. On a hub without long-poll an idle player polls every 25 s, and the poll already waiting slept on after an offer went out, so the answer arrived after the link had given up (20 s) and players never met. Platform Race's room signaler greets (a poll every 2 s while idle), so a newcomer's offer is read within 2 s (AUDIT #399).
- `HubSignaler.start()` started a new poll loop on every call; games that call it every 15 s to refresh presence (Platform Race) ended up with several loops delivering each signal several times, and WebRTC handshakes broke (answers applied again, refused). It now never starts a second loop, delivers each message once and never moves its cursor back; `RtcPeer` ignores a description it already has. Both hubs let browsers keep CORS preflights for 10 minutes (`Access-Control-Max-Age: 600`), halving the requests of a page on another address (AUDIT #398).
- `hub-php`: on MySQL/MariaDB and PostgreSQL, a signal sent at the same time as another to the same player could be lost (committed after a later one that a poll had already read past), so a WebRTC handshake could miss an ICE candidate and the players never connected. Signals to one player are now committed in order; a new conformance check sends a burst while the other side polls (AUDIT #397). Update `hub-php/src/App.php` on your hosting.
- Docs: the **Rooms with friends** and **Online as easy as local** recipes connected players with no STUN server, so over the internet most players could not connect; they, the quick start and the player mesh examples now take the servers from the hub, and a new section of the hub guide, **Connecting players over the internet**, explains STUN, TURN and relays (also linked from getting started, platforms, deployment, networking, the player mesh and Why Mesh2Play) (AUDIT #393).
- Platform Race: Easy and Normal bots used their first item and never another (a missing pair of braces reset their wait every tick) (AUDIT #394).
- Platform Race: with a gamepad, the A that chose the runner or closed the results also pressed Ready in the waiting room; a button already held when a screen opens is no longer a press there (AUDIT #395).
- Platform Race: with a gamepad, A on the bots' level list did nothing (a browser cannot open a list from a gamepad); A now goes to its next level (AUDIT #396).

### Removed
- `InputRelay.confirmNext()` (deprecated): use `confirmDue()`, which catches up after a late tick.
- `Replicator.reset(client)`: start a new session with `welcome()` / `ready()`, which also keeps the client from getting state before its own reset.

### Changed
- Platform Race no longer uses `Netplay` (rollback), its public rooms of signalling presence or `pf.ping` to pick an input delay; `pf.start` carries the hub time of the start instead of a delay. Its hub config uses `roomTypes: { race: … }` (PHP: `room_types`).
- The documentation's doc coverage check leaves names passed on from another package (`export { … } from`) to that package's page.
- `hub`, `net`, `mesh` and `sdk` use the encoding helpers of `@mesh2play/core` instead of five copies of their own (`@mesh2play/net` now depends on `@mesh2play/core`), and `pickEdge` uses `rendezvous` (same choice as before). Hub tokens are base64url of UTF-8, as the PHP hub already made them.
- Documentation, code comments and examples describe genres instead of naming commercial games (the kart example's parts are `rookie` and `tube_frame`), and every source file carries the project header.
- `Connection.onMessage` and `onClose` (server side of every transport) return a function that stops them, as `ClientChannel` does.
- `WebSocketClient` no longer queues unreliable messages while disconnected (as `WebTransportClient`); `WebTransportClient` takes `reconnect: 'after-open'`.
- `World.hash()` no longer copies the whole state to hash it.
- `RollbackSession` accepts late inputs as far back as its `history`, the same window it keeps.
- `BeaconVerifier(commitment, maxGap = 100_000)`; `InputRejection` gains `'malformed'`; `ReceiptBatcher` keeps at most 64 sealed batches waiting for signatures.
- `scripts/check-version.mjs` also checks the complete projects (`projects/<name>/package.json`): their version and the `@mesh2play/*` versions they use when downloaded.
- npm keywords: `webrtc`, `webtransport`, `voice-chat`, `netcode`, `rollback`, `matchmaking`, `interpolation`, `lag-compensation` and others where each package does that, so they show up in npm searches.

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
- `HubClient`: `characters`, `createCharacter`, `renameCharacter`, `deleteCharacter`, `loadCharacter`, `saveCharacter`; type `CharacterView`. Recipe: [Characters](docs/recipes/characters.md).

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
- Test suites in CI: concurrency storms, lifecycle, hostile path and query parameters, PHP canonical JSON, packed-package and browser-bundle check. [Questions we test](docs/guide/qa-questions.md).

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
