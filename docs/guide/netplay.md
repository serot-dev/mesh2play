---
description: "Rollback made easy with Mesh2Play: online that feels local for up to about eight players, tested under heavy packet loss and latency spikes."
---
# Rollback: online as easy as local

For action games (fighting, racing, sports, co-op shooters, party games) the best feeling comes from **rollback netcode**: your inputs apply instantly, the other players' inputs are predicted, and when a prediction was wrong the game silently rewinds and re-simulates. `Netplay` does all of it; you write the game as if it were local.

<Drawing name="rollback" />

## 1. Write a deterministic game

```ts
type Input = { dx: number; dy: number; fire: boolean };

class Game {
  state = { players: {} as Record<string, { x: number; y: number; hp: number }>, tick: 0 };
  snapshot() { return structuredClone(this.state); }
  restore(s: typeof this.state) { this.state = structuredClone(s); }
  step(inputs: Readonly<Record<string, Input>>) {
    for (const [id, i] of Object.entries(inputs)) {
      const p = (this.state.players[id] ??= { x: 0, y: 0, hp: 100 });
      p.x += i.dx * 4;
      p.y += i.dy * 4;
    }
    this.state.tick++;
  }
}
```

Integers, no `Math.random` (use `Rng` in the state), no clock — see [Security and good practices](/guide/security).

## 2. Play it in a room

```ts
import { joinWorld, lockstep } from 'mesh2play';

const world = await joinWorld({ hub: 'https://my-hub.example', app: { id: 'arena', version: '1' }, things: {}, room: { create: { type: 'party' } } });
const arena = new Game();

type Begin = { match: string; players: readonly string[]; start: number };
function begin({ match, players, start }: Begin) {
  const fight = lockstep<Input>(world, { match, players: [...players], start, sim: arena, emptyInput: { dx: 0, dy: 0, fire: false }, input: readControls });
  requestAnimationFrame(function frame() { draw(arena.state, fight.alpha); requestAnimationFrame(frame); });
}
world.on('message', (from, msg) => { if (from === world.room?.owner) begin(msg as Begin); });

// The room's owner, once all are in: who plays, and when it starts.
const round: Begin = { match: 'round-1', players: world.room!.players, start: world.now() + 3000 };
world.send(round);
begin(round);
```

Every screen starts at that moment of the hub's clock, reads `input` once a tick, and stays level with the others by itself. A player that leaves the room, or whose link goes, is out about a second later, at the same tick on every screen; `fight.leave()` leaves on purpose. `fight.play` is the `Netplay` underneath, with everything below.

That is the whole netcode. Each input goes twice (a redundant fast packet that survives packet loss, plus a reliable copy); missing ones are predicted, wrong guesses are rolled back, and a frame is only paused if a peer falls too far behind. It is tested with 3–6 frames of latency and 20% packet loss: both screens end identical.

Pass `isInput` to check what arrives from other players (`isInput: (v): v is Input => …`): an input that fails it is ignored, as if it had not arrived, so a buggy or hostile peer cannot feed your `step` something it does not expect.

## Strategy: only the orders travel

With thousands of units, sending them is out of the question and re-running them after each wrong guess is too much work. `maxPrediction: 0` guesses nothing: each tick waits for everybody's orders, which left `inputDelay` ticks before, so nobody waits in practice. Nothing is copied to go back to, either: a match costs its steps and a few bytes a tick.

```ts
lockstep<Order[]>(world, { match, players, start, sim: battle, emptyInput: [], input: takeOrders, tickMs: 100, inputDelay: 2, maxPrediction: 0 });
```

An order shows its effect 0.2 s later: answer the click at once with a mark or a voice, as the genre always has. Every screen knows the whole map, so a modified client can lift the fog of war; hiding it is for 0.6 (`secret`).

## Without `joinWorld`

