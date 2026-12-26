# mesh2play

The one entry point. A game declares what each thing is and calls `joinWorld`: the player signs in (or plays as a guest), links with the game's players, plays in rooms with seats signed by the hub or in the open world with the players near it, and is in charge of what it controls, so nobody waits for anybody. A player who drops keeps moving as an Echo; one who leaves or is kicked is gone from every screen at once. Part of the 0.5 architecture ([design](https://github.com/serot-dev/mesh2play/blob/main/design/architecture.md)).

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

`hub` is an address (the session is kept in `localStorage`; without one, a guest) or a session made with `Mesh2Play.create`, signed in or not. `world`: one of the hub's worlds (the server picker, [Worlds](/recipes/worlds)): its players have their own mesh and open world. The world runs on its own timer; `frame()` from the game loop is fine too.

## Rooms

| `world.rooms` | |
|---|---|
| `create({ type, visibility, max, spectators, settings, invite })` | A room of one of the hub's types; this player owns it |
| `join(codeOrLink, as?)` | By code, invite link or its token; a full room gives a `Waiting` (`position`, `ready`, `cancel()`) |
| `quick({ type, mode })` | The fullest public room with a place, or a new one |
| `list({ type, filter })` | Public rooms, fullest first |

A `Room` has its `code`, `owner`, `players`, `spectators`, `members` (with `away` while reconnecting), `settings` and this player's `seat`. Its owner can `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` and `invite(accounts)`; anyone makes a `link()` (signed, with an expiry and uses). `leave()` frees the place at once. `on('change')` follows it.

Inside a room, every player shows its seat to the others (`SeatedLinks`): a message from anyone without a valid seat is ignored, so the hub's limits and kicks hold even when a neighbour introduces someone. A seat is renewed every 20 s; a player that stops renewing keeps it for the type's `holdSeconds` while its Echo plays on, then the others drop it. Back later with a place free, it gets in again by itself; otherwise `on('room')` says `lapsed`. Closing the page leaves the room at once.

## The open world

Without a room, a game whose `own` kind says where its thing is (`position`) and that gives a `sight` plays in its open world: no rooms and no sectors. Each player links only with the players near it, gets the things of those within its sight, and is sent at full rate only by those it looks at (its nearest, `focus`, whoever it dealt with lately); the rest come every 200 ms. A player's work depends on what it sees, not on how many play. See [The open world](/guide/open-world).

```ts
type Hero = { x: number; y: number; hp: number };
const hero = own<Hero, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (h, i) => ({ ...h, x: h.x + i.dx, y: h.y + i.dy }),
  position: (h) => h,
  // A shot lands if it was aimed where the target was when the shooter saw it.
  affect: (h, a, ctx) => {
    const then = a.seen === undefined ? undefined : ctx.at(a.seen);
    const aim = a.data as { x: number; y: number };
    return then && Math.hypot(then.x - aim.x, then.y - aim.y) < 4 ? { ...h, hp: h.hp - 10 } : h;
  },
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero }, sight: 300 });
world.scene;                                          // 'world'
const target = world.view<Hero>('hero').get(them)!;
world.affect(them, 'shoot', { x: target.state.x, y: target.state.y });
world.sight(900);                                     // a scope
```

