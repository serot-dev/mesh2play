# Rooms with friends

A casual game where one player opens a room and invites friends. The hub only introduces players; the game itself runs between them.

## 1. Open a room

A room is just a name. Make it hard to guess, so only people you give it to can find it:

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/mesh';

const code = crypto.randomUUID().slice(0, 8);          // e.g. "3f9a1c2e": show it, or put it in a link
const room = `room:${code}`;
const me = (await game.deviceKey()).publicKey;

const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, greeter: true }); // the owner answers fast
const { iceServers } = await game.hub!.iceServers(); // STUN/TURN from the hub (see the hub guide)
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());
```

Friends who join run the same lines with the same `room` (without `greeter`). `signaler.start()` returns who is already there, and `links` connects to each of them. So that players whose networks do not let them connect directly still play together, wrap the links in [Weave Relays](/guide/weave): `const weave = new Weave({ links, signaler, me })`, and use `weave` from then on.

## 2. Invite friends

```ts
const { friends } = await game.hub!.friends();
for (const f of friends.filter((f) => f.status === 'friends')) await game.hub!.invite(f.account, room);
```

On the friend's side, check for invites while a menu is open:

```ts
const { invites } = await game.hub!.invites();     // newest first: { from, room, at }
// show them; when the player accepts:
await game.hub!.dismissInvite(invites[0]!.from);
joinRoom(invites[0]!.room);
```

The rules, the same in both hubs:

- Only friends can invite each other; to anyone else the hub answers `not_found`, so nobody can spam strangers.
- One invite per friend: a new one replaces the previous one. Invites last 10 minutes.
- Unfriending or blocking hides that friend's invites at once.

## 3. Play

Use [`Netplay`](/recipes/netplay) over the same `links` for action games, or send messages for turn-based ones. Your game decides the rest: how many players fit, who can kick whom, what happens when the owner leaves (the room keeps working while anyone is in it).

## What is yours to build

The invite window, the room list, the chat look and the matchmaking rules are game design, so the library leaves them to you. What has to be safe is in the library: who can invite whom, blocks, limits, and identity (the hub stamps who signalled).