```ts
import { HubSignaler, PeerLinks } from '@mesh2play/weave';
import { Netplay } from '@mesh2play/verified';

const signaler = new HubSignaler({ hub: game.hub!, room: `match:${matchId}`, peer: me });
const { iceServers } = await game.hub!.iceServers(); // STUN/TURN from the hub (see the hub guide)
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
links.connectAll(await signaler.start());

const sim = new Game();
const play = new Netplay<Input>({ links, me, players: matchPlayers, sim, emptyInput: { dx: 0, dy: 0, fire: false } });

setInterval(() => {               // or your engine's fixed 60 Hz update
  play.tick(readControls());
  draw(sim.state);
}, 1000 / 60);
```

## Tuning

| Option | Default | Effect |
|---|---|---|
| `inputDelay` | 2 | More delay = fewer rollbacks, a bit more input lag |
| `predict` | the last input | What to assume while a player's input has not arrived. For movement, `() => emptyInput` ("they stopped") keeps a character from running past where its player let go and jumping back; the last input suits steady actions (racing, a held button); in between, `(_p, last, ahead) => (ahead <= 6 ? last : emptyInput)` guesses for 0.1 s and then assumes a stop (`ahead`: ticks since that player's last real input). To draw the other players only as they really were (never wrong, late by the lag), read `play.session.settledState(play.session.confirmedTick + 1)` |
| `redundancy` | 4 | Inputs repeated in every fast packet |
| `match` | `'match'` | Separates several matches over the same links |
| `maxPrediction` | 12 | Ticks a screen guesses ahead of a player's last input before it waits. More rides out longer hiccups (phones on Wi-Fi) without pausing, with longer corrections |
| `dropAfter` | 180 | Frames without news before a player is dropped (0 = never) |
| `onDrop` | — | `(player, tick)` when a player is dropped |
| `leftInput` | `emptyInput` | A dropped player's input from the tick it left on. One of its own, refused by `isInput`, lets the game tell who left (a race stops waiting for it) |
| `onLeftBehind` | — | `()` when it was this player who dropped out and the match went on without it |
| `checkEvery` | 60 | Ticks between desync checks (hash of the settled state; 0 = never) |
| `onDesync` | — | `(tick, player)` when that player's screen has drifted from ours. Screens fix themselves: the largest group of equal states is right, and a screen outside it takes that state and rolls forward |
| `onResync` | — | `(tick)` on a screen that drifted, once it has taken the others' state |

`play.stats` reports rollbacks, re-simulated ticks and stalls. A screen that runs ahead of the others keeps reaching the end of what it may guess and waiting (the game stutters): `play.advantage` is how many ticks ahead of the slowest player it is, so run a tick less now and then while it is 2 or more. Without a hub, use `ManualSignaler` ([Offline, and with few people](/guide/offline)).

## When a player goes away

Every screen needs every player's inputs, so a player who stops sending pauses the match for everyone (after `maxPrediction` frames of prediction). Netplay handles both cases:

- **A short outage** (a reconnect loses what was in flight): the others ask for the missing inputs again and the match resumes where it was. Tested with 0.5–2.8 s offline: nobody is dropped and every screen ends identical.
- **A player who is gone** (crash, closed tab): after `dropAfter` frames without news (default 180, 3 s at 60 Hz) the others vote, agree on the tick it left at, and go on without it. From that tick it stands still on every screen, and `onDrop(player, tick)` tells your game (show a message, give its share to a bot, end the round…).

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, dropAfter: 120, onDrop: (p) => toast(`${playerName(p)} left`) });
```

Nobody has to wait `dropAfter` when the game knows: `play.leave()` (the player quits, the page closes) tells the others, who drop it at once, and `play.suspect(player)` (the game saw its link close) drops it after a second of silence.

A player cut off from everyone (a tunnel) drops the others too, on its own. When it hears from them again, it knows it was the one who left: `onLeftBehind()` fires once and that `Netplay` stops, so the game can say "you were disconnected" and rejoin, instead of playing on alone. A screen that slept (a locked phone, a hidden tab) runs no frames, so it drops nobody: the others tell it they dropped it, and `onLeftBehind()` fires once all of them have (one player alone cannot push anyone out). In a two-player match where both lost the connection nobody can tell who left: the player with the lower id plays on and only the other one gets it; a screen that slept says so, and it is the one that stops.

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, onLeftBehind: () => showRejoin('You were disconnected') });
```

