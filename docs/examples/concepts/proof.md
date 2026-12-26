---
description: "Proof-of-Play with Mesh2Play: signed actions, judges that replay them with the same rules, and a hub that records a score only with the judges' signatures."
---

# Proof-of-Play: a result nobody can fake

Every tap is signed with its player's key and sent to everyone. At the end each player asks the others to judge its score: they replay the signed taps with the same rules and sign only the true result. The hub records a score only with those signatures.

<Demo src="/demos/concepts/proof.html" code="examples/concepts/proof/main.ts" title="Proof-of-Play: a result nobody can fake" :height="1080" />

## What it shows

- **Signed actions** (`signInput`, `verifyInput`): each tap carries the player, a sequence number and the tick, signed with the device key. Nobody can tap in another player's name (the cheat is ignored) or replay an old tap.
- **The rules are a function** (`score`): only taps inside the 10-second race count, and at most one every 3 ticks, so the autoclicker's 20 taps in one tick count as one. Every judge runs exactly this.
- **Judges sign only the truth** (`signReceipt`): a player sends its claim as a receipt; the others replay its taps and sign only if the score matches. *Claim 99* gets no signatures.
- **The hub needs the signatures** (`submitReceipts`): a receipt without a quorum of judges is `rejected`, and a player can never judge itself. A `score` receipt that is accepted goes on the leaderboard (`leaderboard`).
- **`HubClock`** gives every screen the same race time, so the ticks in the signed taps mean the same everywhere.

## The code

`score` is the rules. Each player signs its taps and sends them to everyone; *Start a race* sends the start time on the hub's clock. One second after the end each player claims what its own taps add up to, collects the judges' signatures and sends the receipt to the hub; the leaderboard shows what the hub recorded.

<<< @/../examples/concepts/proof/main.ts

The panels, the accounts and the in-page hub come from `examples/concepts/kit.ts`, a stage for these examples that your game does not need. To run it on your computer: `npm ci && npm run build && node examples/browser/build.mjs`, then open `docs/public/demos/concepts/proof.html`.

## Try it yourself

- Change the rules (`GAP = 1`): a judge with the old rules refuses the new scores. Every judge must run the same rules.
- Make a judge dishonest (sign anything): with three players the other judge still refuses, and a receipt needs both (`quorum`).
- Add a value to the receipt (`value: 5000`): the hub keeps it pending an audit before it counts.

## In your game

What the players win together needs none of this written by hand: a [shared thing](/guide/how-it-works#what-it-gives) says what it gives, and those that keep it sign it. Judges are for what goes on a leaderboard, or is worth a lot: your own machines, or players that earned standing (this demo lets new accounts judge with `judgeMinReputation: 0`; the default asks for 100). Read [Proof-of-Play](/guide/proof-of-play) and [Economy you can trust](/recipes/economy).
