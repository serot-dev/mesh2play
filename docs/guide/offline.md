# Few players, solo & offline

A P2P system usually gets worse with few players. Mesh2Play keeps the game running at full speed with any number of them; what changes is how much of what has value can be confirmed at once.

## How many players does it take?

Each player runs what it controls, so the game never waits for others. What everyone shares (a boss, a door, the ball) is kept by a committee of the players there ([`world.shared`](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door)), as big as its `importance` asks (two, three or five) and as there are players:

| Players there | Who keeps a shared thing | What has value (loot, a score, a win) |
|---|---|---|
| 1 | that player alone | `provisional`: sealed loot and the attempt chain stop rerolls and replays |
| 2 | both: one leads, the other confirms | confirmed by the two; `provisional` if its importance asks for more (`high`: three) |
| as many as its importance asks for, or more | a committee of that size | confirmed once most of it agrees |

`provisional` on a shared thing says it has fewer members than its importance asks for: keep what it gives of value until it has them, or until the hub checks it (Proof-of-Play, coming in this release). The game itself never waits: fewer players changes how much is confirmed, never whether you can play. A confirmed tick says the members agree, not that they are honest: two friends, or one person with two accounts, can agree on anything, which is why what has value also goes through the hub's receipts.

Offline (no hub): the player keeps everything, and the attempt chain records it until it can be checked.

## Sealed loot: no rerolls

The random seed of a chest, boss or drop comes from the hub, derived as `HMAC(secret, account | boxId | n)`, where `n` only increases when the player claims the roll. Asking again returns **the same seed**, so reloading, reconnecting, replaying the fight or simply not claiming a bad roll gives the same drop. Use stable box ids — never a tick or timestamp chosen by the client.

```ts
const rng = await game.loot(`boss:${bossId}`);   // same roll until claimed
// …grant the drop, then:
await game.claimLoot(`boss:${bossId}`);
const item = rng.pick(dropTable);
```

## Attempt chains: replays are detected

While solo or offline, every action is appended to a hash chain that starts at the last confirmed checkpoint:

```ts
await game.record(tick, { attack: targetId });
// … later, online again:
const r = await game.sync();   // { accepted, flagged, branches }
```

Only the head hash is sent. If the same checkpoint ever produces **two different heads**, the player replayed a session — retried a boss until the drop was good, or restored a backup — and the account is flagged for review. The full log can be replayed by a tribunal to validate offline results, and `AttemptChain.fromJSON` refuses a log whose links were edited.

Record the moments that matter (a fight's start, a hit, a drop), not every frame: the log is kept in the browser's storage, which has a limit (about 5 MB for `localStorage`), and starts again after each successful `sync()`. It is stored in pieces of 64 entries, so each `record()` rewrites only the last piece however long the session. If the browser refuses a write (storage full or disabled), the game goes on, `game.storageFailed` turns `true` and the console says so once: the entries since then are kept in memory and written again on the next `record()`, but a reload before that loses them, so `sync()` or tell the player.

### What is never taken for a replay

A flag must mean a cheat, so these honest cases are tested never to raise one:

| Honest case | Why it is not a second session |
|---|---|
| A second device, or this browser after clearing its data | A new log starts from its own unique point, not from a shared "genesis" |
| The answer to a sync was lost, and the player played on | The next sync sends the entries since: the hub checks by hashing that the new head continues the old one, and keeps one session |
| Two tabs of the same game | One tab records at a time; the store is read again before every write and sync |
| Clearing browser data many times | Each time is a new device key; past five, the oldest key is retired instead of refusing the login |

A restored backup still brings back its old starting point, and replaying a fight from it is still flagged. Flags are for review: the hub never bans by itself.

::: warning What offline cannot do
An offline game runs on hardware the player controls. Results stay **provisional** until validated, and values that matter to other players (trades, rankings) should require a validated result. This is the same trade-off every game with offline mode makes; Mesh2Play makes it explicit and detectable.
:::

## Public randomness with drand

For sortition seeds that nobody — not even you — can bias, use the League of Entropy's drand network. Values are verified offline with the chain's public key:

```ts
import { DrandVerifier } from '@mesh2play/trust';
const drand = new DrandVerifier();            // quicknet: a value every 3 s
const randomness = drand.verify(round);       // null if forged
```
