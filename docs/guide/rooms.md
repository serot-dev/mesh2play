---
description: "Rooms with seats, invitations, a queue that finds people to play with, parties and worlds, with Mesh2Play."
---
# Rooms and matchmaking

**You will have** a room with a code or a link to invite people, a list of open rooms, and a queue that finds people of a similar level. For a match, a virtual room or a team meeting. The hub keeps the room and its seats; what happens inside runs between its people.

<Drawing name="room" />

## 1. Open a room

```ts
import { joinWorld, own } from 'mesh2play';

const avatar = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (a, dx) => ({ x: a.x + dx }) });
const world = await joinWorld({ hub: 'https://api.mygame.com', app: { id: 'party', version: '1' }, things: { avatar } });

const room = await world.rooms.create({ type: 'party', visibility: 'private' });
show(room.code);                                   // six characters to type or say
const link = await room.link({ uses: 5 });         // an invite link: signed, expires in a day
```

`type` is one of the hub's room types (`roomTypes`): how many players, spectators, which visibilities, whether guests may enter, how long a seat is kept for someone whose signal drops. Friends enter with the code or the link: `await world.rooms.join(codeOrLink)`. A full room gives a place in its queue (`position`, `ready`, `cancel()`).

## 2. Invite friends

```ts
const { friends } = await world.hub.friends();
for (const f of friends.filter((f) => f.status === 'friends')) await world.hub.invite(f.account, room.code);
```

On the friend's side, check for invites while a menu is open:

```ts
const { invites } = await world.hub.invites();     // newest first: { from, room, at }
// show them; when the player accepts:
await world.hub.dismissInvite(invites[0]!.from);
await world.rooms.join(invites[0]!.room);
```

The rules, the same in both hubs:

- Only friends can invite each other; to anyone else the hub answers `not_found`, so nobody can spam strangers.
- One invite per friend: a new one replaces the previous one. Invites last 10 minutes.
- Unfriending or blocking hides that friend's invites at once.

A `friends` room lets the owner's friends in without an invite; an `invite` room only those invited by name (`room.invite(accounts)`).

## 3. Play

Every player is in charge of its own things: `world.move(input)`, and `world.view('avatar')` to draw everyone. Room messages (a vote, chat, who is ready) go with `world.send(msg)` and `world.on('message')`. The owner kicks (`room.kick(player)`; the others stop accepting that player at once), locks the room, edits its settings and hands it over; when the owner leaves, the player there longest owns it.

## Find people to play with

Find players to play with: a 2v2 arena, a dungeon group, a race of eight. The hub keeps the queue; the game itself runs between the players, as in [Rooms and matchmaking](/guide/rooms).

### 1. Look for a match

```ts
const search = await world.rooms.match({ type: 'arena', size: 4, skill: rating });
show(`searching… (${search.waiting} in the queue)`);
search.on('change', (n) => show(`searching… (${n} in the queue)`));
cancelButton.onclick = () => search.cancel();

const room = await search.ready;                       // in the room, with the other three
```

`type` is one of the hub's room types (`roomTypes`), with places for `size` players. The room is made for those matched and nobody else, whatever its type allows; when everyone leaves, it is gone. If the phone sleeps or the hub starts over, the search goes back to the queue by itself.

Without `joinWorld`, the same by hand: `hub.findMatch(queue, size, skill)`, then `hub.matchStatus()` every 3 s until it says `matched`, then `hub.matchRoom(me, type)` for a seat.

### 2. When there are not enough people

Without `min`, a match only starts full. With it, whoever is there is enough once the first of them has waited `waitSeconds`:

```ts
const search = await world.rooms.match({ type: 'royale', size: 40, min: 1, waitSeconds: 30, party: true });
const room = await search.ready;                       // 40 at once, or after 30 s those there are
setTimeout(() => fillWithBots(world, 40 - room.players.length, start), 5000); // from the guide of bots
```

