# mesh2play

The one entry point. A game declares what each thing is and calls `joinWorld`: the player signs in (or plays as a guest), links with the game's players, plays in rooms with seats signed by the hub or in the open world with the players near it, and is in charge of what it controls, so nobody waits for anybody. A player who drops, locks its phone or switches tabs stands where it was until it is back, and one who reloads the page goes back into its room; one who leaves or is kicked is gone from every screen at once. [How it works](/guide/how-it-works) tells what happens underneath.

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
| `match({ type, size, skill, queue, party })` | Players close in skill: a `Matching` (`waiting`, `ready`, `cancel()`) that ends in a room for them alone ([Matchmaking](/recipes/matchmaking)) |
| `resume(within?)` | Back into the room this player was in when its page was closed or reloaded, or dropped by a phone short of memory; `null` if there is none, it was more than 5 minutes ago, another tab has it open, or the room is gone or full |
| `list({ type, filter })` | Public rooms, fullest first |

A `Room` has its `code`, `owner`, `players`, `spectators`, `members` (with `away` while reconnecting), `settings` and this player's `seat`. Its owner can `kick(player, { ban })`, `lock()`, `transfer(player)`, `update(settings)` and `invite(accounts)`; anyone makes a `link()` (signed, with an expiry and uses). `leave()` frees the place at once. `on('change')` follows it.

Inside a room, every player shows its seat to the others (`SeatedLinks`): a message from anyone without a valid seat is ignored, so the hub's limits and kicks hold even when a neighbour introduces someone. A seat is renewed every 20 s; a player that stops renewing keeps it for the type's `holdSeconds` while its Echo plays on, then the others drop it. Back later with a place free, it gets in again by itself; otherwise `on('room')` says `lapsed`. The same account entering on another device, or in another tab, takes its place there, and the first is told: `elsewhere`. Closing the page leaves the room at once.

To bring a player back after a reload, call `resume` before showing the menu. `session.lastRoom(game)` says, without connecting to anything, whether there is a room to go back to:

```ts
if (await session.lastRoom('my-game')) {
  const world = await joinWorld({ hub: session, game: { id: 'my-game', version: '1' }, things });
  if (await world.rooms.resume()) startPlaying(world);
}
```