<Shot src="/frames/party-sleep.png" alt="d's phone sleeps for 400 frames. a, b and c drop it and play on together; when d wakes up it learns the match went on without it, and stops">

**What you see:** a 4-player match where d's phone goes to sleep for 400 frames, at three moments.

**Legend:** one panel per player's screen (a, b, c, d); its title says the tick (simulation step) and each player's score. Dots: players (the one with a white ring is the owner of that screen). Hollow squares: each player's coin, in its colour. A ✕ before the title: that screen has stopped.

**Notice:** a, b and c drop d and keep playing with identical scores; when d wakes up it learns the match went on without it, and stops instead of playing a different game.

</Shot>

 `examples/party` tries both cases with four clients and renders every screen side by side:

<Shot src="/frames/party-leave.png" alt="A 4-player match: d leaves at frame 300. The others pause for 3 s, drop it at the same tick, and play on; d stands still on every screen">

**What you see:** a 4-player match where d leaves at frame 300, at frames 270, 360 and 600.

**Legend:** one panel per player's screen (a, b, c, d); its title says the tick (simulation step) and each player's score. Dots: players (the one with a white ring is the owner of that screen). Hollow squares: each player's coin, in its colour. A ✕ before the title: that screen has stopped.

**Notice:** a, b and c show the same tick and the same scores in every row: they paused, dropped d at the same tick and played on together. d's screen stays at tick 300.

</Shot>

<Shot src="/frames/party-hiccup.png" alt="d is offline for 1 s and comes back: the match pauses, the lost inputs are sent again, and every screen ends identical">

**What you see:** a 4-player match where d is offline for 1 s and comes back, at three moments.

**Legend:** one panel per player's screen (a, b, c, d); its title says the tick (simulation step) and each player's score. Dots: players (the one with a white ring is the owner of that screen). Hollow squares: each player's coin, in its colour. A ✕ before the title: that screen has stopped.

**Notice:** the match pauses while d is away, the lost inputs are sent again, and in the last row all four screens are identical: nobody was dropped.

</Shot>

## The piece underneath: `RollbackSession`

```ts
const session = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });

// each tick
const sent = session.addLocalInput(readButtons());   // applied NOW on your screen
net.send({ t: 'input', ...sent }, { reliable: false });
session.advance();

// when the authority confirms a tick
session.addConfirmedFrame(frame.tick, frame.inputs);  // rolls back + re-simulates if a guess was wrong
```

How it works:

1. Your input is applied immediately (no input lag).
2. Remote inputs are **predicted** (by default: "they keep doing what they did").
3. When the real input arrives and differs, the session restores the last correct snapshot and re-simulates up to now — in one frame, invisible to the player.
4. If the prediction runs too far ahead (`maxPrediction`), the session briefly stalls instead of diverging.

The simulation must be [deterministic](/guide/determinism) and implement `snapshot()`, `restore()` and `step(inputs)` — a `World` of the [game kit](/examples/game-kit) does all three.

### The relay

`InputRelay` is the tiny server piece: it confirms one tick at a fixed pace and replaces a missing input with a fallback, so **a player with a bad connection cannot freeze the others**. It never runs game logic, so it costs almost nothing. Call `confirmDue()` once per server tick: after waiting for a late tick it confirms the backlog at once, so the relay never stays behind.

Try it: the [playable rollback duel](/examples/duel) lets you compare rollback, rollback with a small input delay (what fighting games do) and classic delay-based netcode at the same latency.

## When not to use it

Rollback is ideal up to ~8 players with small states. For persistent worlds with hundreds of players use the open world, where each player runs its own things and committees keep the shared ones ([The open world](/guide/open-world)); for games in turns, use [`turns`](/guide/turns).

## Try it

<Demo src="/demos/concepts/rollback.html" title="Rollback under a bad network" code="examples/concepts/rollback/main.ts" />

## If something fails, and what next

- `onDesync` fires: something in `step` differs between screens; see [Determinism and chance](/guide/determinism).
- Next: [the duel, playable](/examples/duel), [Platform Race](/games/platform-race).
