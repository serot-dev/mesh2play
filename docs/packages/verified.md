---
description: "@mesh2play/verified: each player runs what it controls and sees it at once; the others are predicted, with Echo for whoever drops."
---
# @mesh2play/verified

Verified P2P: every player runs what it controls and sees it at once; nobody waits for anybody. The others are predicted exactly between their input changes, corrections are smoothed, a player who drops moves on as an Echo for a moment, and one who leaves its screen stops on every screen at once. [`joinWorld`](/packages/mesh2play) uses it for you; here are its pieces: things of one owner (`own`), values that only show (`presence`), things kept by a few (`Committee`), and [rollback](#rollback) for one-on-one games.

```bash
npm i @mesh2play/verified
```

```ts
import { VerifiedWorld, own, presence } from '@mesh2play/verified';

type Runner = { x: number; v: number };
const runner = own<Runner, number>({
  idle: 0,
  spawn: () => ({ x: 0, v: 0 }),
  step: (r, dir) => ({ v: dir * 4, x: r.x + r.v }),       // pure and deterministic
  isInput: (v): v is number => v === -1 || v === 0 || v === 1,
});
const world = new VerifiedWorld({ me, links, things: { runner, cursor: presence<{ x: number }>() } });

world.move(1);        // mine: applied from the next tick
world.frame();        // from the game loop: runs the ticks due, never waits
for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
```

`links` is any of the library's links (`PeerLinks`, `Weave`): something with `broadcast` and `onMessage`, and `send` to reach one player (an action, an answer). Each update says whether it is `urgent` (a hit's result, a thing appearing) and which thing it updates (`key`): links that know who looks at whom may send the others less often (the open world does). `start` puts tick 0 at a time of a shared clock (the hub's), so every player's ticks line up; `spawn: false` is a spectator. `mesh2play`'s `joinWorld` sets all this up.

## How it works

- **Mine at once.** Each tick runs this player's `step` with its input; nothing waits for anyone.
- **The others, exact.** A player sends its state and input when the input changes (twice, a few ticks apart) and a full state every `keepalive` ticks. The others run the same `step` with that input, so between changes they see it exactly where it is, not a guess. Each screen estimates the others' clocks from what arrives, so devices need no shared clock.
- **Smoothed corrections.** When an input change arrives late, the difference between what was drawn and the new prediction fades out over `smooth` milliseconds (120 by default, on every number of the state) instead of jumping. `snap(from, to)` marks a jump to draw at once, such as a respawn.
- **Away.** `setAway(true)` when the player leaves its screen (`mesh2play` calls it when the page goes to the background or the phone is locked): its own thing has the `idle` input until it is back, whatever `move` says, and the others are told at once with a message that is not lost. Its view says `away: true`, and its silence counts as such only after 2 s, because a page in the background runs once a second. Its extra things (a bot) go on. A device that slept catches up when it wakes: what the others saw is what happened, so its own thing braked, fell or was carried with nothing pressed, and its extra things went on.
- **Echoes.** A player not heard from for `silence` ms (600) keeps its last input for `hold` ticks, then `idle` (or what `echo()` decides from its `guide`). Its view says `echo: true`. Nobody else stops. After `dropAfter` (10 s) it is gone; `leave()` removes a player at once.
- **Actions on others.** `affect(player, name, data)` sends an action to another player's thing, to that player alone; its owner applies it with `affect` in its spec, and everyone sees the result in its next state. An action whose id was not made by its sender is ignored.
- **Shots fair to both.** The action carries the target's tick as the actor's screen showed it (`action.seen`), and its owner keeps the last `rewind` ms of its states (250): `ctx.at(action.seen)` is where it was when the shooter saw it, `undefined` if older than that. A hit is checked against that place, not against where the target is when the shot arrives.
- **Areas, and actions carried by others.** `affectArea(center, radius, name, data)` reaches every thing inside at this tick: each owner checks its own (`action.seen` is that tick), the caster's too. With `sign` and `verify` (this device's key; `mesh2play` passes them) an action carries its author and signature, so another player may carry it and nobody can forge it; one carried without a valid signature is ignored, and one carried twice is applied once.
- **Drawn in the past, if preferred.** `display: 'interpolate'` sends a state every 3 ticks and draws the others slightly behind, along a Catmull-Rom curve, the delay following the network's jitter (four standard deviations).