It is the room that comes back, not the match: ask the others for what your game keeps of the player (its runner, its hand of cards) and `spawn` its thing with it, as [Platform Race](/games/platform-race) does.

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
| `view(kind)` | What to draw: `state`, `echo` (no news from it lately), `away` (its player is not looking: a page in the background, a locked phone), `input`, `owner`, `name`; `exact`, the state without the smoothing, for the rules (who touches whom); `last`, the last its owner sent |
| `affect(player, action, data, kind?, thing?)` | Something done to a player's thing, applied by its owner |
| `spawn(kind, name, state?)`, `despawn` | Another thing this player runs for everybody (a bot) |
| `presence(kind)` | `set(value)` and `others` |
| `match(id, { start, config, spawn })` | A new match in the room: tick 0 at `start` on the hub's clock, the same on every screen; `config` is what `ctx.config` adds for its own things. A shared thing is of the room: name it after the match (`goal:<match>`) for a new one in each |
| `send(msg, to?)`, `on('message')` | To the room's players, or to those that see this one in the open world: lobby state, a vote, chat |
| `players`, `on('join' \| 'leave')` | Players with a valid seat, or in sight in the open world (`leave` says `far` when one goes out of sight) |
| `scene`, `sight(distance)`, `focus(players)` | In a room, the open world or `alone`; how far it sees; whom it gets at full rate besides the nearest |
| `crowd()`, `affectArea(center, radius, action, data)` | The rest of the crowd in sight, as the neighbours see it (`far` in the kind), and those this player may see only from afar (`visibleTo`); an action on every thing inside an area, carried past this player's links, signed |
| `topic(name, { root, ordered, reduce, paths, upMs, fanout, checks, map })` | Something many follow (a boss, a scoreboard, a document), through two trees by default: `publish` at the root reaches everyone, signed (`ordered`: every message, in order; `onGap`); `add` grows this player's total, counted once at the root, signed and checked (`onTotal(all, added)`, `totalOf`); `set` its value, combined on the way (`onValue`); `onData`, `latest`, `depth`, `size`, `map()` (the crowd's counts per cell), `close()`. See [Something many follow](/guide/open-world#something-many-follow-a-boss-a-scoreboard-a-document) |
| `shared(id, { spawn, step, importance, size, tickMs, near, predict, keep, crowd, gives, fresh, lead, fair, sleep })`, or `shared('chest:north-gate')` for a kind declared in `things` with `shared` | A thing run for everybody by a committee of the players here (a boss, the ball, a door): one leads, the others run each tick too and confirm it; its leader going pauses nobody, and no action is lost or run twice; while its ticks change nothing (a door nobody opens) it is quiet: a tick to its members now and then, its state to the others once a second. `add(amount)`: this player's total for it (a hit's damage), counted once whoever leads (the step sees it in `ctx.added`). `gives(before, after, tick)`: what a tick gives of value (a chest picked: an item to whoever picked it); once the tick is confirmed, the committee signs a `grant` receipt for each gift (never the one that gets it) and its leader sends it to the hub, which keeps it once (it needs judges with standing among them, or `committeeValuePerHour`); with a `kind` and `data`, a note in the player's ledger instead (a quest step). `lead(state)`: who should lead it now (the player with the ball): the lead is handed to it, so what it does waits for nobody. `attempt(name, data)`: as `act`, with `outcome` (`confirmed`, `conflict` when the step refused it with `ctx.refuse`, `undone` when it never ran: within 3 s or never). `fair` (ms): each action runs only once that long since it was made, so one made earlier by a farther player goes first. `sleep: { space, version, wake(state, sleptMs) }`: in the open world, kept on the hub once players stop doing things to it (signed by its committee, in a space the hub lists in `committeeSpaces`), and woken from it by the next committee that starts from `spawn`. It is of the place it is in: a room's is its own, and the handle follows this player from place to place. `keep(player)`: whether a player may keep it now (near it and alive), asked of this one and each it sees; one that may no longer is out of its committee at once (a leader hands the lead to its substitute first). `crowd`: followed by a crowd, through two trees, one rooted at its leader and one at its substitute, which goes on when the leader goes (`{ map }`: the crowd's counts per cell, `map()`). `state`, `tick` (a member: the tick due by the clock, never waiting for the leader's), `predicted` (past the leader's newest tick here: a member predicts it from the actions it has; outside the committee, the newest state run on by itself while the next is late, with no actions and no positions; `predict: 'late'`: a member only while the leader's ticks are late), `newest` (the leader's newest tick this screen has), `confirmed` (what is kept goes by it), `provisional` (fewer members than its importance asks for, or what it slept with not read yet, when it gives nothing), `leader`, `members`, `depth`, `act(name, data)`, `onState`, `close()`. See [A thing kept by a few](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door) |
| `turns('table')` | Something played in turns or one move at a time (a board, cards, a vote), of a kind declared with `turns({ start, turn, valid, apply, time })`: `state`, `turn`, `mine`, `left` (ms of this turn), `moves`; `may(move)`, `play(move)` (shown at once; its `outcome`), `onMove`, `onState`; `thing`, the shared thing underneath. See [In turns](/guide/turns) |
| `lockstep(world, { match, players, start, sim, input, emptyInput, tickMs, … })` | A match that every screen of the room runs whole, with rollback, or with orders only (`maxPrediction: 0`): `play` (the `Netplay`), `tick`, `alpha`, `leave()`. See [Online as easy as local](/recipes/netplay) |
| `channel` | The room's players one by one, seats checked (`broadcast`, `send`, `onMessage`, reliable or not), for a piece of your own; null out of a room and past 16 seats |
| `ambient(id, { at, tickMs, config })` | A thing nobody owns and nobody keeps (day and night, the weather, a patrol's route, a market's prices): every screen works out its state from the hub's time with `at(tick, ctx)` (tick 0 is the hub clock's 0, `tickMs` 1000 by default; `ctx.random()` the same on every screen for the same tick), with no committee and no message. `state`, `tick`, `onState(fn)` (each new tick), `close()`. A `shared` thing of importance `ambient` is refused: it is this. |
| `published` | What the staff publishes, for this player: `news`, `notices`, `events`, `coming` (events that start within the hour), `config(key, fallback)`, `claim(id)`, `onChange(fn)`, `reader` (its language, tags…). In the rules of a thing, `ctx.config`: the same on every screen at the same tick. See [News, events and settings](/guide/operations#news-events-and-settings) |
| `status`, `on('status')` | The hub's status: maintenance and its message, the newest version of the game |
| `on('version')`, `on('banned')` | A player here plays another version of the game: they do not see each other's things, and each version keeps its own shared ones (its rules may differ), so the older one should reload. The hub's staff banned this player (until when), or let it back (`null`): `session.verdicts()` says why ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)); nobody listens to a banned player, and `joinWorld` rejects with `banned` |
| `on('room')`, `on('tick')`, `on('affected')` | Into or out of a room (`left`, `kicked`, `closed`, `lapsed`, `elsewhere`); after each tick; actions applied here |
| `now()`, `net()`, `leave()` | The hub's time; the `?net` readout (each link's route and round trip, Echoes, `waits: 0`, `nat`: this player's network, `nearby`: players in sight, `full`: its [upload is full](/guide/weave#when-a-player-s-upload-is-full)); leave |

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

