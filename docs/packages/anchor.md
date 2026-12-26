# @mesh2play/anchor

An anchor, **optional**: a server of yours that is always there on the players' mesh. It introduces players to each other, carries for those that cannot link, and watches what shared things give. What it buys, what it costs and when not to use one: [Anchors](/guide/anchors). For Node 20 or later; the game does not import it.

```bash
npx @mesh2play/anchor key                                       # makes its secret and its key
ANCHOR_SECRET=… npx @mesh2play/anchor --hub https://hub.mygame.com --game race --proxy
```

`npx @mesh2play/anchor --help` lists the options: `--world`, `--port` (or `PORT`), `--proxy`, `--links`, `--mbps`.

## createAnchor

```ts
import { anchorKey, createAnchor } from '@mesh2play/anchor';

const anchor = await createAnchor({ hub: 'https://hub.mygame.com', game: { id: 'race' }, secret: process.env.ANCHOR_SECRET! });
anchor.key;                    // for the hub's `anchors`; the same as anchorKey(secret)
anchor.stats();                // { links, carrying, watching, hub }
await anchor.close();          // lets its players go, who link with the next one
```

It resolves once it listens, and goes into the hub on its own, again and again until it can: a hub that is down, or that does not list its key yet, does not stop it.

| Option | |
|---|---|
| `hub`, `game`, `world` | As in `joinWorld`. The game's `version` matters only with `things` |
| `secret` | A text only this anchor knows, 32 characters at least: its key comes from it, so there is nothing to keep on disk |
| `port`, or `server` | Where it listens (default 8788), or an HTTP server of yours: it answers `/link` (the players' links), `/ping` and `/health` |
| `things`, `watch` | The game's shared things, to [watch what they give](/guide/anchors#so-that-it-watches-what-things-give); how many at once at most (default 200) |
| `maxLinks`, `maxPerAddress` | Players at once (default 2,000), and from one address (default 64) |
| `bytesPerSecond`, `bytesPerPair` | What it carries for others in a second: in all (default 12,000,000, about 100 Mbit/s) and for one pair (default 64,000) |
| `trustProxy` | Behind a proxy or a cloud's balancer: the players' addresses come in `X-Forwarded-For` |
| `log` | Where it says what happens (default: the console) |

## What is underneath

`AnchorDoor` and `AnchorLink`, in [`@mesh2play/weave`](/packages/weave#anchors), are the two ends of the link: a WebSocket, and each side proves its key by signing what the other made up. The hub lets an anchor in by its key (`HubClient.anchor`, `Mesh2Play.signInAsAnchor`), with no account to make.

[Full API →](/api/)
