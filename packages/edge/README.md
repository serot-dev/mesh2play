# @mesh2play/edge

An edge hub for Mesh2Play, **optional**: a server of yours that is always there on the players' mesh. It introduces players to each other in a moment, carries for those that cannot link (networks that block UDP), and watches what the game's shared things give. It cannot read what it carries, and a game goes on without it.

```bash
npx @mesh2play/edge key                                       # makes its secret and its key, for the hub's "edges"
EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.example.com --app race --proxy
```

From code, with the game's shared things, so that it watches what they give:

```ts
import { createEdge } from '@mesh2play/edge';

const edge = await createEdge({ hub: 'https://hub.example.com', app: { id: 'race', version: '1.0.0' }, secret: process.env.EDGE_SECRET!, things });
process.on('SIGTERM', () => void edge.close().then(() => process.exit(0)));
```

What it buys, what it costs and when you do not need one: [Edge hubs](https://serot-dev.github.io/mesh2play/guide/edge-hubs).

Docs: [English](https://serot-dev.github.io/mesh2play/packages/edge) · [Español](https://serot-dev.github.io/mesh2play/es/packages/edge) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