| `own` spec | |
|---|---|
| `spawn(owner, ctx)`, `step(state, input, ctx)`, `idle` | The thing, one tick of it, and "nothing pressed" |
| `affect(state, action, ctx)` | What another player did to it, applied by its owner; `ctx.at(tick)` is the thing a moment ago (`rewind`) |
| `position(state)` | Where it is: with it, a player out of any room is in the open world (`mesh2play`) |
| `far(state)` | What players far away in a crowd see of it: a few bytes, told by the neighbours |
| `eyes(state)` | What it sees with, for the others' `visibleTo`: a scope, a team; small, never its exact place |
| `visibleTo(state, viewer)` | Who may see it: `true`; `false` (nothing sent, gone from that screen at once); `'far'` (only `far`, at a rough place). `viewer`: `place` (rough), `spread`, `eyes`. See [What each player may see](/guide/open-world#what-each-player-may-see) |
| `echo(state, last, guide, ctx)` | A smarter Echo (optional) |
| `isState`, `isInput` | Checks for what arrives (recommended; anything else is ignored) |
| `display`, `smooth`, `snap` | How the others are drawn |

`ctx` has the `tick`, `dt` (seconds), the thing's `owner`, `random()` (the same numbers on every device) and the match's `config`.

| `VerifiedWorld` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value, kind?, name?)` | This player's input, and its aim for Echoes |
| `affect(player, action, data, kind?, thing?)` | An action on a player's thing; to this player's own, applied here at the next tick |
| `spawn(kind, name, state?)`, `despawn(kind, name)` | Other things this player runs for everybody (a bot), seen as `me/name` |
| `remove(player)` | Forgets a kicked player: its things go and nothing more from it is read |
| `forget(player)` | Stops showing a player out of sight: its things go, and come back with its next state |
| `mine(kind, name?)` | This player's own thing as it is now |
| `frame(now?)` | Runs the ticks due (at most `maxCatchUp`) and returns `{ ran, alpha }` |
| `setAway(away)` | This player left its screen, or is back |
| `view(kind)` | What to draw, by owner: `state`, `echo`, `away`, `input` (what it presses, as far as this screen knows), `tick`; `exact`: the same without the smoothing (while a correction fades, any number of `state` may be between two values), for the rules between things, such as who touches whom; and `last`, `lastTick`: the last state its owner sent, exact, to decide what every screen must agree on (who won) |
| `presence(kind)` | `set(value)` and `others` (latest value wins, `rate` per second at most) |
| `on('join' \| 'leave' \| 'affected' \| 'tick', fn)` | Players arriving and leaving; actions applied to this player's things; each tick it ran (to look at the others and react) |
| `stats()` | Players, Echoes, corrections, messages, round trips, and `waits: 0` |
| `leave()`, `dispose()` | Leave telling the others, or just stop |

## Committee: a shared thing kept by a few

A shared thing (a boss, the ball, a door, a board) kept by a small committee instead of one owner. One member leads: it gathers the actions sent to the thing, runs one tick with them and sends the tick (its actions, and the hash of the state after it) to the others, who run it too and answer whether they got the same. A tick most of the committee has is confirmed: whoever leads next has it too.

`world.shared` uses one for each thing. [How it works](/guide/things#shared-things-everybody-s) tells, with diagrams, what each member does and what happens when the leader goes, lies or is cut off; this is the reference, for a committee of your own.

```ts
const boss = new Committee({ me, id: 'boss-1', spec: { spawn, step }, links, candidates: () => near, size: 3 });
links.onMessage((from, m) => boss.receive(from, m)); // every message tagged COMMITTEE_TAG
boss.act({ name: 'hit', data: { damage: 12 } });     // to every member, run once
setInterval(() => boss.tick(), 50);
```

### What to show, and what to keep

| | |
|---|---|
| `view`, `viewAt`, `predicted`, `onView(fn)` | What to draw: the tick due by the clock, past the leader's last one predicted from the actions this member has. What was shown never goes back |
| `state`, `at`, `confirmed`, `onState(fn)` | The leader's ticks, and up to which one most of the committee has them. What is of value goes by `confirmed`, never by a prediction |
| `leader`, `substitute`, `members`, `isLeader`, `keeping`, `currentTerm`, `late` | Who keeps it. `keeping`: this player is a member and has the state |
| `provisional` | Fewer members than it wants (`ideal`): what it gives of value waits |
| `changedAt`, `origin` | The last tick that changed it (send it to others only then), and when tick 0 was due |
| `observe(term, members)`, `extrapolate(state, from, to)` | For a player outside it: what it heard of who keeps it, and the state run on by itself (no actions) while the next is late |
| `ahead` | How many ticks past the last real one a screen shows at most (13 s of them; 40 to 240) |

### What players do to it

| | |
|---|---|
| `act(action)` | Goes to every member, signed once (`sign`), and runs once whoever leads |
| `attempt(action)` | `{ id, outcome }`: `confirmed`, `conflict` (the step refused it, `ctx.refuse(action)`) or `undone`. It runs in a tick due within 3 s of being made, or never. Eight wait at most |
| `add(amount)` | This player's running total, signed: a total sent twice, late or to a new leader counts once. The step sees what each added in `ctx.added`; `countedOf(player)` |
| `triedBy`, `triedAll`, `heard` | How attempts went, for a player outside the committee to be told with the state |
| `relay(action, by, signature)`, `offer(player, total, proof)` | What came another way (up a crowd's tree), checked there |

Within a tick, actions go in the order they were made: each one's own time, taken back 250 ms at most from when it came (with `rttOf`, half its actor's round trip and 30 ms). With `fair`, an action runs only once that long has passed since it was made, so one made earlier farther away goes first. Each player's waiting actions are taken in turn, 256 a tick, and 128 of one player wait at most: one that floods it delays nobody else.

### Who keeps it

| Option | |
|---|---|
| `candidates()` | Who may keep it, with a `weight` (a phone, less), a `rank` (the best ranked go first, and the best leads) or `far` (known of through others: may be chosen, but is not told each second) |
| `size`, `ideal` | How many: see [`committeeSize`](#committeesize). `ideal`: how many it wants whoever is there |
| `may(player)` | Who may keep it now (alive, and near). One that may no more is out at once, a leader handing the lead over first |
| `latency(member)` | How far each is from the players near the thing: the lead goes to one nearer by 20 ms and a fifth for 3 s running (and from one that weighs less to one that weighs more, unless that one is much farther) |
| `lead(state)` | Who should lead it, from its state: the player with the ball |
| `sameNetwork(member)` | The others are picked on other networks than the leader's while there are enough, so one Wi-Fi going takes only the leader |
| `auditors()`, `audit` | Players or nodes outside it that get every tick, run it and compare: they never vote or lead |
| `leaseMs`, `settleMs`, `waitMs` | How long a leader's word lasts (1.5 s); how long a newcomer waits before it may start the first committee; how long that one waits for its members. Give `waitMs` where who is here is not all known (an open place): whoever is about to start it asks the best it knows whom they know first |

The members come from a hash of the thing and each candidate, so every screen works out the same list without voting. One that says nothing for two leases is replaced and not chosen again for 10 s; one that has not opened the thing is left out until it says something.

### When something goes wrong

| | What happens |
|---|---|
| The leader is late | The others go on predicting, and its substitute sends what it predicts to those outside, two late ticks after its usual gaps, or a third of a lease however slow it usually is |
| It goes | The substitute stands after six late ticks, a lease at most. A member votes only once it no longer hears the leader itself, and only for one as far along as itself. The next leader goes on from what it predicted |
| It is slow | Half a lease behind the clock for a lease: replaced |
| It is found at fault | Most of the committee finding the same (another hash, a total or an action nobody signed, players left out, false `near` places) replace it, undo what it made up, and leave it out for ten minutes. `onFault(leader, term, tick, what)`. Nobody is called a cheat for it |
| Most of it goes | Those that say so (`leave()`): the rest go on at once. Without a word: after 10 s. All of them: whoever was shown it takes it over (`shown()`) |
| The network splits | Only the side with most of the committee leads; past 10 s, the other too. Together again, one goes on, with what was done on both, once |
| Two started apart | One goes on: the one that read what the thing slept with, else the older thing, else the one most of a committee stayed in, else the larger, the higher term, the lower id. The other's leader signs that it follows it (`onGiveWay`), and its players follow. `met(mandates)`: another committee, shown by a player that follows it |
| Your step fails | It runs again without the actions of the players it fails with; if it still fails, the tick changes nothing (`onError`) |

### Who leads, shown

With `sign` and `verify`, votes are signed, and the leader holds a **mandate**: its term, who voted for it, and the committee before and after. `checkMandate(prev, next, verify)` says whether a player that knew `prev` may follow `next`: most of the committee before must have voted for it. `handedOver(prev, next)`: whether it may because `prev`'s leader gave way to it. `treeRoots(mandate)`: the roots of a crowd's two trees. `mandate`, `mandates` (the last eight), `onMandate(fn)`; `proof()`: those by which a player outside the committee follows its leader, for whoever asks it. `joinHandovers` puts together the words of several leaders that gave way.

A player that knows none takes the first one that most of a committee it knows signed. A higher term without one is not followed.

### What it gives, and sleep

- `gives(before, after, tick)`: what a tick gives, told by `onGift(fn)` on each member once confirmed, and once its actions are known to be real. `World` has the committee sign it for the hub ([what it gives](/guide/things#what-it-gives)).
- `slept()` and `wake(kept, sleptMs)`: what it was when nobody kept it any more, read by each member of a committee that starts it, and what time did to it since. Players wait 1.5 s at most; then it goes on as spawned (`awake` false), giving nothing, until it is read. `counts(bytes)`: what to keep with the state so that nothing counts twice ([sleep and wake](/guide/committees#sleep-and-wake)).

### Limits

- Of three, two crashing at the same moment leave it 10 s without a leader.
- Two of three lying together are not caught: that is what a witness from outside is for ([who watches the committee](/guide/proof-of-play#who-watches-the-committee)).
- After three ticks that change nothing the leader sends one only every half a lease; the first action wakes it.
- Terms past 2^40 are refused.

## committeeSize

How many players compute a shared thing, from its importance: none for `ambient` (every screen computes it alike), one owner for `low`, and otherwise the smallest number with cheaters^k at or under the accepted risk (1 in 100 for `normal`, 1 in 1,000 for `high`, 1 in 100,000 for `critical`), at least 2 and at most the candidates.

```ts
import { committeeSize } from '@mesh2play/verified';
committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

