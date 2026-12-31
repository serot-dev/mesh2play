<p align="center"><img src="docs/public/banner.jpg" alt="Mesh2Play, by Serot.Dev" width="100%"></p>

# Mesh2Play

**Version 0.5.0** · developed by **Serot.Dev** · MIT License

**A TypeScript library for several people to share something online, in real time:** a game, an online experience or a team's app. What happens live goes straight from one person to another, and a small server, the **hub**, keeps what must last. It costs what a website costs.

**[Documentation](https://serot-dev.github.io/mesh2play/)** · [Español](README.es.md) · [Examples to try](https://serot-dev.github.io/mesh2play/examples/) · [Demo game](https://serot-dev.github.io/mesh2play/games/platform-race) · [Report a bug](https://github.com/serot-dev/mesh2play/issues)

<p align="center"><img src="docs/public/drawings/mesh.svg" alt="People linked with each other, and a small hub that keeps what lasts" width="420"></p>

## What you can make

| | For example | Start here |
|---|---|---|
| **Games** | Races, shooters, cards, co-op, an open world with thousands | [Your first game](https://serot-dev.github.io/mesh2play/guide/quick-start) |
| **Online experiences** | A virtual room, a concert, a class, a museum visited together | [Your first online experience](https://serot-dev.github.io/mesh2play/guide/virtual-room) |
| **Collaborative apps** | A task board, a whiteboard, a vote, an editor | [Your first collaborative app](https://serot-dev.github.io/mesh2play/guide/board) |

```bash
npm i mesh2play            # in your app
npm i -D @mesh2play/hub    # a hub on your computer, to develop
```

```ts
import { joinWorld, presence, shared } from 'mesh2play';

const world = await joinWorld({
  hub: 'https://hub.example.com',
  app: { id: 'my-app', version: '1' },
  things: {
    cursor: presence<{ x: number; y: number }>(), // each one has theirs
    votes: shared<number, 'up'>({ spawn: () => 0, step: (n, ups) => n + ups.length }), // everybody's: a few keep it, and check each other
  },
});
```

## What it gives you

- **Nobody waits.** Each person sees what they do at once. If somebody has a bad connection, or leaves, the rest go on.
- **A hub on any hosting.** A PHP folder you upload, or a Node program: the same API, the same tests.
- **Cheating pays little.** What somebody earns counts only if those that saw it sign it ([Proof-of-Play](https://serot-dev.github.io/mesh2play/guide/proof-of-play)).
- **Everybody connects.** Who cannot link directly is carried by another person, sealed ([Connection](https://serot-dev.github.io/mesh2play/guide/connection)).
- **From two to thousands.** 2,000 people round one thing, measured in simulation ([Big matches](https://serot-dev.github.io/mesh2play/guide/big-matches)).
- **What goes around it is done.** Accounts, rooms, invitations, friends, chat, voice, saves, items, trades, a shop, a panel for your staff.

What it costs against other ways, and when a server of your own is better: [What Mesh2Play is](https://serot-dev.github.io/mesh2play/guide/introduction).

## Packages

Most apps need only `mesh2play` and a hub; it brings the other four.

| Package | What it does |
|---|---|
| [`mesh2play`](packages/mesh2play) | The way in: `joinWorld`, rooms, the open world, saves, controls |
| [`@mesh2play/hub`](packages/hub) | The hub for Node and its client. For PHP hosting, [`hub-php/`](hub-php/README.md) |
| [`@mesh2play/verified`](packages/verified) | Who runs each thing, and who checks it |
| [`@mesh2play/weave`](packages/weave) | How messages arrive: links, carriers, trees, chat, voice |
| [`@mesh2play/proof`](packages/proof) | Signed receipts, draws and audits |
| [`@mesh2play/core`](packages/core) | Seeded random, the same maths in every browser, clocks |

How they fit: [ARCHITECTURE](ARCHITECTURE.md).

## The demo game

**[Platform Race](https://serot-dev.github.io/mesh2play/games/platform-race)**: platform racing for 1 to 8, with bots, items, five circuits and touch controls. To run it on your computer (Node.js 20 or later; on Windows write `npm.cmd`):

```bash
npm install                                   # once, at the root
npm run hub --prefix projects/platformer     # terminal 1: the game's hub
npm run dev --prefix projects/platformer     # terminal 2: the game, on http://localhost:5173
```

## Work on the library

```bash
npm install
npm run check        # types, lint, unused code, docs, tests, build, examples
npm run e2e:browser  # in a real Chrome
npm run docs:dev     # the documentation site
```

```
packages/      the library, with its tests
hub-php/       the hub for PHP hosting (PHP 8.3 or later, no Composer)
examples/      examples that run, and code to copy (game-kit)
projects/      whole demo games
native/        Rust core for native engines, with C and C#
docs/          the site, in English and Spanish
```

[Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Native core](native/README.md) · [Internal audit](AUDIT.md) · [Security](SECURITY.md)

**Not done yet, and worth knowing:** an independent security audit ([its scope](AUDIT-SCOPE.md)) and a load test with many real devices. The API may change before `1.0`.

## License

MIT: [LICENSE](LICENSE). Developed by Serot.Dev.