- **What it gives:** nobody waits longer than you say. **What it costs:** matches that are not full. Leave it out where every place needs a person: a chess game, a 2v2.
- **`min: 1`** starts even alone; with a higher one, fewer than that go on waiting until more come. If you give a `skill`, it is those close enough in it.
- **The empty places are your game's**: [bots that the players move](/guide/bots), a smaller map, or nothing. Count `room.players` after a few seconds, not at once: each one arrives within about 3 s, and somebody matched may have closed the page.
- **Nobody enters later**: the room is only for those matched.

### 3. The rules, the same in both hubs

- **One ticket per account.** Queueing again replaces it.
- **Same queue, same size.** Players only meet others who asked for the same `queue`, `size` (2–100), `min` and `waitSeconds` (0–600; 30 if you give only `min`). The queue is the room type unless you give one: for a mode, a map or a region, `queue: 'arena-2v2:eu'`.
- **Close in skill.** The oldest ticket takes the next ones within 100 of its `skill`, and the window widens by 10 per second it has waited, so nobody waits forever. A player nobody is close to never holds up the others.
- **A party is never split.** With parties, a match may start with a hole that no waiting party fits in; without `min`, it waits for whoever does.
- **Blocks are respected.** Two players who blocked each other are never put in the same match.
- **Polling keeps you in.** A ticket not polled for 30 s leaves the queue (a closed game does not get matched), and it is the polls that start a match: with few people, up to 3 s after its time. A match is shown for 2 minutes.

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

## Worlds and server picker

