# Few players, solo & offline

A P2P system usually gets worse with few players. Mesh2Play degrades **one rung at a time** and never stops working.

## The mode ladder

| Mode | When | Who simulates | Protection |
|---|---|---|---|
| `tribunal` | ≥ 3 eligible hosts | VRF-picked tribunal | quorum + random audits (5%) |
| `mixed` | 1–2 eligible hosts | the available host(s) | quorum of what exists + 30% audits + sealed loot; with one host, results stay provisional |
| `hub` | several players, no eligible host | one player | every valuable result audited, provisional |
| `solo` | one player, hub reachable | the player | sealed loot + attempt chain |
| `offline` | no hub | the player | attempt chain, validated on return |

```ts
import { ModeController } from '@mesh2play/mesh';
const modes = new ModeController({ players: 1, eligibleHosts: 0, hubReachable: true });
const changed = modes.update({ players, eligibleHosts, hubReachable }, now);
if (changed) applyPolicy(changed); // { mode, quorum, auditRateBp, sealedLoot, attemptChain, provisional }
```

Upgrades wait for 5 s of stability (no flapping). Going down is immediate when the current mode can no longer work: the hub is gone, every host is gone, or fewer hosts are left than the quorum.

## How many players does it take?

Eligible hosts for a sector are players **outside** it (nobody judges the sector they play in). So what a sector gets depends on how many players are elsewhere:

| Players outside the sector | Mode | Who validates |
|---|---|---|
| 0, and 1 player in it | `solo` | the hub: sealed loot, attempt chain |
| 0, and several in it | `hub` | the hub audits every valuable result |
| 1 | `mixed`, **provisional** | that player, and the hub confirms |
| 2 | `mixed` | both (quorum 2), 30% audited |
| 3 or more | `tribunal` | 3 drawn in private, quorum 2, 5% audited |

The example `examples/few` checks every case from 1 to 6 players, together, two by two, and each in their own sector. In all of them **the game itself runs at full speed**: validation always happens behind the game, so few players changes how much is checked, never whether you can play.

<Shot src="/frames/few-players.png" alt="1 to 6 players: the mode of each sector and who validates it">

**What you see:** every situation from 1 to 6 players online: all together, in pairs, and each in their own sector. Each box is a sector: which players are in it, its mode, and who validates it.

**Legend:** purple *solo*, one player alone (nothing to validate against); orange *hub*, the hub validates; blue *mixed*, other players validate with the hub's help (*provisional* means the hub confirms it later); green *tribunal*, a tribunal of other players validates. The names after the mode are the validators.

**Notice:** no sector is ever validated by its own players, and the game runs in every case: fewer players only changes who checks, never whether you can play.

</Shot>

Two players in two sectors are each other's only judge, so results there stay provisional until the hub confirms them: two friends, or one person with two accounts, cannot sign value for each other unchecked.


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