## Rollback

For a game where every screen simulates everything and one input late cannot wait (fighting, one-on-one racing, sports): each screen guesses the others' inputs and, when a guess was wrong, goes back and runs those ticks again. [Hiding latency](/guide/latency) says when each piece fits.

### Netplay

Rollback netcode over `PeerLinks`: online play that feels local. In a room of `joinWorld`, `lockstep` runs it. See [Rollback: online as easy as local](/guide/netplay).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, inputDelay: 2 });
play.tick(localInput); play.stats; play.currentTick;
```

It also drops a player who left (`dropAfter`, `onDrop`), asks again for inputs lost in an outage, and puts a drifted screen back in step (`onDesync`, `onResync`).

### RollbackSession

Predict/rollback for deterministic simulations.

```ts
import { RollbackSession, type RollbackSim } from '@mesh2play/verified';

class MySim implements RollbackSim<State, Input> {
  snapshot() { ... } restore(s) { ... } step(inputs) { ... }   // or wrap the World of the game kit
}

const session = new RollbackSession(new MySim(), {
  players: ['a', 'b'], local: 'a', emptyInput: 0,
  inputDelay: 0,          // 0 = instant; 1–2 ticks reduce rollbacks
  maxPrediction: 12,      // stall instead of drifting too far; 0: guess nothing (no snapshots but one every snapshotEvery ticks)
  predict: (player, last) => last,
});

