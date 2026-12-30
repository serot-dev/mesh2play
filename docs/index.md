---
title: "Mesh2Play: online games, online experiences and collaborative apps"
titleTemplate: false
description: "TypeScript library for several people to share something online in real time: a game, a virtual room, a board. At the cost of a website."
layout: home
hero:
  name: Mesh2Play
  image:
    light: /logo.png
    dark: /logo-dark.png
    alt: Mesh2Play
  text: Share something online, in real time
  tagline: A TypeScript library for games, online experiences and collaborative apps. What happens live goes straight from one person to another; a small hub, on ordinary web hosting, keeps what must last.
  actions:
    - theme: brand
      text: Get started
      link: /guide/introduction
    - theme: alt
      text: How it works
      link: /guide/anchored-mesh
    - theme: alt
      text: See it working
      link: /examples/
features:
  - title: Games
    details: Races, shooters, cards, co-op, an open world with thousands. Your character moves at once, and nobody waits for anybody.
    link: /guide/quick-start
    linkText: Your first game
  - title: Online experiences
    details: A virtual room, a concert, a class, a museum visited together. Avatars, voice by distance, and what everybody sees at once.
    link: /guide/virtual-room
    linkText: Your first virtual room
  - title: Collaborative apps
    details: A task board, a whiteboard, a vote. Everybody's cursors, changes that do not tread on each other, and it goes on whoever leaves.
    link: /guide/board
    linkText: Your first board
---

## How it works

<Drawing name="mesh" />

People are linked with each other: that is the *mesh*. A small server keeps their accounts, saves and rooms: that is the *anchor*. If somebody's connection is bad, another person carries them. If somebody leaves, what they shared goes on. If the hub goes down, those already together go on.

## This is a whole vote

```ts
import { joinWorld, presence, shared } from 'mesh2play';

const world = await joinWorld({
  hub: 'https://my-hub.example',
  app: { id: 'my-app', version: '1' },
  things: {
    cursor: presence<{ x: number; y: number }>(), // each one has theirs
    votes: shared<number, 'up'>({ spawn: () => 0, step: (n, ups) => n + ups.length }), // everybody's
  },
});
```

## What you get

| | |
|---|---|
| **It costs what a website costs** | The hub is a folder on PHP hosting, or a Node program. What moves on the screens never goes through it ([compared](/guide/introduction)) |
| **Cheating pays little** | What somebody earns counts only if those that saw it sign it ([Proof-of-Play](/guide/proof-of-play)) |
| **What goes around it is done** | Accounts, invitations, friends, chat, voice, items, trades, a shop, and a panel for your staff ([which pieces](/guide/game-types)) |
| **It is yours** | MIT, on your hosting. Nobody can switch it off |

To see a whole game made with it, [play Platform Race](/games/platform-race): races for up to 8, with its code.
