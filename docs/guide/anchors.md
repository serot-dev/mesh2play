---
description: "Anchors, optional: a small server that is always there on the players' mesh. What it buys, what it costs, when not to use one, and how to run it."
---
# Anchors (optional)

An **anchor** is a player that is always there: a small program on a server of yours that keeps a link with every player of the game. It plays nothing. It introduces players to each other, carries for those that cannot link, and can watch what the game's shared things give.

**A game does not need one.** Players link with each other, carry for each other and keep things going by themselves, and the hub can stay on shared hosting. Add an anchor for what it buys, and take it away any day: nobody has to update the game, and if it falls the game goes on as if it had never been there.

## What it buys

| | Without an anchor | With one |
|---|---|---|
| Two players whose networks block UDP (some offices, schools, hotels, a few mobile operators) | They see the room, but do not play live unless some player links with both | They play live, through the anchor |
| The first link a player opens | Signalled through the hub: 1 to 2 s on PHP, a few hundred ms on Node | Through the anchor, in a few round trips; while it opens, both already play through it |
| A pair that cannot link and has nobody in between | A carrier is looked for after 6 s | The anchor, at once |
| What a committee gives of value | Up to `committeeValuePerHour`, or `witnessedValuePerHour` if the hub finds a player to watch it | No limit and no wait, for what the anchor watched: it is your own machine |
| News, settings and who is banned | Passed on from player to player in seconds | The same, a hop away from everybody |

## What it costs

- **A server.** The smallest one will do (about 5 € a month, or the free tier of a cloud that runs containers), with Node 20 or later and HTTPS in front. One more thing to keep up and to update.
- **Its bandwidth,** only for the pairs it carries: a pair playing 30 messages a second each way takes about 0.15 Mbit/s. Whoever links with somebody directly costs it next to nothing.
- **Work.** Measured on one core: 1,000 players linked and quiet, 3 %; 200 pairs playing through it without a pause (12,000 messages a second), two thirds of it. Players it is full for go to the next anchor, or do without.
- **It sees who talks with whom** and from what address, as the hub does. It cannot read what: messages through it are sealed end to end, as through any carrier.
- **It speaks TCP** (WebSocket), so it gets through everywhere, but a lost packet holds up the next one. That is why a direct link always goes first, and a player that can carry the pair is preferred when it is as near.

## When you do not need one

- Rooms of friends, a few hundred players, or a game where a second to link does not matter.
- Nobody of yours is on a network that blocks UDP. `world.net()` tells each player's network, and the staff page how each one is connected: look before you pay.
- What your things give is worth little: `committeeValuePerHour` is enough.

An [edge hub](/guide/hub#with-joinworld-optional-and-when-it-is-worth-it) is another thing: it takes the *requests* off the home hub (who is there, first signals). An anchor holds *links*. A game that has outgrown a PHP hub's requests wants an edge; one whose players cannot reach each other wants an anchor. Both can be on the same machine. Against a [TURN server](/guide/hub#connecting-players-over-the-internet-stun-and-turn): TURN only relays the pairs that ask for it, over UDP too; an anchor also introduces, watches and passes things on, and needs no password for each player.

## Run it

1. Make its key. The secret stays with the anchor; the key goes to the hub.

   ```bash
   npx @mesh2play/anchor key
   ```

2. List it in the hub, with the address its players will use:

   ```php
   // config.php
   'anchors' => [['url' => 'https://anchor.mygame.com', 'key' => '64fe91…', 'region' => 'eu']],
   ```

   ```ts
   createHub({ secret, anchors: [{ url: 'https://anchor.mygame.com', key: '64fe91…', region: 'eu' }] });
   ```

3. Start it, with HTTPS in front (Caddy, nginx, or your cloud's): a page on `https://` only opens `wss://` links.

   ```bash
   ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.mygame.com --game race --proxy
   ```

   ```
   # Caddyfile
   anchor.mygame.com {
     reverse_proxy 127.0.0.1:8788
   }
   ```

`--game` is the `id` the game gives `joinWorld`. `--proxy` takes the players' addresses from `X-Forwarded-For`: use it behind a proxy, and never without one. `GET /health` says how it is doing: `200` once it is in the hub.

Players find it in the hub's answer when they join, link with it by themselves, and `world.net().anchor` says which. To use none in some game, `joinWorld({ anchors: false })`.

## Several

List as many as you like, one or more per region: each player measures them when it joins and keeps the nearest. When one goes, its players take the next within a second or two. Two players linked with different anchors that need one in between meet on either of them. Stop one with `SIGTERM` to change its version: it lets its players go first.

## So that it watches what things give

A shared thing that [gives something of value](/guide/how-it-works#what-it-gives) is worth watching from outside its committee: the hub draws who does it, and an anchor always goes first. Give it the game's shared things, the same file the game uses, and its version:

```ts
import { createAnchor } from '@mesh2play/anchor';
import { things } from './things'; // chest, boss… as `joinWorld` gets them

const anchor = await createAnchor({
  hub: 'https://hub.mygame.com',
  game: { id: 'arena', version: '1.4.0' }, // players on another version are not watched
  secret: process.env.ANCHOR_SECRET!,
  things,
});
process.on('SIGTERM', () => void anchor.close().then(() => process.exit(0)));
```

It runs each tick by the game's rules, from when the thing was new, and signs what it gives. The hub takes what it signed with no limit, not on hold and with no audit, because the machine is yours: **keep its secret as you keep the hub's.** Whoever has it can vouch for loot. To retire a key, take it out of `anchors`.
