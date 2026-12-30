# @mesh2play/edge

An edge hub, **optional**: a server of yours that is always there on the players' mesh. It introduces players to each other, carries for those that cannot link, and watches what shared things give. What it buys, what it costs and when not to use one: [Edge hubs](/guide/edge-hubs). For Node 20 or later; the game does not import it.

```bash
npx @mesh2play/edge key                                       # makes its secret and its key
EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.mygame.com --app race --proxy
```

`npx @mesh2play/edge --help` lists the options: `--world`, `--port` (or `PORT`), `--proxy`, `--links`, `--mbps`.

## createEdge

```ts
import { edgeKey, createEdge } from '@mesh2play/edge';

const edge = await createEdge({ hub: 'https://hub.mygame.com', app: { id: 'race' }, secret: process.env.EDGE_SECRET! });
edge.key;                    // for the hub's `edges`; the same as edgeKey(secret)
edge.stats();                // { links, carrying, watching, hub }
await edge.close();          // lets its players go, who link with the next one
```

It resolves once it listens, and goes into the hub on its own, again and again until it can: a hub that is down, or that does not list its key yet, does not stop it.

| Option | |
|---|---|
| `hub`, `app`, `world` | As in `joinWorld`. The app's `version` matters only with `things` |
| `secret` | A text only this edge hub knows, 32 characters at least: its key comes from it, so there is nothing to keep on disk |
| `port`, or `server` | Where it listens (default 8788), or an HTTP server of yours: it answers `/link` (the players' links), `/ping` and `/health` |
| `things`, `watch` | The game's shared things, to [watch what they give](/guide/edge-hubs#so-that-it-watches-what-things-give); how many at once at most (default 200) |
| `maxLinks`, `maxPerAddress` | Players at once (default 2,000), and from one address (default 64) |
| `bytesPerSecond`, `bytesPerPair` | What it carries for others in a second: in all (default 12,000,000, about 100 Mbit/s) and for one pair (default 64,000) |
| `trustProxy` | Behind a proxy or a cloud's balancer: the players' addresses come in `X-Forwarded-For` |
| `log` | Where it says what happens (default: the console) |

## What is underneath

`EdgeDoor` and `EdgeLink`, in [`@mesh2play/weave`](/packages/weave#edge-hubs), are the two ends of the link: a WebSocket, and each side proves its key by signing what the other made up. The hub lets an edge hub in by its key (`HubClient.signInAsEdge`, `Mesh2Play.signInAsEdge`), with no account to make.

[Full API →](/api/)
