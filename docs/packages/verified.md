# @mesh2play/verified

Verified P2P: every player runs what it controls and sees it at once; nobody waits for anybody. The others are predicted exactly between their input changes, corrections are smoothed, and a player who drops keeps moving as an Echo. Part of the 0.5 architecture ([design](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.md)); this release has the `own` and `presence` kinds and committees for shared things (`Committee`, used by `world.shared`); `turns`, `doc` and `secret` follow.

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
| `view(kind)` | What to draw, by owner: `state`, `echo`, `tick`; and `last`, `lastTick`: the last state its owner sent, exact, to decide what every screen must agree on (who won) |
| `presence(kind)` | `set(value)` and `others` (latest value wins, `rate` per second at most) |
| `on('join' \| 'leave' \| 'affected' \| 'tick', fn)` | Players arriving and leaving; actions applied to this player's things; each tick it ran (to look at the others and react) |
| `stats()` | Players, Echoes, corrections, messages, round trips, and `waits: 0` |
| `leave()`, `dispose()` | Leave telling the others, or just stop |

## Committee: a shared thing kept by a few

A shared thing (a boss, the ball, a door) kept by a small committee instead of one owner. One member leads: it gathers the actions sent to the thing, runs one tick with them and sends the tick (its actions and the hash of the state after it) to the others, who run it too and answer whether they got the same. A tick most of the committee has (with the leader) is confirmed: whoever leads next has it too.

```ts
const boss = new Committee({ me, id: 'boss-1', spec: { spawn, step }, links, candidates: () => near, size: 3 });
links.onMessage((from, m) => boss.receive(from, m)); // every message tagged COMMITTEE_TAG
boss.act({ name: 'hit', data: { damage: 12 } });     // to every member, run once
setInterval(() => boss.tick(), 50);
```

