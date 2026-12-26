# Matchmaking

Find players to play with: a 2v2 arena, a dungeon group, a race of eight. The hub keeps the queue; the game itself runs between the players, as in [Rooms with friends](/recipes/rooms).

## 1. Look for a match

```ts
const search = await world.rooms.match({ type: 'arena', size: 4, skill: rating });
show(`searching… (${search.waiting} in the queue)`);
search.on('change', (n) => show(`searching… (${n} in the queue)`));
cancelButton.onclick = () => search.cancel();

const room = await search.ready;                       // in the room, with the other three
```

`type` is one of the hub's room types (`roomTypes`), with places for `size` players. The room is made for those matched and nobody else, whatever its type allows; when everyone leaves, it is gone. If the phone sleeps or the hub starts over, the search goes back to the queue by itself.

Without `joinWorld`, the same by hand: `hub.findMatch(queue, size, skill)`, then `hub.matchStatus()` every 3 s until it says `matched`, then `hub.matchRoom(me, type)` for a seat.

## 2. The rules, the same in both hubs

- **One ticket per account.** Queueing again replaces it.
- **Same queue, same size.** Players only meet others who asked for the same `queue` and `size` (2–64). The queue is the room type unless you give one: for a mode, a map or a region, `queue: 'arena-2v2:eu'`.
- **Close in skill.** The oldest ticket takes the next ones within 100 of its `skill`, and the window widens by 10 per second it has waited, so nobody waits forever. A player nobody is close to never holds up the others.
- **Blocks are respected.** Two players who blocked each other are never put in the same match.
- **Polling keeps you in.** A ticket not polled for 30 s leaves the queue (a closed game does not get matched). A match is shown for 2 minutes.

## Parties

A party is a group that plays together (a raid group, a dungeon party, a crew): it has a leader, its own chat, and it queues as one ticket.

```ts
const party = await game.hub!.createParty(4);              // you lead it; up to 4 players
await game.hub!.inviteToParty(friendId);                    // 10 minutes
// the friend:
const { invites } = await game.hub!.party();                // [{ party, from }]
await game.hub!.joinParty(invites[0]!.party);

// everyone in it, to go in together: the leader looks for all of them, the others wait for that match
const search = await world.rooms.match({ type: 'dungeon', queue: 'dungeon:crypt', size: 5, skill: avgSkill, party: true });
await search.ready;
```

- The leader invites, kicks (`kickFromParty`) and hands the lead over (`promoteInParty`). When the leader leaves, the member who joined first leads.
- A party fills a match with all its members: a party of 4 in a queue of 5 meets one more player.
- Any change in the party (someone joins, leaves, is kicked, a new leader) takes its ticket out of the queue; `rooms.match` goes back in with those there are.
- To play among yourselves, the leader opens a room for them (`world.rooms.create({ type, visibility: 'invite', invite: party.members })`) and says its code in the party's chat (`hub.sendPartyMessage(room.code)`).
- A blocked player cannot be invited, and never ends up in your match.

## What is yours to build

The skill number (Elo, level, gear score…), the queue names, the "searching" screen, and what happens in the match. Team balancing (who plays on which side) is your game's rule: `room.players` has them, those who came first before.
