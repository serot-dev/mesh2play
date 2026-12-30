---
description: "Quick start: two players in a room, each moving its own character and both going for the same chest, with no game server, in about fifteen minutes."
---
# Quick start

Two players in a room, each moving its own character at once, and a chest that only one of them can open. No game server. Everything on this page runs in CI as `examples/quick-start/run.ts`.

| You want… | Path |
|---|---|
| An online game or app: accounts, rooms or an open world, nobody waiting for anybody | **This page** |
| Two players and nothing of yours on the internet | [Games without a server](/recipes/serverless) |
| A server of your own that decides everything | [With a server of your own](/guide/first-game) |

## 1. Install

```bash
npm i mesh2play @mesh2play/hub
```

A game carries only what it imports, and the hub never goes into it ([sizes](/guide/installation#what-gets-installed)).

## 2. Run a hub

The hub is the one thing you host: accounts, rooms and what is kept. The game itself runs between the players.

**On your computer:**

```ts
// hub.ts — run it with: npx tsx hub.ts
import { createServer } from 'node:http';
import { createHub, toNodeHandler } from '@mesh2play/hub/server';

const hub = createHub({
  secret: 'dev-only-secret-change-me-0123456789abcdef',
  allowedOrigins: ['http://localhost:5173'],
  guests: { ttlDays: 7 },                                             // play with no account
  roomTypes: { party: { max: 4, visibility: ['private', 'public'] } },
});
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

**For real:** upload `hub-php/` to any hosting with PHP 8.3 or later and open `install.php` ([in five minutes](/guide/hub#install-on-cpanel-in-5-minutes)), or run the Node one on a server.

## 3. Say what each thing is

```ts
import { joinWorld, own, shared } from 'mesh2play';

type Hero = { x: number; y: number };
type Move = { dx: number; dy: number };
type Chest = { owner: string | null };

// What a player controls: it runs it, at once. The others predict it exactly.
const hero = own<Hero, Move>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, m) => ({ x: h.x + m.dx, y: h.y + m.dy }),
});

// What is everybody's: a few of the players run it together, and it goes on whoever leaves.
const chest = shared<Chest, null>({
  spawn: () => ({ owner: null }),
  step: (c, actions, _near, ctx) => {
    for (const a of actions) {
      if (c.owner) ctx.refuse(a);     // somebody got there first
      else c = { owner: a.by };
    }
    return c;
  },
});
```

`step` is your game's rules, one tick at a time. It runs on several screens and must give the same on all of them: nothing from outside (`Math.random`, the date), and a new state instead of changing the one it gets ([Determinism](/guide/determinism)).

## 4. Play

```ts
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'my-game', version: '1' },
  things: { hero, chest },
  room: { create: { type: 'party', visibility: 'private' } }, // or { join: code }
});
show(world.room!.code);                                        // six characters to send to a friend

onkeydown = () => world.move({ dx: 1, dy: 0 });                // yours moves at once
onkeyup = () => world.move({ dx: 0, dy: 0 });

const box = world.shared<Chest, null>('chest');
button.onclick = async () => {
  const { outcome } = box.attempt('open', null);
  if ((await outcome) === 'conflict') toast('Someone got there first');
};

requestAnimationFrame(function draw() {
  for (const h of world.view<Hero>('hero').values()) drawHero(h.state, h.owner === world.me);
  drawChest(box.state.owner);
  requestAnimationFrame(draw);
});
```

That is all of it. `joinWorld` signs the player in (here, as a guest), takes the hub's clock, links the players with each other and keeps those links: if two cannot link, another player carries their messages, and if a player goes quiet nobody stops.

## 5. What next

| For | See |
|---|---|
| A world with no rooms, where each player meets those near it | [The open world](/guide/open-world) |
| Chess, cards, a quiz, a vote | [In turns](/guide/turns) |
| Fighting games, sports, strategy: a match every screen runs whole | [Online as easy as local](/recipes/netplay) |
| Invite links, public rooms, friends | [Rooms with friends](/recipes/rooms) |
| Accounts, saves, gold and items that nobody can make up | [Accounts and sessions](/guide/sdk), [Economy you can trust](/recipes/economy) |
| What goes on underneath | [How it works](/guide/how-it-works) |
| Which pieces your game needs | [Which pieces for which game](/guide/game-types) |

## Before going live

- A real `secret` (64 random hexadecimal characters), your page in `allowed_origins`, and HTTPS everywhere.
- Cloudflare or similar in front of the hub ([DDoS and abuse](/guide/security#ddos-and-abuse)).
- STUN comes by default, free; add a TURN or an [edge hub](/guide/edge-hubs) if some of your players are on networks that block UDP ([connecting players over the internet](/guide/hub#connecting-players-over-the-internet-stun-and-turn)).
- [Good practices](/guide/best-practices).