The default way between players is `connectWeb`, opened once when the player joins: WebRTC with the hub's STUN, the game's mesh, and Weave for players without a direct link; a new link to a player that one of this player's links reaches is signalled through it, sealed (`ConnectOptions.sign`, the device key), not through the hub. It enters each scene: a room (its players found in the hub's room `r:<id>`, all linked) or the open world (`w:<game>`: contacts to ask for a way in, links only with the players near). `connect` plugs in another (`GameLinks`; tests use a simulated network; `hold` and `unhold` keep a link for a tree in any scene; `placeOf` and `rttOf`, where players are on the Netmap and the round trip measured to each, let a shared thing's leader be the member nearest the others; `sameNetwork`, whether a player is on this one's network, keeps a shared thing's other members off its leader's network; `carries`, whether a player is on a computer, makes it count more than a phone to keep one). `edges` (optional) sends the signalling to edge hubs instead of the home hub: see [what they are for and what they cost](/guide/hub#with-joinworld-optional-and-when-it-is-worth-it). `parseRoomRef` reads a code, a link or a token. `own`, `presence`, `committeeSize` and `Mesh2Play` come from the packages underneath, which stay usable on their own.

## The session: `Mesh2Play`

The account, the device's key, the saves and what is played offline, with safe defaults. `joinWorld` makes one from the hub's address; make it yourself to sign the player in first, or for a game with no world. See [SDK quick start](/guide/sdk).

| API | Purpose |
|---|---|
| `Mesh2Play.create({ hubUrl?, store?, fetch?, namespace? })` | Restores session, device key and offline log |
| `register` / `login` / `loginWithGoogle` / `logout` | Accounts (device key registered automatically). `hub.status()` says whether the hub has guests and Google sign-in (`signIn`), and the client id for the button |
| `playAsGuest` / `upgrade` / `upgradeWithGoogle` | Plays with no email; later the same account, with its characters, becomes a full one ([Guests](/guide/hub#guests)) |
| `load()` / `save(version, data)` | Cloud save with optimistic versioning |
| `loot(boxId)` / `claimLoot(boxId)` | Sealed `Rng` (hub, same until claimed) or chained `Rng` (offline); `claimLoot` throws `conflict` if another device of the account already took it |
| `record(tick, action)` / `sync()` / `attempts()` | Attempt chain and replay detection |
| `close()` | Lets go of the offline log so the game opened again can record at once (done for you when the page closes or reloads) |
| `banned` / `verdicts(appeal?)` | The account this device last signed in to, or tried to, if the hub's staff banned it; what was decided about it and why, and its appeal ([Reports, verdicts and appeals](/guide/hub#reports-verdicts-and-appeals)) |
| `edge(url)` | Client for a regional edge hub (auto-renewing ticket) |
| `worlds(edgeUrls?)` | Server picker data, online counts summed across edges |
| `rebuild(initial, reducer, after?)` | Valuable state from the ledger of final receipts |
| `buildManifest` / `verifyAsset` / `AssetLoader` | Content-addressed assets, integrity, mirrors |
| `MemoryStore` | In-memory `KeyValueStore` for tests and bots |

## On the screen

Controls, projection and smoothing, for any engine: Phaser, PixiJS, Three.js, Canvas 2D or WebGL.

### Actions: keyboard, gamepad and touch

For a game sent as inputs (rollback, `Netplay`), name the actions once and read them as one bitmask per tick, whatever the player uses:

```ts
const input = new ActionInput(['left', 'right', 'jump', 'item'] as const, {
  bindings: {
    keys: { left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], jump: ['Space', 'ArrowUp'], item: ['KeyE'] },
    pad: { left: ['a0-', 'b14'], right: ['a0+', 'b15'], jump: ['b0'], item: ['b2'] },
  },
  storageKey: 'my-game.controls',
});
input.touch(document.getElementById('jump-button')!, 'jump'); // on-screen buttons for phones
play.tick(input.read());                                       // bit 0 = left, bit 1 = right, bit 2 = jump…
```

- **Keys** are `KeyboardEvent.code` (the same physical key on every layout). **Pad** controls use the browser's standard layout: `'b0'` is button 0, `'a0-'` / `'a0+'` the left stick pushed left / right. No library is needed: the browser finds pads paired over Bluetooth or plugged in by USB, but shows them to the page only after a button is pressed on one (a privacy rule), so ask the player to press a button. `padConnected` tells you when one is there; `pad: 1` reads only the second pad (two players on one screen).
- **Rebinding:** `capture('keys' | 'pad')` waits for the next key or pad control (Escape cancels) and `bind(action, device, codes)` saves it; a key moved to one action leaves the others. `bindings` and `label(code)` fill a controls screen; `reset()` goes back to the defaults.
- Keys are ignored while typing in a text field, Enter and Space on a focused button press that button (a menu over the game), a bound key does not scroll the page, and everything held is let go when the window loses focus. Each touch finger is tracked on its own, so lifting one never frees another.
- `press(action, source)` / `release(action, source)` hold an action from your own code.

### Controls

```ts
const stick = new VirtualJoystick(document.getElementById('left-zone')!, { radius: 60, runThreshold: 0.75 });
const keys = new KeyboardDirection();        // WASD/arrows + Shift to run

const send = ({ dir, run }: DirectionState) => net.send({ t: 'input', dir: screenDirToIsoDir(dir), run });
stick.onChange(send);
keys.onChange(send);
```

- Only changes are emitted, so the network is never flooded.
- `screenDirToIsoDir` turns "up on screen" into "north-west on the map".
- Keys are ignored while typing in the chat.
- The joystick uses pointer events (finger and mouse alike). Style it with the `m2p-joystick` CSS class.

### Isometric projection

```ts
const iso = new IsoProjection(64, 32);       // 64x32 px diamond
const { sx, sy } = iso.toScreen(x, y);       // tile centre
const tile = iso.toTile(mouseX - camX, mouseY - camY);
sprite.zIndex = iso.depth(x, y, layer);      // draw order
```

### Interpolation

```ts
const buf = new InterpolationBuffer(100, { extrapolateMs: 150 }); // draw 100 ms in the past
buf.push(performance.now(), e.x, e.y);        // on network data
const p = buf.sample(performance.now());      // every frame
buf.reset(t, x, y);                           // teleport
```

`extrapolateMs`: if the next position is late or lost, keep moving at the last speed for up to that long instead of freezing (default 0). Keep it short (100–250 ms). See [Hiding latency](/guide/latency#entity-interpolation-showing-the-other-players).

For 3D, `InterpolationBuffer.push(t, x, y, z)` and `sample()` carry the height, and `lerpAngle(a, b, k)` turns by the short way round. See [3D games](/guide/3d).

### Languages

Apart, in `mesh2play/i18n`, on top of [i18next](https://www.i18next.com/) (`npm i i18next`): only a page that uses it carries it.

```ts
import { createI18n, setLanguage, translateDom } from 'mesh2play/i18n';

const i18n = await createI18n({
  resources: { en: { translation: en }, es: { translation: es }, pt: { translation: pt } },
  fallback: 'en',
});
i18n.t('loot.picked', { item: i18n.t('item.bronze_sword') });
await setLanguage(i18n, 'pt');               // remembered in localStorage
translateDom(i18n);                           // <button data-i18n="menu.play"></button>
```

`translateDom` also fills `aria-label`, `title`, `alt` and `placeholder` from `data-i18n-aria-label`, `data-i18n-title`, `data-i18n-alt` and `data-i18n-placeholder` (`<button data-i18n-aria-label="menu.close">✕</button>`), so a screen reader speaks the player's language. `createI18n` sets `<html lang>` and `<html dir>`: Arabic, Hebrew, Persian and Urdu pages are laid out right to left (use CSS logical properties, `margin-inline-start`, so your layout follows). The joystick is hidden from screen readers; keyboard play is `KeyboardDirection`.

Good practice: the server sends **keys** (`{ t: 'sys', key: 'loot.picked', p: { item: 'bronze_sword' } }`) and the client translates them. Adding a language is one JSON file.

## Other helpers

| Export | What it is for |
|---|---|
| `detectLanguage(supported)` | Best supported language from the browser preferences. |
| `keysToDir(pressed)` / `vectorToDir(dx, dy, deadzone?)` | Screen direction 0–7 from pressed keys or from a stick vector (`-1` = none). |
| `needsUpdate(mine, newest)` | Whether this version of the game is older than the newest the hub tells of. |
| `VERSION` | The version of the library. |

[Full API →](/api/)
