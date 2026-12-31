**English** · [Español](README.es.md)

# @mesh2play/edge

An edge hub, **optional**: a server of yours that is always there on the players' mesh. It introduces players to each other, carries for those that cannot link, asks the hub for all of them at once, and watches what shared things give. For Node 20 or later; the game does not import it.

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
| `things`, `watch` | The game's shared things, to watch what they give; how many at once at most (default 200) |
| `maxLinks`, `maxPerAddress` | Players at once (default 2,000), and from one address (default 64) |
| `bytesPerSecond`, `bytesPerPair` | What it carries for others in a second: in all (default 12,000,000, about 100 Mbit/s) and for one pair (default 64,000) |
| `trustProxy` | Behind a proxy or a cloud's balancer: the players' addresses come in `X-Forwarded-For` |
| `log` | Where it says what happens (default: the console) |

## What is underneath

`EdgeDoor` and `EdgeLink`, in [`@mesh2play/weave`](https://serot-dev.github.io/mesh2play/packages/weave#edge-hubs), are the two ends of the link: a WebSocket, and each side proves its key by signing what the other made up. The hub lets an edge hub in by its key (`HubClient.signInAsEdge`, `Mesh2Play.signInAsEdge`), with no account to make.

## What it buys

| | Without an edge hub | With one |
|---|---|---|
| Two players whose networks block UDP (some offices, schools, hotels, a few mobile operators) | They see the room, but do not play live unless some player links with both | They play live, through the edge hub |
| The first link a player opens | Signalled through the hub: 1 to 2 s on PHP, a few hundred ms on Node | Through the edge hub, in a few round trips; while it opens, both already play through it |
| A pair that cannot link and has nobody in between | A carrier is looked for after 6 s | The edge hub, at once |
| What a committee gives of value | Up to `committeeValuePerHour`, or `witnessedValuePerHour` if the hub finds a player to watch it | No limit and no wait, for what the edge hub watched: it is your own machine |
| What each player asks the anchor hub to find the others (who is there, first signals) | A request of each one every few seconds | A few a second for all of them together: 22 instead of 718 with 2,000 players ([measured](https://serot-dev.github.io/mesh2play/guide/scaling#edge-hubs)) |
| News, settings and who is banned | Passed on from player to player in seconds | The same, a hop away from everybody |

## What it costs

- **A server.** The smallest one will do (about 5 € a month, or the free tier of a cloud that runs containers), with Node 20 or later and HTTPS in front. One more thing to keep up and to update.
- **Its bandwidth,** only for the pairs it carries: a pair playing 30 messages a second each way takes about 0.15 Mbit/s. Whoever links with somebody directly costs it next to nothing.
- **Work.** Measured on one core with 2,000 players: linked and quiet, 3 %; asking the hub for them, 15 %; 200 pairs playing through it without a pause (12,000 messages a second), 30 %. Players it is full for go to the next edge hub, or do without.
- **It sees who talks with whom** and from what address, as the hub does. It cannot read what: messages through it are sealed end to end, as through any carrier.
- **It speaks TCP** (WebSocket), so it gets through everywhere, but a lost packet holds up the next one. That is why a direct link always goes first, and a player that can carry the pair is preferred when it is as near.

## When you do not need one

- Rooms of friends, a few hundred players, or a game where a second to link does not matter.
- Nobody of yours is on a network that blocks UDP. `world.net()` tells each player's network, and the staff page how each one is connected: look before you pay.
- What your things give is worth little: `committeeValuePerHour` is enough.

Against a [TURN server](https://serot-dev.github.io/mesh2play/guide/turn#what-each-one-does-and-how-to-set-it): TURN only relays the pairs that ask for it, over UDP too; an edge hub also introduces, watches and passes things on, and needs no password for each player.

## Run it

1. Make its key. The secret stays with the edge hub; the key goes to the hub.

   ```bash
   npx @mesh2play/edge key
   ```

2. List it in the hub, with the address its players will use:

   ```php
   // config.php
   'edges' => [['url' => 'https://edge.mygame.com', 'key' => '64fe91…', 'region' => 'eu']],
   ```

   ```ts
   createHub({ secret, edges: [{ url: 'https://edge.mygame.com', key: '64fe91…', region: 'eu' }] });
   ```

3. Start it, with HTTPS in front (Caddy, nginx, or your cloud's): a page on `https://` only opens `wss://` links.

   ```bash
   EDGE_SECRET=… npx @mesh2play/edge --hub https://hub.mygame.com --app race --proxy
   ```

   ```
   # Caddyfile
   edge.mygame.com {
     reverse_proxy 127.0.0.1:8788
   }
   ```

`--app` is the `id` the app gives `joinWorld`. `--proxy` takes the players' addresses from `X-Forwarded-For`: use it behind a proxy, and never without one. `GET /health` says how it is doing: `200` once it is in the hub. The hub's [panel](https://serot-dev.github.io/mesh2play/guide/operations#the-staff-page) says it too, under “Online”, with how many play through it, and warns if two run at once with the same key.

Players find it in the hub's answer when they join, link with it by themselves, ask the hub through it, and `world.net().edge` says which. The hub always gives the list: to use none, take it out of `edges`.

## Several

List as many as you like, one or more per region: each player measures them when it joins and keeps the nearest. When one goes, its players take the next within a second or two. The players of one room can be on different ones: the anchor hub knows who is in it. Two that need one in between meet on either of theirs. With all of them down, players ask the anchor hub themselves. Stop one with `SIGTERM` to change its version: it lets its players go first.

## So that it watches what things give

A shared thing that [gives something of value](https://serot-dev.github.io/mesh2play/guide/things#what-it-gives) is worth watching from outside its committee: the hub draws who does it, and an edge hub always goes first. Give it the game's shared things, the same file the game uses, and its version:

```ts
import { createEdge } from '@mesh2play/edge';
import { things } from './things'; // chest, boss… as `joinWorld` gets them

const edge = await createEdge({
  hub: 'https://hub.mygame.com',
  app: { id: 'arena', version: '1.4.0' }, // players on another version are not watched
  secret: process.env.EDGE_SECRET!,
  things,
});
process.on('SIGTERM', () => void edge.close().then(() => process.exit(0)));
```

It runs each tick by the game's rules, from when the thing was new, and signs what it gives. The hub takes what it signed with no limit, not on hold and with no audit, because the machine is yours: **keep its secret as you keep the hub's.** Whoever has it can vouch for loot. That is all: it does not come in as a player, read their signals, change them or take anybody out of a room. To retire a key, take it out of `edges`.

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