const sent = session.addLocalInput(input);            // send it to the relay/peers
session.addRemoteInput('b', tick, input);             // P2P without relay; false if ignored (unknown player, duplicate, tick outside the window a real peer can be in)
session.addConfirmedFrame(tick, inputsOfAllPlayers);  // authoritative frames (relay)
session.advance();                                    // rollback if needed + simulate a tick
session.confirmedTick; session.stats;                 // { rollbacks, resimulatedTicks, stalls }
```

`RollbackSession` also takes a player out from a tick on (`retire`), tells how far each player's inputs are known (`knownUntil`), gives the settled state for desync checks (`settledState`) and rolls forward from another screen's state (`resync`, with `history` ticks of inputs kept). `Netplay` uses them; see [Rollback: online as easy as local](/guide/netplay).

### InputRelay

Server piece for rollback/lockstep games. Confirms ticks at a fixed pace; a late player gets a fallback input instead of freezing everyone; first input wins (history cannot be rewritten).

```ts
const relay = new InputRelay({ emptyInput: 0, lateTicks: 2, maxAheadTicks: 30 });
relay.join('a'); relay.join('b');
relay.submit('a', tick, input);                 // from the network
for (const frame of relay.confirmDue()) broadcast(frame); // each server tick: every tick now ready
```

## With a server of your own

For a game or app where one server decides everything: the client corrects itself to what the server says, and the server sends each client only what changed. A whole one, step by step: [examples/server](https://github.com/serot-dev/mesh2play/tree/main/examples/server).

### Reconciler

Client prediction for server-authoritative state.

```ts
const me = new Reconciler(initial, (state, input) => nextState);
const seq = me.predict(input);
me.reconcile(serverState, ackSeq);
me.state; me.corrections; me.unacknowledged;
```

### Replicator and ReplicaStore

Per-client delta replication with an optional bandwidth budget.

On an **unreliable** channel (the usual for game state), use `acks: true`. Clients send back `mirror.tick`, usually inside their input messages, and the server calls `rep.ack()`. Each packet carries every change the client has not confirmed, so lost, duplicated or reordered packets never lose state. This is tested with 40% loss, duplicates, reordering and lost acks. Without `acks`, send packets on a reliable, ordered channel.

**A client that comes back.** Start a new session so the client never keeps entities that vanished meanwhile: the server calls `rep.welcome(client, tick + 1)` and sends that `fromTick` reliably; the client calls `mirror.reset(fromTick)` and answers `ready` with it; the server calls `rep.ready(client, fromTick)`. Nothing is sent to the client in between, so no new state can land before its reset (tested in `examples/raid` with the leader crashing and a 4.5 s outage).

```ts
const rep = new Replicator({ maxUpdates: 64, acks: true });
const packet = rep.build(clientId, tick, [[id, { x, y, hp }, distance], ...]);
// { tick, spawn?: [id, full][], update?: [id, changedFields][], despawn?: id[] }
rep.ack(clientId, ackTick);                    // the client confirmed the packet of that tick
rep.build(clientId, tick, visible, 16);        // a budget for this client only (it listens to several servers)
rep.drop(clientId); rep.forget(entityId);

