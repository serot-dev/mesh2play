# Rooms with friends

A game where one player opens a room and invites friends. The hub keeps the room and its seats; the game itself runs between the players.

## 1. Open a room

```ts
import { joinWorld, own } from 'mesh2play';

const avatar = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (a, dx) => ({ x: a.x + dx }) });
const world = await joinWorld({ hub: 'https://api.mygame.com', game: { id: 'party', version: '1' }, things: { avatar } });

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

## What is yours to build

The invite window, the room list, the chat look and the matchmaking rules are game design, so the library leaves them to you. What has to be safe is in the library: seats signed by the hub, who can invite whom, blocks, limits, kicks, and identity.
