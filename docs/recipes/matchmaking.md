# Matchmaking

Find players to play with: a 2v2 arena, a dungeon group, a race of eight. The hub keeps the queue; the game itself runs between the players, as in [Rooms with friends](/recipes/rooms).

## 1. Queue and wait

```ts
await game.hub!.findMatch('arena-2v2', 4, rating);   // queue, how many players, skill (optional)

let m = await game.hub!.matchStatus();
while (m.status === 'waiting') {                       // show "searching… (m.waiting in queue)"
  await new Promise((r) => setTimeout(r, 3000));
  m = await game.hub!.matchStatus();                   // polling keeps your ticket alive
}
if (m.status === 'matched') joinRoom(m.room, m.players); // everyone in the match gets the same room
```

`joinRoom` is the same code as in [Rooms with friends](/recipes/rooms): a `HubSignaler` on `m.room` and `PeerLinks`. To give up, `await game.hub!.cancelMatch()`.

## 2. The rules, the same in both hubs

- **One ticket per account.** Queueing again replaces it.
- **Same queue, same size.** Players only meet others who asked for the same `queue` and `size` (2–64). Use the queue name for the mode, map or region: `'arena-2v2:eu'`.
- **Close in skill.** The oldest ticket takes the next ones within 100 of its `skill`, and the window widens by 10 per second it has waited, so nobody waits forever. A player nobody is close to never holds up the others.
- **Blocks are respected.** Two players who blocked each other are never put in the same match.
- **Polling keeps you in.** A ticket not polled for 30 s leaves the queue (a closed game does not get matched). A match is shown for 2 minutes.

## Parties

A party is a group that plays together (a WoW group, a Diablo party, a GTA crew): it has a leader, its own room to connect in, and it queues as one ticket.

```ts
const party = await game.hub!.createParty(4);              // you lead it; up to 4 players
await game.hub!.inviteToParty(friendId);                    // 10 minutes
// the friend:
const { invites } = await game.hub!.party();                // [{ party, from }]
await game.hub!.joinParty(invites[0]!.party);

joinRoom(party.room);                                       // the party's own room: talk, trade, play
await game.hub!.findMatch('dungeon:crypt', 5, avgSkill, { party: true }); // the leader queues everyone
```

- The leader invites, kicks (`kickFromParty`) and hands the lead over (`promoteInParty`). When the leader leaves, the member who joined first leads.
- A party fills a match with all its members: a party of 4 in a queue of 5 meets one more player.
- Any change in the party (someone joins, leaves, is kicked, a new leader) takes its ticket out of the queue: queue again.
- A blocked player cannot be invited, and never ends up in your match.

## What is yours to build

The skill number (Elo, level, gear score…), the queue names, the "searching" screen, and what happens in the match. Team balancing (who plays on which side) is your game's rule: the match gives you the players, sorted.
