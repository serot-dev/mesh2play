# @mesh2play/anchor

An anchor for Mesh2Play, **optional**: a server of yours that is always there on the players' mesh. It introduces players to each other in a moment, carries for those that cannot link (networks that block UDP), and watches what the game's shared things give. It cannot read what it carries, and a game goes on without it.

```bash
npx @mesh2play/anchor key                                       # makes its secret and its key, for the hub's "anchors"
ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.example.com --game race --proxy
```

From code, with the game's shared things, so that it watches what they give:

```ts
import { createAnchor } from '@mesh2play/anchor';

const anchor = await createAnchor({ hub: 'https://hub.example.com', game: { id: 'race', version: '1.0.0' }, secret: process.env.ANCHOR_SECRET!, things });
process.on('SIGTERM', () => void anchor.close().then(() => process.exit(0)));
```

What it buys, what it costs and when you do not need one: [Anchors](https://serot-dev.github.io/mesh2play/guide/anchors).

Docs: [English](https://serot-dev.github.io/mesh2play/packages/anchor) · [Español](https://serot-dev.github.io/mesh2play/es/packages/anchor) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