const mirror = new ReplicaStore();             // client
mirror.apply(packet);                          // → { spawned, updated, despawned }; older or repeated packets are skipped
mirror.entities;                               // Map<id, state>
mirror.tick;                                   // send it back: it is the ack
```

### DeltaCodec: packets in binary

Stateless binary form of a `DeltaPacket`, safe on unreliable channels. Give the fields you send often a type, and they travel without names or tags. For a crowd of 48 moving entities a tick it takes about a third of the bytes JSON does (tested).

```ts
import { DeltaCodec } from '@mesh2play/verified';

const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', alive: 'bool', name: 'str' });
conn.send(codec.encode(packet), { reliable: false });   // server
mirror.apply(codec.decode(bytes));                       // client: throws RangeError on malformed input
```

Field types: `'int'` (varint), `{ step }` (quantized number), `'f32'`, `'f64'`, `'bool'`, `'str'`. Fields outside the schema still work; they carry their name. Both sides must use the same schema, so version it with your game.

What a hostile peer cannot send: NaN or ±Infinity, a field called `__proto__`, entity ids or ticks beyond 2^53, invalid UTF-8, or more than `maxEntities` / `maxFields` (4096 / 64). The decoder refuses them, and the Rust core refuses exactly the same packets (differential fuzzing in `native/test.sh`). `ReplicaStore.apply` also checks JSON packets and throws a `TypeError` without changing anything.

[Full API →](/api/)
