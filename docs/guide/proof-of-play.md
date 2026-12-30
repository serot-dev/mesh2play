---
description: "Proof-of-Play: how what people win is trusted with no game server. Who signs it, who watches, what waits for a second look, and what happens when a cheat is found later."
---
# Proof-of-Play

**What a player wins never comes from what its screen says.** It comes from a **receipt**: a line that says who gets what and why, signed by the players that saw it happen, which the [hub](/guide/hub) keeps once. This page is about who may sign, up to how much, and what happens when somebody lies. How a shared thing is kept, tick by tick, is in [How it works](/guide/things#shared-things-everybody-s).

It costs no waiting: players see their loot at once, and the signing goes on behind it.

<Drawing name="proof" />

## From a kill to the player's bag

1. A boss dies in a tick that most of its committee ran and agreed on (`confirmed`). A prediction gives nothing.
2. [`gives`](/guide/things#what-it-gives) says what that tick gives. Every member works it out by itself and signs a receipt; the one that gets the loot does not sign its own.
3. Its leader sends the receipt to the hub, with the signature of whoever watched from outside, if anybody did.
4. The hub checks the signatures, that this gift was never given before, and how much those that signed may still give this hour. Then it is in the player's holdings.
5. If a cheat is found later, the staff [undoes](/guide/operations#undoing-what-a-cheat-caused) what it won and everything that came of it.

## Who may sign, and how much

Three friends alone with a boss can agree on a lie, and nothing they send tells it from the truth. So what counts is who else was looking:

| Signed by | What a player may be given, an hour | Before it can go to another player | You set |
|---|---|---|---|
| Two players at least of the committee | `committeeValuePerHour` | A minute (`committeeHoldSeconds`) | That number: `0`, the default, takes nothing |
| A player of the committee and a [**witness**](/guide/proof-of-play#who-watches-the-committee): somebody far away that the hub drew, who ran the same ticks | `witnessedValuePerHour` | At once | That number |
| A player of the committee and an [**edge hub**](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) of yours that watched | No limit | At once | A small server |
| **Judges** with standing | No limit | At once | Your own machines at first |

Whoever signs it, unless an edge hub watched, a receipt worth `auditAboveValue` or more waits for a second look (an **audit**) before it counts.

Start with the first row and a low number: what a good player wins in an hour, not worth cheating for. Count what a whole kill gives to one player, not to the group: each may sign for the others up to 20 times that. Past the limit the hub refuses the gift, the console of whoever sent it says so, and `/admin` shows `gift_over_limit` once an hour for each player: if honest ones appear there, the number is too low. Add the next rows when what your game gives is worth more. The game's code is the same in all four.

Players without standing only **give**: a `grant`, or a note in the ledger (a quest step). What takes or changes what a player has (`consume`, `modify`, `transact`) needs judges, or a [route of your hub](/guide/extending). So does what goes on a leaderboard (`score`), except on those you name in `committeeBoards`: there two players of the committee are enough, a hundred scores an hour for each player. Friends can agree on a time, so name only boards whose places win nothing. [Platform Race](/games/platform-race#rankings) keeps its best times that way.

## Who watches the committee

A committee finds out a leader that lies, but not three friends that agree on the lie. So what a thing gives can be **witnessed**: a player far from it, drawn by the hub among those online, gets each of the leader's ticks, runs it by the game's rules and signs what it gives.

1. The leader asks the hub for witnesses. The hub draws three players on a computer, by who asks and when, never by the thing: asking again, or for other things, gets the same ones, so nobody shops for a friend.
2. The first that can, watches: the leader sends it each tick, a few KB a second. Nobody near waits for it, and it changes nothing.
3. It signs only once it knows the state is true: from when the thing is as new (`fresh`: a boss above nine tenths of its health, a chest closed), with every tick since run by itself. If one tick came out otherwise, it signs nothing until the thing is new again. No accusation: what the thing gives just goes on without a witness.
4. Every ten minutes another takes over, and hears from the one before, signed, that the state is true.

| What signs it | What a player may be given an hour | On hold |
|---|---|---|
| Two players at least of the committee | `committeeValuePerHour` | `committeeHoldSeconds` (a minute) |
| One player of the committee at least and a witness the hub drew | `witnessedValuePerHour` | No |
| Judges with standing (your own, or players that earned it) | No limit | No |

| | |
|---|---|
| **For** | Loot worth something with no server of yours in the game; free for you; players notice nothing |
| **Against** | A player that watches spends a few KB a second and a little processor on others' things (two at once at most, computers only; `witness: false` says no). It proves the rules were followed, not that a person played: a bot that plays by the rules is not caught. With few players online there may be nobody to draw, and the lower limit holds |

It is optional: set `witnessedValuePerHour` on the hub, and declare the thing in `things` with `shared` (so players far from it know its rules).

Detail: [A thing kept by a few](/guide/things#shared-things-everybody-s), [Committee](/packages/verified#committee-a-shared-thing-kept-by-a-few).

## Judges

A judge is an account the hub trusts to say what happened: a machine of yours marked with `POST /v1/admin/trust`, or a player that earned `judgeMinReputation`. Reputation comes only from those that already have it, outward from your own machines, so a crowd of new accounts cannot raise anyone. Each judge of a receipt is another account, and none of them gets what it gives.

Judges follow a thing without being near it: a committee with `auditors` sends them its ticks, and they run them (`audit: true`). `examples/raid` has three. For games that want to draw them among many players and settle what they disagree on, `@mesh2play/proof` has the pieces:

| Piece | What it does |
|---|---|
| `sortitionTicket`, `resolveSortition` | A private draw ([VRF](/packages/proof#private-sortition)): nobody knows who judges until the tickets are shown, so nobody can be bribed or attacked before |
| `signInput`, `InputLedger` | Each action signed by its player: nobody makes one up or plays an old one again |
| `seedFrom` with the hub's beacon | Drops nobody could know before the tick |
| `signCheckpoint`, `tallyVotes` | Every so many ticks each judge signs the Merkle root of the state; those that differ stand out |
| `findDivergence`, `arbitrateStep` | The first tick two judges disagree on, found by halves (about 7 questions for 100 ticks), and only that tick run again |
| `blindAuditTask`, `judgeAudit` | A second look by somebody else, who is not told the answer expected; tasks with a known answer catch the lazy |
| `BondLedger`, `ReputationBook` | What a judge loses when it is caught |

[Judges, step by step](/examples/judges) runs them all, with one that lies.

## What it does not stop

- **A program that plays.** It proves the rules were followed, not that a person played.
- **A whole committee of friends, up to its limit.** That is what the limit is for.
- **Those who control many judges.** The private draw and the audits make it expensive, not impossible. For what is worth real money, let only your own machines audit (`trustedAuditorsOnly`).
- **A cheat, before it is found.** What it won is undone afterwards, with everything it was passed on to; the minute on hold makes that easy.
- **Few players online.** There may be nobody to draw as a witness: the first row's limit holds.

What each attack meets: [Security and good practices](/guide/security) and the [threat model](/guide/threat-model). The receipts themselves: [Economy you can trust](/guide/economy).

<Demo src="/demos/concepts/proof.html" title="Who signs what is won" code="examples/concepts/proof/main.ts" />

## Go on

[Economy you can trust](/guide/economy) has the receipts themselves, and the code that reads what a player has.
