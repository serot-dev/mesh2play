---
description: "The three kinds of things in Mesh2Play, own, shared and ambient: who runs each one, how to declare it, what its options do, and what to do when hundreds follow it."
---
# Kinds of things

**A thing is what is there now in your app: a character, a chest, a cursor.** There are three kinds, and one question tells them apart: **who changes it?** One person, several or nobody. Answer that and the library does the rest: who runs it, who it is sent to, and what happens when somebody leaves.

<Drawing name="things" />

| Kind | Who changes it | Who runs it | Examples |
|---|---|---|---|
| **1. Own** (`own`, `presence`, `topic`) | One person | That person, on their device, at once | A character, a car, a cursor, the slides of a talk |
| **2. Shared** (`shared`, `turns`) | Several | A few of those present, one of whom leads | A boss, a chest, a door, a card table, a board, a vote |
| **3. Ambient** (`world.ambient`) | Nobody | Nobody: each screen works it out from the shared clock | Day and night, a patrol's route, a countdown |

- **Who sees it does not count.** Everybody sees your character, and it is still yours: it is own.
- **Somebody else's shot does not make it shared.** They ask, and your device applies it: your health is still yours. A boss's health is nobody's in particular, so it is shared.
- **Not everything is a thing.** A chat line goes by and is over, and a saved game must be there tomorrow: they have their place in [the whole map](#the-whole-map).

## Own things: one owner

### `own`, `presence` or `topic`

All three belong to one person, and nobody else changes them. They are told apart by two questions: does it have **rules**, and do **hundreds** follow it?

| | `own` | `presence` | `topic` |
|---|---|---|---|
| What it is | Something that moves by rules: speed, walls, health | A value that only matters now | A value that hundreds follow |
| What is sent | What its owner presses, when it changes | The value, at most `rate` times a second (10 unless you say otherwise) | What its owner publishes, passed on by everybody |
| What the others do | Run the same rules, so it moves smoothly between messages | Show the last one that came | Show the last one that came |
| Others can act on it | Yes, with `affect`: a shot, a heal | No | They can answer with `add`: applause |
| For | A character, a car, an avatar that walks | A cursor, who is typing, a hand up, an emote | The slides of a talk, a commentary |

```ts
// own: how it starts and how it moves
const hero = own<{ x: number }, number>({
  idle: 0,
  spawn: () => ({ x: 0 }),
  step: (h, dir) => ({ x: h.x + dir * 4 }),
});
// presence: only what the value is
const cursor = presence<{ x: number; y: number }>();
// topic: who publishes it, and what everybody does with it
const slides: WorldTopic<{ page: number }> = world.topic('slides', { root: speaker });
if (slides.isRoot) slides.publish({ page: 3 });
slides.onData((s) => show(s.page));
```

**Why not just one.** A character sent as a bare value would jump on the others' screens, from one message to the next. A cursor has no rules to run: nobody can work out where a hand will move the mouse. If you would write a `step` for it, it is `own`; if it is enough to say "this is how it is now", it is `presence`; and if hundreds need to know, it is `topic`.

### How an `own` thing behaves

- **Mine at once.** Each player runs its own things with its input, every tick, and sees the result at once: nothing waits for anyone.
- **The others, exact.** A player sends its input when it changes, and the others run the same `step` with it, so between changes they see it where it is, not a guess. A late change is smoothed in over 120 ms instead of jumping.
- **A player that goes quiet** moves on as an [Echo](#echo) for half a second (its last input), then stands, and nobody else stops; after 10 s it is gone.
- **A player that leaves its screen** (a locked phone, a page in the background) stops at once on every screen, whatever was pressed, and its view says `away`. Back, its thing is where the others saw it. What it runs for everybody (a bot) goes on meanwhile.
- **A player whose page was closed or reloaded** goes back into its room with `world.rooms.resume()`, linked with the others again in a second or two.
- **Doing something to another's thing** (`affect`: a shot, a heal) goes to its owner, who applies it; a shot is checked against where the target was when the shooter saw it (250 ms back at most), so it is fair to both.
- **What each may see** (`visibleTo`): an owner sends its thing only to those who may see it (walls, fog, a hand of cards).

### Echo

An **Echo** is what a player leaves on the others' screens when its signal drops: its thing goes on for a moment with the last input it sent, so a short cut goes unnoticed. The view says so with `echo`, in case you want to draw it differently. If its owner is back in time, it takes it over and the difference is smoothed; if not, the thing stands still until it is back or gone. An Echo only fills the screen: its owner says what really happened.

Detail: [@mesh2play/verified](/packages/verified), [Hiding latency](/guide/latency).

## Shared things: everybody's

Two ways here too: `shared`, where anybody may act at any time (a chest, a board), and [`turns`](/guide/turns), where one plays after another (chess, a quiz). What follows is `shared`.

`step` is the rules: it gets the state and what people did since the last tick, and returns the new state. It must be [deterministic](/guide/determinism), because several devices run it.

```ts
type Chest = { owner: string | null };
const chest: WorldShared<Chest, null> = world.shared('chest-3', {
  spawn: () => ({ owner: null }),
  step: (c: Chest, picks: readonly Action<null>[], _near, ctx) => {
    for (const p of picks) {
      if (c.owner) ctx.refuse(p); // another got there first
      else c = { owner: p.by };
    }
    return c;
  },
});
const { outcome } = chest.attempt('pick', null);
if ((await outcome) === 'conflict') toast('Somebody took it first');
chest.onState((c, _tick, confirmed) => draw(c, confirmed)); // give nothing of value until confirmed
```

Nobody waits for the network to draw it: each screen goes on by itself while the next state is late. Who keeps it, and what happens when they leave, is in [Committees and trees](/guide/committees).

### What players do to it

| | For | What it guarantees |
|---|---|---|
| `act(name, data)` | Most things: open, use, talk | Runs once, in the next tick of whoever leads |
| `attempt(name, data)` | What may not work: picking a chest two players reach | Shown at once; `outcome` says `confirmed`, `conflict` (the step refused it with `ctx.refuse`: another got there first) or `undone` (it never ran: it runs within 3 s of being made or never, so `undone` is final) |
| `add(amount)` | Points that must be exact: damage, score | This player's running total, signed by it: counted once whoever leads, however many times it arrives |

Within a tick actions go in the order they were made, not the order they arrived (`fair` makes every action wait that long, so a player far from the leader that acted first goes first: for contested picks, not for fights).

### What it gives

`gives(before, after, tick)` says what a tick gives: loot (`items`, currencies) or a note in the player's ledger (a quest step). Once the tick is confirmed, every member but the one that gets it signs a receipt, and the leader sends it to the hub, which keeps it once, its leader leaving right after too. The hub takes it from judges with standing, or with `committeeValuePerHour` from two players at least, up to what a player may be given with them an hour; players without standing only give and note, never take or move; and they put a score only on the leaderboards you name (`committeeBoards`: a race's times, signed by those who ran it).

### Its options

| Option | What it does | Use it for |
|---|---|---|
| `importance` | How many keep it: `normal` two, `high` three, `critical` five | More, the more it would hurt to lose it |
| `tickMs` | How often it ticks (100 by default) | [Below](#how-often-it-ticks) |
| `keep` | Who may keep it: near it, alive | A boss with a lair |
| `lead` | The person the state says leads it, so what they do waits for nobody | The ball, who holds the pen |
| `fair` | Actions wait this many ms, and run in the order they were made | Contested picks, races to a goal. Not for a fight |
| `sleep` | The hub keeps it while nobody is near; `wake` says what time did to it | A boss killed, a chest opened, in the open world |
| `crowd` | It reaches everybody through trees | More than about thirty following it |
| `gives` | What a tick gives: loot, a quest's step | What the hub must keep |
| `fresh` | Whether it is as new, so a witness may start watching it | With `witnessedValuePerHour` |
| `predict: 'late'` | Those that keep it show the newest tick, not the one due by the clock | Things where a guess taken back would be ugly |

### How often it ticks

`tickMs` (default 100) is how long an action waits for the next tick (half of it on average) and how many messages it costs: each tick goes from the leader to each member and back, and to each player following it (down the trees, with `crowd`). With continuous prediction no screen waits for the ticks themselves, so a tick only needs to be as short as the thing changes.

| Kind of thing | `tickMs` | |
|---|---|---|
| A fight where each hit must show at once (a duel, a small boss) | 50 | An action waits 25 ms on average; twice the messages of the default |
| A boss, a world boss | 100 | The default: the world boss example with 300 players, 46 messages a second at the trees' root |
| A door, a chest, a lift, a capture point | 250 to 500 | It changes a few times a minute: a fifth of the messages, or less |

## Ambient things: nobody's

What depends only on the time needs no committee: day and night, the weather, a patrol's route, a market's prices. `world.ambient` works it out on every screen from the hub's time, the same everywhere, with no message.

```ts
type Weather = { sky: 'clear' | 'rain'; wind: number };
const weather: WorldAmbient<Weather> = world.ambient('weather', {
  tickMs: 60_000, // a new state each minute
  at: (minute, ctx) => ({ sky: Math.floor(minute / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 40) }),
});
weather.onState((w) => drawSky(w));
```

`at(tick, ctx)` gets the tick (0 is the hub clock's 0) and random numbers that are the same on every screen for the same tick. What players change (a door they open, a resource they gather) is a shared thing instead; its schedule (a boss every two hours) is an `EventCalendar` on the same clock.

## When hundreds follow it

The kinds are the same three; what changes is **how the thing gets to everybody**. Up to a few tens of people, you do nothing. With hundreds, nobody could send to each of them, so each person passes it on to a few. You ask for it in one of these ways:

| Whose it is | A few tens follow it | Hundreds follow it |
|---|---|---|
| One person's | `own`, `presence` | `world.topic`: that person publishes, and the rest pass it on. The slides of a talk, a commentary |
| Everybody's | `shared`, `turns` | The same, with `crowd: true`. A world boss, a vote in a concert |
| Nobody's | `world.ambient` | The same: it sends nothing |

- **If who runs it leaves**, a topic stops, as it is that person's; a shared thing goes on with another.
- **Those who follow can answer**: what each one sends with `add` (applause, hits) goes back up and counts once.

The code is in [The open world](/guide/open-world#what-one-person-sends-to-hundreds-a-talk-a-commentary); how things are passed on, in [Committees and trees](/guide/committees#crowds-two-trees).

## What goes by: messages

A message is told once and nobody keeps it: who arrives later does not get it. If a newcomer must see it too, it is a thing.

### Tell something: `world.send`

A sound, "I am ready", a reaction that lasts a second. It goes to the players of the room or, in the open world, to those that see you; with a second argument, to one of them only. It does not come back to you.

```ts
world.send({ kind: 'wave' }); // to everybody here
world.send({ kind: 'wave' }, friend); // to one
world.on('message', (from, msg) => {
  const m = msg as { kind?: unknown };
  if (m?.kind === 'wave') showWave(from); // `msg` was written by another player's device: look at it before using it
});
```

For a conversation use [`Chat`](/guide/chat), which already limits floods and takes your word filter.

### Do something to somebody's thing: `world.affect`

A shot, a heal, a push. You do not change the other's thing: you ask, and its owner's device applies it with the rules you wrote in `affect`. Everybody then sees the result.

```ts
const fighter = own<{ hp: number }, null>({
  idle: null,
  spawn: () => ({ hp: 100 }),
  step: (f) => f,
  affect: (f, action) => (action.name === 'heal' ? { hp: Math.min(100, f.hp + 10) } : f), // on its owner's device
});
world.affect(friend, 'heal', null); // on yours
```

`world.affectArea` does the same to everything within a radius, such as an explosion. For shots that are fair to both, see [Shots fair to both](/guide/open-world#shots-fair-to-both). To act on a **shared** thing it is [`act`, `attempt` or `add`](#what-players-do-to-it) instead.

## The whole map

Things are what is there **now**. The rest of what an app moves or keeps fits in three more places:

| | What | Piece |
|---|---|---|
| **What is there now** (things) | One person's | `own`, `presence`, `topic` |
| | Everybody's | `shared`, `turns` |
| | Nobody's | `world.ambient` |
| **What goes by** (messages) | A notice to those present, or to one | [`world.send`](#tell-something-world-send) |
| | Something done to another's thing: a shot, a heal | [`world.affect`](#do-something-to-somebody-s-thing-world-affect) |
| | Text and voice between people | [Chat](/guide/chat), [voice](/guide/voice) |
| **What lasts** (the hub keeps it) | A saved game | [`save`](/guide/accounts) |
| | Items, coins | [Economy](/guide/economy) |
| | Rankings | [Leaderboards](/guide/economy#leaderboards) |
| | A house, a world of blocks | [Keep and share a space](/guide/shared-world) |
| | News, events and settings from your staff | [`world.published`](/guide/operations) |
| **A whole match in step** | Every screen runs all of it: fighting, strategy | [`Netplay`, `lockstep`](/guide/netplay), instead of things |

## Try it

Two people reach for the same chest at once:

<Demo src="/demos/concepts/loot.html" title="Two reach for one chest" code="examples/concepts/loot/main.ts" />

## If something fails, and what next

- `state.boss.hp is NaN`, or the console says that a state cannot be changed: [Determinism](/guide/determinism#the-state-is-plain-and-nobody-changes-it).
- Next: [Committees and trees](/guide/committees), or straight to [building](/guide/rooms).
