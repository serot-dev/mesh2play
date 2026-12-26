**English** · [Español](roadmap.es.md)

# Roadmap: everything left for 0.5, and what waits for 0.6

The checklist the work follows, kept up to date with every delivery, so nothing agreed is forgotten. [The design contract](architecture.md) says what each piece is; this page says what is done, what is left, and what could go wrong with each part. What 0.5 removes or replaces from 0.4 is listed at the end and becomes the migration guide.

Status: **done**, **partly** (what is missing is said), **to do**.

## Rules every piece meets

These hold for every role a player can have (tree root, relay or leaf; committee leader or member; carrier of others' messages; the hub itself), and every piece is tested against them on the simulated network before it is delivered.

| Rule | What it means | How it is checked |
|---|---|---|
| A slow player slows nobody else | Every wait has a deadline. A player that answers late in a role is treated as gone in that role and replaced; the others never wait for it. A queue to one player never holds back the messages to another | `SimNet.slow` on each role: the others' latency stays as without it |
| A player that goes stops nobody | Every role has a successor that takes over within a lease (about 2 s), from the last confirmed state | `crash`, `vanish` and `split` on each role, over several seeds |
| Nothing twice | One leader per term, one root per run, one owner per thing; every action, hit and message has an id and counts once; seats are given by the hub one at a time | Counts checked exactly after every fault |
| Nothing lost | What was confirmed is in two places; what was not is sent again by whoever still has it | Exact totals after crashes and splits |
| Nothing false | What matters is signed by whoever may say it and checked before it counts; a liar is found and let go | `SimNet.tamper`: a liar on every role |
| Everything bounded | Every map, queue and message has a limit; what comes from the network is checked before it is used | Fuzzing and size limits in the tests |
| The same every time | Simulated tests are seeded: a fault found once is found again | `ARENA_SEED`, `SimNet` seeds |
| Delivered whole | Both hubs identical (conformance), documentation in English and Spanish, CHANGELOG, a test that failed before each fix of released code and its AUDIT row, the full CI | Every delivery |

## 0.5

### 1 · Connection and mesh (Weave)

| Part | Status | What could go wrong, and how it is guarded |
|---|---|---|
| Each player's network, TURN last, proven carriers (3a); the game's mesh by latency, rooms on top (3b); the open world, crowds, what each may see, signals through the mesh (3c-1 to 3c-4) | done | |
| Trees for what many follow (3c-5): totals exact and signed, values, every message in order, two trees, leaves that carry a tree short of relays | done | A tree whose root goes: kept by a committee, see "Root handed over"; `world.topic` with a fixed root still stops with its root |
| Trees by latency | done | `distance` (the Netmap's round trips; `World` gives it): a player that gets things later than straight from the root by 20 ms and a fifth sends a search up its links; the root sends it down to where it would be sooner, and one with room there offers it a place. It moves only if that much sooner, once a minute at most, with those below it; nobody links with the root to ask. Two continents, 400 players: the slowest twentieth from 130 ms to 80 ms; one in seven moved, one more in the minute after; every message and total kept while they move. Two that move under each other at once leave the loop at once |
| Players that are gone found in about two seconds (SWIM probe) | done | A busy tab that answers late is taken as gone: its links come back when it answers again |
| A WebRTC offer or answer lost on the way sent again | done | |
| A slow leader or root is replaced | done | A committee's leader whose ticks fall more than half a lease behind for a lease is replaced, and a tree kept by a committee follows the new one (800 ms late: followed within 2.8 to 4.2 s); members are never waited for |
| Root handed over (a tree's root kept by a committee: `world.shared` with `crowd`) | done | The root is the committee's leader, shown by a mandate signed by most of the committee before it; the totals live in the committee's state; the trees stay and only the top changes; each player sends its total again, so none counts twice or is lost. A newcomer takes the first right mandate it is shown: one surrounded only by liars can be shown a false one (it sees a false state and its hits wait; nothing false reaches the others). A player that missed more than 8 changes and has not heard its root for 10 s takes a whole chain that holds together, as a newcomer does |
| Two committees started apart become one | done | They meet directly or through the crowd: a player following one shows the other's mandate (signed by most of it) to its leader, and the worse gives way; a probe between the two trees finds a split. Two committees started apart in a mixed crowd of 80 were one about 2 s later |
| A member gone without a word | done | Silent for two leases: taken out and not chosen for 10 s; a member taken out is told and never stands alone. Candidates come from the crowd too (`far`), so a packed crowd still finds a whole committee |
| **Substitute** (the leader's ticks never wait for a new leader) | done | The member after the leader (a computer before a phone) roots the second tree and passes the leader's state down it, signed by the leader; while the leader's ticks are late every member predicts them and the substitute sends its prediction down its tree; the leader's tick always wins. A substitute gone quiet is replaced within half a second; the next member stands half a lease after it (a second substitute). Detection follows each leader's gaps (mean and deviation, as TCP's retransmission timer; a prediction after 2 ticks, a new leader after 6); a member votes only once it no longer hears the leader itself, and the leader never votes while its members answer (what PreVote and check-quorum give Raft, without the extra round); the one elected carries on from its prediction; a tab sent to the background, or a leader killed and back elsewhere (the game's `keep` says no), hands over first, and a substitute or member gone elsewhere is out at once; the root of one tree is a leaf in the other. A fault matrix (leader, substitute, both, a member; crash, silent, slow, cut off, gone elsewhere) over a thousand seeds of each: never two leaders of a term, no member showing the same thing for more than 250 ms (330 ms cut from its substitute only), every hit once. World boss with 60: the longest wait after the crash about 0.5 s (about 3 s before) |
| The substitute on another network than the leader's | done | `sameNetwork`: the link goes through the local network, both sides were seen at one public address, or 3 ms at most; the other members are players on other networks while there are enough, the substitute among them |
| A new term only with a mandate | done | A member follows a higher term only with a mandate that follows from the one it knows, or (knowing none, or too old a one) voted by most of a committee it mostly knows, or with its own leader's signed word that it gave way to that one. A player that may keep a thing and says it leads a higher term (by a tick, a whole state or word) takes nobody |
| Greeting without flooding the hub | done | The hub says how many are in a room (`announce` gives `n`); in a big room about 16 of its computers greet (the same for an hour, then others), never a phone; the open world is not announced again every 15 s past 50 players. 2,000 players in one open world: about 250 requests a second instead of about 1,400 |
| Fewer hub requests for a player of a big world | done | One poll for the mesh room and the scene (`also`, both hubs; `HubSignaler.carry`), and in a mesh of more than 50 its presence read every 2 minutes while every neighbour is linked: about 3 requests a minute instead of 7 |
| Large messages in pieces | done | Any WebRTC message past 16 KiB (a committee's whole state, thousands of totals) goes in numbered pieces on the reliable lane, up to 8 MiB; partial ones are bounded and dropped after 15 s; `send` never throws (AUDIT #442). A committee's state is checked by its hash after it is put together |
| **Anchors** (`@mesh2play/anchor`, optional: a Node process on a cheap server) | done | A player that is always there, listed by the hub, which the players find on joining: a WebSocket on which each side proves its key (`AnchorDoor`, `AnchorLink`). It opens links (none of their signals through the hub), carries for pairs that cannot link (sealed: it cannot read it), passes on what the staff publishes and who is banned, and is drawn first to watch what things give, which the hub then takes with no limit. In Chrome with UDP blocked, two players play 0.6 s after the second one's page opens. One that goes: the next, in a second or two; none left: as if there had never been one. Banned players are let go, floods held back and let go. 1,000 players linked: 3 % of a core; 200 pairs playing through it: two thirds. [What it costs and when not to use one](../docs/guide/anchors.md). Not done, as it buys nothing that is not there: a member of committees (their leader is already the nearest, and nobody waits when it goes), links between anchors (a pair meets on either of theirs). Near the root of the trees: 0.6 |
| Upload that is full | done | Measured, not a fixed budget: once something waits 25 ms, only the newest of each thing goes, what waited longest first, the urgent before it |
| Regions | done | Players far apart in the world never link (`Areas`); worlds per region (`joinWorld({ world })`); anchors per region, each player on the nearest, measured |
| The `@mesh2play/weave` package | done | `net` and `mesh` are one; see the table at the end |
| Large simulated scenarios | done | `examples/storm`: an open world of 40 (in CI) to 300 players in two continents with leaders that crash, a split, slow screens, cheats and players that leave, checked for screens that stop, hits lost or counted twice and honest players blamed; its numbers in How it works. `examples/arena` and `examples/worldboss`: a thousand in one place. An anchor that goes: its own tests |

### 2 · State (Verified P2P)

| Part | Status | What could go wrong, and how it is guarded |
|---|---|---|
| `own`, `presence`, Echoes, adaptive buffer, shots checked against what the shooter saw (2) | done | |
| Committees for shared things (3d-1): `world.shared` | done | Whoever leaves says so and the others go on at once; most of them gone without a word, those left go on after 10 s; all of them, those that were shown it take it over. Two that meet: the older thing goes on. Each room has its own; a leader that lies (a tick's hash, a total nobody signed) is replaced by most of its committee; terms past 2^40 are refused |
| Fair order of actions | done | Within a tick by when they were made (each one's time, 250 ms back at most from when it came); with `fair`, an action runs only once that long since it was made, so being near the leader gives no edge (every action waits that much more) |
| Control follows contact (the ball) | done | `lead(state)`: the lead is handed to the player the state says (it joins the committee first), a second apart at least, never two at once; while someone holds it, the lead does not go to a nearer member |
| Continuous prediction (`predict`) | done | A member shows the tick due by the clock, predicted from the actions it has, and what a prediction showed that the leader's tick did not take yet stays shown (nothing goes back); a screen outside the committee shows the newest state and runs it on by itself while the next is late (no actions, no positions: what the thing does on its own). A leader handing over shows its own prediction meanwhile. Over a thousand seeds of each fault no member showed the same thing for more than 170 ms (250 ms before); in the world boss no screen waited more than 0.20 to 0.23 s after its leader crashed (0.47 to 0.63 s before) |
| Leader by latency | done | The members stay chosen by the weighted hash (each thing on other players); the substitute is the nearest of those that carry as much (`latency`: the mean round trip on the Netmap to the players near it), and the lead goes to it, handed over, once it is nearer by 20 ms and a fifth for 3 s running, past a leader's first 10 s. A member whose claimed place does not fit the round trip the leader measures to it is never taken for near; a leader that lies about its own place keeps the lead it has (it could anyway refuse to hand it over) |
| Tick rate by kind of thing | done | A guide in [the open world](../docs/guide/open-world.md#how-often-it-ticks): a fight 50 ms, a boss 100 ms (the default), a door or a chest 250 to 500 ms; fewer ticks are fewer messages, and with continuous prediction nobody waits for them |
| Few candidates | done | A first committee waits for as many as it asks for (`waitMs`), then plays with those there are and says it is `provisional` (fewer than its importance asks for, whoever is there); what it gives of value is, as any committee's, within the low limit and on hold unless a witness from outside signs it |
| Sleep and wake | done | `sleep` (in the open world): after players do something to it, once they stop for 2 s (every 30 s while they go on; what time alone does is never kept), its committee signs its state and when (each member checks the time against its own clock) and its leader keeps it on the hub (`committeeSpaces`, both hubs: two accounts' signatures, none a guest, banned or a retired device, a version each, 30 writes a minute at most for each signer). The next committee that starts from `spawn` reads it, what players do waiting 1.5 s at most (the hub slower or down: on as spawned meanwhile, giving nothing and never kept over it, and all that players did runs on what it slept with once that is read); what time did to it is the game's (`wake(state, sleptMs)`: healed, moved, loot gone, or undefined: no longer valid), the same on every member, which reads the hub and runs the leader's wake tick itself (a leader that wakes it otherwise is replaced). Kept by another `version`: not woken. Two that wake it at once meet and one gives way; the hub keeps each version once. A committee of one keeps nothing. Lapses after 90 days without being written (`committeeKeepDays`) |
| Quiet while nothing changes | done | After three ticks that change nothing, a committee's leader sends its members a tick only every half a lease (those between changed nothing) and the others get the state once a second; the first action wakes it. A committee of three nobody touched: 10 messages a second instead of 42; a door in a room of six: 10 to 12 instead of 39. A leader that goes while quiet is replaced within two leases |
| `turns`, live | done | A thin layer over a shared thing (no new protocol): moves one by one in the order they were made, each checked with the rules on what the one before left, and only for the turn it was made in; the player's own shown at once and taken back if refused; time per turn with half a second for what is on its way; dice the same whatever tick they roll in. A hostile move that breaks the rules' code is refused alone. A modified client can know its next roll just before it moves (sealed randomness when it matters). Asynchronous games, kept on the hub: 0.6 |
| Lockstep for the match (`lockstep(world, …)`) | done | Rollback over a room's seats, begun at one moment of the hub's clock; orders only for strategy (`maxPrediction: 0`: nothing guessed, no snapshot but those the desync checks need). A screen that stops for a moment runs what it missed; one that leaves is out at the same tick for all. Only the games that import it carry it. Fog of war against a modified client: 0.6 (`secret`) |
| Ambient things (`world.ambient`) | done | No owner and no message: every screen works out the state from the hub's time with `at(tick, ctx)`, random numbers the same everywhere for the same tick; a `shared` thing of importance `ambient` is refused |

### 3 · Trust (Proof-of-Play, phase 4)

| Part | Status | What could go wrong, and how it is guarded |
|---|---|---|
| Signatures, hash chains, Merkle trees, receipts, audits, tribunals, reputation (from 0.4) | done | Moved to `@mesh2play/proof` |
| Provisional actions with three outcomes (`confirmed`, `conflict`, `undone`) | done | `attempt`: runs within 3 s of being made or never, the same on every member, so `undone` is final; `ctx.refuse` gives `conflict`; members keep the attempts of the last 6 s, and those outside the committee hear theirs with the state (the newest 64 down a crowd's trees) |
| Witnesses: what a thing gives, watched from outside its committee | done | The hub draws who watches (by who asks and when, so nobody shops for a friend); the witness runs each tick and signs only what it knows is true, since the thing was new or by the word of the one before; no signature is no accusation, only the lower limit and the hold. Both hubs, edges too. It proves the rules were followed, not that a person played |
| Undo in a chain on the hub | done | `POST /v1/admin/undo` (both hubs, with a preview): what a receipt gave is followed wherever it went (given, dropped and picked up, sold any number of times), with what was made with it; every sale since is undone and each buyer has all its money back, or, if a seller no longer has it, the last buyer keeps the item and the first seller loses the price; what was spent is owed. A refund that put the seller below zero would make money (sell to one friend, pass it to another): nothing is paid that is not taken from somebody. What players without standing give is on hold for a minute (`committeeHoldSeconds`, optional), a little more than it takes to find a cheat; the outside audit will use it. 10,500 random operations answered alike by both hubs; 360 random histories undone with no money made |
| A committee leader at fault | done | A member that gets another hash tells the others; most of the committee saying the same replace it (not followed in that term, a new one elected at once, left out for ten minutes, told to the hub as a hint); one alone asks for the state. Totals: every 2 s each member asks for the signature of one counted; one the leader has no signature of, told and asked by the others, replaces it. Two of three lying together: the outside audit |
| States signed by the committee | done | A player outside a committee follows only a leader its mandates show (signed by most of the committee before it), with a crowd or in a room: the leader shows them with its first states of a term and to any that asks; one that only says it leads is not followed. Each state is the leader's own word over its link (a lying one is deposed by its members); co-signing every state was left out (one signature per member per tick) |
| Receipts from committees (`gives`) | done | What a confirmed tick gives of value becomes a `grant` receipt signed by the committee but whoever gets it, sent to the hub by its leader (again by the next if it leaves), kept once. A receipt's beneficiary may be a device key: it goes to its account (AUDIT #443, #444) |
| Value a committee can give | done | `committeeValuePerHour` (default 0: only judges with standing): receipts signed by players without standing need two signer accounts, none a guest, and a player gets at most that value an hour with them, each signing for the others up to 20 times that (a boss gives to a whole group: counted together, whoever signed ran out and the last ones lost their loot without a word; the staff sees it now) (both hubs); a committee of two whose other member gets the loot gives nothing |
| Quests and drops on committees | done | Drops and rewards: `gives`, from confirmed ticks only; a quest's step (a kill, a pickup, a delivery) is a gift with a `kind` and `data`, a note signed by the committee in the player's ledger, never what a screen says; players without standing only give and note, never take, move or score (both hubs) |
| Actions signed by their player | done | Signed once by whoever makes it and run at once; checked only where it did not come straight from its player, away from the page's thread (0.001 ms of it instead of 0.44 in Chrome). A leader that ran one it cannot show, or that leaves a player out, is replaced, and what it made up is undone (its last 8 s run again without it); no loot of such a tick is signed. Signatures are of one thing, game and world. Never an honest leader in 16 minutes of simulated crashes, late lines and players coming and going |
| Positions a leader gives (`near`) | done | Each member compares the places in its leader's ticks with those on its own screen: more than half of them wrong for 3 s, to most of three members or more, and the leader is replaced (`places`), without a blame. With room for what screens differ by (late, rounded, other players seen): in the tests honest ones with 1.2 s of delay and a fifth of the players unseen were never replaced. A game that gives each screen other places changes leader once every two minutes at most. A lie about one player among many is not caught |
| Each gift given once, to one player | done | Both hubs keep which gifts of committees were given (`checkpoint` of a receipt with `sector` -1, or signed by players without standing): two committees cut from each other, or two players that agree, never give one chest to two players |
| Reports, verdicts and appeals; signed ban lists in the mesh | done | What anybody says is a hint and takes nothing; only a verdict of the staff has effects, with a reason the player reads; it appeals once, banned too, and everything comes back if it was wrong (`restore`). The list of who may not play is signed by the hub and passed from player to player: known everywhere in seconds. Both hubs. In the panel: see "The full panel" |
| Nobody honest taken for a cheat | done | A committee replaces a leader without a blame; browsers that round otherwise, versions, slow lines, bugs of the step and things read a moment before are told apart (`onFault`), and only what an honest leader hardly does is told to the hub, as a hint; states are plain and frozen, `dmath` gives the same digits everywhere |

### 4 · The hub and running the game (phase 5)

| Part | Status | What could go wrong, and how it is guarded |
|---|---|---|
| Accounts, guests, rooms with seats, saves, economy, STUN/TURN, who is online, panel (from 0.4 and 0.5) | done | |
| Publications: news, events, configuration and notices signed by the hub, with an id, a version and a schedule | done | One signed document, passed from player to player (from room to room too, as the ban list now is); every screen turns each on at its time with the shared clock, with no scheduled task on the server. What a document says of the next minute never changes, so no committee runs a tick by two different settings (random publishing, changing and withdrawing: never two screens apart); a leader cut off for longer is replaced as `stale`, without a blame. Gifts once per account. Both hubs alike over 3,600 random operations |
| The full panel | done | `/admin` on both hubs: reports, verdicts and appeals, undoing and giving back, publications, a player, rooms, maintenance, activity; each member of staff sees what its roles allow. Used whole in Chrome, on a phone's screen, against both hubs (telemetry: 0.6) |
| Sum rankings in both hubs | done | `sumBoards` (`sum_boards`): each final `score` receipt adds its score once, a whole number from 1 to 10^12; a total never passes 2^53 − 1; conformance: a receipt sent again, zero, negative, fractional, too large or a string add nothing |
| Matches with players close in skill, with `joinWorld` (`world.rooms.match`) | done | The hub's queue gave the name of a signalling room, which a game on `joinWorld` could not enter. Now the first of the players matched that asks makes a room for them alone, and the others find it, however many ask at once (both hubs, on PostgreSQL too); a search survives a phone that sleeps, a hub that starts over and a party that changes |
| Worlds (the server picker) with `joinWorld` | done | `joinWorld({ world })`: its players have their own mesh and open world (`m:<world>:<game>`, `w:<world>:<game>`), counted as the world's players online in both hubs |

### 5 · Packages, old code and documentation

| Part | Status |
|---|---|
| Seven packages instead of fourteen (table at the end) | done: a game carries only what it uses, checked before each release (the smallest online game 333 KiB, 111 compressed; an inventory 9, from 97) |
| Old code removed (the 0.4 host model: sectors, `CrowdShards`, `WorldLinks`, `TribunalSession` and the rest in the table at the end), once the new pieces beat it in the same tests | done: the world boss with 60 to 300 players around it, the raid and the arena's boss on committees and trees |
| Examples rewritten on the new pieces (world boss, crowd, raid, fuzzing, benchmarks) | done: the world boss (a crowd round a boss whose leader crashes, and a race for chests), the raid (a committee with judges auditing it), the arena's boss, fuzzing of committees, trees and mandates |
| Migration guide 0.4 to 0.5, in English and Spanish | done |
| Full documentation; no undocumented export, no unused code; every system explained in order (How it works: links, kinds of things, committees, trees, hub, optional servers), kept up to date with each part | done: what was left of the host model (tribunals, sectors, hosts) is out of the guides, the recipes and the examples, and out of the names (`judgeMinReputation`, `canJudge`, `rankByRtt`) |
| Recipes rewritten for committees (drops, economy, gameplay, trading, companions, characters), and one that is no game: a task board with a vote kept as a shared thing; the guides give examples of apps next to those of games | done: the code of the drops recipe is a test, the board runs in CI |

### 6 · Platform Race

| Part | Status |
|---|---|
| Phases 1 to 4 (engine, rooms, items, bots, music, shop, time trial) | done |
| Phase 5: invitations and guests in both hubs, the hub published with STUN/TURN | done |
| Phase 5: sign in with Google in the game | to do |
| Phase 5: a race result signed by the group, coins to gold with a cap; shop coins from signed results | to do |
| Phase 5: best time and wins rankings | to do |
| Phase 5: runner name tied to the account; the same account on two devices | to do |
| Phase 6: the game as a downloadable zip | to do |
| Phase 6: generic names in the kart recipe | done |
| The music's licence (`projects/platformer/public/music/*.mp3`) | done: the author's, or used under licence; it stays, outside the code's MIT licence (said in the game's README) |

### 7 · Release

0.5.0 when every row above is done, with the full CI, a test on real devices (two phones, two computers), and the version raised everywhere.

## 0.6: a network of hubs, documents and asynchronous games

Moved here from 0.5: new features that can be added later without changing anything of 0.5 (it keeps what stops pauses, lowers latency and keeps data right, and every change of names).

| Part | What could go wrong, and how it is guarded |
|---|---|
| `doc` | Merges without conflicts (CRDT), offline too: counter, set, map, list, text, and an adapter for a proven library; roles signed by the hub; snapshots on the hub |
| `secret` | Commit, then reveal; nobody reads or changes it before its time |
| Asynchronous games and documents kept on the hub (both hubs) | For `turns` and `doc` |
| Crafts and upgrades the hub does by itself, from a catalogue of recipes (`hub.craft`) | Today what takes a player's items needs a machine of the game's owner to sign it; all or nothing, once, the same in both hubs |
| Telemetry, and its part of the panel | Opt-in, without personal data |
| Web Push; webhooks for verdicts, bans and appeals | |
| Mail from the staff to one player (an inbox on the hub) | Read by that account only; what it brings, claimed once |
| Anchors near the root of a crowd's trees, and links with them over WebTransport (UDP) | In one of the two trees only, so one that goes leaves the other whole; a liar cannot put it under a false root |

The network of hubs:

| Part | What could go wrong, and how it is guarded |
|---|---|
| Data spread by rendezvous hashing over the hubs | Adding a hub moves only its share |
| Heartbeat through the mesh | |
| Trades across hubs | None creates or loses value, even if a hub falls halfway |
| Merged rankings, federated panel, OpenMetrics | The panel shows the network's totals |
| A boss in parts that depend on each other | Each part its own committee (parts that do not depend on each other already are); what one part does to another agreed by both in the same tick, so neither acts on the other's old state |
| A crowd that re-checks ticks | Players following a thing check a sample of its ticks, so a leader and its committee together cannot lie to the crowd |
| Committees without a leader (optional) | Every member orders the actions the same way (by time, within the rewind limit), so no member waits for another's tick |

## What 0.5 changes from 0.4

Every public name of 0.4 is accounted for here: kept, moved, renamed, or removed with what replaces it. This becomes the migration guide.

| 0.4 package | In 0.5 |
|---|---|
| `@mesh2play/core` | `@mesh2play/core` |
| `@mesh2play/net` | `@mesh2play/weave` (`msgpackCodec` in `@mesh2play/weave/msgpack`) |
| `@mesh2play/mesh` | `@mesh2play/weave`, except `Netplay` (`@mesh2play/verified`), `ReceiptBatcher` (`@mesh2play/proof`) and the host model below |
| `@mesh2play/sync` | `@mesh2play/verified` (rollback and lockstep) |
| `@mesh2play/trust` | `@mesh2play/proof` |
| `@mesh2play/hub` | `@mesh2play/hub` for a game, `@mesh2play/hub/server` for whoever runs a hub |
| `@mesh2play/auth` | `@mesh2play/hub/server` |
| `@mesh2play/sdk`, `@mesh2play/client` | `mesh2play` (`createI18n` in `mesh2play/i18n`) |
| `@mesh2play/rules`, `@mesh2play/world`, `@mesh2play/ecs` | `@mesh2play/game` (optional) |

Removed in 0.5, with what replaces them:

| 0.4 | Replaced by |
|---|---|
| `TribunalSession`, `FailoverEvent` (a host and its standby) | `world.shared`: a committee, a leader per term |
| `ElasticSectors`, `ElasticSector`, `ElasticLayout`, `Area` | `Areas` (who is near, Voronoi) and committees per thing |
| `CrowdShards`, `CrowdLayout` | Trees (`world.topic`) and committees |
| `TimeDilation` | Nobody slows down: a slow player loses its role instead |
| `MeshNode`, `MeshWire`, `MeshTransport`, `MeshStats`, `isMeshWire` (the gossip overlay) | `Weave`, `GameMesh`, trees |
| `SimNetwork`, `buildSimMesh`, `SimMesh` | `SimNet` |
| `ModeController`, `chooseMode`, `MeshMode`, `ModeInput`, `ModePolicy` (the mode ladder), `Game.observe` and `Game.mode` in `@mesh2play/sdk` | No ladder: the game runs the same with any number of players, and a committee with fewer than it asks for is `provisional`; offline play keeps its attempt chain (`attempts`, `record`) |
| `SectorGrid`, `SectorHandoff`, `RemoteActions` (`@mesh2play/world`) and the native sector functions (`m2p_sector_*`, C# `SectorGrid`) | Nobody owns another's things: `own` for what a player controls, `act` on a shared thing to its whole committee |
| `examples/crowd`, `examples/few`, `npm run bench:sectors` | `examples/worldboss`, `examples/raid`, the arena's boss |
| `WorldLinks` (added after 0.4, never released) | `joinWorld` |