- **Who keeps it.** Rendezvous hashing over the candidates the game gives (those with the thing near), weighted by what each can carry: every screen comes to the same list without voting. Once a second the leader chooses again, so the committee follows who is near; a member that joins gets the whole state. With `latency(member)` (how far it is from the players near the thing, in ms: `World` gives the mean round trip on the Netmap), the substitute is the nearest of those that carry as much, and the lead goes to it, handed over (nobody waits), once it is nearer than the leader by 20 ms and a fifth for 3 s running, past the leader's first 10 s: the members stay where the hash put them (each thing on other players), and leaders do not change back and forth. `World` takes no member for near whose place does not fit the round trip this player measured to it; a leader that lies about its own place keeps the lead it has (it could refuse to hand it over anyway).
- **Attempts** (`attempt(action)`: `{ id, outcome }`): an action whose outcome matters. It runs in a tick due within 3 s of when it was made (`at`, the actor's time) or never, on every member alike, so `undone` is final. Once the tick it ran in is confirmed, `outcome` is `confirmed` or, if the step refused it (`ctx.refuse(action)`), `conflict`; one not run once every tick it could run in is confirmed is `undone`. Each member keeps the attempts run in the last 6 s (`triedBy(player)`, `triedAll(max)`; in the snapshot too), and a player outside the committee hears its own with the state (`heard(tried, since, confirmed, origin)`; `World` and the crowd's trees do it). Eight wait at most: one more is undone at once.
- **Fair order** (`fair`, ms, default 0): within a tick actions go in the order they were made (each one's `at`, taken back `REWIND_MS`, 250, at most from when it came; a player's own stay in its order). With `fair`, an action runs only once that long has passed since it was made: in the tests a player 150 ms farther from the leader that picked a chest 60 ms before a member got it with `fair: 250` in 8 seeds of 8, and lost it to the member in some without.
- **Apart from the leader's network** (`sameNetwork(member)`: whether a member is on this player's network, asked at the leader; `World` says so when the link goes through the local network, both sides were seen at one public address, or it is 3 ms away at most): the other members are players on other networks while there are enough, the substitute among them, so the leader's Wi-Fi going takes only the leader. In the tests, of five players in three homes, the two best ranked at one home, that home going (both at once) left a leader again within 1.5 s; without it, the committee was those two and one more, and nobody could take over.
- **Control follows contact** (`lead(state)`: who should lead it now, the player with the ball): once a tick of the leader says another player that may keep it, the lead is handed to it (it joins the committee first; a second apart at least, never two at once), and while it says someone the lead never goes to a nearer member. In the tests the lead followed each kick of a ball passed among six within 0.6 s, no kick lost.
- **Nobody waits for the leader's ticks.** Every member shows the tick due by the clock (`origin + n · tickMs`): past the leader's last tick it predicts the next from the actions it has, so the thing moves when it should on every screen, and nobody sees it stop when the leader's ticks are late (`late`). `view`, `viewAt`, `predicted` and `onView(fn)` say what to show. The leader's tick, when it comes, replaces the prediction, and what is still ahead of it is predicted again from it. What a prediction showed that the tick did not take yet (an action or a total that came to this member first) stays shown: nothing it showed goes back. With `predict: 'late'`, a member shows the leader's last tick and predicts only while its ticks are late. Nothing of value goes by a prediction: `state`, `onState` and `confirmed` are the leader's ticks only. `extrapolate(state, from, to)`: what the thing does on its own from a state (its step with no actions, no positions and nothing added), which a player outside the committee shows while the leader's next state is late (`World`).
- **Its substitute.** The member after the leader (`substitute`; a computer before a phone, the same one as long as it answers). While the leader's ticks are late, it passes what it predicts on to those outside the committee. A substitute that goes quiet itself is the substitute no more within half a second: the next member is. One that may keep it no more (`may`, the game's `keep`: killed, and back elsewhere) is out at once, seen so two ticks in a row: a leader hands the lead to its substitute first (which then predicts tick by tick while it takes over), a substitute is replaced as substitute, a member as member.
- **When the leader goes.** Late past its usual gaps (their mean and deviation, as TCP's retransmission timer: late after two ticks at least, gone after six, a lease, `leaseMs` 1.5 s, at most), the substitute stands first, and the next member half a lease after it. A member votes only once it no longer hears the leader itself, and the leader votes for nobody while its members answer, so one member with a bad link cannot unseat it; each grants one term, only to a member at least as far along as itself (one behind is sent the ticks it lacks), and a committee of two: the one left. The one elected carries on from what it predicted, so those who watched it see nothing jump back. Every action is sent to every member, so the new leader has those the old one never ran, and none is run twice. In the tests a leader that crashes or vanishes is replaced within a second, and no member showed the same thing for more than 170 ms with ticks of 100 ms, whatever the fault, over a thousand seeds of each (`packages/mesh2play/test/faults.test.ts`).
- **A slow leader** goes the same way: ticks more than half a lease behind the clock for a whole lease, and the next member takes over (in the tests, a leader whose messages come 700 ms late is replaced within 3.5 s, the others back on time); meanwhile its late ticks are predicted. A slow member slows nobody: the leader confirms with whichever members answer first. A leader whose tab goes to the background (`World`) hands the lead to its substitute first.
- **Quiet while nothing changes.** After three ticks that change nothing (no action, no total, the same state: a door nobody opens), the leader tells its members it is quiet and sends them a tick only every half a lease, saying that those between changed nothing; they take them as they are, renew its lease and stand for nobody meanwhile. The first action or total wakes it: the next tick goes at once. `changedAt` is the last tick that changed it, so those showing it to others send it only when this moves (`World`: once a second otherwise). In the tests a committee of three nobody touched sent 10 messages a second instead of 42, and one whose leader crashed while quiet had another within two leases.
- **What it gives** (`gives(before, after, tick)`: a `Gift` with its `id`, unique for good, its `player` and what it gets, `add` and `items`; or, with a `kind` and its `data`, a note for the player's ledger, a quest step): run with each tick on each member, told by `onGift(fn)` once that tick is confirmed here (one whose own ticks were set right by a snapshot drops what they gave: the others give it). `World` has the committee sign a `grant` receipt for each and its leader send it to the hub.
- **A split network.** A leader that hears from none of its members for a lease stops; one that sees a higher term steps down and gives back the actions of the ticks nobody agreed on. Of three or more members, only the side with most of them leads, so two sides never both confirm; after the split every action counts once.
- **What players add** (`add(amount)`: a hit's damage, points) is kept in the committee's state as each player's running total, signed by that player and sent to every member: a tick takes the newest of each, so one sent twice, late or to a new leader counts once, and none is lost when the leader changes. The step sees what each added since the last tick in `ctx.added` (`SharedContext`). A total that came another way (up a tree, checked at its root) goes in with `offer(player, total)`; `countedOf(player)` is what the committee counted. The totals are in the state's hash, and a member that joins gets them with the rest, checked by that hash (thousands of players' totals came whole in the tests, in pieces over WebRTC).
- **Who leads, shown.** With `sign` and `verify`, votes are signed and the leader holds a **mandate**: its term, the committee that elected it with their signed votes, the committee before it as that leader signed it (`p`) and the committee now (`r`). `checkMandate(prev, next, verify)` says whether a player that knew `prev` may follow `next`: most of the committee before it voted for it, a higher term, or the same leader with a newer committee. A forged one (votes of players outside the committee, a vote for another term), an older one, or a rival of the same term is refused. A member follows a higher term only with its mandate (with `verify`): one following from the mandate it knows; for one that knows none, or too old a one, one voted by most of its committee, most of whom it knows (members or candidates, not names made up); or its own leader's signed word that it gave way to that one. A player that may keep the thing and says it leads a higher term without one takes nobody. `mandate`, `mandates` (the last 8) and `onMandate(fn)`; the leader shows its mandate when it tells others who leads. `treeRoots(mandate)`: the roots of the thing's two trees, as its leader signed them in its committee (`x`): the leader of one, its substitute of the other. This is what a crowd follows (`World.shared` with `crowd`).
- **Limits.** Of three, the leader and another member going at the same moment leave it waiting until one is back (the safe choice: no side may lead alone); the one left shows what it predicts for 4 s, then the last of it. The substitute is a computer before a phone, but not yet on another network than the leader's. A leader that lies about a tick is noticed by the others (another hash) but not yet replaced: Proof-of-Play will. A player that knows no mandate takes the first right one it is shown; one surrounded only by liars can be shown a false one (it sees a false state, and its hits wait until it reaches the real trees; nothing false reaches the others).

- **Who keeps it.** By default, the committee comes from a hash of the thing and each candidate, weighted by what it can carry (`weight`), so every screen works out the same list. A candidate with a `rank` (lower is better: the round trip the others measured to it, say) goes before those without: the best ranked are the committee and the best of them leads, as in `examples/raid`, where the player closest to everyone leads.
- **Auditors** (`auditors()` at the leader, `audit: true` on each auditor): operator nodes or witnesses outside the committee get every tick, run it and check its hash, but never confirm, vote or lead. `mismatches` counts the ticks that came out otherwise (an auditor, or a member, then asks for the whole state).
- **Elections that do not stall.** Each try is in a term above any this member stood or was asked to vote in; a member that already voted in that term says so with the highest it knows, and the one asking stands again above it at once; one that still heard the old leader for a moment gives its vote as soon as it stops hearing it; and one not chosen tries again only after the others had their turn, with a little delay of its own, so two never keep standing at the same moments.
- **Two committees that meet** (formed apart, as players arriving in an open world can): the leader with the higher term (the same: the one far further along, a committee that was there before the other started, else the lower id) goes on, and the other gives way, tells its members who leads now and signs that it follows it (`onGiveWay`, a `Handover`), so those following it follow the other too (`handedOver(prev, next)`). They meet directly (a member of both, or a leader told who leads the other), or through the crowd: `met(mandates)` at a leader takes another committee's mandate, signed by most of it, that a player following the other showed; it gives way if that one is better, and asks it for its mandate. Two leaders that take the same term at once (a committee of two, each alone) settle the same way, and a member never follows them in turns. A first committee waits for as many candidates as it wants (`size`) for `waitMs` (default two leases), then starts with those there are.
- **A member gone without a word** (its network went, and its link is not yet found closed): silent for two leases, it is taken out and not chosen again for 10 s, or until it has been gone from the candidates and comes back. One the leader takes out (gone quiet, or a better one came) is told, and never stands on its own.
- **Candidates it only knows of** (`far: true`): may be chosen (the game links with its members), but are not told each second who keeps it. In a packed crowd, those that may keep a thing are seldom among one's nearest few: `World` adds those its neighbours see.
- **`provisional`**: fewer members than it wants, `ideal` (its importance's size whoever is there), else `size`: what it gives of value waits.
- **Terms past 2^40 are refused**: one sent near 2^53 would leave no next term.
- **Nobody takes another's place.** A tick takes each player's waiting actions in turn (256 at most), and one player has 128 waiting at most (its oldest go first): one that floods it with actions delays nobody else's.

`state`, `at` (its tick), `confirmed`, `leader`, `members`, `isLeader`, `currentTerm`, `mismatches`, `onState(fn)`, `observe(term, members)` (what a player outside it heard of it; a newcomer takes it and starts no committee of its own). `size` may be a function (as many as there are candidates for); `settleMs` (default 0): a newcomer waits that long before it may start the first committee, so one that exists can be shown to it first.

## committeeSize

How many players compute a shared thing, from its importance: none for `ambient` (every screen computes it alike), one owner for `low`, and otherwise the smallest number with cheaters^k at or under the accepted risk (1 in 100 for `normal`, 1 in 1,000 for `high`, 1 in 100,000 for `critical`), at least 2 and at most the candidates.

```ts
import { committeeSize } from '@mesh2play/verified';
committeeSize({ importance: 'high', cheaters: 0.1, candidates: 12 }); // 3
```

[Full API →](/api/)
