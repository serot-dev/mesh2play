---
description: "Connect people on different networks with Mesh2Play: free STUN, ready by default, and TURN for the few networks that need it."
---
# STUN and TURN

**You will have** nearly everybody linked with nothing to do: STUN is ready. TURN is optional, for the networks that let nothing else through.

<Drawing name="turn" />

## What each one does, and how to set it

Players connect to each other directly (WebRTC): the hub introduces them, and from then on the game goes player to player. Each player is behind the router of its home or its mobile network, which does not know about the others, so two more pieces take part. Both are standard WebRTC; neither runs the game.

| Piece | What it does | Needed? | Cost |
|---|---|---|---|
| **STUN** | Tells each browser its public address ("this is how I see you"), so two players on different networks can find each other. It sees nothing of the game. | **Yes**, for playing over the internet. Without it players only connect on the same network (a home Wi-Fi), and not even there on some routers. | Free: public STUN servers |
| **TURN** | Relays the traffic of networks that allow no direct connection at all (some mobile operators, companies, universities, and some home routers). | Optional: a plan B for those players, or to hide every player's address. With [Weave](/guide/connection) it goes last: other players carry them first | The relay's bandwidth: your own coturn, or a service (free plans exist, with limits) |

**The hub hands them to the game.** Every signed-in player gets the list from `GET /v1/ice`, so they are set up in one place, where the hub is set up, and the game never changes:

```ts
const { iceServers } = await game.hub!.iceServers();
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
```

- `iceServers` (`ice_servers` in PHP) is the list of STUN servers. **By default it holds free public ones** (Cloudflare's and Google's, `DEFAULT_ICE_SERVERS`; the PHP installer writes them into `config.php`): enough for most players. Replace them with your own, add more, or empty the list.
- `turn` adds your TURN as a **plan B**, never in place of STUN: the browser tries the direct connection first and relays only if it cannot connect. The hub gives each signed-in player its own password, valid for `ttl` seconds (12 h by default), made from a secret that never leaves the hub (coturn's `use-auth-secret`): nobody can copy it out of the page and use your TURN for free.

```php
// config.php
'ice_servers' => [['urls' => ['stun:stun.cloudflare.com:3478']], ['urls' => ['stun:stun.l.google.com:19302']]],
'turn' => ['urls' => ['turn:turn.mygame.com:3478', 'turns:turn.mygame.com:5349'], 'secret' => 'a-long-random-secret', 'ttl' => 43200],
```

**Your own TURN with coturn** (a small VPS; it needs UDP, so not shared web hosting): install `coturn` and in `/etc/turnserver.conf` set `use-auth-secret`, `static-auth-secret=` the same secret as the hub, `realm=turn.mygame.com`, `listening-port=3478` and, for `turns:`, `tls-listening-port=5349` with a certificate (`cert=`, `pkey=`). Open those ports and the relay range (`min-port`/`max-port`) in the firewall.

**TURN from a provider, without a server of your own** (`turnProvider`; `turn_provider` in PHP). Services such as Cloudflare Realtime TURN hand out short-lived passwords through an API. The hub asks for them, for each signed-in player, and hands them out in `GET /v1/ice` with the rest: **players do nothing and see nothing**, and the game does not change. The provider's key never leaves the hub, each player's passwords stop working when they expire, so nobody can copy them out of a page and spend your quota. The hub asks the provider once per player and half-life (it keeps them in memory in Node, in `data_dir` in PHP, readable only by the hub), and if the provider fails, players still get STUN and the hub tries it again 30 s later.

1. In the Cloudflare dashboard: **Realtime → TURN Server → Create**. Keep the **key id** and the **API token** it shows (the token only once).
2. Give them to the hub:

```ts
import { cloudflareTurn, createHub } from '@mesh2play/hub/server';

const hub = createHub({
  secret: process.env.HUB_SECRET!,
  turnProvider: cloudflareTurn({ keyId: process.env.CF_TURN_KEY_ID!, apiToken: process.env.CF_TURN_API_TOKEN!, ttl: 14400 }),
});
```

```php
// config.php
'turn_provider' => ['provider' => 'cloudflare', 'key_id' => 'your-key-id', 'api_token' => 'your-api-token', 'ttl' => 14400],
```

`ttl` is how long each player's passwords last, in seconds (4 h by default; 10 min to 48 h). Cloudflare's TURN listens on ports 3478, 5349, 80 and 443 (`turns:` on 443 and 5349), so it also gets through networks that only let the web through. At the time of writing its first 1,000 GB a month are free; a race sends only the players' inputs (a few bytes a message), so that is a great many races. Check the current terms before you rely on them.

**Pick a TURN close to the players.** Through TURN every message goes to the server and back: two friends side by side relayed through another continent play with that round trip. Cloudflare's TURN answers from the nearest of its locations (anycast); with a single-region TURN, choose the region of your players.

**Three ways to add TURN, from simplest to safest:** a fixed username and password in `iceServers` (any provider; every player sees them, so anyone could spend your quota); your own coturn with `turn` (passwords that expire, made by the hub); a provider's API with `turnProvider` (passwords that expire, made by the provider; no server of your own). Another provider with an API is one small adapter: in Node, any object with `name`, `ttl` and `credentials(account)` is a `TurnProvider` (pass what its API answers through `turnOnly`, which keeps only TURN servers with a username and password, checked); in PHP, one more case in `TurnProvider.php`.

**Relays without TURN.** With [Weave](/guide/connection) (rooms, the open world and big matches alike), a player who cannot connect well to another goes through another player linked with both (of the room, or a neighbour on the game's mesh) or the hub, so TURN is the last resort ([Connection](/guide/connection)).

**Addresses.** A player's address is seen by the STUN server and by the players it connects to (its room, the players near it), as in any direct connection; [Security](/guide/security#players-ip-addresses-at-no-cost) explains how to hide it with TURN and `privacy: 'relay'`.

## Try it

A phone on mobile data and a computer at home, in the same room. `world.net()` says how each pair is linked; the panel, under *Online*, too.

## If something fails, and what next

- They do not link: [Nobody sees anybody](/guide/troubleshooting#nobody-sees-anybody).
- Next: [the panel and day to day](/guide/operations).
