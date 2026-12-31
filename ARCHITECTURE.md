**English** · [Español](ARCHITECTURE.es.md)

# Architecture

What the parts of Mesh2Play are, what each one answers for, and where to touch to add something. How each one works, with more detail: [the guide](https://serot-dev.github.io/mesh2play/guide/anchored-mesh). *Player* is here anybody who takes part, also in an app.

## Anchored Mesh

People linked with each other (the *mesh*) and a small hub that keeps what lasts (the *anchor*).

<img src="docs/public/drawings/mesh.svg" alt="People linked with each other, and a small hub that keeps what lasts" width="420">

| Part | Question | Answer | Package |
|---|---|---|---|
| **Weave** | How do messages arrive? | Straight, or through others; in crowds, by trees | `weave` |
| **Verified P2P** | Who runs each thing? | Each one theirs; what is everybody's, a committee that checks itself | `verified` |
| **Proof-of-Play** | Why believe what somebody won? | Those that saw it sign it, not who wins it | `proof` |
| **Anchor hub** | Who keeps it? | It checks signatures and keeps. It never moves what happens live | `hub`, `hub-php` |

`mesh2play` puts the four together in one call, `joinWorld`. `core` is what all stand on: seeded random, the same maths in every browser, clocks.

### The kinds of things

<img src="docs/public/drawings/things.svg" alt="The three kinds of things, and who runs each: its owner, a committee, or nobody" width="420">

| Kind | Who runs it | In a game | In an app |
|---|---|---|---|
| **1. Own** (`own`, `presence`, `topic`) | Its owner | A character, an emote | An avatar, a cursor |
| **2. Shared** (`shared`, `turns`) | A committee of those near it | A chest, the ball | A board, a vote |
| **3. Ambient** (`ambient`) | Nobody: it comes from the shared clock | Day and night | A countdown |

What counts is who changes it, not who sees it. An own thing is written in one of three ways. With `own` it has rules (a character that runs and bumps into walls), so the others know where it goes next. With `presence` it is only a value (where a cursor is), and the others show the last one that came. `topic` is a value for hundreds (the slides of a talk): each player passes it on to a few. A shared thing reaches hundreds the same way, with `crowd: true` (a world boss).

### From what somebody does to what is kept

The same for opening a chest as for approving a task.

1. Somebody acts, and sees it at once.
2. The committee works it out, each member by itself: the leader runs it, the substitute is ready to take over, the members check.
3. If they agree, they sign a receipt (Proof-of-Play).
4. The hub checks the receipt and keeps it once.

<img src="docs/public/drawings/committee.svg" alt="A committee when all goes well, when its leader goes, and when its leader lies" width="420">

- A committee has 2, 3 or 5 members, by importance. If the leader goes, another takes over within a second. If it lies, its result does not match: it is replaced, and what it made up is undone.
- How much is taken in an hour depends on who was looking: the committee alone (nothing, until the app says how much), a witness far away that the hub draws (more), or a machine of the app's owner (no limit).
- When hundreds follow one thing, they pass it on to each other through two trees. Each person passes things on in one and only receives in the other, so whoever fails is on one of the two ways at most.

### Links, in order

1. **Straight**, with STUN. The usual.
2. **Through another player**, sealed. An edge hub can be that player.
3. **TURN**, if there is one and nobody else can.
4. **The hub**, for a room's messages only, never for what happens live.

### An optional server

An app works with one hub alone. An edge hub ([`@mesh2play/edge`](packages/edge)) is for those who need it: a player that is always there, on a server. Each player near it keeps a link with it, and it

- introduces players to each other, and carries for those that cannot link;
- asks the anchor hub for all of its players in one request (`parts/edges.ts`): who is there, and the signals that open links. The anchor hub is still the one that knows who is in a room, so nothing is said between edge hubs;
- can watch what things give.

It has a key of its own, never the hub's `secret`, and speaks for a player only with the pass the hub gave that player. Without it, or if it goes, players ask the hub themselves. It is not on npm yet.

## Where to touch to add something

The packages, in order: `core`, `proof`, `hub`, `weave`, `verified`, `mesh2play`. Each may use only those before it.

| To add | Touch | And also |
|---|---|---|
| A new kind of thing or activity | `packages/mesh2play/src`, **on top of `shared`** (as `turns.ts` is) | An example that is a game and one that is not |
| Something that is kept or asked for | Both hubs, the part of its topic: `packages/hub/src/parts` and `hub-php/src/Parts` | A case in `packages/hub/src/conformance`, a method in `client.ts` |
| Something only one product needs | Nothing in the library: a route of its own in the hub ([Adding your own](https://serot-dev.github.io/mesh2play/guide/extending)) | |
| Another way to connect | `packages/weave/src/transport` | A test on the simulated network (`SimNet`) |
| How a committee works | `packages/verified/src/committee.ts` | Tests with a crash, a split and a liar |
| A signature or a check | `packages/proof/src` | The same in `hub-php` |
| A new package | Hardly ever: only for something optional that most would not want | |

If a piece does not fit in the parts above, talk about it first, in an issue.

### Inside the hub

Both hubs are split by topic, with the same parts by the same names (`rooms.ts` and `Rooms.php`, `receipts.ts` and `Receipts.php`…). Each part has its routes and what they need.

| | Node (`packages/hub/src`) | PHP (`hub-php/src`) |
|---|---|---|
| How a request comes in and goes out | `create-hub.ts` | `App.php` |
| One topic: its routes, and what it offers the others | `parts/<topic>.ts` | `Parts/<Topic>.php` |
| What all parts share | `parts/state.ts`; `parts/hub.ts` puts them together | `Parts/State.php` |
| The rules of the big ones, apart from the requests | `economy.ts`, `rooms.ts`, `justice.ts`, `publications.ts` | `Economy.php`, `Rooms.php`, `Justice.php`, `Publications.php` |
| What must be the same in both | `conformance/<topic>.ts` | The same suite |

Only Node has `parts/snapshots.ts`: it keeps everything in memory, and PHP in its database.

## Rules that hold everywhere

- **Two hubs, one behaviour.** What changes in Node changes in PHP, and the conformance suite passes on both.
- **What comes from outside is checked**, with a limit of size and of how often. Permissions are checked on the hub. Nothing secret in the client, the logs or the repository.
- **Cryptography** only from libsodium, OpenSSL and `@noble`.
- **Nobody waits for anybody.** Every wait has a deadline, and every role somebody who takes over.

How to send a change: [CONTRIBUTING](CONTRIBUTING.md).
