---
description: "Your first game with Mesh2Play: two players in a room, each with its own character, and a chest only one can open, in about fifteen minutes."
---
# Your first game

**You will have** two players in a room, each moving their own character at once, and a chest that only one of them can open. It takes about fifteen minutes. The tests follow this page to the letter, in two browsers.

<Drawing name="first" />

## 1. Install

```bash
mkdir my-game
cd my-game
npm init -y
npm pkg set type=module
npm i mesh2play @mesh2play/hub
npm i -D vite tsx
```

`vite` shows your page and `tsx` runs the hub; both are only for developing. Below you make three files in this folder: `hub.ts`, `index.html` and `main.ts`. A game carries only what it imports, and the hub never goes into it ([sizes](/guide/installation#what-gets-installed)).

## 2. Run a hub

The hub is the one thing you host: accounts, rooms and what is kept. The game itself runs between the players.

**On your computer:**

```ts
// hub.ts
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

Start it, and leave it running: `npx tsx hub.ts`.

**For real:** upload `hub-php/` to any hosting with PHP 8.3 or later and open `install.php` ([in five minutes](/guide/hub#install-it-on-php-hosting)), or run the Node one on a server.

## 3. Say what each thing is

```ts
// main.ts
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

`step` is your game's rules, one tick at a time. It runs on several screens and must give the same on all of them: nothing from outside (`Math.random`, the date), and a new state instead of changing the one it gets ([Determinism and chance](/guide/determinism)).

## 4. Play

The page:

```html
<!-- index.html -->
<!doctype html>
<meta charset="utf-8">
<title>My game</title>
<canvas width="600" height="300" style="border: 1px solid"></canvas>
<p><button>Open the chest</button> <output></output></p>
<script type="module" src="/main.ts"></script>
```

And the rest of `main.ts`, under what it has:

```ts
// main.ts, continued
const invited = location.hash.slice(1); // the room's code, if you come with a link
const world = await joinWorld({
  hub: 'http://localhost:8080',
  app: { id: 'my-game', version: '1' },
  things: { hero, chest },
  room: invited ? { join: invited } : { create: { type: 'party', visibility: 'private' } },
});
location.hash = world.room!.code; // now this page's address is the invitation

// Yours moves at once.
const ways: Record<string, { dx: number; dy: number }> = {
  ArrowLeft: { dx: -5, dy: 0 }, ArrowRight: { dx: 5, dy: 0 }, ArrowUp: { dx: 0, dy: -5 }, ArrowDown: { dx: 0, dy: 5 },
};
onkeydown = (e) => { if (ways[e.key]) world.move(ways[e.key]!); };
onkeyup = () => world.move({ dx: 0, dy: 0 });

// The chest is everybody's: you ask, and you are told how it went.
const box = world.shared<Chest, null>('chest');
document.querySelector('button')!.onclick = async () => {
  const outcome = await box.attempt('open', null).outcome;
  document.querySelector('output')!.textContent = outcome === 'conflict' ? 'Somebody got there first' : outcome === 'confirmed' ? 'It is yours' : 'Try again';
};

const canvas = document.querySelector('canvas')!, pen = canvas.getContext('2d')!;
requestAnimationFrame(function draw() {
  pen.clearRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = box.state.owner ? 'silver' : 'goldenrod'; // the chest, open or closed
  pen.fillRect(280, 130, 40, 30);
  for (const h of world.view<Hero>('hero').values()) {
    pen.fillStyle = h.owner === world.me ? 'royalblue' : 'tomato';
    pen.fillRect(h.state.x, h.state.y, 20, 20);
  }
  requestAnimationFrame(draw);
});
```

That is all of it. `joinWorld` signs the player in (here, as a guest), takes the hub's clock, links the players with each other and keeps those links: if two cannot link, another player carries their messages, and if a player goes quiet nobody stops.

## 5. Try it

```bash
npx vite
```

1. Open `http://localhost:5173`. Your square moves with the arrows, and the address now ends in the room's code.
2. Copy that whole address into a **private window** (or another browser). Two windows of the same browser are the same player; a private one is another.
3. Move in one and look at the other. Then press the button in both: one hears that the chest is its own, and the other that somebody got there first.

To see how it feels on a bad network, move the sliders of this one, made the same way:

<Demo src="/demos/concepts/move.html" title="Move and see each other" code="examples/concepts/move/main.ts" />

## What next

| For | See |
|---|---|
| A world with no rooms, where each player meets those near it | [The open world](/guide/open-world) |
| Chess, cards, a quiz, a vote | [In turns](/guide/turns) |
| Fighting games, sports, strategy: a match every screen runs whole | [Rollback: online as easy as local](/guide/netplay) |
| Invite links, public rooms, friends | [Rooms and matchmaking](/guide/rooms) |
| Accounts, saves, gold and items that nobody can make up | [Accounts and characters](/guide/accounts), [Economy you can trust](/guide/economy) |
| What goes on underneath | [Committees and trees](/guide/committees) |
| Which pieces your game needs | [Which pieces for what you make](/guide/game-types) |

## Before going live

- A real `secret` (64 random hexadecimal characters), your page in `allowed_origins`, and HTTPS everywhere.
- Cloudflare or similar in front of the hub ([DDoS and abuse](/guide/security#ddos-and-abuse)).
- STUN comes by default, free; add a TURN or an [edge hub](https://github.com/serot-dev/mesh2play/tree/main/packages/edge) if some of your players are on networks that block UDP ([connecting players over the internet](/guide/turn#what-each-one-does-and-how-to-set-it)).
- [Security and good practices](/guide/security).

If they enter but do not see each other, or the browser shows an error: [When something fails](/guide/troubleshooting).