In Mesh2Play a **world** is just a prefix for signalling rooms: `joinWorld({ world })` gives its players their own mesh and open world (the hub's rooms `m:<world>:<app>` and `w:<world>:<app>`). Accounts, friends, guilds, leaderboards and the ledger are global; only *who meets whom* depends on the world. Players in different worlds never see each other in game, but can still be friends, chat through the hub and share a guild.

### Configure the worlds

PHP hub (`config.php`):

```php
'worlds' => [
  ['id' => 'global', 'name' => 'Global', 'region' => 'global'],
  ['id' => 'eu1', 'name' => 'Europe 1', 'region' => 'eu', 'capacity' => 5000],
  ['id' => 'na1', 'name' => 'America 1', 'region' => 'na', 'capacity' => 5000],
],
```

TypeScript hub: `createHub({ secret, worlds: [...] })`.

`capacity` is what the picker shows as full. What the hub lets in is `roomLimits`: 1,000 players a world unless you say otherwise (`'room_limits' => ['m:' => 5000, 'w:' => 5000]` for these).

### One world for everyone

No `world`: every player of the game shares one mesh and one open world, wherever they live. Each one links with the players near it in the game and on the [Netmap](/guide/connection), so ping stays as low as the players' locations allow.

```ts
const world = await joinWorld({ hub, app: { id: 'my-game', version: '1' }, things });
```

### One world per region

Classic MMO servers: lower ping, separate economies or shared economy, as you choose (the ledger is global unless you filter by world in your receipts' `data`).

```ts
const world = await joinWorld({ hub, app: { id: 'my-game', version: '1' }, things, world: 'eu1' }); // m:eu1:my-game
```

### Server picker

```ts
const worlds = await game.worlds();      // [{ id, name, region, online, capacity, full }]
renderList(worlds.map((w) => `${w.name} (${w.region}) — ${w.online} online${w.full ? ' · FULL' : ''}`));
const chosen = await waitForPlayerChoice(worlds);
localStorage.setItem('world', chosen.id);
```

`online` counts the players in the world's rooms (`<world>:…`, and `joinWorld`'s `m:<world>:…` and `w:<world>:…`), each once, on an edge hub or not. A world's id: letters, digits, `_`, `.` or `-`, 24 at most.

### Moving between worlds

A character belongs to an account, not a world: switching is leaving and joining with another `world`. If your design needs separate characters per world, keep them in the save under `characters[worldId]` and credit receipts with `data.world`.

## What the hub guarantees

A room is a group with a type, a visibility, an owner and settings. The game owner sets the types in the hub (`roomTypes`, `room_types` in PHP); each room's creator chooses within them. Without types, there is one, `default`: 8 players and every visibility.

```ts
const hub = new HubClient({ url: 'https://api.mygame.com' }); // signed in, with a device key `me`
const { room, seat } = await hub.createRoom(me, { type: 'race', visibility: 'private', settings: { map: 'dunes' } });
const entry = await hub.joinRoom(me, { code: 'K7MQ2D' });        // a seat, or { waiting: { position } } when full
const quick = await hub.quickPlay(me, 'race', 'ranked');         // the fullest public room with a place, or a new one
const { rooms } = await hub.rooms('race', { map: 'dunes' });     // public rooms, fullest first
```

- **Seats.** The hub hands them out one at a time, so two players taking the last one never both get it; the other goes on the waiting list. Each seat is signed with the hub's Ed25519 key (`GET /v1/key`): players accept only peers that bring one (`verifySeat`), whoever introduces them. A seat lasts 10 minutes; renew it every 20 s (`renewSeat`). A player that stops renewing shows as `away` after 30 s and keeps its seat `holdSeconds` (60), then the first one waiting gets in. **An account is in a room once**, where it entered last: entering on the phone takes the place from the computer, whose game is told (`elsewhere`).
- **Visibility.** `public`: listed and in quick play. `private`: with the code or a link. `friends` / `guild`: the owner's friends or guild. `invite`: only accounts invited by name. An invite link (`roomLink`) lets anyone in, expires (a day by default) and can have a number of uses.
- **Places.** `max` players, `spectators` apart (they watch, they do not act), `reserved` places for staff and invited players.
- **The owner** kicks (`kickFromRoom`, with a ban if asked: the answer is a signed revocation to pass on to the others), locks, hands the room over and edits its settings (a JSON object up to 4 KiB). When the owner leaves, the player there longest owns it. A room without players closes, unless its type is `persistent`.
- **Staff** with the `rooms` permission list rooms and close them (`adminRooms`, `adminCloseRoom`).
- A kick's revocation is checked with `verifyRevocation`. `DEFAULT_ROOM_TYPES` is the type used without `roomTypes`; `ROOM_RULES` holds the limits both hubs share (seat length, codes, settings size).

`mesh2play`'s `joinWorld` does all this for you: seats renewed, peers checked, waiting list and kicks.

### Signalling rooms

Players meet in **signalling rooms** to open their links: a room with seats uses `r:<id>`, the open world `w:<app>` ([The open world](/guide/open-world)), and every player of a game is also in the game's mesh room `m:<app>` ([Weave](/guide/connection)). `announce` returns who is there, the most recently active first (50 at most), with the **public part** of each one's note (`notes`: device, network and place on the Netmap; the rest of the note is for staff). The hub itself turns away with `room_full` whoever comes to a full one, whatever a modified client does: a game's mesh and its open world hold 1,000 players each, a room with seats as many as the biggest of `roomTypes` has (spectators too, 64 at least), and any other `maxRoomPeers` (64). `roomLimits` sets others by the start of the name: `{ 'w:': 5000, 'm:': 5000 }`.

## What is yours to build

The invite window, the room list, the chat look and the matchmaking rules are game design, so the library leaves them to you. What has to be safe is in the library: seats signed by the hub, who can invite whom, blocks, limits, kicks, and identity.

## Try it

<Demo src="/demos/concepts/rooms.html" title="Rooms and invitations" code="examples/concepts/rooms/main.ts" />

## If something fails, and what next

- `room_full`: every seat is taken; `join` gives a place in the queue. `not_found` when inviting: you are not friends.
- Next: [in turns](/guide/turns), [the open world](/guide/open-world) or [chat](/guide/chat).
