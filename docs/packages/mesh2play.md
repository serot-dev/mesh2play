# mesh2play

The one entry point. A game declares what each thing is and calls `joinWorld`: the player signs in (or plays as a guest), enters rooms with seats signed by the hub, and is in charge of what it controls, so nobody waits for anybody. A player who drops keeps moving as an Echo; one who leaves or is kicked is gone from every screen at once. Part of the 0.5 architecture ([design](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.md)).

```bash
npm i mesh2play
```

```ts
import { joinWorld, own, presence } from 'mesh2play';

type Runner = { x: number };
const runner = own<Runner, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (r, dx) => ({ x: r.x + dx }) });

const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'race', version: '1.0.0' },
  things: { runner, cursor: presence<{ x: number; y: number }>() },
  room: { quick: { type: 'race' } },           // or { join: code or link } or { create: { type, visibility } }
});
world.move(1);                                  // mine: at once
for (const r of world.view<Runner>('runner').values()) draw(r.state, r.echo);
```

`hub` is an address (the session is kept in `localStorage`; without one, a guest) or a session made with `Mesh2Play.create`, signed in or not. The world runs on its own timer; `frame()` from the game loop is fine too.

## Rooms

| `world.rooms` | |
|---|---|
| `create({ type, visibility, max, spectators, settings, invite })` | A room of one of the hub's types; this player owns it |
| `join(codeOrLink, as?)` | By code, invite link or its token; a full room gives a `Waiting` (`position`, `ready`, `cancel()`) |
| `quick({ type, mode })` | The fullest public room with a place, or a new one |
| `list({ type, filter })` | Public rooms, fullest first |

A `Room` has its `code`, `owner`, `players`, `spectators`, `members` (with `away` while reconnecting), `settings` and this player's `seat`. Its owner can `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` and `invite(accounts)`; anyone makes a `link()` (signed, with an expiry and uses). `leave()` frees the place at once. `on('change')` follows it.

Inside a room, every player shows its seat to the others (`SeatedLinks`): a message from anyone without a valid seat is ignored, so the hub's limits and kicks hold even when a neighbour introduces someone. A seat is renewed every 20 s; a player that stops renewing keeps it for the type's `holdSeconds` while its Echo plays on, then the others drop it. Back later with a place free, it gets in again by itself; otherwise `on('room')` says `lapsed`. Closing the page leaves the room at once.

## The world

| `World` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value)` | This player's input, and its aim for its Echo |
| `view(kind)` | What to draw: `state`, `echo`, `owner`, `name` |
| `affect(player, action, data, kind?, thing?)` | Something done to a player's thing, applied by its owner |
| `spawn(kind, name, state?)`, `despawn` | Another thing this player runs for everybody (a bot) |
| `presence(kind)` | `set(value)` and `others` |
| `match(id, { start, config, spawn })` | A new match in the room: tick 0 at `start` on the hub's clock, the same on every screen |
| `send(msg, to?)`, `on('message')` | Room messages: lobby state, a vote, chat |
| `players`, `on('join' \| 'leave')` | Players with a valid seat |
| `on('room')`, `on('tick')`, `on('affected')` | Into or out of a room (`left`, `kicked`, `closed`, `lapsed`); after each tick; actions applied here |
| `now()`, `net()`, `leave()` | The hub's time; the `?net` readout (each link's route and round trip, Echoes, `waits: 0`, and `nat`: this player's network); leave |

The default way between players is `connectWeb`: WebRTC with the hub's STUN, and Weave for players without a direct link. `connect` plugs in another (tests use a simulated network). `parseRoomRef` reads a code, a link or a token. `own`, `presence`, `committeeSize` and `Mesh2Play` come from the packages underneath, which stay usable on their own.

[Full API →](/api/)