Entering a room leaves the open world (the others see the player go at once); leaving the room comes back to it. In a crowd a player sees its nearest 16 (10 on phones, `crowd`), plus whom it focuses and deals with. A room with more than 16 seats plays by areas too. With `visibleTo` in a kind, each thing goes only to the players that may see it, in rooms too, and places are told rounded to `grain` (default a tenth of `sight`): see [What each player may see](/guide/open-world#what-each-player-may-see).

## The world

| `World` | |
|---|---|
| `move(input, kind?, name?)`, `guide(value)` | This player's input, and its aim for its Echo |
| `view(kind)` | What to draw: `state`, `echo`, `owner`, `name` |
| `affect(player, action, data, kind?, thing?)` | Something done to a player's thing, applied by its owner |
| `spawn(kind, name, state?)`, `despawn` | Another thing this player runs for everybody (a bot) |
| `presence(kind)` | `set(value)` and `others` |
| `match(id, { start, config, spawn })` | A new match in the room: tick 0 at `start` on the hub's clock, the same on every screen |
| `send(msg, to?)`, `on('message')` | To the room's players, or to those that see this one in the open world: lobby state, a vote, chat |
| `players`, `on('join' \| 'leave')` | Players with a valid seat, or in sight in the open world (`leave` says `far` when one goes out of sight) |
| `scene`, `sight(distance)`, `focus(players)` | In a room, the open world or `alone`; how far it sees; whom it gets at full rate besides the nearest |
| `crowd()`, `affectArea(center, radius, action, data)` | The rest of the crowd in sight, as the neighbours see it (`far` in the kind), and those this player may see only from afar (`visibleTo`); an action on every thing inside an area, carried past this player's links, signed |
| `topic(name, { root, ordered, reduce, paths, upMs, fanout, checks, map })` | Something many follow (a boss, a scoreboard, a document), through two trees by default: `publish` at the root reaches everyone, signed (`ordered`: every message, in order; `onGap`); `add` grows this player's total, counted once at the root, signed and checked (`onTotal(all, added)`, `totalOf`); `set` its value, combined on the way (`onValue`); `onData`, `latest`, `depth`, `size`, `map()` (the crowd's counts per cell), `close()`. See [Something many follow](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document) |
| `shared(id, { spawn, step, importance, size, tickMs, near, predict, keep, crowd, gives, fresh, lead, fair, sleep })`, or `shared('chest:north-gate')` for a kind declared in `things` with `shared` | A thing run for everybody by a committee of the players here (a boss, the ball, a door): one leads, the others run each tick too and confirm it; its leader going pauses nobody, and no action is lost or run twice; while its ticks change nothing (a door nobody opens) it is quiet: a tick to its members now and then, its state to the others once a second. `add(amount)`: this player's total for it (a hit's damage), counted once whoever leads (the step sees it in `ctx.added`). `gives(before, after, tick)`: what a tick gives of value (a chest picked: an item to whoever picked it); once the tick is confirmed, the committee signs a `grant` receipt for each gift (never the one that gets it) and its leader sends it to the hub, which keeps it once (it needs judges with standing among them, or `committeeValuePerHour`); with a `kind` and `data`, a note in the player's ledger instead (a quest step). `lead(state)`: who should lead it now (the player with the ball): the lead is handed to it, so what it does waits for nobody. `attempt(name, data)`: as `act`, with `outcome` (`confirmed`, `conflict` when the step refused it with `ctx.refuse`, `undone` when it never ran: within 3 s or never). `fair` (ms): each action runs only once that long since it was made, so one made earlier by a farther player goes first. `sleep: { space, version, wake(state, sleptMs) }`: in the open world, kept on the hub once players stop doing things to it (signed by its committee, in a space the hub lists in `committeeSpaces`), and woken from it by the next committee that starts from `spawn`. It is of the place it is in: a room's is its own, and the handle follows this player from place to place. `keep(player)`: whether a player may keep it now (near it and alive), asked of this one and each it sees; one that may no longer is out of its committee at once (a leader hands the lead to its substitute first). `crowd`: followed by a crowd, through two trees, one rooted at its leader and one at its substitute, which goes on when the leader goes (`{ map }`: the crowd's counts per cell, `map()`). `state`, `tick` (a member: the tick due by the clock, never waiting for the leader's), `predicted` (past the leader's newest tick here: a member predicts it from the actions it has; outside the committee, the newest state run on by itself while the next is late, with no actions and no positions; `predict: 'late'`: a member only while the leader's ticks are late), `newest` (the leader's newest tick this screen has), `confirmed` (what is kept goes by it), `provisional` (fewer members than its importance asks for, or what it slept with not read yet, when it gives nothing), `leader`, `members`, `depth`, `act(name, data)`, `onState`, `close()`. See [A thing kept by a few](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door) |
| `ambient(id, { at, tickMs, config })` | A thing nobody owns and nobody keeps (day and night, the weather, a patrol's route, a market's prices): every screen works out its state from the hub's time with `at(tick, ctx)` (tick 0 is the hub clock's 0, `tickMs` 1000 by default; `ctx.random()` the same on every screen for the same tick), with no committee and no message. `state`, `tick`, `onState(fn)` (each new tick), `close()`. A `shared` thing of importance `ambient` is refused: it is this. |
| `published` | What the staff publishes, for this player: `news`, `notices`, `events`, `coming` (events that start within the hour), `config(key, fallback)`, `claim(id)`, `onChange(fn)`, `reader` (its language, tags…). In the rules of a thing, `ctx.config`: the same on every screen at the same tick. See [News, events and settings](/guide/operations#news-events-and-settings) |
| `status`, `on('status')` | The hub's status: maintenance and its message, the newest version of the game |
| `on('version')`, `on('banned')` | A player here plays another version of the game: they do not see each other's things, and each version keeps its own shared ones (its rules may differ), so the older one should reload. The hub's staff banned this player (until when), or let it back (`null`): `session.verdicts()` says why ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)); nobody listens to a banned player, and `joinWorld` rejects with `banned` |
| `on('room')`, `on('tick')`, `on('affected')` | Into or out of a room (`left`, `kicked`, `closed`, `lapsed`); after each tick; actions applied here |
| `now()`, `net()`, `leave()` | The hub's time; the `?net` readout (each link's route and round trip, Echoes, `waits: 0`, `nat`: this player's network, `nearby`: players in sight); leave |

Declare a shared thing once, in `things`, and every player of the game knows its rules: those near it run it by its name, and one far from it can [watch what it gives](/guide/how-it-works#who-watches-the-committee) (`witness: false`: this player watches nobody's).

```ts
import { joinWorld, shared } from 'mesh2play';

type Chest = { open: string | null };
const chest = shared<Chest, null>({
  spawn: () => ({ open: null }),
  step: (c, actions) => ({ open: c.open ?? actions.find((a) => a.name === 'open')?.by ?? null }),
  gives: (was, is) => (is.open && !was.open ? [{ id: 'gold', player: is.open, add: { gold: 50 } }] : []),
  fresh: (c) => !c.open,
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero, chest }, sight: 300 });
world.shared<Chest, null>('chest:north-gate').act('open', null);
```

The default way between players is `connectWeb`, opened once when the player joins: WebRTC with the hub's STUN, the game's mesh, and Weave for players without a direct link; a new link to a player that one of this player's links reaches is signalled through it, sealed (`ConnectOptions.sign`, the device key), not through the hub. It enters each scene: a room (its players found in the hub's room `r:<id>`, all linked) or the open world (`w:<game>`: contacts to ask for a way in, links only with the players near). `connect` plugs in another (`GameLinks`; tests use a simulated network; `hold` and `unhold` keep a link for a tree in any scene; `placeOf` and `rttOf`, where players are on the Netmap and the round trip measured to each, let a shared thing's leader be the member nearest the others; `sameNetwork`, whether a player is on this one's network, keeps a shared thing's other members off its leader's network). `edges` (optional) sends the signalling to edge hubs instead of the home hub: see [what they are for and what they cost](/guide/hub#with-joinworld-optional-and-when-it-is-worth-it). `parseRoomRef` reads a code, a link or a token. `own`, `presence`, `committeeSize` and `Mesh2Play` come from the packages underneath, which stay usable on their own.

[Full API →](/api/)
